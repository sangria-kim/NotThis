$ErrorActionPreference = 'Stop'
function Fail([string]$code) { throw $code }

# Never update the original package. Opaque containers and legacy files are
# handled by Office in Protected View only, without enabling editing.
function Test-NeedsProtectedView([string]$source) {
  if ([IO.Path]::GetExtension($source) -eq '.ppt') { return $true }
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  try { $zip = [IO.Compression.ZipFile]::OpenRead($source) }
  catch [IO.InvalidDataException] { return $true }
  catch [UnauthorizedAccessException] { return $true }
  catch [IO.IOException] { return $true }
  $protected = $false
  try {
    if ($zip.Entries.Count -gt 15000) { Fail 'LIMIT' }
    [long]$total = 0
    foreach ($entry in $zip.Entries) {
      if ($entry.Name.Length -eq 0) { continue }
      $total += $entry.Length
      if ($total -gt 536870912) { Fail 'LIMIT' }
      if ($entry.FullName -match '(?i)(^|/)(embeddings|activeX|externalLinks|macrosheets)/|vbaProject|(^|/)webextensions/') { Fail 'EXTERNAL' }
      if ($entry.FullName.EndsWith('.rels',[StringComparison]::OrdinalIgnoreCase) -or $entry.FullName -eq '[Content_Types].xml') {
        $settings = New-Object Xml.XmlReaderSettings
        $settings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
        $settings.XmlResolver = $null
        $settings.MaxCharactersInDocument = 8388608
        $stream = $entry.Open()
        try {
          $reader = [Xml.XmlReader]::Create($stream,$settings)
          try {
            while ($reader.Read()) {
              if ($reader.NodeType -ne [Xml.XmlNodeType]::Element) { continue }
              if ($reader.GetAttribute('ContentType') -match 'macroEnabled|vbaProject|activeX|oleObject') { Fail 'EXTERNAL' }
              if ($reader.LocalName -eq 'Relationship') {
                if ($reader.GetAttribute('TargetMode') -eq 'External' -and $reader.GetAttribute('Type') -match '/hyperlink$') {
                  $protected = $true
                  continue
                }
                $target = [Uri]::UnescapeDataString([string]$reader.GetAttribute('Target'))
                if ($reader.GetAttribute('TargetMode') -eq 'External' -or $target -match '^\s*(?:[a-z][a-z0-9+.-]*:|[/\\]{2})|\\' -or $reader.GetAttribute('Type') -match '/(oleObject|externalLink|attachedTemplate|control)$') { Fail 'EXTERNAL' }
              }
            }
          } finally { $reader.Dispose() }
        } finally { $stream.Dispose() }
      }
    }
    return $protected
  } finally { $zip.Dispose() }
}

function Release-OfficeObject($value) {
  if ($null -ne $value -and [Runtime.InteropServices.Marshal]::IsComObject($value)) {
    [void][Runtime.InteropServices.Marshal]::ReleaseComObject($value)
  }
}

function Export-SlideImages($ppt, [string]$source, [string]$folder, [bool]$protected) {
  $deck = $null
  $ownedDeck = $false
  $ownedView = $null
  try {
    # PowerPoint can reuse an existing instance. Match the full path, never
    # ActivePresentation or a basename. Do not close or save a borrowed deck.
    foreach ($open in $ppt.Presentations) {
      if ([string]::Equals($open.FullName, $source, [StringComparison]::OrdinalIgnoreCase)) {
        if (-not $open.Saved) { Fail 'UNSAVED' }
        $deck = $open
        break
      }
    }
    if ($null -eq $deck) {
      foreach ($view in $ppt.ProtectedViewWindows) {
        if ([string]::Equals($view.Presentation.FullName, $source, [StringComparison]::OrdinalIgnoreCase)) {
          $deck = $view.Presentation
          break
        }
      }
    }
    if ($null -eq $deck) {
      $oldSecurity = $ppt.AutomationSecurity
      try {
        $ppt.AutomationSecurity = 3 # msoAutomationSecurityForceDisable
        if ($protected) {
          try {
            $ownedView = $ppt.ProtectedViewWindows.Open($source)
            $deck = $ownedView.Presentation
          } catch { Fail 'VIEW_FAILED' }
        } else {
          $deck = $ppt.Presentations.Open($source,-1,0,0)
          $ownedDeck = ($deck.Windows.Count -eq 0 -and $deck.ReadOnly)
          if (-not $deck.ReadOnly) { Fail 'OPEN_FAILED' }
        }
      } finally { $ppt.AutomationSecurity = $oldSecurity }
    }
    if ($null -eq $deck) { Fail 'OPEN_FAILED' }
    $count = $deck.Slides.Count
    if ($count -lt 1 -or $count -gt 500) { Fail 'LIMIT' }
    $ratio = $deck.PageSetup.SlideWidth / $deck.PageSetup.SlideHeight
    $width = [int][Math]::Min(1600,1600*$ratio)
    $height = [int][Math]::Max(1,[Math]::Round($width/$ratio))
    [long]$bytes = 0
    for ($i=1; $i -le $count; $i++) {
      $out = [IO.Path]::Combine($folder, ('slide-{0:d4}.png' -f $i))
      $slide = $deck.Slides.Item($i)
      try {
        $slide.Export($out,'PNG',$width,$height)
        $size = ([IO.FileInfo]$out).Length
        if ($size -le 0) { Fail 'EXPORT_FAILED' }
        $bytes += $size
      } catch { Fail 'EXPORT_FAILED' }
      finally { Release-OfficeObject $slide }
      if ($bytes -gt 145MB) { Fail 'LIMIT' }
    }
    return $count
  } finally {
    try {
      if ($null -ne $ownedView) { $ownedView.Close() }
      if ($ownedDeck -and $deck.Windows.Count -eq 0) { $deck.Close() }
    } finally {
      Release-OfficeObject $deck
      Release-OfficeObject $ownedView
    }
  }
}

if ($MyInvocation.InvocationName -eq '.') { return }
$source = $env:AF_SLIDE_SOURCE
$folder = $env:AF_SLIDE_FOLDER
$env:AF_SLIDE_SOURCE = $null
$env:AF_SLIDE_FOLDER = $null
$ppt = $null
try {
  $protected = Test-NeedsProtectedView $source
  try { $ppt = New-Object -ComObject PowerPoint.Application } catch { Fail 'NO_POWERPOINT' }
  $count = Export-SlideImages $ppt $source $folder $protected
  [Console]::WriteLine(('OK {0}' -f $count))
} catch {
  $code = $_.Exception.Message
  if ($code -notin @('EXTERNAL','NO_POWERPOINT','LIMIT','UNSAVED','VIEW_FAILED','EXPORT_FAILED')) { $code = 'OPEN_FAILED' }
  [Console]::WriteLine($code)
  exit 1
} finally { Release-OfficeObject $ppt }
