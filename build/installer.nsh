; Ergänzung für electron-builder (Build direkt unter Windows)
!include "${BUILD_RESOURCES_DIR}\assoc.nsh"
!macro customInstall
  !insertmacro PV_ASSOC_INSTALL
!macroend
!macro customUnInstall
  !insertmacro PV_ASSOC_UNINSTALL
!macroend
