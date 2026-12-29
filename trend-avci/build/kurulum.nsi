; Trend Avcı kurulumu: yönetici izni istemez, 1.2.0 ile aynı klasöre kurar, kasaya dokunmaz.
Unicode true
!include MUI2.nsh
Name "Trend Avcı"
OutFile "${CIKTI}"
InstallDir "$LOCALAPPDATA\Programs\TrendAvci"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ManifestDPIAware true
BrandingText "Trend Avcı ${SURUM}"
!define KAYIT "Software\Microsoft\Windows\CurrentVersion\Uninstall\TrendAvci"
!define MUI_ICON "${SIMGE}"
!define MUI_UNICON "${SIMGE}"
!define MUI_FINISHPAGE_RUN "$INSTDIR\TrendAvci.exe"
!define MUI_FINISHPAGE_RUN_TEXT "Trend Avcı'yı başlat"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Turkish"

; Program açıkken dosyası yazılamaz; kullanıcıdan kapatmasını iste.
!macro ACIK_MI on
Function ${on}AcikMi
  yeniden:
  IfFileExists "$INSTDIR\TrendAvci.exe" 0 tamam
  ClearErrors
  FileOpen $0 "$INSTDIR\TrendAvci.exe" a
  IfErrors 0 kapat
  MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Trend Avcı açık görünüyor. Programı kapatıp Yeniden Dene'ye bas." /SD IDCANCEL IDRETRY yeniden
  Abort
  kapat:
  FileClose $0
  tamam:
FunctionEnd
!macroend
!insertmacro ACIK_MI ""
!insertmacro ACIK_MI "un."

Section
  Call AcikMi
  SetOutPath "$INSTDIR"
  File /r "${KAYNAK}${AYRAC}*"
  ; 1.2.0'dan kalan, artık kullanılmayan dosyalar
  Delete "$INSTDIR\electron_wer.dll"
  Delete "$INSTDIR\LICENSE"
  Delete "$INSTDIR\version"
  WriteUninstaller "$INSTDIR\Kaldir.exe"
  CreateShortCut "$DESKTOP\Trend Avcı.lnk" "$INSTDIR\TrendAvci.exe"
  WriteRegStr HKCU "${KAYIT}" "DisplayName" "Trend Avcı"
  WriteRegStr HKCU "${KAYIT}" "DisplayVersion" "${SURUM}"
  WriteRegStr HKCU "${KAYIT}" "Publisher" "Trend Avci"
  WriteRegStr HKCU "${KAYIT}" "DisplayIcon" "$INSTDIR\TrendAvci.exe"
  WriteRegStr HKCU "${KAYIT}" "UninstallString" '"$INSTDIR\Kaldir.exe"'
  WriteRegDWORD HKCU "${KAYIT}" "NoModify" 1
  WriteRegDWORD HKCU "${KAYIT}" "NoRepair" 1
SectionEnd

Section Uninstall
  Call un.AcikMi
  !include "${SILINECEK}"
  Delete "$INSTDIR\Kaldir.exe"
  RMDir "$INSTDIR"
  Delete "$DESKTOP\Trend Avcı.lnk"
  DeleteRegKey HKCU "${KAYIT}"
SectionEnd
