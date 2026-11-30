@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动五子棋在线对战服务...
start "" http://localhost:3000
node server.js
pause
