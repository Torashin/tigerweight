$ErrorActionPreference = 'Stop'
$file = if ($env:ROUTER_SETTINGS) { $env:ROUTER_SETTINGS } else { Join-Path $PSScriptRoot 'settings.json' }
$settings = Get-Content -LiteralPath $file -Raw -Encoding UTF8 | ConvertFrom-Json
$models = @($settings.models.PSObject.Properties.Name)
if (!$settings.basalt -or $models.Count -ne 1) { throw 'Expected settings for one Basalt model.' }
$port = if ($settings.port) { $settings.port } else { 8094 }
$base = "http://127.0.0.1:$port"
if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) {
    $model = (Invoke-RestMethod "$base/v1/models" -TimeoutSec 3).data
    if ($model.Count -eq 1 -and $model[0].owned_by -eq 'basalt' -and $model[0].id -ceq $models[0]) { return }
    throw "Another service is listening on $base"
}
node (Join-Path $PSScriptRoot 'router.mjs')
