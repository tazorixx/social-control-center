$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host "`n=== Hermes Social Control Center setup ===" -ForegroundColor Cyan

try {
    $nodeVersionText = (node -p "process.versions.node").Trim()
    $nodeVersion = [version]$nodeVersionText
} catch {
    throw "Node.js was not found. Install Node.js 20.9 or newer, then rerun setup.ps1."
}
if ($nodeVersion -lt [version]'20.9') {
    throw "Node.js $nodeVersionText detected. Next.js requires Node.js 20.9 or newer."
}
Write-Host "Node.js: $nodeVersionText ✓" -ForegroundColor Green

$hermesEnv = Join-Path $env:LOCALAPPDATA 'hermes\.env'
if (-not (Test-Path $hermesEnv)) {
    throw "Hermes environment file not found: $hermesEnv"
}

$keyLine = Get-Content $hermesEnv | Where-Object { $_ -match '^API_SERVER_KEY=' } | Select-Object -Last 1
if (-not $keyLine) {
    throw "API_SERVER_KEY was not found in $hermesEnv. Do not paste the key into chat."
}
$key = $keyLine.Substring('API_SERVER_KEY='.Length).Trim().Trim('"')
if ([string]::IsNullOrWhiteSpace($key)) { throw 'API_SERVER_KEY is empty.' }

$model = (hermes config get model.default | Out-String).Trim()
if ([string]::IsNullOrWhiteSpace($model)) { $model = 'Hermes default (not reported)' }

$envContent = @"
HERMES_API_BASE_URL=http://127.0.0.1:8642
HERMES_API_KEY=$key
HERMES_DEFAULT_MODEL=$model
"@
Set-Content -Path '.env.local' -Value $envContent -Encoding ascii
Write-Host "Local environment file created. API key was not displayed. ✓" -ForegroundColor Green
Write-Host "Configured Hermes model: $model"

try {
    $health = Invoke-RestMethod 'http://127.0.0.1:8642/health' -TimeoutSec 5
    if ($health.status -eq 'ok') {
        Write-Host 'Hermes health endpoint: online ✓' -ForegroundColor Green
    } else {
        Write-Warning 'Hermes health endpoint responded, but status was not ok.'
    }
} catch {
    Write-Warning 'Hermes Gateway is not reachable at 127.0.0.1:8642. Start it with: hermes gateway ensure'
}

Write-Host "`nSetup complete. Next run: npm install; npm run dev" -ForegroundColor Cyan
