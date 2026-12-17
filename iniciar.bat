@echo off
chcp 65001 >nul
cd /d "%~dp0"

set "CF=%LOCALAPPDATA%\Temp\opencode\cf\cloudflared.exe"
set "LOG=%~dp0tunel.log"
set "LINK=%~dp0LINK-PUBLICO.txt"

echo [%date% %time%] iniciando>> "%~dp0execucao.log"

taskkill /f /im cloudflared.exe >nul 2>&1

netstat -ano | findstr ":5173" | findstr "LISTENING" >nul
if errorlevel 1 (
  start "" /b cmd /c "python server.py >> servidor.log 2>&1"
  timeout /t 4 >nul
)

del /q "%LOG%" 2>nul
start "" /b cmd /c ""%CF%" tunnel --url http://127.0.0.1:5173 --no-autoupdate > "%LOG%" 2>&1"

rem espera a linha do link criado, nao o aviso inicial
set "URL="
for /l %%i in (1,1,40) do (
  timeout /t 2 >nul
  for /f "tokens=2 delims=|" %%a in ('findstr /c:":  https://" "%LOG%" 2^>nul') do set "URL=%%a"
  if not "!URL!"=="" goto achou
)

:fim
echo [%date% %time%] sem link>> "%~dp0execucao.log"
exit /b 0

:achou
set "URL=%URL: =%"
echo Link publico (Cloudflare Tunnel)> "%LINK%"
echo Gerado em %date% %time%>> "%LINK%"
echo Site:   %URL%>> "%LINK%"
echo Painel: %URL%/admin>> "%LINK%"
echo.>> "%LINK%"
echo Vale enquanto o PC estiver ligado. Ao reiniciar, o link muda.>> "%LINK%"
echo [%date% %time%] link %URL%>> "%~dp0execucao.log"
exit /b 0
