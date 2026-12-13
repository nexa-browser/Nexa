# Protection et vie privée (Nexa 3.16)

Trois protections automatiques, sans rien à régler. Pour un site donné, on peut les régler en cliquant sur
le cadenas de la barre d'adresse.

## 1. Rejet automatique des bannières de cookies (`cookie-reject.js`)

À chaque page, `main.js` lance le moteur dans le **monde isolé 1004** à l'événement `dom-ready`. Les scripts
du site ne le voient pas. Il surveille la page pendant 12 s (MutationObserver), car beaucoup de bandeaux
arrivent après le chargement.

1. **Règles par gestionnaire** (dans l'esprit de Consent-O-Matic / autoconsent) : OneTrust, Didomi, Cookiebot,
   Usercentrics (shadow DOM), Quantcast, TrustArc, Axeptio, tarteaucitron, CookieYes, Complianz, iubenda,
   Google Funding Choices, Klaro, Osano, Borlabs, consentmanager, Termly, Evidon, Commanders Act,
   Sourcepoint, Shopify, Amazon, Sirdata, Ketch. Chaque règle comprend :
   - la détection du bandeau ;
   - les boutons de refus ;
   - si besoin, « Personnaliser » puis « Tout refuser » ;
   - le conteneur à masquer ;
   - les classes qui bloquent le défilement.
2. **Détection générique** :
   - on cherche un bloc qui parle de cookies (id ou classe cookie/consent/gdpr/rgpd, `role=dialog`, `aria-modal`) ;
   - on y cherche un bouton dont le texte entier est un refus (« Tout refuser », « Continuer sans accepter », « Refuser les cookies optionnels », « Reject all », « Only necessary », « Alle ablehnen »…) ;
   - les textes sont comparés sans accents ni ponctuation ;
   - **Nexa ne clique jamais sur « Accepter »**, sauf « Accepter uniquement les cookies nécessaires ».
3. **Aucun bouton de refus** (mur de cookies, par exemple) : le bandeau flottant est masqué, et aucun consentement n'est donné.
4. **Défilement rétabli** :
   - les classes de blocage sont retirées (`didomi-popup-open`, `ot-overflow-hidden`, `modal-open`…) ;
   - les `overflow: hidden` posés par le bandeau sont retirés, et un `body { position: fixed }` est annulé (la position de lecture revient) ;
   - si la page reste bloquée alors qu'elle est plus haute que la fenêtre, `overflow-y: auto !important` est appliqué.

**Iframes de consentement** (Sourcepoint, TrustArc, consent.google…) : le moteur y est lancé à
`did-frame-finish-load`, avec `webFrameMain.executeJavaScript`, et ne fait que cliquer sur le refus.

**Compteur** : au plus une bannière par page. Le total s'affiche sur la carte sécurité de l'accueil
(« N bannières cookies refusées »). On peut couper le refus automatique pour un site (menu du cadenas),
ou partout (Ctrl+K « Refus automatique des cookies »).

## 2. Anti-empreinte (`preload-tab.js`)

1. **La graine** : au début de chaque page web, le préchargement demande une graine à Nexa (`ipcRenderer.sendSync('nexa-fp')`).
   - Elle est calculée ainsi : `HMAC-SHA256(secret tiré au démarrage, domaine du site)`.
   - Même site et même session donnent le même bruit : les relectures concordent, et les sites qui vérifient la stabilité ne voient rien.
   - Un autre site ou un redémarrage de Nexa donnent une autre empreinte.
   - La graine vaut 0 si la protection est coupée, globalement ou pour ce site.
2. **Le script** : il est injecté dans le monde de la page avec `contextBridge.executeInMainWorld({ func, args: [seed] })`, avant les scripts du site.
3. **Les fonctions remplacées** : chacune est un `Proxy` de l'originale.
   - Son nom et son nombre d'arguments sont conservés.
   - `Function.prototype.toString` renvoie `function toDataURL() { [native code] }`.
   - bot.sannysoft.com : 0 échec.
4. **Seules les lectures sont bruitées** :
   - `toDataURL`, `toBlob`, `OffscreenCanvas.convertToBlob` : une copie bruitée est encodée, le canevas affiché ne change pas ;
   - `getImageData` (2D et Offscreen), `readPixels` (WebGL 1 et 2) : quelques pixels visibles changent de ±1 sur un canal (6 à 48 pixels selon la taille) ;
   - `AudioBuffer.getChannelData` / `copyFromChannel` : bruit d'environ 1e-7 (inaudible), une seule fois par tampon et par canal ;
   - `AnalyserNode.getFloatFrequencyData` : bruit d'environ 1e-4 dB ;
   - les lectures de moins de 64 pixels ne sont pas touchées (pipettes, détection de clic dans les jeux).
5. **Iframes de même origine** : `contentWindow` et `contentDocument` appliquent la même protection à la fenêtre du cadre.

## 3. VPN par site (split tunneling, `vpn.js`)

1. **Les règles** : `settings.vpnRules = { "mabanque.fr": "direct", "example.org": "tor", "site.com": "warp" }`.
   - La clé est le domaine enregistrable, et la règle vaut aussi pour ses sous-domaines.
   - On les règle depuis le cadenas de la barre d'adresse ou avec Ctrl+K.
   - Un petit point sur le cadenas signale une règle : orange pour WARP, violet pour Tor, cercle vide pour direct.
2. **Les tunnels** : un seul processus par type (WARP, Proton, Tor), partagé entre le VPN général et les règles.
   - Le tunnel d'une règle démarre à la première visite du site (`want()`, à `did-start-navigation`).
   - Un tunnel est arrêté dès que plus rien ne l'utilise.
3. **Le routage** :
   - sans règle : le proxy unique d'avant (ou une connexion directe) ;
   - avec des règles : un script PAC (`data:application/x-ns-proxy-autoconfig;base64,…`) appliqué à toutes les sessions (normale, privée, espaces).

     ```js
     function FindProxyForURL(url, host) {
       // adresses locales (localhost, 10.*, 192.168.*, *.local…) : toujours en direct
       // domaine → règle, en remontant les sous-domaines : "SOCKS5 127.0.0.1:<port du tunnel>" ou "DIRECT"
       // sinon : le VPN général (ou DIRECT)
     }
     ```
4. **Aucune fuite** : tant que le tunnel d'une règle n'est pas prêt, le domaine reçoit `SOCKS5 127.0.0.1:9`, une adresse fermée.
   - La page échoue, au lieu de partir en direct.
   - Dès que le tunnel est prêt, les pages qui l'attendaient se rechargent.
   - Avec SOCKS5, les noms de domaine sont résolus par le tunnel (pas de fuite DNS).
5. **WebRTC** : `disable_non_proxied_udp` sur les onglets dont le site passe par un tunnel.

Pour les tests (NEXA_SMOKE) :
- `NEXA_VPN_FAKE=1` remplace les tunnels par de faux serveurs SOCKS5 locaux qui notent chaque destination (`FAKE-SOCKS`), et fait pointer `*.nexa-test` vers le site de test local ;
- étapes disponibles : `siterule:domaine=warp|tor|direct|auto`, `routes`, `cookies`.
