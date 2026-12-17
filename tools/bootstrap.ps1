param([string]$InstallDir)
$ErrorActionPreference='Stop'
if(!$InstallDir){
    Add-Type -AssemblyName System.Windows.Forms
    $picker=New-Object System.Windows.Forms.FolderBrowserDialog
    $picker.Description='请选择原来的训练手记文件夹（包含 server.js 和 data）'
    $picker.ShowNewFolderButton=$false
    if($picker.ShowDialog() -ne 'OK'){return}
    $InstallDir=$picker.SelectedPath
}
$root=(Resolve-Path -LiteralPath $InstallDir).Path
$exe=Join-Path $root 'runtime\TrainingJournal.exe'
if(!(Test-Path -LiteralPath (Join-Path $root 'data\training.sqlite')) -or !(Test-Path -LiteralPath $exe)){
    throw '请选择已有的 Windows 完整安装目录。'
}
Push-Location -LiteralPath $root
try{
    & $exe (Join-Path $PSScriptRoot 'desktop-update.cjs') --bootstrap
    if($LASTEXITCODE){throw '更新未完成。请检查 .desktop-update\update.log。'}
}finally{Pop-Location}
