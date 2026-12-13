# Traduction (Nexa 3.17)

Nexa traduit une sélection ou une page entière en français.

Rien ne part sur Internet avant un clic de l'utilisateur :
- clic sur l'icône de traduction de la barre d'adresse ;
- clic sur « Traduire » dans la pastille de sélection ;
- clic droit › Traduire ;
- commande vocale (« traduis cette page »).

## Fichiers

| Fichier | Rôle |
| --- | --- |
| `translate.js` | Moteurs interchangeables, découpage en lots, cache local |
| `translate-local.js` | Moteur « Sur ce PC » : démarre et arrête le fil de Bergamot |
| `translate-local-worker.js` | Fil de Bergamot (WebAssembly) : charge le modèle et traduit |
| `vendor/translate/` | Moteur Bergamot (`.js` + `.wasm`) et modèles (`models/enfr/`, non suivis par Git) |
| `translate-page.js` | Script de la page (monde isolé 1005) et détection de langue |
| `preload-tab.js` | Bulle de la sélection (racine fantôme fermée) |
| `main.js` | Branchement : barre d'adresse, Ctrl+K, clic droit, voix, réglages |
| `voice-commands.js` | « traduis cette page », « remets la page originale », « traduis ma sélection » |

## 1. Moteurs (`translate.js`)

Un moteur est un objet simple :

```js
{ id, label, remote, html, ready(cfg), translate(items, from, to, cfg) }
```

Ici, `items` est une liste de `{ text, html }`. Le moteur renvoie les textes traduits dans le même ordre.

- **libre** : un serveur [LibreTranslate](https://github.com/LibreTranslate/LibreTranslate), le sien ou une instance publique.
  - Les requêtes partent d'une session Electron à part (`nexa-translate`), en mémoire et sans cache.
  - Les en-têtes `Cookie`, `Referer`, `Origin`, `Accept-Language` et `Sec-CH-UA` sont retirés.
  - Le User-Agent est neutre, et les `Set-Cookie` de la réponse sont ignorés.
  - Cette session suit le VPN général s'il est actif.
- **local** (« Sur ce PC ») : Bergamot, le moteur de Firefox Translations, en WebAssembly.
  - Il tourne dans un fil `worker_threads` du processus principal : aucune requête réseau.
  - Le fil démarre à la première traduction (1 à 2 s) et s'arrête après 2 min sans travail, ou dès que la limite de RAM de Nexa est dépassée. Il occupe environ 100 Mo pendant qu'il tourne.
  - Langue livrée : anglais → français (modèle Mozilla de 25 Mo). Une langue s'ajoute en déposant son dossier dans `vendor/translate/models/` (voir le README de ce dossier). Sans modèle direct, il passe par l'anglais si les deux modèles sont présents (ex. `deen` + `enfr`).
  - Bergamot traite les balises inconnues comme des blocs : les repères `<gN>` passent en `<span data-g="N">` à l'aller, puis reviennent.
  - Un passage qui fait planter le moteur (« Aborted ») est isolé : le fil redémarre, le lot est repris passage par passage, et le passage fautif reste dans sa langue, sans être mis en cache.
- **fake** : moteur de test (`NEXA_TRANSLATE_FAKE=1`), sans aucune requête.

**Choix du moteur** (réglage « Automatique », par défaut) : « Sur ce PC » pour les langues dont le modèle est présent, sinon le serveur LibreTranslate s'il est indiqué. Sans aucun des deux, Nexa explique ce qui manque (« langue pas encore disponible hors ligne » ou « choisis un moteur »).

Le **cache** associe un texte source à sa traduction, pour chaque moteur et chaque paire de langues :
- clé : SHA-1 du texte source ;
- stockage : `userData/translate-cache.json`, 5 000 entrées au plus, les plus anciennes partent d'abord ;
- les onglets privés n'y écrivent rien ;
- on peut le vider dans Personnaliser › Système › Traduction.

Les **lots** comptent au plus 40 segments ou 4 500 caractères. Les doublons d'une page ne sont envoyés qu'une fois.

## 2. Traduction de page (`translate-page.js`, monde isolé 1005)

Le script ne crée ni ne supprime aucun élément. Les éléments, leurs écouteurs et leurs styles restent les mêmes, et la mise en page ne bouge pas.

1. **`collect()` découpe la page en segments.** Un segment est le texte en ligne d'un bloc (paragraphe, titre, cellule, élément de liste…).
   - Les éléments en ligne (`<a>`, `<b>`, `<span>`…) y deviennent des repères `<g0>…</g0>`.
   - Exemple : `Click <g0>here</g0> to continue` devient `Cliquez <g0>ici</g0> pour continuer`.
   - Sont ignorés (repère vide `<x></x>`, élément laissé tel quel) : `script`, `style`, `code`, `pre`, `textarea`, les champs, `svg`, `[translate=no]`, `.notranslate`, les zones modifiables, et tout élément sans lettres (références « [3] », images, ancres vides).
   - Seuls les blocs visibles (`checkVisibility`) sont pris, ceux proches de l'écran d'abord.
   - Les attributs `title`, `placeholder` et `alt` sont traduits aussi, par petits lots après le texte.
   - Le 1er lot est petit (24 passages, 2 500 caractères, ceux à l'écran d'abord) : le haut de la page change vite, le reste suit en arrière-plan.
2. **`apply()` remet la traduction dans la page.**
   - **Repères dans le même ordre** (cas le plus courant, ex. `the <g0>red</g0> car` → `la voiture <g0>rouge</g0>`) : la traduction est redistribuée dans les nœuds texte d'origine. Chaque morceau est repéré par son repère parent et par le repère qui le précède (`r|g3` : dans le bloc, après `</g3>`). Le premier nœud reçoit le texte, en gardant ses espaces de bord ; les suivants se vident. Quelques mots isolés entre deux liens que le moteur a fondus dans la phrase voisine (« of », « or ») sont effacés.
   - **Ordre changé** (paragraphe plein de liens, que le moteur réordonne ou répète) : les mêmes éléments sont remis dans l'ordre de la phrase traduite, à l'intérieur de leur bloc (`rebuild`), comme Firefox Translations. C'est réservé aux blocs « simples », c'est-à-dire sans sous-bloc ni texte déjà traité. Un repère répété ne réutilise l'élément qu'une fois, le reste devient du texte simple ; un élément oublié par le moteur est remis à la fin, tel quel. Une référence (« [3] ») reste collée au mot qui la précède.
3. **Le contenu ajouté est suivi.** Un `MutationObserver` signale le défilement infini ou un menu qui s'ouvre, et Nexa relance `collect()` toutes les 1,5 s tant que la page est traduite.
   - Si le site réécrit un texte déjà traduit, sa nouvelle version devient l'original.
4. **`restore()` remet l'ordre des éléments et chaque texte d'origine**, sauf les textes que le site a changés depuis. Vérifié sur Wikipédia : le texte de la page revient à l'identique.

La **détection de langue** (`detectLang`) se fait sans réseau :
- d'abord l'écriture (japonais, coréen, chinois, cyrillique, arabe, hébreu, grec, devanagari) ;
- sinon, les mots-outils fréquents (français, anglais, allemand, espagnol, italien, portugais, néerlandais) ;
- ensuite les indices du français (accents, élisions) ;
- enfin l'attribut `lang` de la page.

Elle tourne à chaque chargement. L'icône de traduction de la barre d'adresse n'apparaît que si la page n'est pas en français.

## 3. Bulle de la sélection (`preload-tab.js`)

La bulle est une racine fantôme fermée, en position fixe, à côté de la sélection.

- **Moteur en ligne** : une pastille « Traduire » apparaît d'abord, et le texte part seulement au clic.
- **Moteur « Sur ce PC »** : la traduction s'affiche directement (texte de moins de 600 caractères), puisque rien ne sort du PC.
- **Boutons** :
  - « Copier » passe par le presse-papiers de Nexa ;
  - « Écouter » demande à Piper (local) l'audio PCM 16 bits, joué dans la page.
- **Fermeture** : Échap, un clic ailleurs, ou un défilement si la pastille est seule.

## 4. Commandes

- **Barre d'adresse** : l'icône de traduction traduit la page, ou revient à l'original.
- **Ctrl+K** : « Traduire la page en français », « Traduire la sélection ».
- **Clic droit** :
  - sur une sélection : « Traduire « … » » ;
  - sur la page : « Traduire en français » ou « Afficher la page originale ».
- **Voix** :
  - « traduis cette page », « mets la page en français » ;
  - « remets la page originale », « annule la traduction » ;
  - « traduis ma sélection ».

## Tests (NEXA_SMOKE)

- **Étapes** : `trset:clé=valeur`, `translate`, `untranslate`, `trstate` (dont la mémoire du processus), `trclear` (vide le cache), `trstop` (arrête le moteur hors ligne), `trprobe`, `trclick:pill|copy|say|close`, `mutetab`, `winpos`.
- `NEXA_TR_DEBUG=1` affiche la durée de chaque lot (relevé, traduction, application) et la cause d'un arrêt de la traduction.
- **En test** :
  - « Copier » ne touche pas le presse-papiers de l'utilisateur ;
  - les fenêtres s'ouvrent sur l'écran secondaire, sans pouvoir prendre le focus (`NEXA_SMOKE_DISPLAY`, `NEXA_SMOKE_FOCUS`).
