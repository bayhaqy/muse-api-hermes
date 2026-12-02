<#
  muse-api-hermes watchdog (c) 2026 Bayhaqy. Run every minute by the scheduled task MuseApiHermes-Watchdog (see scripts/install-watchdog.ps1).
  - Healthy proxy (GET /healthz = 200): does nothing.
  - Down: confirms twice, stops a stale listener on the port if one exists, starts `tsx index.ts` again
    (hidden, NON-elevated) and logs the result.
  It cannot renew an expired Muse login: that needs `npm run login` (interactive). A restart does not fix a 401/403 session.
  Secret-free: it only talks to 127.0.0.1 and never reads the proxy's .env / session files.
  -DryRun logs what it would do without starting or stopping anything.
#>
param(
  [string]$Repo = (Split-Path -Parent $PSScriptRoot),
  [int]$Port = 8787,
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$logDir = Join-Path $env:LOCALAPPDATA 'muse-api-hermes\logs'
$log = Join-Path $logDir 'muse-api-hermes-watchdog.log'

function Write-Log([string]$m) {
  try {
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 512KB) { Move-Item $log "$log.1" -Force }
    Add-Content -Path $log -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m)
  } catch { }
}

function Test-Health {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/healthz" -UseBasicParsing -TimeoutSec 5
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

# Never start the proxy from an elevated token (it would run with admin rights).
$id = [Security.Principal.WindowsIdentity]::GetCurrent()
if ((New-Object Security.Principal.WindowsPrincipal $id).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  Write-Log 'refused: running elevated; the watchdog must run with limited rights'
  exit 2
}

if (Test-Health) { exit 0 }
Start-Sleep -Seconds 4
if (Test-Health) { exit 0 }

Write-Log "proxy not answering on port $Port; restarting"
if ($DryRun) { Write-Log 'dry-run: no action'; exit 0 }

if (-not (Test-Path (Join-Path $Repo 'index.ts'))) { Write-Log "repo not found: $Repo"; exit 3 }

$c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if ($c) {
  Write-Log "stopping stale listener pid $($c.OwningProcess)"
  Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}

Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'node_modules\.bin\tsx.cmd index.ts' -WorkingDirectory $Repo -WindowStyle Hidden

for ($i = 0; $i -lt 12; $i++) {
  Start-Sleep -Seconds 3
  if (Test-Health) { Write-Log 'restarted: healthz ok'; exit 0 }
}
Write-Log 'restart attempted but healthz still failing'
exit 1
