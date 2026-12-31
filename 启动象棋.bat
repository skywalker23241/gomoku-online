@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo 正在启动在线棋室（五子棋 & 中国象棋）服务...
start "" http://localhost:3000/xiangqi/
node server.js
pause
