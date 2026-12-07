@echo off
chcp 65001 >nul
cd /d "%~dp0"
call npm run publish:game
set "releaseStatus=%errorlevel%"
pause
exit /b %releaseStatus%
