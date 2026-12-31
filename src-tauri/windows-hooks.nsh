!macro NSIS_HOOK_PREINSTALL
  ; Le versioni precedenti installavano l'eseguibile come rommat-tv.exe.
  Delete "$INSTDIR\rommat-tv.exe"
!macroend

!macro NSIS_HOOK_POSTINSTALL
!macroend

!macro NSIS_HOOK_PREUNINSTALL
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
!macroend
