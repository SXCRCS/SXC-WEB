$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$localSculta = "D:\工具\sculta-bin\sculta.exe"
$useLocal = Test-Path $localSculta

function Invoke-Sculta([string[]]$ArgsList) {
  if ($useLocal) {
    & $localSculta @ArgsList
  } else {
    npx -y sculta-3d @ArgsList
  }
  if ($LASTEXITCODE -ne 0) { throw "Sculta failed: $($ArgsList -join ' ')" }
}

$models = @(
  @{ Name = "four-way-shuttle";     Size = 1024; Render = $true },
  @{ Name = "conveyor-line";        Size = 1024; Render = $true },
  @{ Name = "vertical-lifter";      Size = 1024; Render = $true },
  @{ Name = "vertical-lifter-kit";  Size = 1024; Render = $false },
  @{ Name = "pop-up-transfer";      Size = 1024; Render = $true },
  @{ Name = "rgv-single-fork";      Size = 1024; Render = $true },
  @{ Name = "rgv-single-fork-kit";  Size = 1024; Render = $false },
  @{ Name = "asrs-system-showcase"; Size = 1280; Render = $true }
)

Write-Host (">>> Using Sculta: " + ($(if ($useLocal) { $localSculta } else { "npx sculta-3d" }))) -ForegroundColor Yellow

foreach ($m in $models) {
  $n = $m.Name
  $sz = $m.Size
  Write-Host ">>> Building $n ..." -ForegroundColor Cyan
  if ($m.Render) {
    Invoke-Sculta @("eval", "--scene", "--strict",
      "--out", "$dir\$n.glb",
      "--render", "$dir\$n-quad.png", "--view", "quad", "--size", "$sz",
      "--draw", "$dir\$n.svg",
      "$dir\$n.sculta")
    Invoke-Sculta @("render", "--scene", "--view", "iso", "--size", "$sz",
      "--out", "$dir\$n-iso.png",
      "$dir\$n.sculta")
  } else {
    Invoke-Sculta @("eval", "--scene", "--strict",
      "--out", "$dir\$n.glb",
      "$dir\$n.sculta")
  }
}

Write-Host ">>> All Sculta 3D models built successfully!" -ForegroundColor Green
Get-ChildItem "$dir\*.glb" | Select-Object Name, @{N='SizeKB';E={[math]::Round($_.Length/1KB,1)}}
