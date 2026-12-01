@echo off
chcp 65001 >nul
rem ================================================================
rem  Planviewer bauen
rem  Ergebnis: dist\Planviewer\Planviewer.exe (ganzen Ordner verteilen)
rem  Voraussetzung: Node.js LTS (https://nodejs.org), Internet beim
rem  ersten Bauen (Bibliotheken und Electron werden geladen)
rem ================================================================
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js fehlt - bitte installieren: https://nodejs.org & pause & exit /b 1)

rem Dropbox soll die großen Hilfsordner nicht synchronisieren
for %%D in (node_modules dist) do (
  if not exist "%%D" mkdir "%%D"
  powershell -NoProfile -Command "Set-Content -LiteralPath '%~dp0%%D' -Stream com.dropbox.ignored -Value 1" >nul 2>nul
)

echo [1/2] Bibliotheken pruefen/laden (beim ersten Mal und nach Updates laenger) ...
call npm install --no-audit --no-fund || (echo Fehler bei npm install & pause & exit /b 1)

echo [2/2] Programm bauen ...
call npm run build:exe || (echo Fehler beim Bauen & pause & exit /b 1)

echo.
echo Fertig - das Programm liegt in dist\Planviewer
explorer "%~dp0dist"
pause
