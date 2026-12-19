@echo off
cd /d "%~dp0"
set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm install --no-audit --no-fund
call npm run dist
if errorlevel 1 (
  echo.
  echo Echec du build. Consulte le message d'erreur ci-dessus.
  pause
  exit /b 1
)
set OUT=%USERPROFILE%\Documents\Deck Touch final
if not exist "%OUT%" mkdir "%OUT%"
copy /y "dist\DeckTouch.exe" "%OUT%\DeckTouch.exe" >nul
copy /y "README.md" "%OUT%\README.md" >nul
copy /y "LICENSE" "%OUT%\LICENSE" >nul
echo.
echo Termine : "%OUT%\DeckTouch.exe"
start "" explorer "%OUT%"
pause
