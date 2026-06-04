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
echo Login mode:
echo   production login required
echo.

rem Production mode: do not override backend/.env auth settings here.
rem AUTH_DEV_BYPASS is configured in backend/.env.

rem Give the dev servers a moment to start, then open the frontend.
start "" cmd /c "timeout /t 8 /nobreak >nul && explorer http://localhost:5173"

npm.cmd run dev

echo.
echo Launcher exited.
pause
