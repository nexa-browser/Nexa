# Traduction hors ligne (Bergamot)

- `bergamot-translator-worker.js` / `.wasm` : moteur de traduction de Firefox Translations, version 0.4.9 du paquet npm `@browsermt/bergamot-translator` (sous-dossier `worker/`). Licence MPL-2.0 : https://github.com/browsermt/bergamot-translator
- `models/enfr/` : modèle anglais → français de Mozilla (Licence MPL-2.0 : https://github.com/mozilla/firefox-translations-models). Ce dossier n'est pas suivi par Git : `scripts/fetch-vendor.js` le télécharge depuis https://storage.googleapis.com/bergamot-models-sandbox/0.3.3/enfr/ et vérifie l'empreinte SHA-256 de chaque fichier.

Pour ajouter une langue, placez un dossier `models/<source><cible>` (ex. `deen` + `enfr` pour l'allemand, en passant par l'anglais) avec ses fichiers `model.*.bin`, `lex.*.bin` et `vocab*.spm`.
