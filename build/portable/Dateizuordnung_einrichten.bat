@echo off
rem Planviewer: "Öffnen mit" und Rechtsklick "Mit Planviewer öffnen" für .dwg/.dxf/.ifc/.pdf
rem nur für den aktuellen Benutzer – keine Admin-Rechte nötig
chcp 65001 >nul
set "EXE=%~dp0Planviewer.exe"
reg add "HKCU\Software\Classes\Planviewer.Datei" /ve /d "Plan/Modell (Planviewer)" /f >nul
reg add "HKCU\Software\Classes\Planviewer.Datei\DefaultIcon" /ve /d "\"%EXE%\",0" /f >nul
reg add "HKCU\Software\Classes\Planviewer.Datei\shell\open\command" /ve /d "\"%EXE%\" \"%%1\"" /f >nul
reg add "HKCU\Software\Classes\Applications\Planviewer.exe\shell\open\command" /ve /d "\"%EXE%\" \"%%1\"" /f >nul
for %%E in (.dwg .dxf .ifc .pdf) do (
  reg add "HKCU\Software\Classes\%%E\OpenWithProgids" /v "Planviewer.Datei" /t REG_NONE /f >nul
  reg add "HKCU\Software\Classes\SystemFileAssociations\%%E\shell\Planviewer" /ve /d "Mit Planviewer öffnen" /f >nul
  reg add "HKCU\Software\Classes\SystemFileAssociations\%%E\shell\Planviewer" /v Icon /d "\"%EXE%\",0" /f >nul
  reg add "HKCU\Software\Classes\SystemFileAssociations\%%E\shell\Planviewer\command" /ve /d "\"%EXE%\" \"%%1\"" /f >nul
)
echo Fertig: Rechtsklick auf eine DWG/DXF/IFC/PDF zeigt jetzt "Mit Planviewer öffnen".
echo (Gilt nur für den angemeldeten Benutzer. Rückgängig: Dateizuordnung_entfernen.bat)
pause
