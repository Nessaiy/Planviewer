; Planviewer – Installer (NSIS)
; Aufruf: makensis -DVERSION=0.0.1 -DSRCDIR=<win-unpacked> -DOUTFILE=<Setup.exe> planviewer.nsi
Unicode true
SetCompressor /SOLID lzma
RequestExecutionLevel admin
ManifestDPIAware true

!ifndef VERSION
  !define VERSION "0.0.1"
!endif
!define APPNAME "Planviewer"
!define PUBLISHER "Ingenieurbüro Kuhlmann GbR"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Planviewer"

Name "${APPNAME} ${VERSION}"
OutFile "${OUTFILE}"
InstallDir "$PROGRAMFILES64\${APPNAME}"
InstallDirRegKey HKLM "Software\${APPNAME}" "InstallDir"
BrandingText "${APPNAME} ${VERSION} – ${PUBLISHER}"

VIProductVersion "${VERSION}.0"
VIAddVersionKey /LANG=1031 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1031 "CompanyName" "${PUBLISHER}"
VIAddVersionKey /LANG=1031 "FileDescription" "${APPNAME} Setup"
VIAddVersionKey /LANG=1031 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1031 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1031 "LegalCopyright" "${PUBLISHER}"

!include MUI2.nsh
!include x64.nsh
!include LogicLib.nsh
!include "assoc.nsh"

!define MUI_ICON "icon.ico"
!define MUI_UNICON "icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Planviewer ${VERSION} installieren"
!define MUI_WELCOMEPAGE_TEXT "DWG/DXF-Pläne und IFC-Modelle ansehen, messen und beschriften.$\r$\n$\r$\nDie Installation erfolgt für alle Benutzer dieses Rechners (auch auf dem Terminalserver).$\r$\n$\r$\nFalls Planviewer gerade geöffnet ist, bitte vorher bei allen Benutzern schließen."
!define MUI_FINISHPAGE_RUN "$INSTDIR\Planviewer.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Planviewer jetzt starten"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "German"

Function .onInit
  ${IfNot} ${RunningX64}
    MessageBox MB_ICONSTOP "Planviewer benötigt ein 64-Bit-Windows."
    Abort
  ${EndIf}
  SetRegView 64
  SetShellVarContext all
FunctionEnd

Function un.onInit
  SetRegView 64
  SetShellVarContext all
FunctionEnd

Section "Planviewer (erforderlich)" SecMain
  SectionIn RO
  SetOutPath "$INSTDIR"
  ; alte Programmdateien entfernen (Messungen der Benutzer liegen nicht hier)
  RMDir /r "$INSTDIR\resources"
  RMDir /r "$INSTDIR\locales"
  File /r "${SRCDIR}\*.*"
  WriteUninstaller "$INSTDIR\Deinstallieren.exe"
  CreateDirectory "$SMPROGRAMS"
  CreateShortCut "$SMPROGRAMS\Planviewer.lnk" "$INSTDIR\Planviewer.exe" "" "$INSTDIR\Planviewer.exe" 0
  WriteRegStr HKLM "Software\${APPNAME}" "InstallDir" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKLM "${UNINSTKEY}" "Publisher" "${PUBLISHER}"
  WriteRegStr HKLM "${UNINSTKEY}" "DisplayIcon" '"$INSTDIR\Planviewer.exe",0'
  WriteRegStr HKLM "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${UNINSTKEY}" "UninstallString" '"$INSTDIR\Deinstallieren.exe"'
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "NoRepair" 1
  WriteRegDWORD HKLM "${UNINSTKEY}" "EstimatedSize" 300000
SectionEnd

Section "Desktop-Verknüpfung (alle Benutzer)" SecDesk
  CreateShortCut "$DESKTOP\Planviewer.lnk" "$INSTDIR\Planviewer.exe" "" "$INSTDIR\Planviewer.exe" 0
SectionEnd

Section "Dateizuordnung .dwg/.dxf/.ifc („Öffnen mit“ und Rechtsklick „Mit Planviewer öffnen“)" SecAssoc
  !insertmacro PV_ASSOC_INSTALL
SectionEnd

LangString DESC_Main 1031 "Das Programm selbst."
LangString DESC_Desk 1031 "Verknüpfung auf dem Desktop aller Benutzer."
LangString DESC_Assoc 1031 "Planviewer erscheint bei DWG/DXF/IFC unter „Öffnen mit“ und im Rechtsklick-Menü. Bestehende Standardprogramme (z. B. AutoCAD, ViCADo) bleiben unverändert – nur Endungen ohne Programm werden mit Planviewer verknüpft."
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecMain} $(DESC_Main)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecDesk} $(DESC_Desk)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAssoc} $(DESC_Assoc)
!insertmacro MUI_FUNCTION_DESCRIPTION_END

Section "Uninstall"
  !insertmacro PV_ASSOC_UNINSTALL
  Delete "$SMPROGRAMS\Planviewer.lnk"
  Delete "$DESKTOP\Planviewer.lnk"
  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "${UNINSTKEY}"
  DeleteRegKey HKLM "Software\${APPNAME}"
SectionEnd
