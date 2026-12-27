@echo off
cd /d "%~dp0"
powershell.exe -NoProfile -Command "if (!(Test-NetConnection 127.0.0.1 -Port 4786 -InformationLevel Quiet -WarningAction SilentlyContinue)) { Start-Process node.exe -ArgumentList 'server.js' -WindowStyle Minimized; Start-Sleep -Milliseconds 900 }; Start-Process 'http://127.0.0.1:4786/'"
