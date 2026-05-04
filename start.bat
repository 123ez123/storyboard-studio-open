@echo off
echo === 动画分镜平台 启动脚本 ===
echo.

echo [1/2] 启动后端服务 (端口 3001)...
start "后端服务" cmd /k "cd /d f:\claude\0430\backend && npm run dev"

timeout /t 2 /nobreak >nul

echo [2/2] 启动前端开发服务器 (端口 5173)...
start "前端服务" cmd /k "cd /d f:\claude\0430\frontend && npm run dev"

echo.
echo 启动完成后，访问：
echo   本机：http://localhost:5173
echo   局域网：http://^<本机IP^>:5173
echo.
pause
