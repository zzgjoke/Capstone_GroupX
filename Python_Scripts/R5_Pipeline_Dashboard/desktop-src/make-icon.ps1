Add-Type -AssemblyName System.Drawing

function New-RoundedRectPath([single]$x, [single]$y, [single]$w, [single]$h, [single]$r) {
  $path = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $path.AddArc($x, $y, $d, $d, 180, 90)
  $path.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $path.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $path.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $path.CloseFigure()
  return $path
}

function New-GearPng([int]$size) {
  $bmp = New-Object System.Drawing.Bitmap($size, $size, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
  $g.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)

  $pad = [single]($size * 0.03)
  $bgPath = New-RoundedRectPath $pad $pad ([single]($size - 2 * $pad)) ([single]($size - 2 * $pad)) ([single]($size * 0.21))
  $bgRect = New-Object System.Drawing.RectangleF(0, 0, [single]$size, [single]$size)
  $bgBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($bgRect, [System.Drawing.Color]::FromArgb(255, 12, 38, 50), [System.Drawing.Color]::FromArgb(255, 3, 10, 15), 55)
  $g.FillPath($bgBrush, $bgPath)

  $borderPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(150, 69, 240, 255), [single][Math]::Max(1, $size * 0.014))
  $g.DrawPath($borderPen, $bgPath)

  $cx = [single]($size / 2.0)
  $cy = [single]($size / 2.0)
  $rTip = [single]($size * 0.325)
  $rRoot = [single]($size * 0.245)
  $teeth = 10
  $pts = New-Object 'System.Collections.Generic.List[System.Drawing.PointF]'
  $pitch = 2 * [Math]::PI / $teeth
  for ($i = 0; $i -lt $teeth; $i++) {
    $base = $i * $pitch - [Math]::PI / 2
    foreach ($spec in @(@(-0.28, $rRoot), @(-0.17, $rTip), @(0.17, $rTip), @(0.28, $rRoot), @(0.5, $rRoot))) {
      $ang = $base + $pitch * $spec[0]
      $rad = $spec[1]
      $pts.Add((New-Object System.Drawing.PointF([single]($cx + [Math]::Cos($ang) * $rad), [single]($cy + [Math]::Sin($ang) * $rad))))
    }
  }
  $gearPath = New-Object System.Drawing.Drawing2D.GraphicsPath
  $gearPath.AddPolygon($pts.ToArray())
  $gearBrush = New-Object System.Drawing.Drawing2D.LinearGradientBrush($bgRect, [System.Drawing.Color]::FromArgb(255, 150, 251, 255), [System.Drawing.Color]::FromArgb(255, 42, 198, 223), 90)
  $g.FillPath($gearBrush, $gearPath)

  $holeR = [single]($size * 0.098)
  $holeBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(255, 6, 19, 26))
  $g.FillEllipse($holeBrush, [single]($cx - $holeR), [single]($cy - $holeR), [single]($holeR * 2), [single]($holeR * 2))
  $ringPen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(225, 7, 24, 32), [single][Math]::Max(1, $size * 0.028))
  $g.DrawEllipse($ringPen, [single]($cx - $holeR * 1.7), [single]($cy - $holeR * 1.7), [single]($holeR * 3.4), [single]($holeR * 3.4))

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bytes = $ms.ToArray()
  $ms.Dispose()
  $bmp.Dispose()
  $g.Dispose()
  return ,$bytes
}

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$pngs = New-Object 'System.Collections.Generic.List[byte[]]'
foreach ($s in $sizes) { $pngs.Add((New-GearPng $s)) }

$out = Join-Path $PSScriptRoot 'app.ico'
$fs = [System.IO.File]::Create($out)
$bw = New-Object System.IO.BinaryWriter($fs)
$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$sizes.Count)
$offset = 6 + 16 * $sizes.Count
for ($i = 0; $i -lt $sizes.Count; $i++) {
  $s = $sizes[$i]
  $data = $pngs[$i]
  $b = if ($s -ge 256) { [byte]0 } else { [byte]$s }
  $bw.Write($b)
  $bw.Write($b)
  $bw.Write([byte]0)
  $bw.Write([byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$data.Length)
  $bw.Write([UInt32]$offset)
  $offset += $data.Length
}
foreach ($data in $pngs) { $bw.Write($data) }
$bw.Flush()
$bw.Dispose()
$fs.Dispose()

# 256px preview
$preview = [System.Drawing.Bitmap]::FromStream((New-Object System.IO.MemoryStream(,$pngs[$pngs.Count - 1])))
$preview.Save((Join-Path $PSScriptRoot 'app-icon.png'), [System.Drawing.Imaging.ImageFormat]::Png)
$preview.Dispose()
Write-Output ("ICO written: " + (Get-Item $out).Length + " bytes")
