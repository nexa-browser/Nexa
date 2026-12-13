# Écran scindé et aperçu rapide « Peek » (Nexa 3.15)

## Écran scindé

Deux onglets s'affichent côte à côte dans la même fenêtre. Chaque page est une `WebContentsView` : `layout()`
place l'une à gauche et l'autre à droite, séparées de 12 px. La barre (`ui.js`) dessine dans les marges
libres l'en-tête de chaque panneau et la poignée centrale.

```
main.js   split = { a: onglet gauche, b: onglet droit, ratio }   ← un par fenêtre (sauvé avec le contexte)
          splitGeometry() → positions des deux pages (largeur mini 300 px)
          sendSplitLayout() → « split-layout » vers la barre (envoyé seulement si ça change)
          splitWith / unsplit / swapSplit / focusPane / toggleSplit / splitInternal / showSplitMenu
ui.js     renderSplit() : en-têtes, poignée, zone de dépôt ; glisser d'onglet vers la moitié droite
```

**Ouvrir**
- Clic droit sur un onglet → « Ouvrir en écran scindé avec l'onglet actif ».
- Glisser un onglet sur la moitié droite de la page : une zone en pointillés montre le résultat avant de lâcher.
- Bouton « Écran scindé » de la barre d'outils : à côté de l'onglet précédent, d'un nouvel onglet, d'un autre onglet, ou Bloc-notes / Planning à droite.
- Ctrl+Maj+E (avec l'onglet précédent), Ctrl+K « Écran scindé », ou à la voix : « écran scindé », « mets les notes à droite ».
- Clic droit sur un lien → « Ouvrir le lien en écran scindé ».

**Utiliser**
- **Poignée centrale** : on la glisse pour redimensionner ; un double-clic remet 50 / 50.
- **En-tête de chaque panneau** : titre, puis les boutons Permuter (Ctrl+Maj+X) et Détacher (revenir à un onglet normal). Le panneau de droite a aussi les boutons Bloc-notes et Planning.
- **Focus** : un clic dans une page la rend active. Son en-tête s'allume, et la barre d'adresse, Ctrl+F, Ctrl+R, le zoom et les commandes vocales s'appliquent à ce panneau. Ctrl+Maj+M passe à l'autre panneau.
- **Barre d'onglets** : les deux onglets se suivent et portent une petite icône « deux colonnes ». Cliquer sur l'un des deux réaffiche la paire.
- Si on ferme ou déplace un des deux onglets, l'autre reprend toute la place. Une vidéo en plein écran prend tout l'écran.

## Aperçu rapide (Peek)

- **Maj+clic sur un lien** ouvre la page dans une carte flottante (80 % de la fenêtre) au-dessus de l'onglet, sans nouvel onglet.
  - Chromium transforme un Maj+clic en « nouvelle fenêtre » sans options, alors qu'une vraie pop-up en a (taille…).
  - Le bloqueur de pop-ups passe avant l'aperçu.
- **Clic molette** : option dans Ctrl+K, « Clic molette : aperçu rapide ».
- **Clic droit sur un lien** → « Aperçu rapide du lien ».
- **Barre de la carte** : Copier l'adresse · Côte à côte · Ouvrir en onglet (Ctrl+Entrée) · Fermer (Échap, Ctrl+W ou clic sur le voile).
- **Ouvrir en onglet** garde la même page, sans la recharger (même défilement, même vidéo) : la vue de l'aperçu devient celle de l'onglet.
- L'aperçu utilise la session de l'onglet d'origine : même espace, même mode privé, bloqueur de pubs, identité du navigateur. Un lien qui veut une nouvelle fenêtre s'ouvre dans l'aperçu, mais une pop-up qui n'a pas été déclenchée par un clic est refusée.

Pour les tests (NEXA_SMOKE), ces étapes sont disponibles :
- écran scindé : `split`, `splitnotes`, `splitplanning`, `splitswap`, `splitratio:0.3`, `splittab:R,L`, `splitclick:L|R`, `splitstate` ;
- aperçu : `shiftclick:<css>`, `midclick:<css>`, `peek:<url>`, `peekstate`, `peektab`, `peeksplit`, `peekesc` ;
- capture : `shotall:<nom>`, qui enregistre toutes les vues visibles et leur position.
