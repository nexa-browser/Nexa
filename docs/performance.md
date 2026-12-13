# Mémoire de Nexa et mode Performance

## Où part la RAM (mesures du 13/12/2026)

Mesure : ensemble de travail privé de chaque processus, comme le Gestionnaire des tâches (étape de test `memmap`). Windows 11, Nexa en développement, fenêtre sur l'écran secondaire.

| Situation | Normal | Mode Performance |
| --- | --- | --- |
| Démarrage (accueil seul, après 12 s) | 687 Mo | 370 Mo |
| YouTube → Wikipédia, puis GitHub dans un 2ᵉ onglet | 1 041 Mo | 736 Mo |
| Même chose, 45 s plus tard | — | 350 Mo (un seul onglet) |

Les plus gros postes :

1. **Whisper, pour « Hey Nexa » : ≈ 290 Mo, en permanence.** Pour entendre le mot d'éveil, Nexa garde la reconnaissance vocale chargée et le micro ouvert. S'y ajoutent les services de capture et d'audio de Chromium (≈ 27 Mo). La mémoire réservée par Whisper est de 846 Mo, mais il n'en occupe vraiment qu'environ 290.
2. **Les pages : 60 à 300 Mo chacune.** YouTube, GitHub et les sites riches pèsent le plus. Un onglet inactif est endormi après 10 min, ou 3 min s'il dépasse 450 Mo.
3. **Une page quittée reste en mémoire 30 à 60 s quand elle a un « service worker »** (YouTube : ≈ 270 Mo). Le service worker garde le processus de la page vivant jusqu'à ce que Chromium l'arrête. Ce n'est pas une fuite.
4. **Le processus principal : ≈ 260 Mo au démarrage**, puis ≈ 80 Mo après une minute : chargement du bloqueur de pubs, des listes de sites dangereux, de l'historique.
5. **Le processus graphique (GPU) : 40 à 130 Mo**, selon les pages et les vidéos.
6. **Le moteur de traduction hors ligne : ≈ 100 Mo** pendant qu'il traduit. Il s'arrête ensuite après 2 min.
7. **La mesure de mémoire elle-même : un PowerShell de ≈ 30 Mo**, lancé toutes les minutes tant que l'accueil est affiché.

## Mode Performance

Il garde l'essentiel du navigateur : les pages, les onglets, le bloqueur de pubs (il allège les pages), la sécurité, le VPN, les mots de passe et la traduction à la demande. Il retire ce qui tourne en plus.

**Tout de suite :**
- l'assistant vocal est coupé : Whisper, la voix Piper et le micro de « Hey Nexa ». Le bouton micro est masqué ;
- les bruitages sont coupés, ainsi que l'animation d'ouverture ;
- les onglets inactifs sont endormis après 3 min (1 min s'ils dépassent 250 Mo) ;
- la palette Ctrl+K est libérée 15 s après fermeture (au lieu de 3 min) ;
- la traduction hors ligne est libérée 20 s après usage (au lieu de 2 min) ;
- la vraie mesure de mémoire n'a lieu que toutes les 5 min, et son PowerShell s'arrête aussitôt.

**Au démarrage suivant** (options de Chromium qui ne changent qu'au lancement, lues dans `settings.json` avant le démarrage) :
- plus de cache « précédent / suivant » (`BackForwardCache`) ;
- plus de préchargement de pages par les règles de spéculation (`Prerender2`, `SpeculationRulesPrefetchFuture`).

**Où l'activer :**
- le bouton éclair dans la barre mémoire de l'accueil ;
- Personnaliser › Système › Mode Performance, avec un bouton « Redémarrer » quand une partie attend le redémarrage ;
- Ctrl+K › « Mode Performance ».

À l'activation, Nexa mesure la mémoire avant et après, et l'annonce (ex. « Mode Performance · 299 Mo libérés »).

## Tests

- **Étapes** : `perf:on`, `perf:off`, `memmap` (RAM par processus, avec la page ou le service qui tourne dedans, et les service workers actifs), `pref:clé=valeur`.
- Un profil de test qui démarre en mode Performance : écrire `{"perf":true}` dans `<NEXA_SMOKE>/profile/settings.json` avant le lancement.
