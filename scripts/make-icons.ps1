# Original leaf-and-page artwork. Uses Windows drawing APIs; no image dependency.
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$root=Split-Path $PSScriptRoot
function New-IconBitmap([bool]$Installer) {
    $bitmap=[Drawing.Bitmap]::new(256,256)
    $g=[Drawing.Graphics]::FromImage($bitmap)
    $g.SmoothingMode='AntiAlias'
    $green=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#24784A'))
    $p=[Drawing.Drawing2D.GraphicsPath]::new()
    foreach($arc in @(@(8,8,180),@(164,8,270),@(164,164,0),@(8,164,90))){$p.AddArc($arc[0],$arc[1],84,84,$arc[2],90)}
    $p.CloseFigure(); $g.FillPath($green,$p); $p.Reset()
    $p.AddLines([Drawing.Point[]]@([Drawing.Point]::new(62,55),[Drawing.Point]::new(132,55),[Drawing.Point]::new(176,99),[Drawing.Point]::new(176,204),[Drawing.Point]::new(62,204)))
    $p.CloseFigure(); $g.FillPath([Drawing.Brushes]::White,$p); $p.Reset()
    $mint=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#A9E2BC'))
    $p.AddBezier(130,98,119,59,155,30,207,36)
    $p.AddBezier(207,36,201,82,175,108,130,98)
    $p.CloseFigure(); $g.FillPath($mint,$p)
    $pen=[Drawing.Pen]::new($green,7); $pen.StartCap='Round'; $pen.EndCap='Round'
    $g.DrawLine($pen,127,110,183,57)
    foreach($y in @(139,161,183)){$g.DrawLine($pen,83,$y,150,$y)}
    if($Installer){
        $blue=[Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml('#176CB1'))
        $g.FillEllipse([Drawing.Brushes]::White,149,149,106,106)
        $g.FillEllipse($blue,156,156,92,92)
        $p.Reset()
        $p.AddLines([Drawing.Point[]]@([Drawing.Point]::new(195,171),[Drawing.Point]::new(209,171),[Drawing.Point]::new(209,197),[Drawing.Point]::new(222,197),[Drawing.Point]::new(202,217),[Drawing.Point]::new(182,197),[Drawing.Point]::new(195,197)))
        $p.CloseFigure(); $g.FillPath([Drawing.Brushes]::White,$p)
        $g.FillRectangle([Drawing.Brushes]::White,181,224,42,6)
        $blue.Dispose()
    }
    $pen.Dispose(); $mint.Dispose(); $green.Dispose(); $p.Dispose(); $g.Dispose()
    return $bitmap
}
function Write-Icon($bitmap,[string]$file) {
    $sizes=@(16,24,32,48,64,128,256)
    $images=@(foreach($size in $sizes){
        $small=[Drawing.Bitmap]::new($size,$size)
        $g=[Drawing.Graphics]::FromImage($small); $g.InterpolationMode='HighQualityBicubic'
        $g.DrawImage($bitmap,0,0,$size,$size); $g.Dispose()
        $stream=[IO.MemoryStream]::new(); $small.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
        ,$stream.ToArray(); $stream.Dispose(); $small.Dispose()
    })
    $writer=[IO.BinaryWriter]::new([IO.File]::Create($file))
    try {
        $writer.Write([uint16]0); $writer.Write([uint16]1); $writer.Write([uint16]$sizes.Count)
        $offset=6+16*$sizes.Count
        for($i=0;$i -lt $sizes.Count;$i++){
            $dimension=[byte]($sizes[$i] % 256)
            $writer.Write($dimension); $writer.Write($dimension); $writer.Write([uint16]0)
            $writer.Write([uint16]1); $writer.Write([uint16]32)
            $writer.Write([uint32]$images[$i].Length); $writer.Write([uint32]$offset)
            $offset+=$images[$i].Length
        }
        foreach($image in $images){$writer.Write([byte[]]$image)}
    } finally {$writer.Dispose()}
}
$appIcon=New-IconBitmap $false; $installerIcon=New-IconBitmap $true
try {
    Write-Icon $appIcon (Join-Path $root 'config/app.ico')
    Write-Icon $installerIcon (Join-Path $root 'config/installer.ico')
} finally {$appIcon.Dispose();$installerIcon.Dispose()}
