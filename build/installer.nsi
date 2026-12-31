; Remote Desktop — NSIS installer
; Wraps dist/win-unpacked into a real Setup.exe:
;   installs to Program Files, Start Menu + Desktop shortcuts,
;   Add/Remove Programs entry, optional start-with-Windows,
;   runs elevated (needed for SYSTEM-level injection / VMware control).

Unicode true
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "x64.nsh"

!define APP_NAME      "Remote Desktop"
!define APP_VERSION   "0.1.0"
!define APP_PUBLISHER "Remote Desktop"
!define APP_EXE       "Remote Desktop.exe"
!define APP_REGKEY    "Software\Microsoft\Windows\CurrentVersion\Uninstall\RemoteDesktop"
!define RUN_REGKEY    "Software\Microsoft\Windows\CurrentVersion\Run"
!define SRC_DIR       "..\dist\win-unpacked"

Name "${APP_NAME} ${APP_VERSION}"
OutFile "..\dist\RemoteDesktop-Setup-${APP_VERSION}.exe"
InstallDir "$PROGRAMFILES64\${APP_NAME}"
InstallDirRegKey HKLM "${APP_REGKEY}" "InstallLocation"
RequestExecutionLevel admin           ; installer needs admin for Program Files
ShowInstDetails show
ShowUnInstDetails show

!define MUI_ICON   "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_ABORTWARNING

; ---- Finish page: optionally launch, optionally start with Windows ----
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APP_EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Chạy ${APP_NAME} ngay"

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
Page custom AutostartPageCreate AutostartPageLeave
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "English"

Var AutostartCheck
Var AutostartChoice

; ---- Custom page: "Khởi động cùng Windows" checkbox ----
Function AutostartPageCreate
  !insertmacro MUI_HEADER_TEXT "Tùy chọn khởi động" "Tự chạy ${APP_NAME} khi đăng nhập Windows."
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}
  ${NSD_CreateCheckbox} 0 20u 100% 12u "Khởi động cùng Windows (chạy ẩn ở khay, quyền Admin)"
  Pop $AutostartCheck
  ${NSD_Check} $AutostartCheck
  ${NSD_CreateLabel} 0 40u 100% 24u "Dành cho máy Host: app tự lên ở khay mỗi lần đăng nhập, sẵn quyền Admin để điều khiển được cả VMware/UAC mà không phải bật tay."
  Pop $0
  nsDialogs::Show
FunctionEnd

Function AutostartPageLeave
  ${NSD_GetState} $AutostartCheck $AutostartChoice
FunctionEnd

Section "Install"
  SetOutPath "$INSTDIR"
  ; Copy the entire packaged app (win-unpacked)
  File /r "${SRC_DIR}\*.*"

  ; Shortcuts
  CreateShortCut "$SMPROGRAMS\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"
  CreateShortCut "$DESKTOP\${APP_NAME}.lnk" "$INSTDIR\${APP_EXE}"

  ; Add/Remove Programs
  WriteRegStr HKLM "${APP_REGKEY}" "DisplayName"     "${APP_NAME}"
  WriteRegStr HKLM "${APP_REGKEY}" "DisplayVersion"  "${APP_VERSION}"
  WriteRegStr HKLM "${APP_REGKEY}" "Publisher"       "${APP_PUBLISHER}"
  WriteRegStr HKLM "${APP_REGKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKLM "${APP_REGKEY}" "DisplayIcon"     "$INSTDIR\${APP_EXE}"
  WriteRegStr HKLM "${APP_REGKEY}" "UninstallString" "$INSTDIR\Uninstall.exe"
  WriteRegStr HKLM "${APP_REGKEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKLM "${APP_REGKEY}" "NoModify" 1
  WriteRegDWORD HKLM "${APP_REGKEY}" "NoRepair" 1

  WriteUninstaller "$INSTDIR\Uninstall.exe"

  ; Optional start-with-Windows via admin scheduled task (interactive session, hidden)
  ${If} $AutostartChoice == ${BST_CHECKED}
    nsExec::ExecToLog 'schtasks /Create /TN "RemoteDesktopHostAdmin" /TR "\"$INSTDIR\${APP_EXE}\" --hidden" /SC ONLOGON /RL HIGHEST /F'
  ${EndIf}
SectionEnd

Section "Uninstall"
  ; Stop running instance
  nsExec::ExecToLog 'taskkill /IM "${APP_EXE}" /F'

  ; Remove autostart task + Run-key entry if present
  nsExec::ExecToLog 'schtasks /Delete /TN "RemoteDesktopHostAdmin" /F'
  DeleteRegValue HKCU "${RUN_REGKEY}" "${APP_NAME}"

  Delete "$SMPROGRAMS\${APP_NAME}.lnk"
  Delete "$DESKTOP\${APP_NAME}.lnk"

  RMDir /r "$INSTDIR"
  DeleteRegKey HKLM "${APP_REGKEY}"
SectionEnd
