$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path

$models = @(
  @{ Name = "four-way-shuttle";     Size = 1024 },
  @{ Name = "conveyor-line";        Size = 1024 },
  @{ Name = "vertical-lifter";      Size = 1024 },
  @{ Name = "asrs-system-showcase"; Size = 1280 }
)

foreach ($m in $models) {
  $n = $m.Name
  $sz = $m.Size
  Write-Host ">>> Building $n ..." -ForegroundColor Cyan
  npx -y sculta-3d eval --scene --strict `
    --out "$dir\$n.glb" `
    --render "$dir\$n-quad.png" --view quad --size $sz `
    --draw "$dir\$n.svg" `
    "$dir\$n.sculta"
  if ($LASTEXITCODE -ne 0) { throw "Eval failed for $n" }

  npx -y sculta-3d render --scene --view iso --size $sz `
    --out "$dir\$n-iso.png" `
    "$dir\$n.sculta"
  if ($LASTEXITCODE -ne 0) { throw "ISO render failed for $n" }
}

Write-Host ">>> All Sculta 3D models built successfully!" -ForegroundColor Green
Get-ChildItem "$dir\*.glb" | Select-Object Name, @{N='SizeKB';E={[math]::Round($_.Length/1KB,1)}}
