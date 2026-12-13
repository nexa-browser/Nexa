# « Hey Nexa » : actions dans la page (Nexa 3.14)

Sans IA ni cloud : Whisper (local) transcrit, des règles fixes reconnaissent l'intention, un script
analyse le DOM de la page, et Piper (local) lit une réponse courte.

## Architecture

```
voice-commands.js   pageCommand(t, raw, ctx)  intentions en français → ctx.page(action, arg) + réponse pour Piper
main.js             pageAction(action, arg)   exécute dans l'onglet actif (monde isolé 1003)
                    findForVoice              Ctrl+F de Nexa rempli, attend le compte final (found-in-page)
                    savePageToNotes           titre + adresse nettoyée + 3 phrases clés → notes du jour
                    pictureInPicture(mode)    on / off / bascule (Alt+P)
page-actions.js     readerScript, extractScript, videoScript, notePageScript   (scripts envoyés dans la page)
                    cleanUrl, keySentences                                      (côté Nexa, testables avec Node)
```

Sécurité des scripts dans la page :
- **monde isolé** : le site ne voit ni nos fonctions ni nos variables, et ne peut pas les remplacer ;
- **arguments en JSON** : ils ne sont jamais collés dans le code ;
- **pas d'`innerHTML`** : le mode lecture recrée chaque élément autorisé et ne garde que les liens et images http(s) ;
- **shadow DOM fermé** : il contient le mode lecture et la fenêtre des prix. Ces vues sont stylées par une feuille construite (`adoptedStyleSheets`) et marchent donc sur les sites à CSP stricte ou avec Trusted Types (YouTube).

## Intentions reconnues (variantes)

| Action | Exemples de phrases | Réponse (Piper) |
|---|---|---|
| Mode lecture | « nettoie la page », « mode lecture », « vue lecture », « enlève les distractions » / « quitte le mode lecture », « page normale » | « Mode lecture. 4 minutes de lecture. » |
| Ctrl+F | « cherche le mot énergie sur la page », « où est « prix réduit » sur cette page ? », « combien de fois apparaît Paris », « Ctrl F budget » | « 6 résultats trouvés. » / « Aucun résultat pour « … » sur cette page. » |
| Prix | « montre-moi les prix », « quels sont les prix », « combien ça coûte » | « 4 prix trouvés, de 9 euros 99 à 1299 euros. » |
| Liens / images | « montre-moi les liens de la page », « affiche les images » | « Voici 24 liens. » |
| Mini-lecteur | « mets la vidéo en mini-lecteur », « image dans l'image » / « sors du mini-lecteur » | « Mini-lecteur activé. » |
| Avancer / reculer | « avance de 30 secondes », « recule de 10 secondes », « avance la vidéo d'une minute », « rembobine », « recommence la vidéo » | « J'avance de 30 secondes. » / « C'est un direct : impossible… » |
| Vitesse | « vitesse 1.5x », « vitesse un virgule cinq », « double vitesse », « accélère », « ralentis », « vitesse normale » | « Vitesse 1,5. » |
| Pause / lecture | « mets la vidéo en pause », « arrête la vidéo », « reprends la vidéo » | « Vidéo en pause. » |
| Notes | « sauvegarde cette page dans mes notes », « enregistre la page », « ajoute cette page à mes notes » | « C'est noté : « Titre » est dans tes notes du jour. » |

Ces règles passent avant les commandes générales. Ainsi, « recule de 10 secondes » ne fait pas « page
précédente », et « cherche X sur la page » ne lance pas de recherche web. « Recule » seul, « cherche X »
et « lecture » (musique) gardent leur sens habituel.

## Détails

- **Mode lecture**, inspiré de Readability :
  - chaque paragraphe donne des points à son parent, à son grand-parent et à son arrière-grand-parent ;
  - les classes `article/content/post…` comptent en plus, les classes `nav/sidebar/ad/cookie/share/newsletter…` en moins ;
  - un bloc qui contient surtout des liens est pénalisé ;
  - on ajoute ensuite les éléments voisins de l'article qui en font partie ;
  - l'affichage occupe tout l'écran : typographie serif 19 px, largeur 680 px, boutons A−/A+, Échap pour sortir ;
  - les couleurs suivent le thème clair ou sombre.
- **Prix** :
  - Nexa garde l'élément le plus précis dont le texte court est un prix (€, $, £, CHF, formats « 1 299,00 € », « €9.99 », « 12€99 ») ;
  - sont ignorés les éléments cachés ou `aria-hidden`, et les montants à 0 ;
  - le nom du produit vient du titre ou du lien de la « carte » qui contient le prix ;
  - un prix barré (`<del>`, `line-through`) est noté « ancien prix » ;
  - si aucun prix n'est visible, Nexa lit les données schema.org (`ld+json`) ;
  - un clic sur une ligne fait défiler la page jusqu'au prix et l'entoure un instant.
- **Vidéo** : Nexa contrôle celle qui joue, sinon la plus grande. Le mini-lecteur passe par l'action Alt+P, qui demande un geste utilisateur.
- **Notes** :
  - l'adresse est l'URL canonique si elle est sur le même site, sans `utm_*`, `fbclid`, `gclid`, `msclkid`, `si`, `/ref=` d'Amazon, `#:~:text=`… ;
  - les 3 phrases clés sont les premières phrases substantielles (description, puis paragraphes), ou le texte sélectionné ;
  - le titre perd son suffixe « | Nom du site ».
- **Ctrl+K** propose aussi « Mode lecture », « Prix / Liens / Images de la page » et « Enregistrer la page dans mes notes ».
