' Silent launcher for watchdog.ps1 (no console window flashes). Used by the scheduled task MuseApiHermes-Watchdog.
Set fso = CreateObject("Scripting.FileSystemObject")
dir = fso.GetParentFolderName(WScript.ScriptFullName)
cmd = "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File """ & dir & "\watchdog.ps1"""
CreateObject("WScript.Shell").Run cmd, 0, True
