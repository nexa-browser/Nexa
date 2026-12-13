# Import depuis un autre navigateur (Nexa 3.12)

## Architecture

```
importer.js            Service de lecture, sans dépendance à Electron (testable avec Node seul)
  detect()             navigateurs installés → profils → comptages (favoris, historique 90 j, extensions, mots de passe)
  read(src, dir, what) favoris (arborescence), historique (N jours), 8 sites les plus visités, extensions, mots de passe
  parsePasswordCsv()   CSV de Chrome, Edge, Brave, Opera, Firefox, Safari, Bitwarden, 1Password…
  parseBookmarksHtml() fichier HTML « Netscape » exporté par n'importe quel navigateur
main.js                Fusion dans les données de Nexa + coffre de mots de passe + remplissage
  importBookmarks / importHistory / importShortcuts   sans doublons ; dossiers gardés dans le champ « folder »
  vault*                passwords.bin chiffré par safeStorage (DPAPI / Trousseau / libsecret), index site → identifiants en mémoire
  fillCredentials       remplit le formulaire depuis un monde isolé (les scripts du site ne voient pas la fonction)
  IPC nexa:             import-detect, import-preview, import-run, import-file, import-ext, pw-list, pw-reveal, pw-copy, pw-delete…
pages/import.*         Assistant (nexa://import ; ?first=1 au premier lancement)
pages/passwords.html   Gestion des mots de passe (nexa://passwords)
```

Les fichiers SQLite sont copiés dans un dossier temporaire avant lecture (le navigateur source peut les verrouiller),
puis ouverts avec `node:sqlite` (intégré à Electron 45 / Node 24). Rien n'est envoyé sur Internet, sauf la
réinstallation des extensions cochées depuis le Chrome Web Store.

## Emplacements des profils

| Navigateur | Windows | macOS (`~/Library/Application Support/`) | Linux |
|---|---|---|---|
| Chrome | `%LOCALAPPDATA%\Google\Chrome\User Data` | `Google/Chrome` | `~/.config/google-chrome` |
| Brave | `%LOCALAPPDATA%\BraveSoftware\Brave-Browser\User Data` | `BraveSoftware/Brave-Browser` | `~/.config/BraveSoftware/Brave-Browser` |
| Edge | `%LOCALAPPDATA%\Microsoft\Edge\User Data` | `Microsoft Edge` | `~/.config/microsoft-edge` |
| Opera | `%APPDATA%\Opera Software\Opera Stable` (profil unique) | `com.operasoftware.Opera` | `~/.config/opera` |
| Opera GX | `%APPDATA%\Opera Software\Opera GX Stable` | `com.operasoftware.OperaGX` | — |
| Vivaldi | `%LOCALAPPDATA%\Vivaldi\User Data` | `Vivaldi` | `~/.config/vivaldi` |
| Arc | `%LOCALAPPDATA%\Packages\TheBrowserCompany.Arc_*\LocalCache\Local\Arc\User Data` | `Arc/User Data` | — |
| Firefox | `%APPDATA%\Mozilla\Firefox` (+ `profiles.ini`) | `Firefox` | `~/.mozilla/firefox` (et variantes snap / flatpak) |

Fichiers lus dans un profil Chromium : `Bookmarks` (JSON), `History` (SQLite, table `urls`, dates en µs depuis 1601),
`Login Data` (SQLite, table `logins`), `Extensions/<id>/<version>/manifest.json`, `Preferences` / `Secure Preferences`
(`from_webstore`), et `Local State` à la racine (noms des profils, clé de chiffrement).
Firefox : `places.sqlite` (`moz_bookmarks`, `moz_places`, dates en µs depuis 1970).

## Mots de passe

| Système | Clé Chromium | Chiffrement |
|---|---|---|
| Windows | `Local State › os_crypt.encrypted_key`, protégée par DPAPI (session) | AES-256-GCM, préfixe `v10` |
| macOS | trousseau « *Navigateur* Safe Storage » (le système demande l'accord) | PBKDF2-SHA1 (1003 tours) → AES-128-CBC |
| Linux | libsecret (`v11`) ou « peanuts » (`v10`) | PBKDF2-SHA1 (1 tour) → AES-128-CBC |

Le préfixe `v20` (chiffrement lié à l'application, Chrome 127+) ne peut être ouvert que par Chrome lui-même :
ces mots de passe sont comptés comme « protégés » et l'assistant propose l'export CSV. Firefox chiffre avec NSS
(`key4.db`) : import par CSV uniquement.

## Tests

`NEXA_IMPORT_FAKE=<dossier>` remplace les emplacements réels par de faux profils Chrome et Firefox
(fabriqués par un script de test avec une clé DPAPI de test) : les tests ne lisent jamais les vraies données.
