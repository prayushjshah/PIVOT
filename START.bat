@echo off
cd /d "%~dp0"
start "" http://localhost:8766/
where node >nul 2>nul && (node tools\serve.js 8766) || (python -m http.server 8766 --bind 127.0.0.1)
