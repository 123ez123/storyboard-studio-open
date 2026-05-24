@echo off
setlocal
cd /d "%~dp0"

echo === 动画分镜平台 启动器 ===
echo.
echo 当前项目目录：
echo   %cd%
echo.
echo 启动后请访问：
echo   本机：http://localhost:5173
echo   局域网：http://^<本机IP^>:5173
echo.
echo 这个窗口是平台启动器，请不要关闭。
echo 管理员后台里的“请求重启后端”按钮，需要通过这个启动器来执行。
echo.

npm run dev

echo.
echo 启动器已退出。
pause
