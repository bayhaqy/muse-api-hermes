# muse-api-hermes (c) 2026 Bayhaqy. Registers the watchdog as a per-user scheduled task (every minute, hidden, NOT elevated).
# Run once from a normal (non-admin) PowerShell:  powershell -ExecutionPolicy Bypass -File scripts\install-watchdog.ps1
$vbs = Join-Path $PSScriptRoot 'watchdog.vbs'
$action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "`"$vbs`""
$trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1)
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
$principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'MuseApiHermes-Watchdog' -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Write-Host 'Registered MuseApiHermes-Watchdog (every minute, limited rights).'
