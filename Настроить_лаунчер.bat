@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo =========================================================
echo   Настройка адреса обновлений для Лаунчера (1 раз!)
echo =========================================================
echo Вставьте ссылку на ваш сайт с папкой "release"
echo Например: https://moy-deadblock.netlify.app
echo или:      https://username.github.io/deadblock
echo.
set /p UPDATE_URL="Ссылка на обновления: "
node launcher/compile-launcher.mjs "%UPDATE_URL%"
echo.
echo Готово! Теперь просто отправьте другу файл "Лаунчер_МёртвыйБлок.exe" ОДИН РАЗ.
echo Все будущие обновления лаунчер будет скачивать автоматически!
pause
