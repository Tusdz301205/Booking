#requires -Version 7.2
param([switch]$Start)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
& npm ci --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw 'Dependency install failed; use Node22.12+ or24 and the committed lockfile' }
if (Test-Path -LiteralPath vite.config.js) {
  & npm run build
  if ($LASTEXITCODE -ne 0) { throw 'Web build failed' }
  if ($Start) { & npm run dev }
} else {
  & npm run typecheck
  if ($LASTEXITCODE -ne 0) { throw 'Mobile typecheck failed' }
  if ($Start) { & npm start }
}
