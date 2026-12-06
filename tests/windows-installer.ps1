# Run only in a disposable Windows user profile. Use a fixture payload, not the app runtime.
$ErrorActionPreference = 'Stop'
$reg = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\MarkupNote'
if (Test-Path -LiteralPath $reg) { throw 'Run this smoke test in an unused Windows profile.' }
$root = Join-Path $env:TEMP ('MarkupNote smoke ' + [Guid]::NewGuid().ToString('N'))
$null = New-Item -ItemType Directory -Path $root
$repo = Split-Path -Parent $PSScriptRoot
$nsis = (Get-Command makensis.exe -ErrorAction SilentlyContinue).Source
if (!$nsis) { $nsis = Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe' }
$payload = Join-Path $root 'payload'
$null = New-Item -ItemType Directory -Path $payload
Set-Content -LiteralPath (Join-Path $payload 'MarkupNote.exe') -Value 'test fixture only'
$manifest = Join-Path $root 'remove.nsh'
Set-Content -LiteralPath $manifest -Value 'Delete "$INSTDIR\MarkupNote.exe"'
$installer = Join-Path $root 'MarkupNote-path-fixture-installer.exe'
& $nsis /WX /V2 "/DOUTPUT_EXE=$installer" "/DPAYLOAD=$payload" "/DDELETE_MANIFEST=$manifest" '/DAPP_VERSION=fixture' (Join-Path $repo 'installer\windows.nsi')
if ($LASTEXITCODE -ne 0) { throw "NSIS build failed: $LASTEXITCODE" }

function Install-Test([string]$Path, [int]$Expected) {
    # NSIS requires /D to be last and unquoted, including for paths containing spaces.
    $result = Start-Process -FilePath $installer -ArgumentList "/S /D=$Path" -Wait -PassThru
    if ($result.ExitCode -ne $Expected) { throw "Install returned $($result.ExitCode), expected $Expected for $Path" }
}
function Assert-Installed([string]$Path) {
    if (!(Test-Path -LiteralPath (Join-Path $Path 'MarkupNote.exe') -PathType Leaf)) { throw "Missing payload: $Path" }
    if ((Get-ItemProperty -LiteralPath $reg -Name InstallLocation).InstallLocation -ne $Path) { throw 'Wrong registered installation path' }
}
function Remove-Test([string]$Path) {
    $uninstaller = Join-Path $Path 'Uninstall.exe'
    $result = Start-Process -FilePath $uninstaller -ArgumentList "/S _?=$Path" -Wait -PassThru
    if ($result.ExitCode -ne 0 -or (Test-Path -LiteralPath $reg)) { throw 'Uninstall failed' }
}

try {
    $newPath = Join-Path $root 'Not yet created\MarkupNote'
    $other = Join-Path $root 'Different install'
    if (Test-Path -LiteralPath (Split-Path -Parent $newPath)) { throw 'Invalid fixture' }
    Install-Test $newPath 0
    Assert-Installed $newPath
    Install-Test $newPath 0
    Install-Test $other 2
    Assert-Installed $newPath
    if (Test-Path -LiteralPath $other) { throw 'Replacement installation was created' }
    Remove-Test $newPath

    $emptyPath = Join-Path $root 'Empty folder'
    $null = New-Item -ItemType Directory -Path $emptyPath
    Install-Test $emptyPath 0
    Assert-Installed $emptyPath
    $sentinel = Join-Path $emptyPath 'user-data.txt'
    Set-Content -LiteralPath $sentinel -Value 'untouched'
    Remove-Test $emptyPath
    if ((Get-Content -LiteralPath $sentinel) -ne 'untouched') { throw 'User output was removed' }

    $occupiedPath = Join-Path $root 'Has a document'
    $null = New-Item -ItemType Directory -Path $occupiedPath
    $foreign = Join-Path $occupiedPath 'existing.txt'
    Set-Content -LiteralPath $foreign -Value 'untouched'
    Install-Test $occupiedPath 2
    if ((Get-Content -LiteralPath $foreign) -ne 'untouched' -or (Test-Path -LiteralPath $reg)) { throw 'Nonempty folder was modified' }
    Install-Test $foreign 2
    'PASS: nested new and existing empty folders; same-path upgrade; relocation, occupied folder and existing file rejected; user file kept on uninstall.'
} finally {
    if (Test-Path -LiteralPath $reg) { Remove-Item -LiteralPath $reg -Force }
    Remove-Item -LiteralPath $root -Recurse -Force
}
