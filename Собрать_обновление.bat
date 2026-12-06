@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo =========================================================
echo   Сборка и авто-публикация обновления "МЁРТВЫЙ БЛОК"
echo =========================================================
echo Совет: перед запуском обновите номер версии и описание в release-info.json
echo.
call npm run build
if errorlevel 1 pause & exit /b 1
node build-singlefile.mjs
if errorlevel 1 pause & exit /b 1
echo.
echo Загружаю обновление на GitHub Pages...
git add docs release release-info.json src index.html package.json
git commit -m "Release update"
git push origin main
echo.
echo Готово! Через 30-60 секунд лаунчер у друзей сам увидит новую версию!
pause
