@echo off
cd /d "%~dp0"
where node >nul 2>nul || (echo Instale Node.js 24 o superior desde https://nodejs.org & pause & exit /b 1)
echo Deje esta ventana abierta mientras usa la aplicacion.
start "" /b cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:3000"
node server\index.js
pause
