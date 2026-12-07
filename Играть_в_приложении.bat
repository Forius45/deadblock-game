@echo off
chcp 65001 >nul
start "" "%~dp0Лаунчер_МёртвыйБлок.exe" --game "%~dp0." "%LOCALAPPDATA%\DeadBlock"
