param([switch]$Setup,[switch]$NoBrowser,[switch]$FirewallOnly,[switch]$SkipFirewall,[switch]$Stop)
$ErrorActionPreference='Stop'
$port=8765
if($env:TRAIN_PORT){$port=[int]$env:TRAIN_PORT}
if($Setup -and $port -ne 8765){throw '手机配对固定使用 8765。请先清除测试用的 TRAIN_PORT。'}
$localUrl="http://127.0.0.1:$port"
$runtime=Join-Path $PSScriptRoot 'runtime\TrainingJournal.exe'
$dataDir=Join-Path $PSScriptRoot 'data'
$pidFile=Join-Path $dataDir 'service.pid'
if($FirewallOnly){
    if(!(Test-Path -LiteralPath $runtime)){throw '请先完成运行环境初始化。'}
    $name="TrainingJournal-LAN-$port"
    $rule=Get-NetFirewallRule -Name $name -ErrorAction SilentlyContinue
    if($rule){
        $program=($rule | Get-NetFirewallApplicationFilter).Program
        if($program -ne $runtime){throw "已有同名防火墙规则属于另一份安装：$program"}
    }else{
        New-NetFirewallRule -Name $name -DisplayName "训练手记：同一局域网 TCP $port" -Direction Inbound -Action Allow -Protocol TCP -LocalPort $port -RemoteAddress LocalSubnet -Program $runtime -Profile Private | Out-Null
    }
    return
}
if(!(Test-Path -LiteralPath $runtime)){
    $node=Get-Command node.exe -ErrorAction SilentlyContinue
    if(!$node){throw '请先安装支持 node:sqlite 的 Node.js 22.13 或以上版本，再重新运行。'}
    & $node.Source -e "new (require('node:sqlite').DatabaseSync)(':memory:').close()"
    if($LASTEXITCODE){throw '当前 Node.js 不支持内置 SQLite，请先更新 Node.js。'}
    [void][IO.Directory]::CreateDirectory((Split-Path $runtime))
    Copy-Item -LiteralPath $node.Source -Destination $runtime
}
function Test-ThisServer {
    try {
        $health=Invoke-RestMethod "$localUrl/api/health" -TimeoutSec 2
        if($health.app -ne 'training-log' -or !(Test-Path -LiteralPath $pidFile)){return $false}
        $saved=[int](Get-Content -Raw -LiteralPath $pidFile)
        $owner=Get-Process -Id $saved -ErrorAction Stop
        $listener=Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction Stop
        return ($owner.Path -eq $runtime -and $listener.OwningProcess -contains $saved)
    }catch{return $false}
}
if($Stop){
    if(!(Test-ThisServer)){throw '没有找到这份安装的服务，未停止任何进程。'}
    $service=Get-Process -Id ([int](Get-Content -Raw -LiteralPath $pidFile))
    if($service.Path -ne $runtime){throw '进程路径不匹配。'}
    Stop-Process -InputObject $service
    [void]$service.WaitForExit(5000)
    return
}
if(!(Test-ThisServer)){
    if(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue){throw "端口 $port 正在由另一个程序使用，请让 Codex 核对占用。"}
    [void][IO.Directory]::CreateDirectory($dataDir)
    $env:TRAIN_DATA=$dataDir
    $env:TRAIN_REPORTS=Join-Path $PSScriptRoot '评估报告'
    $service=Start-Process -FilePath $runtime -ArgumentList 'server.js' -WorkingDirectory $PSScriptRoot -WindowStyle Hidden -RedirectStandardError (Join-Path $dataDir 'server-error.log') -RedirectStandardOutput (Join-Path $dataDir 'server.log') -PassThru
    for($i=0;$i -lt 20;$i++){
        if(Test-ThisServer){break}
        if($service.HasExited){throw '服务启动失败，请查看 data/server-error.log。'}
        Start-Sleep -Milliseconds 250
    }
    if(!(Test-ThisServer)){throw '服务未就绪，请查看 data/server-error.log。'}
}
if($Setup){
    $sh=New-Object -ComObject WScript.Shell
    $powershell=Join-Path $PSHOME 'powershell.exe'
    if(!(Test-Path $powershell)){$powershell=(Get-Command powershell.exe).Source}
    $argsBase='-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File "'+$PSCommandPath+'"'
    foreach($place in 'Desktop','Startup'){
        $linkPath=Join-Path ($sh.SpecialFolders.Item($place)) '训练手记.lnk'
        $link=$sh.CreateShortcut($linkPath)
        if((Test-Path -LiteralPath $linkPath) -and $link.Arguments -notlike ('*'+[WildcardPattern]::Escape($PSCommandPath)+'*')){throw "同名快捷方式已指向其他安装：$linkPath"}
        $link.TargetPath=$powershell
        $link.Arguments=if($place -eq 'Startup'){$argsBase+' -NoBrowser'}else{$argsBase}
        $link.WorkingDirectory=$PSScriptRoot
        $link.IconLocation=(Join-Path $PSScriptRoot '训练手记.ico')+',0'
        $link.Save()
    }
    if(!$SkipFirewall){
    $admin=Start-Process -FilePath $powershell -ArgumentList ($argsBase+' -FirewallOnly') -Verb RunAs -Wait -PassThru -WindowStyle Hidden
    if($admin.ExitCode -ne 0){throw '电脑端已部署；局域网规则未配置成功，请检查管理员授权和网络配置。'}
    }
}
if(!$NoBrowser){Start-Process $localUrl}
