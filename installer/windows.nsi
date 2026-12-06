Unicode true
!include "MUI2.nsh"
Name "마크업 노트"
OutFile "${OUTPUT_EXE}"
!define MARKUP_REG "Software\Microsoft\Windows\CurrentVersion\Uninstall\MarkupNote"
!define DEFAULT_DIR "$LOCALAPPDATA\Programs\MarkupNote"
InstallDir "${DEFAULT_DIR}"
Var ExistingDir
RequestExecutionLevel user
SetCompressor zlib
ShowInstDetails nevershow
ShowUninstDetails nevershow
!define MUI_ABORTWARNING
!define MUI_DIRECTORYPAGE_TEXT_TOP "마크업 노트를 설치할 폴더를 선택하세요. 새로 설치할 때는 비어 있는 폴더를 사용하세요."
!define MUI_PAGE_CUSTOMFUNCTION_LEAVE DirectoryLeave
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\MarkupNote.exe"
!define MUI_FINISHPAGE_RUN_TEXT "마크업 노트 실행"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"
Function .onInit
  SetShellVarContext current
  ReadRegStr $ExistingDir HKCU "${MARKUP_REG}" "InstallLocation"
  StrCmp $ExistingDir "" legacy
  IfFileExists "$ExistingDir\MarkupNote.exe" 0 legacy
  IfFileExists "$ExistingDir\Uninstall.exe" 0 legacy
  GetFullPathName $ExistingDir "$ExistingDir"
  StrCpy $INSTDIR $ExistingDir
  Return
legacy:
  StrCpy $ExistingDir ""
  ReadRegStr $0 HKCU "${MARKUP_REG}" "UninstallString"
  StrCmp $0 '"${DEFAULT_DIR}\Uninstall.exe"' 0 done
  IfFileExists "${DEFAULT_DIR}\MarkupNote.exe" 0 done
  IfFileExists "${DEFAULT_DIR}\Uninstall.exe" 0 done
  GetFullPathName $ExistingDir "${DEFAULT_DIR}"
  StrCpy $INSTDIR $ExistingDir
done:
FunctionEnd

Function CheckInstallDirectory
  ; Reject a path that would replace another installation's files or registration.
  StrCmp $INSTDIR "" invalid
  StrCpy $0 $INSTDIR 2 1
  StrCmp $0 ":\" 0 invalid
  ClearErrors
  GetFullPathName $INSTDIR "$INSTDIR"
  IfErrors invalid
  StrCmp $INSTDIR "" invalid
  StrCmp $ExistingDir "" checkEmpty
  StrCmp $INSTDIR $ExistingDir ok
  Push "이미 설치된 마크업 노트가 있습니다. 설치 위치를 바꾸려면 Windows 설정에서 기존 앱을 제거한 뒤 다시 설치하세요. 저장한 메모 파일은 제거되지 않습니다."
  Return
checkEmpty:
  ; Drives and system folders are not application directories.
  StrCpy $0 $INSTDIR 2
  StrCmp $INSTDIR "$0\" invalid
  StrCmp $INSTDIR "$0" invalid
  IfFileExists "$INSTDIR\*.*" 0 checkFile
  ClearErrors
  FindFirst $0 $1 "$INSTDIR\*"
  IfErrors invalid
loop:
  StrCmp $1 "." next
  StrCmp $1 ".." next
  StrCmp $1 "" done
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
checkFile:
  IfFileExists "$INSTDIR" invalid ok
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
  Call CheckInstallDirectory
  Pop $0
  StrCmp $0 "" +4
  MessageBox MB_OK|MB_ICONEXCLAMATION "$0" /SD IDOK
  SetErrorLevel 2
  Abort
  ClearErrors
  SetOutPath "$INSTDIR"
  IfErrors installFailed
  File /r "${PAYLOAD}/*"
  IfErrors installFailed
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  IfErrors installFailed
  CreateShortcut "$SMPROGRAMS\마크업 노트.lnk" "$INSTDIR\MarkupNote.exe"
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayName" "마크업 노트"
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayVersion" "${APP_VERSION}"
  WriteRegStr HKCU "${MARKUP_REG}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${MARKUP_REG}" "DisplayIcon" "$INSTDIR\MarkupNote.exe"
  WriteRegStr HKCU "${MARKUP_REG}" "InstallLocation" "$INSTDIR"
  Goto finish
installFailed:
  MessageBox MB_OK|MB_ICONEXCLAMATION "설치 폴더에 프로그램을 저장하지 못했습니다. 마크업 노트가 실행 중이면 종료한 뒤 다시 시도하세요." /SD IDOK
  SetErrorLevel 3
  Abort
finish:
SectionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\마크업 노트.lnk"
  DeleteRegKey HKCU "${MARKUP_REG}"
  !include "${DELETE_MANIFEST}"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
SectionEnd
