# Puts a "Planner widget" shortcut in the Startup folder so the side widget opens at sign-in, then starts it now.
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$target = Join-Path $here "now-next.ps1"
$lnk = Join-Path ([Environment]::GetFolderPath("Startup")) "Planner widget.lnk"
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe"
$s.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -STA -File `"$target`""
$s.WorkingDirectory = $here
$s.Save()
Start-Process $s.TargetPath $s.Arguments -WindowStyle Hidden
"Installed: $lnk"
