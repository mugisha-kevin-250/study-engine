!macro customInit
  MessageBox MB_YESNO|MB_ICONINFORMATION "Study Engine Desktop includes a visible, consent-based practical assessment monitor. During an assessment, the student must separately review the notice, explicitly consent, and select the screen before monitoring starts. The monitor displays a blue screen-corner indicator and an always-on-top Stop & Submit control. Do you agree to install this monitoring component?" IDYES +2
  Abort
!macroend
