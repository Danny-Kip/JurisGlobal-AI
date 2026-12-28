$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

$python = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"

# Development-only MFA bypass. Never enable this in production.
if (-not $env:TEST_MFA_BYPASS) { $env:TEST_MFA_BYPASS = "true" }
if (-not $env:TEST_MFA_CODE) { $env:TEST_MFA_CODE = "123456" }
Write-Host "Development mode: MFA test bypass is enabled ($env:TEST_MFA_CODE)."

if (-not (Test-Path $python)) {
    Write-Host "Creating project virtual environment..."
    py -3 -m venv .venv
    if ($LASTEXITCODE -ne 0) {
        throw "Could not create the virtual environment."
    }
}

& $python -m pip install -r .\requirements.txt
if ($LASTEXITCODE -ne 0) {
    throw "Could not install project dependencies."
}

& $python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000
exit $LASTEXITCODE
