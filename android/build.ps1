param(
    [string]$Sdk=$env:ANDROID_HOME,
    [string]$Jdk=$env:JAVA_HOME,
    [string]$SigningDir=(Join-Path (Split-Path (Split-Path $PSScriptRoot)) '.training-journal-signing'),
    [string]$BuildRoot=(Join-Path (Split-Path $PSScriptRoot) '.android-build')
)
$ErrorActionPreference='Stop'
$project=Split-Path $PSScriptRoot
if(!$Sdk -or !$Jdk){throw 'Set ANDROID_HOME and JAVA_HOME or pass -Sdk and -Jdk.'}
$BuildRoot=[IO.Path]::GetFullPath($BuildRoot)
$SigningDir=[IO.Path]::GetFullPath($SigningDir)
$Sdk=[IO.Path]::GetFullPath($Sdk)
$Jdk=[IO.Path]::GetFullPath($Jdk)
$stage=Join-Path $BuildRoot ([guid]::NewGuid().ToString('n'))
$signing=$SigningDir
$buildTools=Join-Path $Sdk 'build-tools/36.0.0'
$platform=Join-Path $Sdk 'platforms/android-35/android.jar'
$release=Join-Path $project 'android/release'
foreach($dir in @($stage,"$stage/assets","$stage/res/drawable-nodpi","$stage/classes","$stage/dex",$signing,$release)){
    [void][IO.Directory]::CreateDirectory($dir)
}
function Run([string]$exe,[string[]]$arguments){
    & $exe @arguments
    if($LASTEXITCODE -ne 0){throw "Build failed: $exe exited with $LASTEXITCODE"}
}
$signKey=Join-Path $signing 'journal.p12'
$passFile=Join-Path $signing 'password.xml'
if((Test-Path $passFile) -and !(Test-Path $signKey)){throw 'Signing key missing. Restore the previous keystore.'}
if(!(Test-Path $passFile)){
    if(Test-Path $signKey){throw 'Signing password is missing.'}
    $bytes=New-Object byte[] 32
    $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
    $rng.GetBytes($bytes);$rng.Dispose()
    ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | Export-Clixml $passFile
}
$env:TRAINING_KEY_PASS=([pscredential]::new('local',(Import-Clixml $passFile))).GetNetworkCredential().Password
$oldTmp=$env:TMP
$oldTemp=$env:TEMP
Push-Location $stage
try{
    $env:TEMP=$stage;$env:TMP=$stage
    if(!(Test-Path $signKey)){
        Run "$Jdk/bin/keytool.exe" @('-genkeypair','-alias','journal','-keyalg','RSA','-keysize','3072','-validity','10000','-storetype','PKCS12','-keystore',$signKey,'-storepass:env','TRAINING_KEY_PASS','-dname','CN=Training Journal')
    }
    foreach($name in 'index.html','style.css','planner.js','app.js','forms.js','guided.js','catalog.js','calendar.js','mobile.js','report.js','assessment.js','icon.png'){
        Copy-Item -LiteralPath (Join-Path $project "public/$name") -Destination "$stage/assets/$name"
    }
    Copy-Item -LiteralPath "$PSScriptRoot/scanner.js","$project/node_modules/jsqr/dist/jsQR.js" -Destination "$stage/assets"
    Copy-Item -LiteralPath "$project/node_modules/jsqr/LICENSE" -Destination "$stage/assets/jsQR-LICENSE.txt"
    $entryFile=Join-Path $stage 'assets/index.html'
    $entry=[IO.File]::ReadAllText($entryFile)
    $anchor='<script defer src="/assessment.js">'
    if(!$entry.Contains($anchor)){throw 'Android bootstrap anchor missing'}
    $entry=$entry.Replace($anchor,'<script defer src="/jsQR.js"></script><script defer src="/scanner.js"></script>'+$anchor)
    [IO.File]::WriteAllText($entryFile,$entry,[Text.UTF8Encoding]::new($false))
    Copy-Item -LiteralPath "$stage/assets/icon.png" -Destination "$stage/res/drawable-nodpi/icon.png"
    New-Item -ItemType Directory -Force -Path "$stage/res/drawable" | Out-Null
    Copy-Item -LiteralPath "$PSScriptRoot/ic_rest.xml" -Destination "$stage/res/drawable/ic_rest.xml"
    $sources=@('JournalActivity.java','JournalUpdates.java','UpdateJob.java','UpdateFileProvider.java','RestReminder.java')
    foreach($source in $sources){ Copy-Item -LiteralPath "$PSScriptRoot/$source" -Destination $stage }
    Copy-Item -LiteralPath "$PSScriptRoot/AndroidManifest.xml" -Destination $stage
    Run "$buildTools/aapt2.exe" @('compile','--dir','res','-o','resources.zip')
    Run "$buildTools/aapt2.exe" @('link','-o','unsigned.apk','--manifest','AndroidManifest.xml','--java','generated','-I',$platform,'-A','assets','resources.zip')
    Run "$Jdk/bin/javac.exe" (@('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',"$platform;$buildTools/core-lambda-stubs.jar",'-d','classes','generated/cn/training/journal/R.java')+$sources)
    Run "$Jdk/bin/jar.exe" @('cf','classes.jar','-C','classes','.')
    Run "$Jdk/bin/java.exe" @('-cp',"$buildTools/lib/d8.jar",'com.android.tools.r8.D8','--release','--min-api','26','--lib',$platform,'--output','dex','classes.jar')
    Run "$Jdk/bin/jar.exe" @('uf','unsigned.apk','-C','dex','classes.dex')
    Run "$buildTools/zipalign.exe" @('-f','4','unsigned.apk','aligned.apk')
    Run "$Jdk/bin/java.exe" @('-jar',"$buildTools/lib/apksigner.jar",'sign','--ks',$signKey,'--ks-key-alias','journal','--ks-pass','env:TRAINING_KEY_PASS','--v4-signing-enabled','false','--out','training-journal.apk','aligned.apk')
    Run "$Jdk/bin/java.exe" @('-jar',"$buildTools/lib/apksigner.jar",'verify','--verbose','training-journal.apk')
    [xml]$appManifest=Get-Content -Raw -LiteralPath "$stage/AndroidManifest.xml"
    $androidNamespace='http://schemas.android.com/apk/res/android'
    $apkFile=Get-Item "$stage/training-journal.apk"
    $info=[ordered]@{
        versionCode=[int]$appManifest.manifest.GetAttribute('versionCode',$androidNamespace)
        versionName=$appManifest.manifest.GetAttribute('versionName',$androidNamespace)
        size=$apkFile.Length
        sha256=(Get-FileHash -LiteralPath $apkFile.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
    }
    [IO.File]::WriteAllText("$stage/android-update.json",($info | ConvertTo-Json -Compress),[Text.UTF8Encoding]::new($false))
    foreach($name in 'training-journal.apk','android-update.json'){
        $destination=Join-Path $release $name
        if([IO.File]::Exists($destination)){
            [IO.File]::Replace("$stage/$name",$destination,"$stage/previous-$name")
        }else{
            [IO.File]::Move("$stage/$name",$destination)
        }
    }
} finally { $env:TEMP=$oldTemp; $env:TMP=$oldTmp; Remove-Item Env:TRAINING_KEY_PASS -ErrorAction SilentlyContinue;Pop-Location }

