!include nsDialogs.nsh
!define /ifndef DM_SETDEFID 0x401

!macro customCheckAppRunning
  !insertmacro IS_POWERSHELL_AVAILABLE
  ${If} $IsPowerShellAvailable == 0
    ; electron-builder's FIND_PROCESS tests the matches' .Count, which Windows PowerShell leaves
    ; empty when a single process matches (a CimInstance): one process left running went unseen.
    ; @() makes it a list, which counts one too.
    nsExec::Exec `"$PowerShellPath" -C "if (@(Get-CimInstance -ClassName Win32_Process | ? {$$_.Path -and $$_.Path.StartsWith('$INSTDIR', 'CurrentCultureIgnoreCase')}).Count -gt 0) { exit 0 } else { exit 1 }"`
    Pop $R0
  ${Else}
    !insertmacro FIND_PROCESS "${APP_EXECUTABLE_FILENAME}" $R0
  ${EndIf}
  ${If} $R0 == 0
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONEXCLAMATION "Close ${PRODUCT_NAME} normally to save your work, then run setup again."
    ${EndIf}
    SetErrorLevel 3
    Quit
  ${EndIf}
!macroend

!macro ReadInstalledVersion
  ReadRegStr $0 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
  ReadRegStr $1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation"
  ${IfNot} ${FileExists} "$1\${APP_EXECUTABLE_FILENAME}"
    StrCpy $0 ""
  ${EndIf}
!macroend

!macro customInit
  ; Silent setup cannot obtain consent to overwrite the same version.
  ${If} ${Silent}
    !insertmacro ReadInstalledVersion
    ${If} $0 == "${VERSION}"
      SetErrorLevel 2
      Quit
    ${EndIf}
  ${EndIf}
!macroend

!macro customPageAfterChangeDir
  Page custom ConfirmSameVersion RestoreInstallerButtons

Function ConfirmSameVersion
  !insertmacro ReadInstalledVersion
  ${If} $0 != "${VERSION}"
    Abort
  ${EndIf}
  !insertmacro MUI_HEADER_TEXT "Version already installed" "Overwrite this version or abort setup."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    SetErrorLevel 2
    Quit
  ${EndIf}
  ${NSD_CreateLabel} 0 0 100% 48u "${PRODUCT_NAME} ${VERSION} is already installed.$\r$\n$\r$\nOverwrite the application files? Your projects, settings and downloaded LaTeX packages will be kept."
  Pop $0
  GetDlgItem $1 $HWNDPARENT 1
  SendMessage $1 ${WM_SETTEXT} 0 "STR:Overwrite"
  GetDlgItem $2 $HWNDPARENT 2
  SendMessage $2 ${WM_SETTEXT} 0 "STR:Abort"
  SendMessage $HWNDPARENT ${DM_SETDEFID} 2 0
  ${NSD_SetFocus} $2
  nsDialogs::Show
FunctionEnd

Function RestoreInstallerButtons
  GetDlgItem $1 $HWNDPARENT 1
  SendMessage $1 ${WM_SETTEXT} 0 "STR:$(^NextBtn)"
  GetDlgItem $2 $HWNDPARENT 2
  SendMessage $2 ${WM_SETTEXT} 0 "STR:$(^CancelBtn)"
  SendMessage $HWNDPARENT ${DM_SETDEFID} 1 0
FunctionEnd
!macroend
