@echo off
setlocal
cd /d "%~dp0"

echo === 动画分镜平台 启动器 ===
echo.
echo 当前项目目录：
echo   %cd%
echo.
echo 启动后会自动打开：
echo   本机：http://localhost:5173
echo   局域网：http://^<本机IP^>:5173
echo.
echo 当前启动方式：免登录进入管理员账号
echo 如需账号登录，请删除本文件里的 AUTH_DEV_BYPASS 设置。
echo.
echo 这个窗口是平台启动器，请不要关闭。
echo 管理员后台里的“请求重启后端”按钮，需要通过这个启动器来执行。
echo.

rem 中文说明：只对这个启动窗口生效，不会修改 backend/.env。
rem 这样拷贝到 Windows 后双击 bat，可以直接进入系统，不再停在登录页。
set AUTH_DEV_BYPASS=true
set AUTH_DEV_USER=admin

rem 中文说明：前后端启动需要几秒，延迟后自动打开默认浏览器。
start "" cmd /c "timeout /t 6 /nobreak >nul && start http://localhost:5173"

npm run dev

echo.
echo 启动器已退出。
pause
