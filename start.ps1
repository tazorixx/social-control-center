$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot

if (-not (Test-Path '.env.local')) {
    throw 'Missing .env.local. Run: powershell -ExecutionPolicy Bypass -File .\setup.ps1'
}
if (-not (Test-Path 'node_modules')) {
    Write-Host 'Installing dashboard dependencies...' -ForegroundColor Cyan
    npm install
    if ($LASTEXITCODE -ne 0) { throw 'npm install failed.' }
}
Write-Host 'Starting local dashboard at http://127.0.0.1:3000' -ForegroundColor Green
npm run dev
