# Run only in a disposable Windows user profile.
param([switch]$FullPackage)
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
Set-Content -LiteralPath (Join-Path $payload 'NotThis.exe') -Value 'test fixture only'
Copy-Item -LiteralPath (Join-Path $repo 'desktop/assets/notthis.ico') -Destination (Join-Path $payload 'NotThis-Taskbar.ico')
$fontDir = 'resources\app\renderer\fonts'
$null = New-Item -ItemType Directory -Path (Join-Path $payload $fontDir) -Force
$fontFiles = @('PretendardVariable.woff2', 'LICENSE.txt')
foreach ($file in $fontFiles) {
    Copy-Item -LiteralPath (Join-Path $repo "renderer\fonts\$file") -Destination (Join-Path $payload $fontDir)
}
$samples = Join-Path $root 'samples-source'
$null = New-Item -ItemType Directory -Path $samples
Copy-Item -LiteralPath (Join-Path $repo 'tests\fixtures\sample.md') -Destination $samples
$manifest = Join-Path $root 'remove.nsh'
Set-Content -LiteralPath $manifest -Value @('Delete "$INSTDIR\NotThis.exe"', 'Delete "$INSTDIR\NotThis-Taskbar.ico"')
foreach ($file in $fontFiles) {
    Add-Content -LiteralPath $manifest -Value ('Delete "$INSTDIR\' + $fontDir + '\' + $file + '"')
}
foreach ($dir in @($fontDir, 'resources\app\renderer', 'resources\app', 'resources')) {
    Add-Content -LiteralPath $manifest -Value ('RMDir "$INSTDIR\' + $dir + '"')
}
$installer = Join-Path $root 'NotThis-path-fixture-installer.exe'
& $nsis /WX /V2 /INPUTCHARSET UTF8 "/DOUTPUT_EXE=$installer" "/DPAYLOAD=$payload" "/DSAMPLES=$samples" "/DDELETE_MANIFEST=$manifest" "/DAPP_ICON=$(Join-Path $repo 'desktop/assets/notthis.ico')" '/DAPP_VERSION=fixture' (Join-Path $repo 'installer\windows.nsi')
if ($LASTEXITCODE -ne 0) { throw "NSIS build failed: $LASTEXITCODE" }

function Install-Test([string]$Path, [int]$Expected) {
    # NSIS requires /D to be last and unquoted, including for paths containing spaces.
    $result = Start-Process -FilePath $installer -ArgumentList "/S /D=$Path" -Wait -PassThru
    if ($result.ExitCode -ne $Expected) { throw "Install returned $($result.ExitCode), expected $Expected for $Path" }
}
function Assert-Installed([string]$Path) {
    $displayName = (Get-ItemProperty -LiteralPath $reg -Name DisplayName).DisplayName
    if ($displayName -ne '이거 아니야') { throw "Wrong registered display name: $displayName" }
    $programs = [Environment]::GetFolderPath('Programs')
    $link = Join-Path $programs '이거 아니야.lnk'
    if (!(Test-Path -LiteralPath $link)) { throw 'Missing renamed Start menu shortcut' }
    foreach ($file in $fontFiles) {
        $installed = Join-Path $Path "$fontDir\$file"
        if ((Get-FileHash -LiteralPath $installed).Hash -ne (Get-FileHash -LiteralPath (Join-Path $repo "renderer\fonts\$file")).Hash) {
            throw "Packaged font file differs: $file"
        }
    }
    $expectedIcon = Join-Path $Path 'NotThis-Taskbar.ico'
    # Verify the Unicode icon path in the saved shell link, rather than resolving
    # through WScript, which may ignore the icon when the fixture target is not a PE.
    $bytes = [IO.File]::ReadAllBytes($link)
    $flags = [BitConverter]::ToUInt32($bytes,20)
    $hasIcon = ($flags -band 0x40) -ne 0
    $iconIndex = [BitConverter]::ToInt32($bytes,56)
    $words = [Text.Encoding]::Unicode.GetString($bytes)
    $offsetWords = [Text.Encoding]::Unicode.GetString($bytes,1,$bytes.Length-1)
    if (!$hasIcon -or $iconIndex -ne 0 -or (!$words.Contains($expectedIcon) -and !$offsetWords.Contains($expectedIcon))) {
        throw "Shell link does not contain the installed icon path, flags=$flags index=$iconIndex link=$link expected=$expectedIcon"
    }
    if (!(Test-Path -LiteralPath $expectedIcon -PathType Leaf)) { throw 'Missing installed icon' }
    if ((Get-FileHash -LiteralPath $expectedIcon).Hash -ne (Get-FileHash -LiteralPath (Join-Path $repo 'desktop/assets/notthis.ico')).Hash) { throw 'Installed icon bytes differ' }
    if (!(Test-Path -LiteralPath (Join-Path $Path 'NotThis.exe') -PathType Leaf)) { throw "Missing payload: $Path" }
    if ((Get-ItemProperty -LiteralPath $reg -Name InstallLocation).InstallLocation -ne $Path) { throw 'Wrong registered installation path' }
    if (!(Test-Path -LiteralPath (Join-Path $Path 'samples\sample.md') -PathType Leaf)) { throw "Missing samples at $Path" }
    if (!(Test-Path -LiteralPath (Join-Path $Path 'feedback') -PathType Container)) { throw "Missing feedback folder at $Path" }
}
function Remove-Test([string]$Path) {
    $uninstaller = Join-Path $Path 'Uninstall.exe'
    $result = Start-Process -FilePath $uninstaller -ArgumentList "/S _?=$Path" -Wait -PassThru
    if ($result.ExitCode -ne 0 -or (Test-Path -LiteralPath $reg)) { throw 'Uninstall failed' }
}

# Use the actual Windows image lock, including for builds predating this installer.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class SetupDialog {
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr dialog, int id);
    [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
}
'@
function Wait-SetupButton($Setup, [int]$Id) {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        $Setup.Refresh()
        if ($Setup.HasExited) { throw "Setup exited before showing button $Id" }
        $window = $Setup.MainWindowHandle
        if ($window -ne [IntPtr]::Zero) {
            $button = [SetupDialog]::GetDlgItem($window, $Id)
            if ($button -ne [IntPtr]::Zero) { return $button }
        }
        Start-Sleep -Milliseconds 100
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "Timed out waiting for setup button $Id"
}
function Test-RunningApp([string]$Path, [string]$Name) {
    $exe = Join-Path $Path $Name
    Copy-Item -LiteralPath "$env:SystemRoot\System32\ping.exe" -Destination $exe -Force
    $running = Start-Process -FilePath $exe -ArgumentList '-t 127.0.0.1' -WindowStyle Hidden -PassThru
    $setup = $null
    try {
        Install-Test $Path 4
        if ($running.HasExited) { throw "Setup terminated the running app: $Name" }
        if ($Name -eq 'NotThis.exe') {
            $setup = Start-Process -FilePath $installer -PassThru
            $retry = Wait-SetupButton $setup 4 # IDRETRY before the directory page
            if ($running.HasExited) { throw 'The prompt must leave the app running' }
            $running.Kill()
            $running.WaitForExit()
            if (![SetupDialog]::PostMessageW($retry, 0x00F5, 0, 0)) { throw 'Could not click Retry' }
            $null = Wait-SetupButton $setup 1 # IDOK on the directory page of this same installer
        }
    } finally {
        # Only dispose of the test processes we started, before removing the fixture.
        foreach ($child in @($running, $setup)) {
            if ($child -and !$child.HasExited) { $child.Kill(); $child.WaitForExit() }
        }
    }
    "PASS: running $Name blocked the upgrade before extraction"
}

function Wait-AppWindow([string]$Exe) {
    $deadline = [DateTime]::UtcNow.AddSeconds(30)
    do {
        $app = Get-Process -Name NotThis -ErrorAction SilentlyContinue |
            Where-Object { $_.Path -eq $Exe -and $_.MainWindowTitle -eq '이거 아니야' } |
            Select-Object -First 1
        if ($app) { return $app }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "App window did not open: $Exe"
}

function Test-FullPackage {
    $path = Join-Path $root '실제 설치\NotThis'
    $exe = Join-Path $path 'NotThis.exe'
    $version = (Get-Content -Raw -LiteralPath (Join-Path $repo 'package.json') | ConvertFrom-Json).version
    $candidate = Join-Path $repo "dist\NotThis-$version-win-x64-setup.exe"
    $installer = Join-Path $repo 'previous\NotThis-1.0.1-rc.22-win-x64-setup.exe'
    Install-Test $path 0
    $note = Join-Path $path 'feedback\existing.md'
    Set-Content -LiteralPath $note -Value 'keep this note'
    $installer = $candidate
    $setup = $null
    try {
        Start-Process -FilePath $exe
        $old = Wait-AppWindow $exe
        $setup = Start-Process -FilePath $installer -PassThru
        $retry = Wait-SetupButton $setup 4
        if ($old.HasExited -or (Get-ItemProperty -LiteralPath $reg).DisplayVersion -ne '1.0.1-rc.22') {
            throw 'Setup changed the running installation before confirmation'
        }
        'PASS: rc.22 is still open at the Retry prompt'
        if (!$old.CloseMainWindow() -or !$old.WaitForExit(15000)) { throw 'Could not close the old app normally' }
        if (![SetupDialog]::PostMessageW($retry, 0x00F5, 0, 0)) { throw 'Retry failed' }
        $install = Wait-SetupButton $setup 1
        if (![SetupDialog]::PostMessageW($install, 0x00F5, 0, 0)) { throw 'Install failed' }
        $deadline = [DateTime]::UtcNow.AddSeconds(120)
        while ((Get-ItemProperty -LiteralPath $reg).DisplayVersion -ne $version) {
            if ($setup.HasExited -or [DateTime]::UtcNow -gt $deadline) { throw 'Installer did not complete the upgrade' }
            Start-Sleep -Milliseconds 250
        }
        Assert-Installed $path
        if ((Get-Content -LiteralPath $note) -ne 'keep this note') { throw 'Upgrade lost feedback' }
        foreach ($file in @(
            'package.json','renderer\app.js','renderer\feedback-jpg.js','renderer\limits.js',
            'renderer\preview.js','desktop\main.js','desktop\slides.js','desktop\html-slides.js',
            'desktop\preview-render.js','native\render-slides.ps1'
        )) {
            if ((Get-FileHash (Join-Path $repo $file)).Hash -ne (Get-FileHash (Join-Path $path "resources\app\$file")).Hash) {
                throw "Installed file differs from source: $file"
            }
        }
        $finish = Wait-SetupButton $setup 1
        if (![SetupDialog]::PostMessageW($finish, 0x00F5, 0, 0) -or !$setup.WaitForExit(15000) -or $setup.ExitCode -ne 0) {
            throw 'Installer did not finish successfully'
        }
        $updated = Wait-AppWindow $exe
        if (!$updated.CloseMainWindow() -or !$updated.WaitForExit(15000)) { throw 'Could not close the updated app' }
        "PASS: upgraded rc.22 to $version in the same wizard, preserved feedback and launched the updated app"
        Remove-Test $path
        $fresh = Join-Path $root 'Fresh NotThis'
        Install-Test $fresh 0
        Assert-Installed $fresh
        Remove-Test $fresh
        "PASS: clean install and uninstall, SHA256 $((Get-FileHash $candidate).Hash)"
    } finally {
        if ($setup -and !$setup.HasExited) { $setup.Kill(); $setup.WaitForExit() }
        Get-Process -Name NotThis -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $exe } | Stop-Process -Force
    }
}

try {
    $newPath = Join-Path $root 'Not yet created\MarkupNote'
    $other = Join-Path $root 'Different install'
    if (Test-Path -LiteralPath (Split-Path -Parent $newPath)) { throw 'Invalid fixture' }
    Install-Test $newPath 0
    Assert-Installed $newPath
    $existingSample = Join-Path $newPath 'samples\sample.md'
    $existingFeedback = Join-Path $newPath 'feedback\my-notes.md'
    Set-Content -LiteralPath $existingSample -Value 'edited sample'
    Set-Content -LiteralPath $existingFeedback -Value 'saved feedback'
    Test-RunningApp $newPath 'NotThis.exe'
    Install-Test $newPath 0
    if ((Get-Content -LiteralPath (Join-Path $newPath 'NotThis.exe')) -ne 'test fixture only') { throw 'Upgrade did not resume after closing the app' }
    if ((Get-Content -LiteralPath $existingSample) -ne 'edited sample' -or (Get-Content -LiteralPath $existingFeedback) -ne 'saved feedback') { throw 'Upgrade changed the workspace' }
    Install-Test $other 2
    Assert-Installed $newPath
    if (Test-Path -LiteralPath $other) { throw 'Replacement installation was created' }
    Remove-Test $newPath
    if ((Get-Content -LiteralPath $existingFeedback) -ne 'saved feedback') { throw 'Uninstall removed saved feedback' }
    # The uninstaller ran in place and cannot delete its own executable. Normal
    # interactive uninstall uses a temporary copy to remove it; mirror that here.
    Remove-Item -LiteralPath (Join-Path $newPath 'Uninstall.exe') -Force -ErrorAction SilentlyContinue
    Install-Test $newPath 0
    if ((Get-Content -LiteralPath $existingSample) -ne 'edited sample' -or (Get-Content -LiteralPath $existingFeedback) -ne 'saved feedback') { throw 'Reinstall changed the workspace' }
    Remove-Test $newPath

    $emptyPath = Join-Path $root 'Empty folder'
    $null = New-Item -ItemType Directory -Path $emptyPath
    Install-Test $emptyPath 0
    Assert-Installed $emptyPath
    $sentinel = Join-Path $emptyPath 'user-data.txt'
    Set-Content -LiteralPath $sentinel -Value 'untouched'
    Remove-Test $emptyPath
    if ((Get-Content -LiteralPath $sentinel) -ne 'untouched') { throw 'User output was removed' }

    $legacy = Join-Path $root 'Legacy MarkupNote folder'
    $null = New-Item -ItemType Directory -Path (Join-Path $legacy 'feedback') -Force
    $legacyMemo = Join-Path $legacy 'feedback\legacy-notes.md'
    Set-Content -LiteralPath $legacyMemo -Value 'legacy feedback'
    Set-Content -LiteralPath (Join-Path $legacy 'MarkupNote.exe') -Value 'legacy fixture'
    Set-Content -LiteralPath (Join-Path $legacy 'Uninstall.exe') -Value 'legacy fixture'
    $null = New-Item -Path $reg -Force
    Set-ItemProperty -LiteralPath $reg -Name InstallLocation -Value $legacy
    Test-RunningApp $legacy 'MarkupNote.exe'
    if (Test-Path -LiteralPath (Join-Path $legacy 'NotThis.exe')) { throw 'Upgrade wrote files while MarkupNote was running' }
    $result = Start-Process -FilePath $installer -ArgumentList '/S' -Wait -PassThru
    if ($result.ExitCode -ne 0) { throw 'Upgrade from the legacy executable failed' }
    Assert-Installed $legacy
    if ((Get-Content -LiteralPath $legacyMemo) -ne 'legacy feedback') { throw 'Brand upgrade moved or altered legacy feedback' }
    Remove-Test $legacy
    if (Test-Path -LiteralPath (Join-Path $legacy 'MarkupNote.exe')) { throw 'Legacy executable was left installed' }

    $occupiedPath = Join-Path $root 'Has a document'
    $null = New-Item -ItemType Directory -Path $occupiedPath
    $foreign = Join-Path $occupiedPath 'existing.txt'
    Set-Content -LiteralPath $foreign -Value 'untouched'
    Install-Test $occupiedPath 2
    if ((Get-Content -LiteralPath $foreign) -ne 'untouched' -or (Test-Path -LiteralPath $reg)) { throw 'Nonempty folder was modified' }
    'PASS: nested new and existing empty folders; same-path upgrade; relocation and occupied folder rejected; samples and saved feedback survive update, uninstall, and reinstall.'
    if ($FullPackage) { Test-FullPackage }
} finally {
    if (Test-Path -LiteralPath $reg) { Remove-Item -LiteralPath $reg -Force }
    Remove-Item -LiteralPath $root -Recurse -Force
}
