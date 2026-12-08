[CmdletBinding()]
param(
    [string]$ProjectRoot,
    [string]$ConfigPath,
    [string]$OutputRoot,
    [string]$MarketDate,
    [switch]$Headless,
    [string]$FixtureInput
)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding($false)
if ([string]::IsNullOrWhiteSpace($ProjectRoot)) { $ProjectRoot = Split-Path -Parent $PSScriptRoot }
# The daily job only scrapes the four overview categories; the optional garden
# pass overrides this via AMAZON_BS_SOURCES_CONFIG.
if ([string]::IsNullOrWhiteSpace($ConfigPath) -and -not [string]::IsNullOrWhiteSpace($env:AMAZON_BS_SOURCES_CONFIG)) {
    $ConfigPath = $env:AMAZON_BS_SOURCES_CONFIG
}
$macRuntime = $PSVersionTable.ContainsKey('PSEdition') -and $PSVersionTable.PSEdition -eq 'Core' -and $IsMacOS
$pythonPath = Join-Path $ProjectRoot '.venv\Scripts\python.exe'
if ($macRuntime) {
    $pythonPath = Join-Path $ProjectRoot '.venv/bin/python3'
    if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf) -and (Test-Path '/usr/bin/python3')) {
        $pythonPath = '/usr/bin/python3'
    }
}
$collectorPath = Join-Path $ProjectRoot 'scripts\python\collect_best_sellers.py'

if (-not (Test-Path -LiteralPath $pythonPath -PathType Leaf)) {
    [Console]::Out.WriteLine((@{ Status = 'ERROR'; ExitCode = 3; ErrorReason = "Project Python virtual environment not found: $pythonPath" } | ConvertTo-Json -Compress))
    exit 3
}
if (-not (Test-Path -LiteralPath $collectorPath -PathType Leaf)) {
    [Console]::Out.WriteLine((@{ Status = 'ERROR'; ExitCode = 4; ErrorReason = "Collector script not found: $collectorPath" } | ConvertTo-Json -Compress))
    exit 4
}

$env:PLAYWRIGHT_BROWSERS_PATH = if ($macRuntime) { Join-Path $HOME 'Library/Caches/ms-playwright' } else { Join-Path $ProjectRoot '.local\playwright' }
$arguments = @($collectorPath, '--project-root', $ProjectRoot)
if (-not [string]::IsNullOrWhiteSpace($ConfigPath)) { $arguments += @('--config', $ConfigPath) }
if (-not [string]::IsNullOrWhiteSpace($OutputRoot)) { $arguments += @('--output-root', $OutputRoot) }
if (-not [string]::IsNullOrWhiteSpace($MarketDate)) { $arguments += @('--market-date', $MarketDate) }
if ($Headless) { $arguments += '--headless' }
if (-not [string]::IsNullOrWhiteSpace($FixtureInput)) { $arguments += @('--fixture-input', $FixtureInput) }

& $pythonPath @arguments
$collectorExitCode = $LASTEXITCODE
exit $collectorExitCode
