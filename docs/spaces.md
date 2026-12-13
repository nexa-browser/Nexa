# Espaces de travail isolés (Nexa 3.13)

Plusieurs « vies numériques » dans la même fenêtre : chaque espace a ses propres onglets
(épinglés compris), cookies, localStorage, IndexedDB, cache et service workers.

## Sauvegarde (`settings.json` › `spaces`)

```jsonc
{
  "list": [                                   // 8 espaces au plus ; « perso » existe toujours, en premier
    { "id": "perso",  "name": "Perso",             "icon": "home", "color": "#8e8e93" },
    { "id": "cours",  "name": "Cours / Travail",   "icon": "book", "color": "#7d93b0" },
    { "id": "achats", "name": "Shopping / Achats", "icon": "bag",  "color": "#b8a17a" }
  ],
  "last": "cours",                            // espace rouvert au démarrage
  "auto": { "on": true, "space": "cours", "back": "perso" },   // bascule selon l'emploi du temps
  "saved": {                                  // onglets de chaque espace (rouverts paresseusement)
    "perso": { "tabs": [{ "url": "https://…", "title": "…", "favicon": "…", "pinned": true }], "active": 0 }
  },
  "trash": ["sp1x2y3z"]                       // partitions à effacer du disque au prochain démarrage
}
```

Icônes : `home, book, work, bag, game, music, chat, code, heart, star` (pages/space-icons.js).
Les espaces créés ensuite ont un identifiant `sp<horodatage base 36>`.

## Isolation

| Espace | Partition Chromium | Dossier |
|---|---|---|
| Perso | `persist:nexa` (celle d'avant : connexions et extensions conservées) | `Partitions/nexa` |
| autre | `persist:nexa-sp-<id>` | `Partitions/nexa-sp-<id>` |
| onglet privé | `nexa-private` (en mémoire), quel que soit l'espace | — |

`spaceSession(id)` crée la session à la première utilisation et lui applique tout ce que
reçoit la session principale (`setupSession`) : protocole `nexa://`, autorisations, téléchargements,
en-têtes de connexion Google, bloqueur de pubs, proxy du VPN s'il est actif.
`tabSession(tab)` choisit la session au montage de l'onglet (`WebContentsView`).
Les extensions Chrome restent dans l'espace Perso. Les favoris, l'historique, les mots de passe et les
notes de Nexa sont communs.

## Onglets par fenêtre

Chaque fenêtre a `W.space` (espace affiché) et `W.parked` (Map espace → { order, activeId }).
`switchSpace(id)` range les onglets affichés dans `W.parked`, sans les fermer (ils s'endorment ensuite
comme les autres onglets d'arrière-plan). Ensuite, il ressort les onglets rangés de l'espace demandé, ou
rouvre ceux enregistrés dans `saved`, ou un nouvel onglet. Un onglet déposé dans une fenêtre d'un autre
espace fait passer cette fenêtre dans l'espace de l'onglet (`joinWindow`), car un onglet ne peut pas
changer de session. Une nouvelle fenêtre hérite de l'espace de celle d'où elle vient.

## Interface et commandes

- **Barre des espaces** à gauche des onglets : un clic change d'espace, un clic droit ouvre le menu
  (nouvel espace, modifier, déconnecter un espace de tous les sites).
- **Liseré** de la couleur de l'espace sous la barre d'onglets, et contour de l'onglet actif (pas pour
  Perso, qui garde l'apparence habituelle).
- **nexa://spaces** : nom, icône, couleur, suppression, bascule automatique.
- **Ctrl+K** : « Espace : Cours / Travail »…
- **Voix** : « passe en mode Cours », « ouvre mon espace Travail », « espace perso ».
- **Clic droit sur un onglet** : « Épingler l'onglet », « Ouvrir dans un autre espace ».

## Emploi du temps

Toutes les 30 s, `courseNow()` lit le Planning (semaines A/B et inversion comprises, via
`pages/timetable-utils.js`). Un cours compte à partir de 5 min avant son début. Une pause de
30 min au plus entre deux cours compte comme du temps de cours. Nexa change d'espace seulement au
passage cours ↔ hors cours, ce qui laisse l'utilisateur libre entre-temps. À la fin des cours, Nexa
revient à l'espace « back » seulement si on est encore dans l'espace des cours.
