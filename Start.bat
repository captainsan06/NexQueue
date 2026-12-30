@echo off
cd /d "%~dp0"
start "" /b NexQueue.exe
timeout /t 2 /nobreak >nul
start "" http://127.0.0.1:8080
echo Close this window to stop NexQueue.
pause >nul
