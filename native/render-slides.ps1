$ErrorActionPreference = 'Stop'
$folder = $env:AF_SLIDE_FOLDER
$source = [IO.Path]::Combine($folder,'source.pptx')
function Fail([string]$code) { throw $code }
function Read-XmlEntry($entry) {
  $stream = $entry.Open()
  try {
    $settings = New-Object Xml.XmlReaderSettings
    $settings.DtdProcessing = [Xml.DtdProcessing]::Prohibit
    $settings.XmlResolver = $null
    $settings.MaxCharactersInDocument = 16777216
    $reader = [Xml.XmlReader]::Create($stream,$settings)
    try {
      $doc = New-Object Xml.XmlDocument
      $doc.PreserveWhitespace = $true
      $doc.XmlResolver = $null
      $doc.Load($reader)
      return ,$doc
    } finally { $reader.Dispose() }
  } finally { $stream.Dispose() }
}
function Save-XmlEntry($entry,$doc) {
  $stream = $entry.Open()
  try { $stream.SetLength(0); $doc.Save($stream) } finally { $stream.Dispose() }
}
function Remove-Links($zip,$entry,$ids) {
  if ($entry.FullName -notmatch '^(.*?/)?_rels/([^/]+)\.rels$') { Fail 'EXTERNAL' }
  $owner = $zip.GetEntry(($Matches[1] + $Matches[2]))
  if ($null -eq $owner) { Fail 'OPEN_FAILED' }
  $doc = Read-XmlEntry $owner
  foreach ($node in @($doc.SelectNodes("//*[local-name()='hlinkClick' or local-name()='hlinkHover' or local-name()='hlinkMouseOver']"))) {
    foreach ($attr in $node.Attributes) {
      if ($attr.LocalName -eq 'id' -and $ids.Contains($attr.Value)) { [void]$node.ParentNode.RemoveChild($node); break }
    }
  }
  Save-XmlEntry $owner $doc
  $rels = Read-XmlEntry $entry
  foreach ($node in @($rels.DocumentElement.ChildNodes)) {
    if ($node -is [Xml.XmlElement] -and $ids.Contains($node.GetAttribute('Id'))) { [void]$rels.DocumentElement.RemoveChild($node) }
  }
  Save-XmlEntry $entry $rels
}
function Check-Package {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [IO.Compression.ZipFile]::Open($source,[IO.Compression.ZipArchiveMode]::Update)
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
        $linkIds = New-Object 'System.Collections.Generic.HashSet[string]'
        $stream = $entry.Open()
        try {
          $reader = [Xml.XmlReader]::Create($stream,$settings)
          try {
            while ($reader.Read()) {
              if ($reader.NodeType -ne [Xml.XmlNodeType]::Element) { continue }
              if ($reader.GetAttribute('ContentType') -match 'macroEnabled|vbaProject|activeX|oleObject') { Fail 'EXTERNAL' }
              if ($reader.LocalName -eq 'Relationship') {
                if ($reader.GetAttribute('TargetMode') -eq 'External' -and $reader.GetAttribute('Type') -match '/hyperlink$') {
                  [void]$linkIds.Add($reader.GetAttribute('Id'))
                  continue
                }
                $target = [Uri]::UnescapeDataString([string]$reader.GetAttribute('Target'))
                if ($reader.GetAttribute('TargetMode') -eq 'External' -or $target -match '^\s*(?:[a-z][a-z0-9+.-]*:|[/\\]{2})|\\' -or $reader.GetAttribute('Type') -match '/(oleObject|externalLink|attachedTemplate|control)$') { Fail 'EXTERNAL' }
              }
            }
          } finally { $reader.Dispose() }
        } finally { $stream.Dispose() }
        if ($linkIds.Count -gt 0) { Remove-Links $zip $entry $linkIds }
      }
    }
  } finally { $zip.Dispose() }
}
$ppt = $null
$deck = $null
$oldSecurity = $null
try {
  Check-Package
  try { $ppt = New-Object -ComObject PowerPoint.Application } catch { Fail 'NO_POWERPOINT' }
  # The input is our private copy. Never close a user's presentation or quit a shared application.
  $oldSecurity = $ppt.AutomationSecurity
  try {
    $ppt.AutomationSecurity = 3
    $deck = $ppt.Presentations.Open($source,-1,0,0)
  } finally { if ($null -ne $oldSecurity) { $ppt.AutomationSecurity = $oldSecurity } }
  $count = $deck.Slides.Count
  if ($count -lt 1 -or $count -gt 500) { Fail 'LIMIT' }
  $ratio = $deck.PageSetup.SlideWidth / $deck.PageSetup.SlideHeight
  $width = [int][Math]::Min(1600,1600*$ratio)
  $height = [int][Math]::Max(1,[Math]::Round($width/$ratio))
  [long]$bytes = 0
  for ($i=1; $i -le $count; $i++) {
    $out = [IO.Path]::Combine($folder, ('slide-{0:d4}.png' -f $i))
    $slide = $deck.Slides.Item($i)
    try { $slide.Export($out,'PNG',$width,$height) } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($slide) }
    $bytes += ([IO.FileInfo]$out).Length
    if ($bytes -gt 145MB) { Fail 'LIMIT' }
  }
  [Console]::WriteLine(('OK {0}' -f $count))
} catch {
  $code = $_.Exception.Message
  if ($code -notin @('EXTERNAL','NO_POWERPOINT','LIMIT')) { $code = 'OPEN_FAILED' }
  [Console]::WriteLine($code)
  exit 1
} finally {
  if ($null -ne $deck) { try { $deck.Close() } finally { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($deck) } }
  if ($null -ne $ppt) { [void][Runtime.InteropServices.Marshal]::ReleaseComObject($ppt) }
}
