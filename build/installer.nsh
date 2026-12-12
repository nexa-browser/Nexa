; Nexa — à la désinstallation, retire l'inscription comme navigateur (faite par Nexa dans HKCU au premier lancement)
!macro customUnInstall
  DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Nexa"
  DeleteRegKey HKCU "Software\Classes\NexaURL"
  DeleteRegKey HKCU "Software\Classes\NexaHTML"
  DeleteRegValue HKCU "Software\RegisteredApplications" "Nexa"
!macroend
