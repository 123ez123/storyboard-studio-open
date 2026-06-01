@echo off
setlocal
cd /d "%~dp0"

echo === Storyboard Studio Launcher ===
echo.
echo Project directory:
echo   %cd%
echo.
echo The browser will open automatically:
echo   http://localhost:5173
echo.
echo Keep this window open while using the app.
echo.

rem Only affects this launcher window. It does not change backend/.env.
set AUTH_DEV_BYPASS=true
set AUTH_DEV_USER=admin

rem Give the dev servers a moment to start, then open the frontend.
start "" cmd /c "timeout /t 8 /nobreak >nul && explorer http://localhost:5173"

npm.cmd run dev

echo.
echo Launcher exited.
pause
