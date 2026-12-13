# Assistant vocal : commandes ajoutées en 3.19.0

L'assistant reste à règles fixes (`voice-commands.js`), sans IA générative. Les phrases ci-dessous s'ajoutent à celles de [voice-page.md](voice-page.md).

## Musique et vidéos, dans n'importe quel onglet

Nexa interroge chaque onglet ouvert pour savoir s'il contient une vidéo ou une musique, et si elle joue. Il agit sur celui qui joue, même s'il n'est pas affiché. Le code est dans `main.js` : `mediaControl`, `MEDIA_PROBE`.

| Phrase | Effet |
| --- | --- |
| « mets pause », « mets la musique en pause », « arrête la musique » | met en pause ce qui joue (tous les onglets qui font du son) |
| « mets YouTube en pause », « pause Spotify » | seulement ce site |
| « reprends », « relance la musique », « continue », « lance la vidéo » | relance ce que l'assistant a mis en pause, sinon le dernier média de l'onglet récent |
| « relance YouTube » | relance l'onglet YouTube ; s'il dormait, il est réaffiché |
| « chanson suivante », « passe à la suivante », « musique précédente » | bouton suivant/précédent de YouTube, YouTube Music, Spotify, Deezer, SoundCloud ; sinon la touche multimédia du PC |
| « qu'est-ce qui joue ? », « c'est quoi cette musique ? » | site et titre (métadonnées du lecteur) |
| « coupe le son de YouTube », « remets le son de YouTube » | coupe ou rend le son de l'onglet (pas celui du PC) |
| « coupe le son de cet onglet », « coupe le son des autres onglets » | onglet actif, ou tous les autres |
| « montre-moi la vidéo », « retourne sur la musique » | affiche l'onglet qui joue |

Si rien ne joue dans Nexa, « pause » et « reprends » envoient la touche multimédia du PC, pour Spotify ou VLC par exemple. « Mets la vidéo en pause » répond plutôt « Aucune vidéo ne joue dans Nexa ». « Suivant » tout seul reste « page suivante » quand rien ne joue. « Joue Daft Punk sur YouTube » reste une recherche, et « lance YouTube » ouvre le site.

## Aide et capacités

- **Aide générale** : « qu'est-ce que tu sais faire ? », « à quoi tu sers ? ».
- **Aide par thème** : « aide musique », « que peux-tu faire avec les onglets ? », « quelles commandes pour le PC ? ». Thèmes : musique, onglets, page, PC, quotidien, organisation, navigateur.
- **« Tu sais faire X ? »** : « tu sais traduire une page ? », « est-ce que tu sais envoyer un SMS ? ». Réponse « oui » avec la phrase à dire, ou « non » pour les messages, appels, achats et conversation libre.
- **« Tu es une IA ? »** : réponse honnête.
- **Petites phrases** : « répète », « comment ça va ? ».
- **Politesse** : « tu peux mettre la musique en pause s'il te plaît » devient « mets la musique en pause » (infinitif → impératif, formules de politesse retirées).

## Onglets, favoris, page

- **Combien d'onglets** : « combien d'onglets ? » (ouverts, endormis, qui jouent du son).
- **Aller sur un onglet** : « va sur l'onglet GitHub », « retourne sur Wikipédia », sans en rouvrir un.
- **Gérer les onglets** :
  - « rouvre l'onglet fermé », « duplique l'onglet », « épingle l'onglet », « relance la page » ;
  - « ferme les autres onglets », qui demande une confirmation avant de fermer.
- **Favoris** : « ajoute aux favoris » et « retire des favoris » (sans doublon).
- **Pages de Nexa** : « ouvre l'historique », « ouvre mes favoris », « ouvre mes téléchargements », « ouvre mes mots de passe ».
- **Page actuelle** : « copie le lien », « fais une capture d'écran », « c'est quoi ce site ? ».

## Mémoire

- **Combien de mémoire** : « combien de mémoire tu utilises ? ».
- **Libérer** : « libère la mémoire », « endors les onglets ».
- **Mode Performance** : « active le mode Performance », « désactive le mode Performance ».

## Petits outils

- **Hasard** : « pile ou face », « lance un dé », « lance deux dés », « choisis un nombre entre 1 et 50 », « choisis entre pizza et sushis ».
- **Compte à rebours** : « combien de jours avant Noël ? », aussi le Nouvel An, la Saint-Valentin, Halloween, le 14 Juillet, la Fête de la musique.
- **Dates** : « quel jour on sera demain ? », « on est en quelle semaine ? ».

## Tests

- **Sans Nexa** : script de test avec un faux navigateur (`ctx` simulé) qui appelle `handle()` et liste les actions déclenchées.
- **Dans Nexa** : étapes `say:<phrase>` ; `MEDIA` liste les onglets avec média.
- **PC protégé** : pendant les tests (`NEXA_SMOKE`), les commandes du PC qui changent quelque chose (touches multimédia, son, luminosité, veille…) sont simulées, sauf avec `NEXA_SMOKE_PC=1`.
