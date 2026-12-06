$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

Write-Host "`n=== Tazorixx Social Control Center setup ===" -ForegroundColor Cyan

# --- Node.js version (node:sqlite needs 22.5+) -------------------------------
try {
    $nodeVersionText = (node -p "process.versions.node").Trim()
    $nodeVersion = [version]$nodeVersionText
} catch {
    throw "Node.js was not found. Install Node.js 22.5 or newer, then rerun setup.ps1."
}
if ($nodeVersion -lt [version]'22.5') {
    throw "Node.js $nodeVersionText detected. This app requires Node.js 22.5 or newer."
}
Write-Host "Node.js: $nodeVersionText OK" -ForegroundColor Green

# --- .env.local: create from template once, never overwrite existing values ---
$envFile = '.env.local'
if (-not (Test-Path $envFile)) {
    Copy-Item '.env.example' $envFile
    Write-Host "Created $envFile from .env.example." -ForegroundColor Green
} else {
    Write-Host "$envFile already exists. Only the Hermes lines will be updated." -ForegroundColor Green
}

# Replace NAME=... if present, otherwise append it. Other lines are kept as they are.
function Set-EnvLine([string]$Path, [string]$Name, [string]$Value) {
    $result = New-Object System.Collections.Generic.List[string]
    $found = $false
    foreach ($line in @(Get-Content $Path)) {
        if ($line -match ('^' + [regex]::Escape($Name) + '=')) {
            $result.Add("$Name=$Value")
            $found = $true
        } else {
            $result.Add($line)
        }
    }
    if (-not $found) { $result.Add("$Name=$Value") }
    Set-Content -Path $Path -Value $result -Encoding ascii
}

# --- Hermes API key: copied from Hermes' own .env, never printed -------------
# Hermes is optional for setup: without it the dashboard works, only the AI chat is unavailable.
$hermesEnv = Join-Path $env:LOCALAPPDATA 'hermes\.env'
$key = $null
if (Test-Path $hermesEnv) {
    $keyLine = Get-Content $hermesEnv | Where-Object { $_ -match '^API_SERVER_KEY=' } | Select-Object -Last 1
    if ($keyLine) { $key = $keyLine.Substring('API_SERVER_KEY='.Length).Trim().Trim('"') }
}

if ([string]::IsNullOrWhiteSpace($key)) {
    Write-Warning "Hermes is not set up on this PC (no API_SERVER_KEY in $hermesEnv)."
    Write-Warning 'Setup continues. The dashboard works; the AI chat stays off until Hermes is installed and setup.ps1 is run again.'
} else {
    $model = $null
    if (Get-Command hermes -ErrorAction SilentlyContinue) {
        try { $model = (hermes config get model.default | Out-String).Trim() } catch { $model = $null }
    }
    if ([string]::IsNullOrWhiteSpace($model)) { $model = 'Hermes default (not reported)' }

    Set-EnvLine $envFile 'HERMES_API_BASE_URL' 'http://127.0.0.1:8642'
    Set-EnvLine $envFile 'HERMES_API_KEY' $key
    Set-EnvLine $envFile 'HERMES_DEFAULT_MODEL' $model
    Write-Host "Hermes settings written to $envFile. API key was not displayed. OK" -ForegroundColor Green
    Write-Host "Configured Hermes model: $model"

    try {
        $health = Invoke-RestMethod 'http://127.0.0.1:8642/health' -TimeoutSec 5
        if ($health.status -eq 'ok') {
            Write-Host 'Hermes health endpoint: online OK' -ForegroundColor Green
        } else {
            Write-Warning 'Hermes health endpoint responded, but status was not ok.'
        }
    } catch {
        Write-Warning 'Hermes Gateway is not reachable at 127.0.0.1:8642. Start it with: hermes gateway ensure'
    }
}

Write-Host "`nSetup complete. Next run: powershell -ExecutionPolicy Bypass -File .\start.ps1" -ForegroundColor Cyan
