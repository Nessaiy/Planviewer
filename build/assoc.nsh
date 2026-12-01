; Dateizuordnung für Planviewer (gemeinsam für beide Installer-Varianten)
; - ergänzt "Öffnen mit" und das Kontextmenü "Mit Planviewer öffnen"
; - setzt Planviewer nur dann als Standardprogramm, wenn für die Endung noch keins eingetragen ist
!include LogicLib.nsh

!macro PV_ASSOC_EXT_OPENWITH EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "Planviewer.Datei" ""
  WriteRegStr HKLM "Software\Classes\Applications\Planviewer.exe\SupportedTypes" "${EXT}" ""
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer" "" "Mit Planviewer öffnen"
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer" "Icon" '"$INSTDIR\Planviewer.exe",0'
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer\command" "" '"$INSTDIR\Planviewer.exe" "%1"'
!macroend

!macro PV_ASSOC_EXT EXT
  WriteRegStr HKLM "Software\Classes\${EXT}\OpenWithProgids" "Planviewer.Datei" ""
  WriteRegStr HKLM "Software\Classes\Applications\Planviewer.exe\SupportedTypes" "${EXT}" ""
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer" "" "Mit Planviewer öffnen"
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer" "Icon" '"$INSTDIR\Planviewer.exe",0'
  WriteRegStr HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer\command" "" '"$INSTDIR\Planviewer.exe" "%1"'
  ReadRegStr $0 HKCR "${EXT}" ""
  ${If} $0 == ""
    WriteRegStr HKLM "Software\Classes\${EXT}" "" "Planviewer.Datei"
  ${EndIf}
!macroend

!macro PV_UNASSOC_EXT EXT
  DeleteRegValue HKLM "Software\Classes\${EXT}\OpenWithProgids" "Planviewer.Datei"
  DeleteRegKey HKLM "Software\Classes\SystemFileAssociations\${EXT}\shell\Planviewer"
  ReadRegStr $0 HKLM "Software\Classes\${EXT}" ""
  ${If} $0 == "Planviewer.Datei"
    DeleteRegValue HKLM "Software\Classes\${EXT}" ""
  ${EndIf}
!macroend

!macro PV_ASSOC_INSTALL
  WriteRegStr HKLM "Software\Classes\Planviewer.Datei" "" "Plan/Modell (Planviewer)"
  WriteRegStr HKLM "Software\Classes\Planviewer.Datei\DefaultIcon" "" '"$INSTDIR\Planviewer.exe",0'
  WriteRegStr HKLM "Software\Classes\Planviewer.Datei\shell\open\command" "" '"$INSTDIR\Planviewer.exe" "%1"'
  WriteRegStr HKLM "Software\Classes\Applications\Planviewer.exe" "FriendlyAppName" "Planviewer"
  WriteRegStr HKLM "Software\Classes\Applications\Planviewer.exe\shell\open\command" "" '"$INSTDIR\Planviewer.exe" "%1"'
  !insertmacro PV_ASSOC_EXT ".dwg"
  !insertmacro PV_ASSOC_EXT ".dxf"
  !insertmacro PV_ASSOC_EXT ".ifc"
  !insertmacro PV_ASSOC_EXT_OPENWITH ".pdf"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro PV_ASSOC_UNINSTALL
  !insertmacro PV_UNASSOC_EXT ".dwg"
  !insertmacro PV_UNASSOC_EXT ".dxf"
  !insertmacro PV_UNASSOC_EXT ".ifc"
  !insertmacro PV_UNASSOC_EXT ".pdf"
  DeleteRegKey HKLM "Software\Classes\Planviewer.Datei"
  DeleteRegKey HKLM "Software\Classes\Applications\Planviewer.exe"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
