' Copies planner notes into each project's repo (notes/ folder) every minute, with no window.
' To start it with Windows, put a shortcut to this file in shell:startup. Log: C:\dev\planner\.notes-sync\watch.log
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "C:\dev\planner"
sh.Run "cmd /c (if not exist .notes-sync mkdir .notes-sync) & npx -y tsx scripts\notes.mts sync --watch >> .notes-sync\watch.log 2>&1", 0, False
