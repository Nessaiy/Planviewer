@echo off
rem Entfernt die Planviewer-Einträge des aktuellen Benutzers
reg delete "HKCU\Software\Classes\Planviewer.Datei" /f >nul 2>nul
reg delete "HKCU\Software\Classes\Applications\Planviewer.exe" /f >nul 2>nul
for %%E in (.dwg .dxf .ifc .pdf) do (
  reg delete "HKCU\Software\Classes\%%E\OpenWithProgids" /v "Planviewer.Datei" /f >nul 2>nul
  reg delete "HKCU\Software\Classes\SystemFileAssociations\%%E\shell\Planviewer" /f >nul 2>nul
)
echo Planviewer-Dateizuordnung entfernt.
pause
