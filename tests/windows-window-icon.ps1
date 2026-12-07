param([Parameter(Mandatory=$true)][Int64]$Handle)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class NotThisWindowIcon {
  [DllImport("user32.dll", CharSet=CharSet.Unicode, SetLastError=true)]
  public static extern IntPtr SendMessageTimeout(IntPtr window, uint message, IntPtr kind,
    IntPtr parameter, uint flags, uint timeout, out UIntPtr result);
}
'@
foreach ($kind in @(0, 1)) {
    $value = [UIntPtr]::Zero
    $sent = [NotThisWindowIcon]::SendMessageTimeout([IntPtr]$Handle, 0x7F, [IntPtr]$kind,
        [IntPtr]::Zero, 2, 3000, [ref]$value)
    if ($sent -eq [IntPtr]::Zero -or $value -eq [UIntPtr]::Zero) {
        throw "No explicit window icon for size $kind"
    }
    $icon = [System.Drawing.Icon]::FromHandle([IntPtr]([Int64]$value.ToUInt64()))
    $bitmap = $icon.ToBitmap()
    try {
        $badge = 0
        $tile = 0
        for ($y = 0; $y -lt $bitmap.Height; $y++) {
            for ($x = 0; $x -lt $bitmap.Width; $x++) {
                $c = $bitmap.GetPixel($x,$y)
                if ($c.A -gt 128 -and $c.R -gt 160 -and $c.R -gt ($c.G + 40) -and $c.R -gt ($c.B + 40) -and
                     $x -lt ($bitmap.Width / 2) -and $y -lt ($bitmap.Height / 2)) { $badge++ }
                if ($c.A -gt 128 -and $c.B -gt 140 -and $c.B -gt ($c.R + 40) -and $c.B -gt ($c.G + 40)) { $tile++ }
            }
        }
        if ($badge -lt 1 -or $tile -lt 4) { throw "Wrong explicit icon for size ${kind}: badge=$badge tile=$tile" }
    } finally { $bitmap.Dispose() }
}
