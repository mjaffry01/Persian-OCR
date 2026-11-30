#Requires -Version 7.0
$ErrorActionPreference = 'Stop'
$model = 'claude-haiku-5-5'
$previousKey = $env:ANTHROPIC_API_KEY
$previousPort = $env:OCR_PORT

Push-Location -LiteralPath $PSScriptRoot
try {
    while ($true) {
        $key = (Read-Host 'Anthropic API key (Enter to cancel)' -MaskInput).Trim()
        if (-not $key) { return }

        try {
            $access = Invoke-RestMethod -Uri "https://api.anthropic.com/v1/models/$model" -Headers @{
                'x-api-key' = $key
                'anthropic-version' = '2023-06-01'
            } -TimeoutSec 15 -MaximumRedirection 0
        } catch {
            $response = $_.Exception.Response
            $status = if ($response) { [int]$response.StatusCode } else { 0 }
            switch ($status) {
                401 { Write-Host 'Anthropic rejected the key. Try again.' }
                403 { Write-Host 'This key does not have access to Claude Haiku 5.5.' }
                404 { Write-Host 'Claude Haiku 5.5 is unavailable for this key.' }
                default { Write-Host 'Could not verify the key with Anthropic. Check your connection or try again.' }
            }
            $key = $null
            continue
        }
        if ($access.id -ne $model) {
            Write-Host 'Anthropic did not confirm access to Claude Haiku 5.5. Try again.'
            $key = $null
            continue
        }
        break
    }

    $env:ANTHROPIC_API_KEY = $key
    $key = $null
    if (-not $env:OCR_PORT) { $env:OCR_PORT = '8091' }
    Write-Host "Key verified. Open http://127.0.0.1:$env:OCR_PORT after the server starts."
    go run ./go
    if ($LASTEXITCODE -ne 0) { throw 'The OCR server stopped with an error.' }
} finally {
    $key = $null
    $env:ANTHROPIC_API_KEY = $previousKey
    $env:OCR_PORT = $previousPort
    Pop-Location
}
