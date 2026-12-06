$ErrorActionPreference = 'Stop'
$expectedHash = '536e266fcf72358a0fd1638f0f0f324f5bb237902a3411c242e5a3500ddc2905'
$expectedLength = 157773532
$names = @('setup.part01', 'setup.part02', 'setup.part03')
$lengths = @(67108864, 67108864, 23555804)
$build = Join-Path $PSScriptRoot 'build'
$installer = Join-Path $build 'MarkupNote-1.0.1-rc.1-win-x64-setup.exe'
$partial = $null
if (Test-Path -LiteralPath $installer -PathType Leaf) {
    if ((Get-Item -LiteralPath $installer).Length -eq $expectedLength -and
        (Get-FileHash -LiteralPath $installer -Algorithm SHA256).Hash -eq $expectedHash) {
        Write-Output "Verified installer: $installer"
        return
    }
    throw 'Existing installer differs. Keep it separate or use a clean checkout.'
}
$null = New-Item -ItemType Directory -Path $build -Force
$partial = Join-Path $build ([Guid]::NewGuid().ToString('N') + '.partial')
try {
    $output = [System.IO.File]::Open($partial, [System.IO.FileMode]::CreateNew, [System.IO.FileAccess]::Write)
    try {
        for ($i = 0; $i -lt $names.Length; $i++) {
            $part = Join-Path (Join-Path $PSScriptRoot 'parts') $names[$i]
            $info = Get-Item -LiteralPath $part
            if ($info.PSIsContainer -or $info.Length -ne $lengths[$i]) {
                throw "Missing or invalid installer part: $($names[$i])"
            }
            $inputStream = [System.IO.File]::OpenRead($part)
            try { $inputStream.CopyTo($output) } finally { $inputStream.Dispose() }
        }
    } finally { $output.Dispose() }
    if ((Get-Item -LiteralPath $partial).Length -ne $expectedLength -or
        (Get-FileHash -LiteralPath $partial -Algorithm SHA256).Hash -ne $expectedHash) {
        throw 'Installer verification failed (SHA-256 or length).'
    }
    Move-Item -LiteralPath $partial -Destination $installer
    Write-Output "Verified installer: $installer"
} finally {
    if ($partial -and (Test-Path -LiteralPath $partial)) {
        Remove-Item -LiteralPath $partial -Force
    }
}
