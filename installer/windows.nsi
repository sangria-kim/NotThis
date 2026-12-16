Unicode true
!include "MUI2.nsh"
!define DISPLAY_NAME "이거 아니야"
Name "${DISPLAY_NAME}"
OutFile "${OUTPUT_EXE}"
!define MARKUP_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\MarkupNote"
!define DEFAULT_DIR "$LOCALAPPDATA\Programs\NotThis"
!define LEGACY_DEFAULT_DIR "$LOCALAPPDATA\Programs\MarkupNote"
InstallDir "${DEFAULT_DIR}"
Var ExistingDir
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails nevershow
ShowUninstDetails nevershow
!ifdef APP_ICON
!define MUI_ICON "${APP_ICON}"
!define MUI_UNICON "${APP_ICON}"
!endif
!define MUI_ABORTWARNING
!define MUI_DIRECTORYPAGE_TEXT_TOP "앱을 설치할 폴더를 선택하세요. 새로 설치할 때는 비어 있는 폴더를 사용하세요."
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirectoryLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\NotThis.exe"
!define MUI_FINISHPAGE_RUN_TEXT "${DISPLAY_NAME} 실행"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
Function .onInit
  SetShellVarContext current
  ReadRegStr $ExistingDir HKCU "${MARKUP_REG}" "InstallLocation"
  StrCmp $ExistingDir "" legacy
  IfFileExists "$ExistingDir\NotThis.exe" existingExecutable
  IfFileExists "$ExistingDir\MarkupNote.exe" 0 legacy
existingExecutable:
  IfFileExists "$ExistingDir\Uninstall.exe" 0 legacy
  GetFullPathName $ExistingDir "$ExistingDir"
  StrCmp $INSTDIR "${DEFAULT_DIR}" 0 +2
  StrCpy $INSTDIR $ExistingDir
  Goto done
legacy:
  StrCpy $ExistingDir ""
  ReadRegStr $0 HKCU "${MARKUP_REG}" "UninstallString"
  StrCmp $0 '"${LEGACY_DEFAULT_DIR}\Uninstall.exe"' 0 done
  IfFileExists "${LEGACY_DEFAULT_DIR}\MarkupNote.exe" 0 done
  IfFileExists "${LEGACY_DEFAULT_DIR}\Uninstall.exe" 0 done
  GetFullPathName $ExistingDir "${LEGACY_DEFAULT_DIR}"
  StrCmp $INSTDIR "${DEFAULT_DIR}" 0 +2
  StrCpy $INSTDIR $ExistingDir
done:
  Call CheckAppClosed
FunctionEnd

Function CheckAppClosed
  StrCmp $ExistingDir "" done
retry:
  StrCpy $0 "NotThis.exe"
checkFile:
  IfFileExists "$ExistingDir\$0" 0 next
  ; Probe the installed image without creating or truncating it. A running
  ; image cannot be opened for GENERIC_WRITE, even with all share flags.
  System::Call 'kernel32::CreateFileW(w "$ExistingDir\$0", i 0x40000000, i 7, p 0, i 3, i 0, p 0) p .r1'
  StrCmp $1 -1 busy
  System::Call 'kernel32::CloseHandle(p r1)'
next:
  StrCmp $0 "MarkupNote.exe" done
  StrCpy $0 "MarkupNote.exe"
  Goto checkFile
busy:
  StrCpy $2 "이거 아니야"
  StrCmp $0 "MarkupNote.exe" 0 +2
  StrCpy $2 "마크업 노트"
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "설치하려면 ‘$2’ 앱을 종료해 주세요.$\r$\n$\r$\n작업을 저장하고 앱을 닫은 뒤 [다시 시도]를 누르세요.$\r$\n이 안내가 계속되면 설치 폴더의 쓰기 권한을 확인하세요." /SD IDCANCEL IDRETRY retry
  SetErrorLevel 4
  Quit
done:
FunctionEnd

Function CheckInstallDirectory
  ; Reject a path that would replace another installation's files or registration.
  StrCmp $INSTDIR "" invalid
  StrCpy $0 $INSTDIR 2 1
  StrCmp $0 ":\" 0 invalid
  ; Resolve syntax only: NSIS GetFullPathName rejects paths whose parents do not exist.
  System::Call 'kernel32::GetFullPathNameW(w "$INSTDIR", i ${NSIS_MAX_STRLEN}, w .r1, p 0) i .r2'
  IntCmp $2 0 invalid 0 0
  IntCmp $2 ${NSIS_MAX_STRLEN} invalid 0 invalid
  StrCpy $INSTDIR $1
  StrCmp $INSTDIR "" invalid
  StrCmp $ExistingDir "" checkEmpty
  StrCmp $INSTDIR $ExistingDir ok
  Push "이미 설치된 버전이 있습니다. 설치 위치를 바꾸려면 Windows 설정에서 기존 앱을 제거한 뒤 다시 설치하세요. 저장한 메모 파일은 제거되지 않습니다."
  Return
checkEmpty:
  ; Drives and system folders are not application directories.
  StrCpy $0 $INSTDIR 2
  StrCmp $INSTDIR "$0\" invalid
  StrCmp $INSTDIR "$0" invalid
  ; A missing leaf or parent is normal: SetOutPath creates the directory later.
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR") i .r2 ?e'
  Pop $3
  IntCmp $2 -1 missing 0 0
  IntOp $4 $2 & 0x10
  StrCmp $4 0 invalid
  ClearErrors
  FindFirst $0 $1 "$INSTDIR\*"
  IfErrors emptyScan
loop:
  StrCmp $1 "." next
  StrCmp $1 ".." next
  StrCmp $1 "" done
  StrCmp $1 "samples" preservedDirectory
  StrCmp $1 "feedback" preservedDirectory
  Goto occupied
preservedDirectory:
  System::Call 'kernel32::GetFileAttributesW(w "$INSTDIR\$1") i .r2'
  IntCmp $2 -1 occupied 0 0
  ; Preserve only ordinary workspace directories, never a file or junction.
  IntOp $3 $2 & 0x410
  IntCmp $3 0x10 next 0 0
occupied:
  FindClose $0
  Push "다른 파일이 있는 폴더입니다. 비어 있는 폴더나 새 폴더를 선택하세요."
  Return
next:
  ClearErrors
  FindNext $0 $1
  IfErrors done loop
done:
  FindClose $0
  Goto ok
emptyScan:
  ; Enumeration of an existing empty directory can return FILE_NOT_FOUND.
  System::Alloc 592
  Pop $5
  System::Call 'kernel32::FindFirstFileW(w "$INSTDIR\*", p r5) p .r6 ?e'
  Pop $3
  System::Free $5
  StrCmp $6 -1 emptyResult
  System::Call 'kernel32::FindClose(p r6)'
  Goto invalid
emptyResult:
  StrCmp $3 2 ok
  Goto invalid
missing:
  StrCmp $3 2 ok
  StrCmp $3 3 ok
  Goto invalid
invalid:
  Push "설치할 수 있는 폴더를 선택하세요. 드라이브 자체나 파일은 선택할 수 없습니다."
  Return
ok:
  Push ""
FunctionEnd

Function DirectoryLeave
  Call CheckInstallDirectory
  Pop $0
  StrCmp $0 "" +3
  MessageBox MB_OK|MB_ICONEXCLAMATION "$0"
  Abort
FunctionEnd

Section
  SetShellVarContext current
  ; The app may have been reopened while the directory page was visible.
  Call CheckAppClosed
  Call CheckInstallDirectory
  Pop $0
  StrCmp $0 "" +4
  MessageBox MB_OK|MB_ICONEXCLAMATION "$0" /SD IDOK
  SetErrorLevel 2
  Abort
  ClearErrors
  SetOutPath "$INSTDIR"
  IfErrors installFailed
!ifdef NSIS_WIN32_MAKENSIS
  File /r "${PAYLOAD}\*"
!else
  File /r "${PAYLOAD}/*"
!endif
  IfErrors installFailed
  ; Sample names are never overwritten, and neither workspace folder is in the uninstall manifest.
  SetOutPath "$INSTDIR\samples"
  IfErrors installFailed
  SetOverwrite off
!ifdef NSIS_WIN32_MAKENSIS
  File /r "${SAMPLES}\*"
!else
  File /r "${SAMPLES}/*"
!endif
  SetOverwrite on
  IfErrors installFailed
  CreateDirectory "$INSTDIR\feedback"
  IfErrors installFailed
  SetOutPath "$INSTDIR"
  IfErrors installFailed
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors installFailed
  CreateShortcut "$SMPROGRAMS\${DISPLAY_NAME}.lnk" "$INSTDIR\NotThis.exe" "" "$INSTDIR\NotThis-Taskbar.ico" 0
  IfErrors installFailed
  Delete "$SMPROGRAMS\마크업 노트.lnk"
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayName" "${DISPLAY_NAME}"
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${MARKUP_REG}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayIcon" "$INSTDIR\NotThis-Taskbar.ico"
  WriteRegStr HKCU "${MARKUP_REG}" "InstallLocation" "$INSTDIR"
  ; Notify Explorer only about this app's files. Do not clear the global icon cache.
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x0005, w "$SMPROGRAMS\${DISPLAY_NAME}.lnk", p 0)'
  System::Call 'shell32::SHChangeNotify(i 0x2000, i 0x0005, w "$INSTDIR\NotThis-Taskbar.ico", p 0)'
  Goto finish
installFailed:
  MessageBox MB_OK|MB_ICONEXCLAMATION "설치 폴더에 프로그램을 저장하지 못했습니다. 앱이 실행 중이면 종료한 뒤 다시 시도하세요." /SD IDOK
  SetErrorLevel 3
  Abort
finish:
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\${DISPLAY_NAME}.lnk"
  Delete "$SMPROGRAMS\마크업 노트.lnk"
  DeleteRegKey HKCU "${MARKUP_REG}"
  !include "${DELETE_MANIFEST}"
  Delete "$INSTDIR\MarkupNote.exe"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
