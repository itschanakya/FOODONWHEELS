@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$ws = New-Object -ComObject WScript.Shell; " ^
  "$lnk = $ws.CreateShortcut([Environment]::GetFolderPath('Desktop') + '\Food on Wheels POS.lnk'); " ^
  "$lnk.TargetPath = '%~dp0Food-on-Wheels-App.vbs'; " ^
  "$lnk.WorkingDirectory = '%~dp0'; " ^
  "$lnk.IconLocation = '%~dp0public\fow-logo.ico,0'; " ^
  "$lnk.Description = 'Food on Wheels POS Desktop App'; " ^
  "$lnk.Save()"
echo Desktop shortcut "Food on Wheels POS" created with Food on Wheels icon!
pause
