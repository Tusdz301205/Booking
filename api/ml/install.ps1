$ErrorActionPreference = 'Stop'
Get-Command java, javac -ErrorAction Stop | Out-Null
& node (Join-Path $PSScriptRoot '../tools/absa/download-model.cjs')
if ($LASTEXITCODE -ne 0) { throw 'Could not download the pinned model.' }
$weights = Join-Path $PSScriptRoot 'glowme_ml/release/phobert-beauty-v2/best_model.pt'
$expected = '6146252c727eb76b966621f3496c422ba2590f782923386e300cf4dbb2f6b7cc'
if (!(Test-Path -LiteralPath $weights) -or (Get-FileHash -LiteralPath $weights).Hash -ine $expected) {
    throw 'Model integrity check failed. Run npm run ai:download-model and retry.'
}
$venv = Join-Path $PSScriptRoot '.venv'
if (Test-Path -LiteralPath (Join-Path $venv 'Scripts/python.exe')) {
    & (Join-Path $venv 'Scripts/python.exe') -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))'
} elseif (Get-Command py -ErrorAction SilentlyContinue) {
    & py -3.13 -m venv $venv
} else {
    & python -c 'import sys; sys.exit(sys.version_info[:2] != (3, 13))'
    if ($LASTEXITCODE -ne 0) { throw 'Install Python 3.13 and add it to PATH.' }
    & python -m venv $venv
}
if ($LASTEXITCODE -ne 0) { throw 'Could not create a Python 3.13 virtual environment.' }
$python = Join-Path $venv 'Scripts/python.exe'
& $python -m pip install --index-url https://download.pytorch.org/whl/cpu torch==2.14.1
if ($LASTEXITCODE -ne 0) { throw 'Could not install PyTorch CPU.' }
& $python -m pip install -r (Join-Path $PSScriptRoot 'requirements.txt')
if ($LASTEXITCODE -ne 0) { throw 'Could not install ML dependencies.' }
& $python -m pip check
if ($LASTEXITCODE -ne 0) { throw 'ML dependency check failed.' }
Write-Host 'AI environment ready. Start with: npm run ai:start'
