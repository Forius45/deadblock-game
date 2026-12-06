@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo Запуск игры "МЁРТВЫЙ БЛОК"...
node server.mjs
pause
