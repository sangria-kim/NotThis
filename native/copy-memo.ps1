$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Windows.Forms
  [Console]::InputEncoding = New-Object Text.UTF8Encoding($false)
  $text = [Console]::In.ReadToEnd()
  $data = New-Object Windows.Forms.DataObject
  $data.SetData([Windows.Forms.DataFormats]::UnicodeText,$text)
  $marker = New-Object IO.MemoryStream(,[BitConverter]::GetBytes([uint32]1))
  $data.SetData('ExcludeClipboardContentFromMonitorProcessing',$false,$marker)
  [Windows.Forms.Clipboard]::SetDataObject($data,$true,5,80)
} catch { exit 1 }
