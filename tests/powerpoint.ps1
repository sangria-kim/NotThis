$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '../native/render-slides.ps1')
function Assert-True($value, $message) { if (-not $value) { throw $message } }
function Assert-Fails($action, $expected) {
  try { & $action } catch {
    if ($_.Exception.Message -eq $expected) { return }
    throw
  }
  throw "Expected $expected"
}

# Exercise the actual PowerShell code without installing Office or opening a user file.
$dir = Join-Path ([IO.Path]::GetTempPath()) ('notthis-' + [guid]::NewGuid())
[void][IO.Directory]::CreateDirectory($dir)
try {
  $file = Join-Path $dir 'test [1] & 100%.pptx'
  Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'fixtures/sample.pptx') -Destination $file
  $hash = (Get-FileHash -LiteralPath $file).Hash
  Assert-True (!(Test-NeedsProtectedView $file)) 'standard PPTX should open read-only'
  Assert-True (Test-NeedsProtectedView (Join-Path $dir 'legacy.ppt')) 'legacy presentation'
  $opaque = Join-Path $dir 'opaque.pptx'
  [IO.File]::WriteAllText($opaque, 'not a ZIP package')
  Assert-True (Test-NeedsProtectedView $opaque) 'opaque presentation'
  $active = Join-Path $dir 'active.pptx'
  $zip = [IO.Compression.ZipFile]::Open($active, [IO.Compression.ZipArchiveMode]::Create)
  try { [void]$zip.CreateEntry('ppt/vbaProject.bin') } finally { $zip.Dispose() }
  Assert-Fails { Test-NeedsProtectedView $active } 'EXTERNAL'

  $page = [pscustomobject]@{ Deny=$false }
  $page | Add-Member ScriptMethod Export {
    param($out,$format,$width,$height)
    if ($this.Deny) { throw 'denied' }
    [IO.File]::WriteAllText($out, "$format $width $height")
  }
  $pages = [pscustomobject]@{ Count=2; Page=$page }
  $pages | Add-Member ScriptMethod Item { param($i) return $this.Page }
  $document = [pscustomobject]@{
    FullName=$file; Saved=-1; ReadOnly=-1; Windows=@(); Closed=$false
    Slides=$pages; PageSetup=[pscustomobject]@{SlideWidth=16; SlideHeight=9}
  }
  $document | Add-Member ScriptMethod Close { $this.Closed=$true }
  $pv = [pscustomobject]@{ Presentation=$document; Closed=$false }
  $pv | Add-Member ScriptMethod Close { $this.Closed=$true }
  $office = [pscustomobject]@{
    Presentations=[Collections.ArrayList]::new()
    ProtectedViewWindows=[Collections.ArrayList]::new()
    AutomationSecurity=2
  }
  $calls = [Collections.ArrayList]::new()
  Add-Member -InputObject $office.Presentations -MemberType ScriptMethod -Name Open -Value {
    param($name,$ro,$untitled,$visible)
    [void]$calls.Add("normal $name $ro $untitled $visible $($office.AutomationSecurity)")
    return $document
  }
  Add-Member -InputObject $office.ProtectedViewWindows -MemberType ScriptMethod -Name Open -Value {
    param($name)
    [void]$calls.Add("protected $name $($office.AutomationSecurity)")
    if ($name -eq $opaque) { throw 'restricted' }
    return $pv
  }
  [void]$office.Presentations.Add([pscustomobject]@{FullName=(Join-Path $dir 'other/test [1] & 100%.pptx')})
  $n = Export-SlideImages $office $file $dir $false
  Assert-True ($n -eq 2 -and $calls[0] -eq "normal $file -1 0 0 3") 'wrong source, mode or macro security'
  Assert-True ($document.Closed -and $office.AutomationSecurity -eq 2) 'cleanup of new presentation'
  Assert-True ([IO.File]::ReadAllText((Join-Path $dir 'slide-0002.png')) -eq 'PNG 1600 900') 'export'
  $document.Closed=$false
  $page.Deny=$true
  Assert-Fails { Export-SlideImages $office $file $dir $true } 'EXPORT_FAILED'
  Assert-True ($calls[1] -eq "protected $file 3" -and $pv.Closed -and !$document.Closed) 'protected window cleanup'
  Assert-True ($office.AutomationSecurity -eq 2) 'restore macro security'
  $page.Deny=$false
  $pv.Closed=$false
  [void]$office.ProtectedViewWindows.Add($pv)
  [void](Export-SlideImages $office $file $dir $true)
  Assert-True (!$pv.Closed -and $calls.Count -eq 2) 'closed an existing protected window'
  $office.ProtectedViewWindows.Clear()
  [void]$office.Presentations.Add($document)
  [void](Export-SlideImages $office $file $dir $true)
  $document.Saved=0
  Assert-Fails { Export-SlideImages $office $file $dir $true } 'UNSAVED'
  Assert-True (!$document.Closed -and $calls.Count -eq 2) 'closed or reopened an existing presentation'
  Assert-Fails { Export-SlideImages $office $opaque $dir $true } 'VIEW_FAILED'
  Assert-True ($office.AutomationSecurity -eq 2 -and $calls.Count -eq 3) 'retry or macro change after denial'
  Assert-True ((Get-FileHash -LiteralPath $file).Hash -eq $hash) 'source changed'
  Write-Output 'PASS PowerPoint original path, read-only and protected view, no change to open decks, export refusal'
} finally {
  [IO.Directory]::Delete($dir, $true)
}
