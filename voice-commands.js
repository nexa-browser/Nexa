'use strict';
// Nexa — interprétation des commandes vocales (en français).

const norm = (s) => String(s || '')
  .normalize('NFD').replace(/[̀-ͯ]/g, '')
  .toLowerCase().replace(/[’`]/g, "'").replace(/[.,!?;:«»"()]/g, ' ')
  .replace(/-/g, ' ').replace(/\s+/g, ' ').trim();

const SITES = [
  [/^(you ?tube|youtub)/, 'https://www.youtube.com/'],
  [/^twitch/, 'https://www.twitch.tv/'],
  [/^git ?hub/, 'https://github.com/'],
  [/^(claude|cloud)$/, 'https://claude.ai/'],
  [/^(g ?mail|mes mails|mes e ?mails|ma boite mail|mail)/, 'https://mail.google.com/'],
  [/^google drive|^drive/, 'https://drive.google.com/'],
  [/^google maps|^maps|^la carte/, 'https://www.google.com/maps'],
  [/^google$/, 'https://www.google.com/'],
  [/^wiki/, 'https://fr.wikipedia.org/'],
  [/^amazon/, 'https://www.amazon.fr/'],
  [/^netflix/, 'https://www.netflix.com/'],
  [/^discord/, 'https://discord.com/app'],
  [/^insta/, 'https://www.instagram.com/'],
  [/^(twitter|x)$/, 'https://x.com/'],
  [/^reddit/, 'https://www.reddit.com/'],
  [/^spotify/, 'https://open.spotify.com/'],
  [/^deezer/, 'https://www.deezer.com/'],
  [/^le ?bon ?coin/, 'https://www.leboncoin.fr/'],
  [/^stack ?overflow/, 'https://stackoverflow.com/'],
  [/^(chat ?gpt|chat gpt)/, 'https://chatgpt.com/'],
  [/^le monde/, 'https://www.lemonde.fr/'],
  [/^mdn/, 'https://developer.mozilla.org/fr/'],
  [/^tik ?tok/, 'https://www.tiktok.com/'],
  [/^facebook/, 'https://www.facebook.com/'],
  [/^linkedin/, 'https://www.linkedin.com/'],
  [/^(sncf|sncf connect|la sncf|train|trains)/, 'https://www.sncf-connect.com/'],
  [/^doctolib/, 'https://www.doctolib.fr/'],
  [/^pronote/, 'https://www.index-education.com/fr/pronote-info191-demo.php'],
  [/^(ameli|la secu|securite sociale)/, 'https://www.ameli.fr/'],
  [/^(impots|les impots|impot)/, 'https://www.impots.gouv.fr/'],
  [/^(caf|la caf)$/, 'https://www.caf.fr/'],
  [/^(la poste|laposte)/, 'https://www.laposte.fr/'],
  [/^(outlook|hotmail|mes mails outlook)/, 'https://outlook.live.com/mail/'],
  [/^(vinted)/, 'https://www.vinted.fr/'],
  [/^(cdiscount)/, 'https://www.cdiscount.com/'],
  [/^(fnac)/, 'https://www.fnac.com/'],
  [/^(darty)/, 'https://www.darty.com/'],
  [/^(boulanger)/, 'https://www.boulanger.com/'],
  [/^(decathlon)/, 'https://www.decathlon.fr/'],
  [/^(ikea)/, 'https://www.ikea.com/fr/fr/'],
  [/^(allocine|allo cine)/, 'https://www.allocine.fr/'],
  [/^(booking)/, 'https://www.booking.com/'],
  [/^(airbnb)/, 'https://www.airbnb.fr/'],
  [/^(deepl)/, 'https://www.deepl.com/translator'],
  [/^(google traduction|traducteur|google translate)/, 'https://translate.google.fr/'],
  [/^(meteo france)/, 'https://meteofrance.com/'],
  [/^(france ?info)/, 'https://www.francetvinfo.fr/'],
  [/^(le figaro|figaro)/, 'https://www.lefigaro.fr/'],
  [/^(l ?equipe|lequipe)/, 'https://www.lequipe.fr/'],
  [/^(prime video|amazon prime)/, 'https://www.primevideo.com/'],
  [/^(disney|disney plus|disney\+)/, 'https://www.disneyplus.com/'],
  [/^(canal|canal plus|mycanal)/, 'https://www.canalplus.com/'],
  [/^(steam)/, 'https://store.steampowered.com/'],
  [/^(epic games)/, 'https://store.epicgames.com/fr/'],
  [/^(whatsapp)/, 'https://web.whatsapp.com/'],
  [/^(snapchat|snap)$/, 'https://www.snapchat.com/'],
  [/^(pinterest)/, 'https://www.pinterest.fr/'],
  [/^(google agenda|agenda google|calendar)/, 'https://calendar.google.com/'],
  [/^(google docs|docs)$/, 'https://docs.google.com/'],
  [/^(google photos|mes photos)/, 'https://photos.google.com/'],
  [/^(marmiton)/, 'https://www.marmiton.org/'],
  [/^(leclerc|e ?leclerc)/, 'https://www.e.leclerc/'],
  [/^(carrefour)/, 'https://www.carrefour.fr/'],
  [/^(auchan)/, 'https://www.auchan.fr/'],
  [/^(free|free mobile)$/, 'https://www.free.fr/'],
  [/^(orange)$/, 'https://www.orange.fr/'],
  [/^(sfr)$/, 'https://www.sfr.fr/'],
  [/^(bouygues)/, 'https://www.bouyguestelecom.fr/'],
];

const JOKES = [
  "Pourquoi les plongeurs plongent-ils toujours en arrière ? Parce que sinon, ils tombent dans le bateau.",
  "Que dit un informaticien quand il s'ennuie ? Je me fichier.",
  "Pourquoi le livre de maths est-il triste ? Parce qu'il a trop de problèmes.",
  "Quel est le comble pour un électricien ? De ne pas être au courant.",
  "Qu'est-ce qu'un crocodile qui surveille la pharmacie ? Un Lacoste garde.",
  "Pourquoi les oiseaux volent-ils vers le sud ? Parce que c'est trop loin à pied.",
  "C'est l'histoire d'un pingouin qui respire par les fesses. Un jour, il s'assoit… et il meurt.",
];

const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const GO = ["C'est parti.", 'Tout de suite.', "J'ouvre ça.", 'Voilà !', 'Et voilà.'];

// ───── Nombres dits en toutes lettres ─────
const WORD_NUM = { zero: 0, un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, neuf: 9, dix: 10, onze: 11, douze: 12,
  treize: 13, quatorze: 14, quinze: 15, seize: 16, vingt: 20, trente: 30, quarante: 40, cinquante: 50, soixante: 60, cent: 100 };
const numWord = (w) => (/^\d+$/.test(w) ? Number(w) : WORD_NUM[w] ?? NaN);

function parseDuration(t) {
  let sec = 0; let found = false;
  const re = /(\d+|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|quinze|vingt|trente|quarante|cinquante|soixante)\s*(secondes?|sec|minutes?|min|mn|heures?|h)\b/g;
  for (const x of t.matchAll(re)) {
    const n = numWord(x[1]); if (Number.isNaN(n)) continue;
    sec += n * (x[2].startsWith('h') ? 3600 : x[2].startsWith('m') ? 60 : 1); found = true;
  }
  if (found && /et demie/.test(t)) sec += /heure/.test(t) ? 1800 : 30;
  if (!found && /(un|une) quart d'?\s?heure/.test(t)) { sec = 900; found = true; }
  if (!found && /(une )?demi(e)? ?heure/.test(t)) { sec = 1800; found = true; }
  return found ? sec : 0;
}

// ───── Calculs ─────
function calculate(t) {
  let e = t.replace(/^(combien (font|fait|ca fait)|calcule|ca fait combien|combien ca fait|c'?\s?est combien)\s*/, '').replace(/\s*(ca fait combien|egal combien|font combien)\s*$/, '');
  e = e.replace(/\b(zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|onze|douze|treize|quatorze|quinze|seize|vingt|trente|quarante|cinquante|soixante|cent)\b/g, (w) => String(WORD_NUM[w]));
  e = e.replace(/(\d) (\d{3})\b/g, '$1$2').replace(/(\d),(\d)/g, '$1.$2')
    .replace(/racine carree (de |d')?\s*([\d.]+)/g, 'Math.sqrt($2)')
    .replace(/([\d.]+)\s*(pour ?cent|%)\s*(de|d')\s*([\d.]+)/g, '($1/100*$4)')
    .replace(/au carre/g, '**2').replace(/au cube/g, '**3').replace(/puissance/g, '**')
    .replace(/multiplie par|fois|\bx\b|×/g, '*').replace(/divise par|\bsur\b|÷/g, '/')
    .replace(/\bplus\b/g, '+').replace(/\bmoins\b/g, '-')
    .replace(/\s+/g, '');
  if (!e || !/\d/.test(e) || !/^[\d.+\-*/()]+$/.test(e.replace(/Math\.sqrt/g, ''))) return null;
  try {
    const v = Function(`"use strict";return (${e})`)();
    if (typeof v !== 'number' || !Number.isFinite(v)) return null;
    const r = Math.round(v * 10000) / 10000;
    return String(r).replace('.', ',');
  } catch { return null; }
}

let pending = null;   // question en attente de réponse (ex. « pour quelle ville ? »)

const DAY_NAMES = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];

function hourText(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const TT = require('./pages/timetable-utils');
let abSwap = false; // fourni par le contexte (préférence « inverser A/B »)
const coursesFor = (tt, date) => TT.coursesFor(tt, date, abSwap);
const subj = (tt, c) => tt.subjects[c.subject]?.short || c.subject;

function listJoin(items) {
  if (items.length <= 1) return items.join('');
  return items.slice(0, -1).join(', ') + ' et ' + items[items.length - 1];
}

function describeDay(tt, date, label, filter) {
  let list = coursesFor(tt, date);
  if (filter) list = list.filter(filter);
  const dayName = DAY_NAMES[date.getDay()];
  if (!list.length) {
    if (date.getDay() === 0 || date.getDay() === 6) return `${label}, c'est le week-end : pas cours ! Profites-en.`;
    return `${label}, tu n'as pas cours${filter ? ' sur ce créneau' : ''}.`;
  }
  // Fusionne les cours identiques qui se suivent (ex. 2 h de maths)
  const names = [];
  for (const c of list) { const n = subj(tt, c); if (names[names.length - 1] !== n) names.push(n); }
  const first = list[0];
  const last = list[list.length - 1];
  const wk = TT.weekLetter(tt, date, abSwap);
  return `${label} ${label.toLowerCase().includes(dayName) ? '' : dayName + ', '}${wk ? `semaine ${wk}, ` : ''}tu commences à ${hourText(first.start)} avec ${names[0]}`
    + (names.length > 1 ? `, puis ${listJoin(names.slice(1))}` : '')
    + `. Tu finis à ${hourText(last.end)}.`;
}

function resolveSite(target, shortcuts) {
  const t = norm(target).replace(/^(le site|la page|l'appli|l'application|le|la|les|mes|mon|ma)\s+/, '');
  for (const s of shortcuts || []) if (norm(s.title) === t) return s.url;
  for (const [re, url] of SITES) if (re.test(t)) return url;
  const dotted = t.replace(/\s+point\s+/g, '.').replace(/\s+/g, '');
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(dotted)) return 'https://' + dotted;
  return null;
}

// ───── Aide : ce que l'assistant sait faire, par thème ─────
const HELP_ALL = "Voici ce que je sais faire : ouvrir des sites et chercher sur le web ; mettre en pause ou relancer la musique et les vidéos, même dans un autre onglet ; gérer tes onglets et tes favoris ; régler le son et la luminosité ; lancer tes applis ; minuteurs, calculs, météo et heure ; lire, résumer ou traduire une page ; tes notes et ton emploi du temps ; le VPN et le mode Performance. Dis par exemple « aide musique » ou « que peux-tu faire avec les onglets ».";
const HELP = [
  [/(musique|chanson|morceau|video|media|lecture|youtube|spotify|deezer|son|film|playlist)/, "Pour la musique et les vidéos : « mets pause », « reprends », « chanson suivante », « qu'est-ce qui joue ? », « coupe le son de YouTube », « montre-moi la vidéo », « avance de 30 secondes », « vitesse 1,5 », « mini-lecteur ». Ça marche même si l'onglet n'est pas affiché."],
  [/(onglet|fenetre|favori|historique|telechargement)/, "Pour les onglets : « nouvel onglet », « ferme l'onglet », « rouvre l'onglet fermé », « va sur l'onglet GitHub », « duplique l'onglet », « épingle l'onglet », « combien d'onglets ? », « ferme les autres onglets ». Et aussi « ajoute aux favoris », « ouvre l'historique », « ouvre mes téléchargements »."],
  [/(page|site|article|tradu|lire|resum|texte|zoom|sombre|clair|capture|lien)/, "Dans une page : « lis la page », « résume la page », « traduis la page », « nettoie la page », « cherche … sur la page », « montre-moi les prix », « mode sombre », « zoom avant », « capture d'écran », « copie le lien », « c'est quoi ce site ? »."],
  [/(pc|ordi|ordinateur|volume|luminosite|ecran|appli|logiciel|jeu|batterie|veille)/, "Pour ton PC : « monte le son », « volume à 40 % », « baisse la luminosité », « lance Discord », « ouvre la calculatrice », « batterie ? », « verrouille le PC », « mets le PC en veille »."],
  [/(minuteur|timer|rappel|calcul|meteo|heure|date|jour|hasard|\bde\b|pile|outil)/, "Au quotidien : « minuteur 10 minutes », « rappelle-moi dans une heure », « combien font 12 fois 8 », « météo à Lyon », « quelle heure est-il ? », « combien de jours avant Noël ? », « pile ou face », « lance un dé », « choisis un nombre entre 1 et 50 »."],
  [/(note|cours|emploi du temps|planning|agenda|ecole)/, "Pour t'organiser : « note que … », « ouvre mes notes », « mon prochain cours », « quels cours demain ? », « ouvre le planning », « sauvegarde cette page dans mes notes »."],
  [/(memoire|ram|performance|vpn|tor|prive|securite|confidentialite|espace|scinde|navigateur)/, "Pour le navigateur : « combien de mémoire ? », « libère la mémoire », « active le mode Performance », « active le VPN », « passe par Tor », « onglet privé », « passe en mode Cours », « écran scindé »."],
];
// « Tu sais faire X ? » → oui avec un exemple, ou non
const CAN = [
  [/(envoie|envoyer|mail|message|sms|appel|appeler|telephon|whatsapp)/, "Non, je ne peux pas envoyer de messages ni passer d'appels. Je peux t'ouvrir Gmail ou Discord."],
  [/(achat|acheter|commande|payer|paie|reserv)/, "Non, je ne fais ni achats ni réservations. Je peux t'ouvrir le site, et tu gardes la main."],
  [/(discuter|parler|conversation|\bia\b|intelligence|reflechir|ecrire un|rediger|dessiner|chatgpt)/, "Pas vraiment : je ne suis pas une IA qui converse ou rédige. Je comprends des commandes précises, et pour le reste je cherche sur le web."],
  [/(pause|musique|chanson|video|youtube|spotify|morceau|son de)/, "Oui : dis « mets pause », « reprends » ou « chanson suivante », même si la musique joue dans un autre onglet."],
  [/tradu/, "Oui : « traduis la page », ou sélectionne un passage et dis « traduis la sélection ». Tout se fait sur ton PC."],
  [/resum/, "Oui : dis « résume la page »."],
  [/(lire|\blis\b|voix haute)/, "Oui : dis « lis la page », ou « lis la sélection »."],
  [/onglet/, "Oui : ouvrir, fermer, rouvrir, dupliquer, épingler ou retrouver un onglet. Dis « aide onglets » pour les phrases."],
  [/(volume|le son)/, "Oui : « monte le son », « baisse le son », « volume à 30 % » ou « coupe le son »."],
  [/luminosit/, "Oui : « baisse la luminosité » ou « luminosité à 70 % »."],
  [/(appli|logiciel|programme|jeu|steam|discord)/, "Oui : dis « lance » suivi du nom de l'application, par exemple « lance Discord »."],
  [/(minuteur|timer|alarme|reveil|rappel|chrono)/, "Oui : « minuteur 5 minutes » ou « rappelle-moi dans 20 minutes »."],
  [/calcul/, "Oui : « combien font 15 fois 12 » ou « 20 % de 80 »."],
  [/meteo/, "Oui : « quelle est la météo ? » ou « météo à Paris demain »."],
  [/(note|cours|emploi du temps|planning)/, "Oui : « note que … », « mon prochain cours » ou « ouvre le planning »."],
  [/(vpn|\btor\b|\bip\b)/, "Oui : « active le VPN », « passe par Tor » ou « coupe le VPN »."],
  [/(memoire|\bram\b|performance)/, "Oui : « combien de mémoire ? », « libère la mémoire » ou « active le mode Performance »."],
  [/(cherch|recherch|google|web|internet)/, "Oui : « cherche » suivi de ce que tu veux, ou « mets … sur YouTube »."],
  [/(capture|screenshot)/, "Oui : dis « fais une capture d'écran »."],
  [/favori/, "Oui : « ajoute aux favoris » ou « ouvre mes favoris »."],
  [/(zoom|sombre|clair|plein ecran)/, "Oui : « zoom avant », « mode sombre » ou « plein écran »."],
  [/(blague|rire|drole)/, "Oui : dis « raconte-moi une blague »."],
  [/(hasard|\bdes?\b|pile|choisi)/, "Oui : « pile ou face », « lance un dé » ou « choisis entre pizza et sushis »."],
];
// Infinitif → impératif (« tu peux mettre pause » → « mets pause »)
const INF = { ouvrir: 'ouvre', mettre: 'mets', remettre: 'remets', baisser: 'baisse', monter: 'monte', augmenter: 'augmente', diminuer: 'diminue', fermer: 'ferme', lancer: 'lance', relancer: 'relance', reprendre: 'reprends', arreter: 'arrete', couper: 'coupe', chercher: 'cherche', rechercher: 'recherche', lire: 'lis', traduire: 'traduis', passer: 'passe', aller: 'va', faire: 'fais', afficher: 'affiche', montrer: 'montre', activer: 'active', desactiver: 'desactive', jouer: 'joue', avancer: 'avance', reculer: 'recule', enregistrer: 'enregistre', sauvegarder: 'sauvegarde', noter: 'note', recharger: 'recharge', actualiser: 'actualise', retourner: 'retourne', revenir: 'reviens', endormir: 'endors', liberer: 'libere', copier: 'copie', epingler: 'epingle', dupliquer: 'duplique', rouvrir: 'rouvre', resumer: 'resume', nettoyer: 'nettoie', agrandir: 'agrandis', zoomer: 'zoome', descendre: 'descends', ajouter: 'ajoute', continuer: 'continue', raconter: 'raconte', donner: 'donne', dire: 'dis', choisir: 'choisis', verrouiller: 'verrouille', regler: 'regle' };

const MEDIA_SITE = /\b(youtube music|youtube|you tube|spotify|deezer|twitch|soundcloud|netflix|prime video|disney|apple music|dailymotion|vimeo)\b/;
const MEDIA_OBJ = /\b(musique|chanson|son|video|lecture|morceau|film|serie|episode|playlist|radio|podcast|clip|live|stream)\b/;
async function mediaCommand(t, ctx) {
  if (!ctx.media) return null;
  const site = (MEDIA_SITE.exec(t) || [])[1]?.replace(/\s+/g, '') || '';
  const label = site ? { youtubemusic: 'YouTube Music', youtube: 'YouTube', spotify: 'Spotify', deezer: 'Deezer', twitch: 'Twitch', soundcloud: 'SoundCloud', netflix: 'Netflix', primevideo: 'Prime Video', disney: 'Disney+', applemusic: 'Apple Music', dailymotion: 'Dailymotion', vimeo: 'Vimeo' }[site] || site : '';
  const key = site === 'youtubemusic' ? 'music.youtube' : site;
  const named = !!site || MEDIA_OBJ.test(t);
  const where = (r) => (r.title && r.title !== r.name ? ` : ${r.title}` : '');

  // Qu'est-ce qui joue ?
  if (/(qu ?'? ?est ce qui (joue|passe|tourne)|c ?'? ?est quoi (cette|la|ce) (musique|chanson|son|morceau|titre|video)|quelle est (cette|la) (musique|chanson)|quel est ce (morceau|titre|son)|qui chante|quelle (musique|chanson) (joue|passe|c ?'? ?est)|c ?'? ?est quelle (musique|chanson)|ca joue quoi|ce qui joue)/.test(t)) {
    const r = await ctx.media('what');
    return { reply: r.ok ? `Sur ${r.name}${where(r) || ' : une vidéo'}.${r.muted ? ' Le son de cet onglet est coupé.' : ''}` : 'Rien ne joue dans Nexa en ce moment.' };
  }
  // Son d'un onglet (pas celui du PC)
  if ((/^(coupe|mute|enleve|desactive|eteins) (le )?son (de|du|des|sur) /.test(t) || /^(mets|met) (.+ )?en sourdine/.test(t)) && !/(pc|ordi|ordinateur)/.test(t)) {
    if (/(autres onglets|tous les onglets sauf)/.test(t)) { ctx.action('mute-others'); return { reply: '', silent: true }; }
    if (/(cet onglet|l ?'? ?onglet|la page|ce site)$/.test(t)) { ctx.action('mute'); return { reply: '', silent: true }; }
    const r = await ctx.media('mute', key);
    return { reply: r.ok ? `Son coupé sur ${r.count > 1 ? r.count + ' onglets' : r.name}.` : site ? `Rien ne joue sur ${label}.` : 'Aucun onglet ne fait de bruit.' };
  }
  if (/^(remets|reactive|rallume|retablis|active) (le )?son (de|du|des|sur) /.test(t) && !/(pc|ordi|ordinateur)/.test(t)) {
    const r = await ctx.media('unmute', key);
    return { reply: r.ok ? `Le son revient sur ${r.count > 1 ? r.count + ' onglets' : r.name}.` : "Aucun onglet n'a le son coupé." };
  }
  // Montre-moi la vidéo / retourne sur la musique
  if (/^(montre|affiche|ramene|retourne|reviens|va|vas)( moi)? (sur |a |vers )?(la |le |l ?'? ?onglet (de |du |de la )?)?(musique|video|chanson|morceau|ce qui joue)$/.test(t)) {
    const r = await ctx.media('show', key);
    return { reply: r.ok ? '' : 'Rien ne joue dans Nexa en ce moment.', silent: r.ok };
  }
  // Suivant / précédent
  const nextQ = /((musique|chanson|morceau|piste|titre|video|son) (suivante?|d ?'? ?apres)|^(passe|saute|zappe)( a la suivante| (la|cette) (chanson|musique|video)| ce (morceau|titre|son))$|^(a la )?suivante$)/.test(t);
  const prevQ = /((musique|chanson|morceau|piste|titre|video|son) (precedente?|d ?'? ?avant)|^(a la )?precedente$)/.test(t);
  const bare = /^(suivant|precedent)$/.test(t);
  if (nextQ || prevQ || bare) {
    const dir = (nextQ || t === 'suivant') ? 'next' : 'prev';
    const r = await ctx.media(dir, key);
    if (r.ok) return { reply: '', silent: true, done: dir };
    if (bare && r.none) return null;   // « suivant » tout seul : page suivante s'il n'y a rien à écouter
    await ctx.pc?.('media', dir === 'next' ? 'suivant' : 'precedent');
    return { reply: '', silent: true, done: dir };
  }
  // Pause
  const pauseQ = (/(^| )pause( |$)/.test(t) && !/(fais une pause|faire une pause|pause cafe|pause dej)/.test(t))
    || /^(arrete|stoppe|stop|coupe|fige|suspends|interromps) (la |le |cette |ce |ta |ma )?(musique|chanson|video|lecture|morceau|film|son de|playlist|radio|podcast|youtube|spotify|deezer|netflix|twitch|soundcloud)/.test(t);
  if (pauseQ && !/(minuteur|timer|chrono)/.test(t)) {
    const r = await ctx.media('pause', key);
    if (r.ok) return { reply: r.count > 1 ? `J'ai mis en pause ${r.count} onglets.` : `${r.name} en pause.` };
    if (site) return { reply: `Rien ne joue sur ${label}.` };
    if (/\b(video|film|serie|episode|clip|live|stream)\b/.test(t)) return { reply: 'Aucune vidéo ne joue dans Nexa.' };
    await ctx.pc?.('media', 'pause');   // rien dans Nexa : touche multimédia (Spotify, VLC…)
    return { reply: '', silent: true, done: 'pause' };
  }
  // Reprendre
  const playQ = /^(reprends|reprend|relance|remets|remet|continue|rejoue|joue|lance|redemarre|play|lecture|repars|reprendre)\b/.test(t);
  const genericPlay = /^(reprends|reprend|relance|continue|play|lecture|rejoue|repars|joue|remets|remet)( (la |le )?lecture| (la |le )?(musique|chanson|video|morceau|son))?$/.test(t);
  if (playQ && !/(debut|depuis|a zero|vitesse|x ?\d|le son$|son (de|du|des|sur))/.test(t) && (named || genericPlay)) {
    if (/^(joue|lance)\b/.test(t) && !MEDIA_OBJ.test(t)) return null;   // « lance YouTube » : ouvre le site
    // « joue Daft Punk sur YouTube » : une recherche, pas une reprise (il reste d'autres mots)
    const rest = t.replace(/^\S+/, '').replace(MEDIA_SITE, ' ').replace(new RegExp(MEDIA_OBJ.source, 'g'), ' ')
      .replace(/\b(la|le|les|l|ma|ta|mon|ton|cette|ce|sur|de|du|des|dans|en|route|lecture|moi|onglet|stp|svp)\b|'/g, ' ').trim();
    if (rest) return null;
    const r = await ctx.media('play', key);
    if (r.woke) return { reply: `L'onglet ${r.name} dormait : je te l'affiche, la lecture repart d'un clic.` };
    if (r.ok) return { reply: r.count > 1 ? `C'est reparti sur ${r.count} onglets.` : `C'est reparti sur ${r.name}.` };
    if (r.already) return { reply: 'Ça joue déjà.' };
    if (r.noSite) return /^(relance|reprends|reprend|continue|remets)/.test(t) ? { reply: `${label} n'est pas ouvert. Dis « ouvre ${label} ».` } : null;
    if (site) return { reply: `Je ne trouve rien à relancer sur ${label}.` };
    await ctx.pc?.('media', 'pause');   // rien dans Nexa : touche multimédia (Spotify, VLC…)
    return { reply: '', silent: true, done: 'play' };
  }
  return null;
}

// ───── Onglets, favoris, mémoire, page actuelle ─────
const go = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1).replace('.', ',') + ' Go' : Math.round(mb) + ' Mo');
async function browserCommand(t, ctx) {
  if (!ctx.tabInfo) return null;
  let m;
  if (/combien (d ?'? ?|de )?onglets/.test(t) || /(nombre|liste) (d ?'? ?|de )onglets/.test(t)) {
    const i = ctx.tabInfo();
    return { reply: `Tu as ${plural(i.count, 'onglet ouvert', 'onglets ouverts')}${i.asleep ? `, dont ${i.asleep} endormi${i.asleep > 1 ? 's' : ''}` : ''}${i.audible ? `, et ${i.audible} qui joue${i.audible > 1 ? 'nt' : ''} du son` : ''}.` };
  }
  if ((m = /^(?:va|vas|passe|bascule|retourne|reviens|ramene moi|montre moi|affiche|ouvre)(?: moi)? (?:sur |a |dans |vers )?(?:l ?'? ?onglet|mon onglet|le onglet)(?: de| du| des| d ?'?)? (.+)$/.exec(t))) {
    const r = ctx.goTab(m[1].replace(/^(la|le|les) /, ''));
    return { reply: r ? '' : `Je ne trouve pas d'onglet « ${m[1]} ».`, silent: !!r };
  }
  if ((m = /^(?:retourne|reviens|repasse) (?:sur|a|vers) (.+)$/.exec(t)) && !/(page|arriere|accueil|debut|haut|bas)/.test(m[1])) {
    const r = ctx.goTab(m[1].replace(/^(la|le|les) /, ''));
    if (r) return { reply: '', silent: true };
  }
  if (/^(rouvre|reouvre|restaure|ramene|recupere)( moi)? (le |l ?'? ?|mon |la )?(dernier )?(onglet|page)( ferme)?/.test(t) || /onglet que j ?'? ?ai ferme/.test(t)) {
    if (!ctx.tabInfo().closed) return { reply: "Je n'ai aucun onglet fermé à rouvrir." };
    ctx.action('reopen'); return { reply: '', silent: true };
  }
  if (/^(relance|recharge|rafraichis|rafraichi|actualise) (la |cette )?(page|onglet)$/.test(t)) { ctx.reload(); return { reply: '', silent: true }; }
  if (/^duplique (l ?'? ?|cet |cette |la )?(onglet|page)/.test(t)) { ctx.action('duplicate'); return { reply: '', silent: true }; }
  if (/^(epingle|detache|desepingle) (l ?'? ?|cet |cette )?(onglet|page)/.test(t)) {
    const r = ctx.pin(); return { reply: r ? (r.pinned ? 'Onglet épinglé.' : 'Onglet détaché.') : NO_PAGE };
  }
  if (/^ferme (tous )?les (autres )?onglets/.test(t)) {
    const n = ctx.tabInfo().count - 1;
    if (n <= 0) return { reply: "Il n'y a pas d'autre onglet." };
    pending = 'close-others';
    return { reply: `Je ferme ${n > 1 ? `les ${n} autres onglets` : "l'autre onglet"} ? Dis oui pour confirmer.`, followUp: true };
  }
  // Favoris
  if (/(ajoute|mets|enregistre|garde|marque)( moi)?( cette page| ce site| la page| le site| ca)? (aux|dans les|dans mes|en|dans) favoris|^(favori|mets en favori)/.test(t)) {
    const i = ctx.tabInfo(); if (!i.url) return { reply: NO_PAGE };
    if (i.bookmarked) return { reply: 'Cette page est déjà dans tes favoris.' };
    ctx.action('bookmark'); return { reply: 'Ajouté aux favoris.' };
  }
  if (/(retire|enleve|supprime)( cette page| ce site| la page)? (des|de mes) favoris/.test(t)) {
    const i = ctx.tabInfo(); if (!i.bookmarked) return { reply: "Cette page n'est pas dans tes favoris." };
    ctx.action('bookmark'); return { reply: 'Retiré des favoris.' };
  }
  if ((m = /^(?:ouvre|affiche|montre|va dans|va sur)(?: moi)? (?:mes |les |l ?'? ?|mon )?(favoris|historique|telechargements|mots de passe)$/.exec(t))) {
    ctx.action({ favoris: 'bookmarks', historique: 'history', telechargements: 'downloads', 'mots de passe': 'passwords' }[m[1]]);
    return { reply: '', silent: true };
  }
  if (/^copie (l ?'? ?adresse|le lien|l ?'? ?url)( de (la|cette) page| du site| de la page)?$/.test(t)) {
    if (!ctx.tabInfo().url) return { reply: NO_PAGE };
    ctx.action('copy-url'); return { reply: '', silent: true };
  }
  if (/(capture d ?'? ?ecran|screenshot|fais une capture|capture (la|cette) page|prends une capture)/.test(t)) { ctx.action('shot'); return { reply: '', silent: true }; }
  if (/(c ?'? ?est quoi (cette page|ce site)|sur quel site|je suis ou|ou suis je|quel est ce site|c ?'? ?est quel site|quelle est cette page|le titre de la page)/.test(t)) {
    const i = ctx.tabInfo();
    return { reply: i.url ? `Tu es sur ${i.host}${i.title ? ` : « ${i.title.slice(0, 90)} »` : ''}.` : "Tu es sur l'accueil de Nexa." };
  }
  // Mémoire et mode Performance
  if (/(mode performance|mode economie|mode eco\b|mode leger)/.test(t)) {
    const off = /(desactive|coupe|arrete|enleve|quitte|sors|eteins|retire)/.test(t);
    const r = await ctx.perf(!off);
    return { reply: r.perf ? `Mode Performance activé${r.freed > 20 ? ` : ${go(r.freed)} libérés` : ''}. L'assistant vocal se coupe pour économiser la mémoire.` : 'Mode Performance désactivé.' };
  }
  if (/(combien de (memoire|ram)|quelle quantite de (memoire|ram)|tu (consommes|utilises|prends) combien|memoire (utilisee|consommee)|consommation de (memoire|ram))/.test(t)) {
    const r = await ctx.memory();
    return { reply: `Nexa utilise ${go(r.usedMB)} de mémoire${r.perf ? ', en mode Performance' : ''}.` };
  }
  if (/^(libere|vide|nettoie|allege|soulage)( moi)? (la |de la )?(memoire|ram)|^endors (les )?onglets|^(mets|met) les onglets en veille/.test(t)) {
    ctx.action('memory'); return { reply: '', silent: true };
  }
  return null;
}

// ───── Petits outils : hasard, compte à rebours de fêtes, semaine ─────
const DAY_MS = 86400000;
function daysUntil(month, day) {
  const now = new Date(); const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let d = new Date(now.getFullYear(), month, day); if (d < today) d = new Date(now.getFullYear() + 1, month, day);
  return Math.round((d - today) / DAY_MS);
}
function toolCommand(t) {
  let m;
  if (/pile ou face/.test(t)) return { reply: Math.random() < 0.5 ? 'Pile !' : 'Face !' };
  if ((m = /(?:lance|jette|tire|roule)(?: moi)? (?:un |le |les |deux |2 )?(?:de|des)(?: a (\d+) faces)?$/.exec(t)) || /^(un )?de$/.test(t)) {
    const f = Math.min(1000, Math.max(2, Number(m?.[1]) || 6));
    if (/(deux|2) des/.test(t)) { const a = 1 + Math.floor(Math.random() * f), b = 1 + Math.floor(Math.random() * f); return { reply: `${a} et ${b}, total ${a + b}.` }; }
    return { reply: `${1 + Math.floor(Math.random() * f)} !` };
  }
  if ((m = /(?:nombre|chiffre)(?: au hasard| aleatoire)? entre (\w+) et (\w+)/.exec(t))) {
    let a = numWord(m[1]), b = numWord(m[2]); if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    if (a > b) [a, b] = [b, a];
    return { reply: `${a + Math.floor(Math.random() * (b - a + 1))} !` };
  }
  if ((m = /^(?:choisis|choisi|decide|tranche)(?: pour moi)?(?: entre)? (.+?) (?:et|ou) (.+)$/.exec(t))) {
    return { reply: `Je dirais ${pickOne([m[1], m[2]])}.` };
  }
  if (/(combien de (jours|temps)|dans combien de (jours|temps)|c ?'? ?est quand)/.test(t)) {
    const ev = [[/noel/, 11, 25, 'Noël'], [/(nouvel an|jour de l ?'? ?an|1er janvier|premier janvier)/, 0, 1, 'le Nouvel An'], [/saint valentin/, 1, 14, 'la Saint-Valentin'], [/halloween/, 9, 31, 'Halloween'], [/(14 juillet|fete nationale)/, 6, 14, 'le 14 Juillet'], [/fete de la musique/, 5, 21, 'la Fête de la musique']].find(([re]) => re.test(t));
    if (ev) { const n = daysUntil(ev[1], ev[2]); return { reply: n === 0 ? `C'est aujourd'hui, ${ev[3]} !` : `Encore ${plural(n, 'jour', 'jours')} avant ${ev[3]}.` }; }
  }
  if (/(quel jour (sera|on sera|serons nous) demain|on sera quel jour demain|demain c ?'? ?est quel jour|demain on est quel jour)/.test(t)) {
    const d = new Date(Date.now() + DAY_MS); return { reply: `Demain, on sera ${DAY_NAMES[d.getDay()]} ${d.getDate()} ${d.toLocaleDateString('fr-FR', { month: 'long' })}.` };
  }
  if (/(quelle semaine|numero de (la )?semaine|on est (en|a) quelle semaine)/.test(t)) {
    const d = new Date(); const u = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())); const day = u.getUTCDay() || 7; u.setUTCDate(u.getUTCDate() + 4 - day);
    const w = Math.ceil(((u - Date.UTC(u.getUTCFullYear(), 0, 1)) / DAY_MS + 1) / 7); return { reply: `On est en semaine ${w}.` };
  }
  return null;
}

let lastReply = '';
/**
 * Interprète une phrase et agit via `ctx`. Renvoie { reply, silent? } (promesse possible).
 */
async function handle(text, ctx) {
  const r = await handleInner(text, ctx);
  if (r?.reply) lastReply = r.reply;
  return r;
}
async function handleInner(text, ctx) {
  let raw = String(text || '').trim();
  let t = norm(raw);
  if (!t) return { reply: "Je n'ai rien entendu. Réessaie ?" };
  const name = ctx.name || '';
  const comma = name ? ', ' + name : '';
  abSwap = !!ctx.abSwap;
  let m;

  // « Nexa » tout seul → il écoute la suite ; « Nexa, ouvre YouTube » → on enlève le nom
  if (/^((hey|he|dis|ok|eh|et) )?nexa$/.test(t)) return { reply: pickOne(['Oui ?', 'Je t’écoute ?', `Oui${comma} ?`]), followUp: true };
  t = t.replace(/^((hey|he|dis|ok|eh|et) )?nexa\s+/, '');
  raw = raw.replace(/^\s*((hey|hé|dis|ok|eh|et)[\s,]+)?nexa[\s,!.]+/i, '');

  // Réponse à une question posée juste avant
  const wasPending = pending; pending = null;
  if (wasPending === 'sleep') {
    if (/^(oui|ouais|vas y|ok|d'accord|confirme|go)/.test(t)) { setTimeout(() => ctx.pc?.('sleep'), 1800); return { reply: 'Bonne pause ! Je mets le PC en veille.' }; }
    return { reply: "D'accord, je ne fais rien." };
  }
  if (wasPending === 'close-others') {
    if (/^(oui|ouais|vas y|ok|d'accord|confirme|go|ferme les)/.test(t)) { ctx.action?.('close-others'); return { reply: '', silent: true }; }
    return { reply: "D'accord, je les garde." };
  }
  if (wasPending === 'weather' && t.split(' ').length <= 4 && !/^(non|laisse|annule|rien)/.test(t)) {
    return weatherReply(raw.replace(/^(a|à|pour|sur)\s+/i, ''), 0, ctx);
  }

  if (/^(stop|arrete|tais toi|silence|annule|laisse tomber)\b/.test(t) && !/(minuteur|timer|rappel|alarme|chrono|video|mode lecture|lecteur|traduction|musique|chanson|morceau|lecture|son de|youtube|spotify|deezer|netflix|twitch|soundcloud|film|playlist|radio|podcast)/.test(t)) return { reply: '', silent: true };
  if (/^(bonjour|salut|coucou|hello|hey|yo)\b/.test(t) && t.split(' ').length <= 3) return { reply: `Salut${name ? ' ' + name : ''} ! Qu'est-ce que je peux faire pour toi ?`, followUp: true };
  if (/^merci/.test(t) && t.split(' ').length <= 4) return { reply: `Avec plaisir${comma}.` };
  if (/(qui es tu|tu es qui|comment tu t'appelles)/.test(t)) return { reply: "Je suis Nexa, ton navigateur. Je peux ouvrir des sites, chercher, lire ton emploi du temps ou prendre des notes." };
  // Aide par thème : « aide musique », « que peux-tu faire avec les onglets », « quelles commandes pour le PC »
  if ((m = /^(?:aide|help|commandes?|quelles (?:sont les )?commandes|qu ?'? ?est ce que (?:tu peux|je peux) (?:faire|dire)|que (?:peux|sais) tu faire|tu (?:peux|sais) faire quoi|qu ?'? ?est ce que tu sais faire|que puis je (?:faire|dire))\s*(?:(?:pour|avec|sur|dans|de|du|des|en|a propos de?)\s+(?:la |le |les |l ?'? ?|ma |mes |ton |ta |tes )?)?(.*)$/.exec(t)) && !/^aide moi a /.test(t)) {
    const topic = m[1].trim();
    const h = topic && HELP.find(([re]) => re.test(topic));
    if (h) return { reply: h[1] };
    if (!topic || /^(d ?'? ?autre|encore|plus|d ?'? ?autres choses|toi|moi)$/.test(topic)) return { reply: HELP_ALL };
  }
  if (/(que sais tu faire|qu ?'? ?est ce que tu sais faire|aide moi$|tu peux faire quoi|tu sais faire quoi|tu sers a quoi|a quoi tu sers|qu ?'? ?est ce que tu peux faire|de quoi es tu capable|quelles sont tes fonctions|tes capacites)/.test(t)) return { reply: HELP_ALL };
  // « Tu sais faire X ? » / « Est-ce que tu es capable de X ? »
  if ((m = /^(?:est ce que )?(?:tu sais|sais tu|t ?'? ?es capable de|tu es capable de|es tu capable de|tu arrives a|tu as la possibilite de)(?: faire)? (.+)$/.exec(t))) {
    const c = CAN.find(([re]) => re.test(m[1]));
    return { reply: c ? c[1] : "Je ne crois pas savoir faire ça. Dis « qu'est-ce que tu sais faire » pour la liste." };
  }
  if (/(tu es (une|un) (ia|intelligence artificielle|robot|chatgpt)|es tu (une|un) (ia|intelligence artificielle|robot)|t ?'? ?es (une|un) (ia|robot))/.test(t)) {
    return { reply: "Pas vraiment. Je t'écoute et je te réponds avec des modèles qui tournent sur ton PC, mais je comprends des commandes précises, pas une conversation libre. Rien de ce que tu dis ne part sur Internet." };
  }
  if (/^(comment (ca|tu) vas?|ca va|tu vas bien|la forme)$/.test(t)) return { reply: pickOne(['Très bien, merci ! Et toi ?', 'Toujours prêt à t’aider.', 'Ça roule ! Qu’est-ce que je peux faire pour toi ?']), followUp: true };
  if (/(qui t ?'? ?a (cree|fait|programme|code)|qui est ton createur)/.test(t)) return { reply: 'Je fais partie de Nexa, ton navigateur. Tout tourne sur ton ordinateur.' };
  if (/^(repete|repetes|redis|redis le|tu peux repeter|peux tu repeter|qu ?'? ?est ce que tu as dit|t ?'? ?as dit quoi|pardon|quoi)$/.test(t)) return { reply: lastReply || "Je n'ai encore rien dit." };
  // Politesse : « tu peux mettre pause s'il te plaît » → « mets pause »
  t = t.replace(/\s+(s ?'? ?il te plait|s ?'? ?il vous plait|stp|svp|merci|please)$/, '');
  const polite = /^(?:est ce que tu (?:peux|pourrais|veux bien)|tu (?:peux|pourrais|veux bien)|peux tu|pourrais tu|veux tu|je veux que tu|j ?'? ?aimerais que tu|je voudrais que tu)\s+(?:me |m ?'? ?)?(.+)$/.exec(t);
  if (polite) { const w = polite[1].split(' '); t = [INF[w[0]] || w[0], ...w.slice(1)].join(' '); }
  t = t.replace(/^(?:dis|donne)(?: moi)? l ?'? ?heure$/, 'quelle heure').replace(/^(?:dis|donne)(?: moi)? (?:la date|quel jour on est|le jour)$/, 'quel jour');
  if (/blague/.test(t)) return { reply: JOKES[Math.floor(Math.random() * JOKES.length)] };
  const tool = toolCommand(t);
  if (tool) return tool;

  if (/quelle heure/.test(t)) {
    const d = new Date();
    return { reply: `Il est ${d.getHours()} h ${String(d.getMinutes()).padStart(2, '0')}.` };
  }
  if (/(quel jour|quelle date|on est le combien|on est quel jour)/.test(t)) {
    return { reply: `Nous sommes ${new Date().toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` };
  }

  // ───── Écran scindé ─────
  if (ctx.split) {
    const SPLIT = "(l ?'? ?ecran scinde|l ?'? ?ecran partage|l ?'? ?ecran divise|le mode cote a cote|le split|le split view|l ?'? ?ecran en deux)";
    if (new RegExp(`^(quitte|ferme|arrete|sors de|desactive|enleve|coupe|retire) ${SPLIT}$`).test(t) || /^(un seul ecran|une seule page|plein ecran pour cet onglet)$/.test(t)) {
      const r = ctx.split('exit');
      return { reply: r.ok ? 'Un seul onglet à l’écran.' : "L'écran n'est pas scindé." };
    }
    if (/^(permute|inverse|echange|intervertis)( les| la)? (ecrans|panneaux|cotes|onglets|pages|gauche et droite|droite et gauche)$/.test(t)) {
      const r = ctx.split('swap');
      return { reply: r.ok ? 'Côtés permutés.' : "L'écran n'est pas scindé." };
    }
    const where = '(a droite|a cote|sur le cote|en ecran scinde|a cote de la page|en split)';
    if (new RegExp(`^(mets|ouvre|affiche|montre)( moi)? (le |les |mon |mes )?(bloc notes|notes) ${where}$`).test(t)) { ctx.split('notes'); return { reply: 'Bloc-notes à droite.' }; }
    if (new RegExp(`^(mets|ouvre|affiche|montre)( moi)? (le |mon )?(planning|agenda|calendrier|emploi du temps) ${where}$`).test(t)) { ctx.split('planning'); return { reply: 'Planning à droite.' }; }
    if (/^((active|mets|passe en|lance|ouvre) (l ?'? ?|le |en )?)?(ecran scinde|ecran partage|split view|split|mode cote a cote)$/.test(t)
      || /^(scinde|divise|partage|coupe) (l ?'? ?ecran|la fenetre)( en deux)?$/.test(t)
      || /^(mets|affiche) (les )?deux (onglets|pages) cote a cote$/.test(t)) {
      const r = ctx.split('toggle');
      return { reply: r.shown ? 'Écran scindé.' : 'Un seul onglet à l’écran.' };
    }
  }

  // ───── Musique et vidéos (tous les onglets), onglets, favoris, mémoire ─────
  const md = await mediaCommand(t, ctx);
  if (md) return md;
  const br = await browserCommand(t, ctx);
  if (br) return br;

  // ───── Actions dans la page (mode lecture, Ctrl+F, prix/liens/images, vidéo, notes) ─────
  const pa = await pageCommand(t, raw, ctx);
  if (pa) return pa;

  // ───── Minuteurs ─────
  if (/(minuteur|timer|chrono|compte a rebours|rappel)/.test(t) && /^(annule|arrete|supprime|stoppe|enleve)/.test(t)) {
    const n = ctx.cancelTimers();
    return { reply: n ? (n > 1 ? `J'ai annulé tes ${n} minuteurs.` : 'Minuteur annulé.') : "Tu n'as aucun minuteur en cours." };
  }
  if (/minuteur|timer/.test(t) && /(reste|combien|ou en est)/.test(t)) {
    const list = ctx.timersLeft();
    if (!list.length) return { reply: "Tu n'as aucun minuteur en cours." };
    return { reply: list.map((x) => `${x.label ? x.label + ' : ' : ''}il reste ${ctx.durationText(x.left)}`).join('. ') + '.' };
  }
  const dur = parseDuration(t);
  if (dur && (/(minuteur|timer|chrono|compte a rebours|alarme|reveil)/.test(t) || /^(rappelle moi|previens moi|dis moi|avertis moi)? ?dans /.test(t) || /^dans /.test(t))) {
    if (dur > 24 * 3600) return { reply: 'Je ne peux pas aller au-delà de 24 heures.' };
    let label = '';
    const lm = /dans\s+.+?(?:secondes?|minutes?|heures?|min|sec|h)\b(?:\s+et demie)?\s*(?:de |d'|d’|pour |que |qu'|qu’)?(.*)$/i.exec(raw);
    if (lm && lm[1] && !/minuteur|timer/i.test(lm[1])) label = lm[1].trim().replace(/[.!?]+$/, '');
    ctx.timer(dur, label);
    return { reply: label ? `D'accord, je te le rappelle dans ${ctx.durationText(dur)}.` : pickOne([`C'est parti pour ${ctx.durationText(dur)}.`, `Minuteur de ${ctx.durationText(dur)}, c'est lancé.`]) };
  }

  // ───── Calculs ─────
  if (/^(combien (font|fait|ca fait)|calcule|ca fait combien|combien ca fait)/.test(t) || /\d\s*(plus|moins|fois|x|divise par|multiplie par|pour ?cent de)\s*\d/.test(t) || /racine carree/.test(t)) {
    const r = calculate(raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’`]/g, "'").replace(/[?!]/g, ' ').replace(/-/g, ' ').replace(/\s+/g, ' ').trim());
    if (r !== null) return { reply: pickOne([`Ça fait ${r}.`, `Le résultat est ${r}.`, `${r}.`]) };
  }

  // ───── Météo ─────
  if (/(meteo|quel temps|va t ?il pleuvoir|il va pleuvoir|il pleut|fait il (chaud|froid|beau)|il fait (chaud|froid|beau)|temperature (dehors|exterieure))/.test(t)) {
    const when = /apres demain/.test(t) ? 2 : /demain/.test(t) ? 1 : 0;
    const cm = [...raw.matchAll(/(?:^|\s)(?:à|a|sur|pour|en)\s+([A-Za-zÀ-ÿ][A-Za-zÀ-ÿ' -]*)/gi)].pop()
      || [...raw.matchAll(/(?:^|\s)(?:de|d'|d’)\s*([A-ZÀ-Ý][A-Za-zÀ-ÿ' -]*)/g)].pop();
    let city = cm ? cm[1].replace(/\s+(demain|après-demain|apres-demain|aujourd.?.?hui|ce soir|ce matin|cet après-midi|s'il te plaît|stp)\b.*$/i, '').replace(/[?.!\s]+$/, '').trim() : '';
    if (/^(demain|après|apres|aujourd|ce|cet|la|le|quel|il)\b/i.test(city)) city = '';
    return weatherReply(city, when, ctx);
  }

  // ───── En savoir plus (après une réponse) ─────
  if (/^(ouvre (le|la|la page)|en savoir plus|montre moi( ca| la page)?|plus d'infos|ouvre wikipedia)$/.test(t) && ctx.lastLink()) {
    ctx.open(ctx.lastLink());
    return { reply: pickOne(GO) };
  }

  // ───── Culture générale (Wikipédia) ─────
  if ((m = /^(?:qui (?:est|etait|sont|etaient)|c ?'? ?est qui|qu ?'? ?est ce qu(?:e|'|’)?|c ?'? ?est quoi|que (?:veut dire|signifie)|definition (?:de |du |d'|des )?|definis|parle moi (?:de |du |des |d')|dis m'en plus sur|explique moi(?: ce qu ?'? ?est)?)\s*(.+)$/.exec(t))) {
    const q = m[1].replace(/^(un |une |le |la |les |l'|des |du |d')/, '').replace(/\s*(exactement|stp|s'il te plait)$/, '').trim();
    if (q.length > 1) {
      const w = await ctx.wiki(q);
      if (w) { ctx.setLastLink(w.url); return { reply: w.text, link: w.url }; }
      ctx.search(raw);
      return { reply: "Je n'ai pas de réponse toute prête, voici ce que dit le web." };
    }
  }

  // ───── Espaces (« passe en mode Cours », « ouvre mon espace Travail ») ─────
  if (ctx.spaces?.length && (m = /^(?:(?:passe|bascule|change|mets? toi|mets? moi|va|ouvre|active|lance|retourne|reviens|repasse)\s+)?(?:(?:en|sur|dans|vers|a|au)\s+)?(?:(?:mon|ma|le|la)\s+|l ?')?(mode|espace)\s+(?:de |d |du |des )?(.+)$/.exec(t))) {
    const said = m[2].split(' ').filter((w) => w.length > 2);
    const hit = ctx.spaces.find((x) => norm(x.name).split(/[^a-z0-9]+/).some((k) => k.length > 2 && said.some((w) => w === k || (w.length > 3 && k.startsWith(w)) || (k.length > 3 && w.startsWith(k)))));
    const spoken = (n) => n.replace(/\s*\/\s*/g, ' et ');
    if (hit) {
      if (hit.id === ctx.space) return { reply: `Tu es déjà dans l'espace ${spoken(hit.name)}.` };
      ctx.switchSpace(hit.id);
      return { reply: `Espace ${spoken(hit.name)}.` };
    }
    // « mode sombre », « mode privé »… ne sont pas des espaces : on laisse passer
    if (m[1] === 'espace') return { reply: `Je ne connais pas cet espace. Tes espaces : ${listJoin(ctx.spaces.map((x) => x.name.split('/')[0].trim()))}.` };
  }

  // ───── Emploi du temps ─────
  if (/(prochain cours|cours suivant|emploi du temps|quels cours|mes cours|j ?'? ?ai cours)/.test(t) && !/^(ouvre|affiche|montre)/.test(t) && !ctx.timetable?.courses?.length) {
    return { reply: "Ton emploi du temps est encore vide. Tu peux le remplir dans Planning, puis je te dirai tes cours." };
  }
  if (/(prochain cours|cours suivant)/.test(t)) {
    const now = new Date();
    const cur = now.getHours() * 60 + now.getMinutes();
    const next = coursesFor(ctx.timetable, now).find((c) => toMin(c.start) > cur);
    if (!next) return { reply: "Plus de cours pour aujourd'hui !" };
    return { reply: `Ton prochain cours : ${subj(ctx.timetable, next)} à ${hourText(next.start)}${next.room ? ', salle ' + next.room : ''}.` };
  }
  if (/(cours|emploi du temps|edt|j ?'? ?ai quoi|qu ?'? ?est ce que j ?'? ?ai|ma journee|cet apres midi|ce matin)/.test(t) && !/^(ouvre|affiche|montre)/.test(t)) {
    const now = new Date();
    let date = now; let label = "Aujourd'hui,";
    if (/apres demain/.test(t)) { date = new Date(now); date.setDate(now.getDate() + 2); label = 'Après-demain,'; }
    else if (/demain/.test(t)) { date = new Date(now); date.setDate(now.getDate() + 1); label = 'Demain,'; }
    else {
      const di = DAY_NAMES.findIndex((n) => new RegExp(`\\b${n}\\b`).test(t));
      if (di >= 0) {
        date = new Date(now);
        date.setDate(now.getDate() + ((di - now.getDay() + 7) % 7));
        label = `${DAY_NAMES[di][0].toUpperCase()}${DAY_NAMES[di].slice(1)},`;
      }
    }
    let filter = null;
    if (/(cet apres midi|apres midi)/.test(t)) filter = (c) => toMin(c.start) >= 12 * 60;
    else if (/(ce matin|le matin|matin)/.test(t)) filter = (c) => toMin(c.start) < 12 * 60;
    return { reply: describeDay(ctx.timetable, date, label, filter) };
  }

  // ───── Notes ─────
  if ((m = /^(?:note|notes|prends note|prendre note|ajoute une note|ajoute aux notes|rappelle moi|retiens)\s*(?:que |qu'|de |d'|:)?\s*(.+)$/.exec(t))) {
    const content = raw.replace(/^\s*(note[sz]?|prends note|prendre note|ajoute une note|ajoute aux notes|rappelle[- ]moi|retiens)\s*(que |qu'|qu’|de |d'|d’|d |:)?\s*/i, '');
    ctx.addNote(content || m[1]);
    return { reply: "C'est noté dans tes notes du jour." };
  }
  if (/(bloc notes|mes notes|les notes|carnet)/.test(t) && /^(ouvre|affiche|montre|va|lance)/.test(t)) { ctx.openNotes('notes'); return { reply: 'Voici tes notes.' }; }
  if (/(planning|emploi du temps|agenda|calendrier)/.test(t)) { ctx.openNotes('planning'); return { reply: 'Voici ton planning.' }; }

  // ───── YouTube ─────
  if ((m = /^(?:mets|joue|lance|regarde|cherche|trouve)\s+(.+?)\s+(?:sur|dans) you ?tube$/.exec(t)) || (m = /^you ?tube\s+(.+)$/.exec(t))) {
    ctx.open('https://www.youtube.com/results?search_query=' + encodeURIComponent(m[1]));
    return { reply: `Je cherche « ${m[1]} » sur YouTube.` };
  }

  // ───── Onglets & navigation ─────
  if (/(onglet prive|navigation privee|mode prive)/.test(t)) { ctx.privateTab(); return { reply: 'Onglet privé ouvert.' }; }
  if (/nouvel onglet|nouvelle page|ouvre un onglet/.test(t)) { ctx.newTab(); return { reply: 'Nouvel onglet.' }; }
  if (/ferme (l'|l |cet |cette |le )?(onglet|page)/.test(t)) { ctx.closeTab(); return { reply: 'Onglet fermé.' }; }
  if (/onglet suivant/.test(t)) { ctx.cycle(1); return { reply: '' , silent: true }; }
  if (/onglet precedent/.test(t)) { ctx.cycle(-1); return { reply: '', silent: true }; }
  if (/^(retour|reviens|recule|page precedente|en arriere|precedent)/.test(t)) { ctx.back(); return { reply: '', silent: true }; }
  if (/^(avance|page suivante|suivant)$/.test(t)) { ctx.forward(); return { reply: '', silent: true }; }
  if (/^(actualise|recharge|rafraichi)/.test(t)) { ctx.reload(); return { reply: '', silent: true }; }
  if (/tout en haut|en haut de la page/.test(t)) { ctx.scroll('top'); return { reply: '', silent: true }; }
  if (/tout en bas|en bas de la page/.test(t)) { ctx.scroll('bottom'); return { reply: '', silent: true }; }
  // ───── Contrôle du PC ─────
  const pc = await pcCommand(t, ctx);
  if (pc) return pc;

  if (/^(descend|defile|plus bas|scroll)/.test(t)) { ctx.scroll('down'); return { reply: '', silent: true }; }
  if (/^(monte|remonte|plus haut)/.test(t)) { ctx.scroll('up'); return { reply: '', silent: true }; }
  if (/(zoom avant|agrandi|plus gros|zoome)/.test(t)) { ctx.zoom(1); return { reply: '', silent: true }; }
  if (/(zoom arriere|retreci|plus petit|dezoome)/.test(t)) { ctx.zoom(-1); return { reply: '', silent: true }; }
  if (/(zoom normal|taille normale)/.test(t)) { ctx.zoom(0); return { reply: '', silent: true }; }
  if (/plein ecran/.test(t)) { ctx.fullscreen(); return { reply: '', silent: true }; }

  // ───── Mode clair / sombre du site ─────
  if (/(theme normal|couleurs normales|enleve le mode (clair|sombre)|desactive le mode (clair|sombre)|remets (le site|la page) normal)/.test(t)) {
    return { reply: (await ctx.setScheme(null)) ? 'Le site retrouve son thème normal.' : "Je ne peux pas changer le thème de cette page." };
  }
  if (/(mode clair|theme clair|mode jour)/.test(t)) {
    return { reply: (await ctx.setScheme('light')) ? 'Mode clair activé pour ce site.' : "Je ne peux pas changer le thème de cette page." };
  }
  if (/(mode sombre|theme sombre|mode nuit|mode noir)/.test(t)) {
    return { reply: (await ctx.setScheme('dark')) ? 'Mode sombre activé pour ce site.' : "Je ne peux pas changer le thème de cette page." };
  }

  // ───── Lecture ─────
  if (/^(lis|lire|lit)\b/.test(t)) {
    const txt = await ctx.readPage();
    return { reply: txt || "Je n'ai rien trouvé à lire sur cette page.", long: true };
  }

  // ───── Résumé de la page ─────
  if (/(resume|resumer|fais (moi )?un resume|de quoi (ca )?parle|en bref)/.test(t) && /(page|article|site|ca|cette|ce texte|la video)?/.test(t) && ctx.summarize && /(resume|de quoi|en bref)/.test(t)) {
    const sum = await ctx.summarize();
    return { reply: sum || "Je n'arrive pas à lire cette page.", long: true };
  }

  // ───── Recherche ─────
  if ((m = /^(?:cherche|recherche|trouve|google|trouve moi|cherche moi)\s+(.+)$/.exec(t))) {
    const q = raw.replace(/^\s*(cherche|recherche|trouve|google)(\s*-?\s*moi)?\s+/i, '');
    ctx.search(q);
    return { reply: pickOne(['Voilà les résultats.', "C'est parti, voici ce que je trouve.", 'Je te mets les résultats.']) };
  }

  // ───── Ouvrir un site ─────
  if ((m = /^(?:ouvre|ouvrir|ouvert|va sur|vas sur|aller sur|allez sur|emmene moi sur|lance|affiche|montre moi|direction)\s+(.+)$/.exec(t))) {
    const target = m[1].replace(/^(le |la |les |l ')?(site|page|appli|application)( web| internet)?( officiel(le)?)?( de| du| des| d ')?( la| le| les| l ')?\s*/, '');
    // « ouvre Steam », « lance Valorant » : une appli installée passe avant le site, sauf pour les sites connus (« ouvre YouTube »)
    if (ctx.openApp && !/\b(site|page)\b/.test(t) && !/^(ouvert|va sur|vas sur|aller sur|allez sur|emmene moi sur|direction)\b/.test(t)
      && !SITES.some(([re]) => re.test(target)) && !resolveSite(target, ctx.shortcuts)) {
      const r = await ctx.openApp(target, { strict: true });
      if (r?.ok) return { reply: pickOne([`J'ouvre ${r.name}.`, `C'est parti, j'ouvre ${r.name}.`, `${r.name}, c'est parti.`]) };
    }
    const url = resolveSite(target, ctx.shortcuts) || (ctx.findSite && await ctx.findSite(target));
    if (url) { ctx.open(url); return { reply: pickOne(GO) }; }
    ctx.search(m[1]);
    return { reply: "Je n'ai pas trouvé le site exact, je te mets les résultats de recherche." };
  }
  const direct = resolveSite(t, ctx.shortcuts);
  if (direct && t.split(' ').length <= 2 && SITES.some(([re]) => re.test(t))) { ctx.open(direct); return { reply: pickOne(GO) }; }

  // Par défaut (comme Siri) : une phrase courte qui ressemble à une question → recherche web
  if (t.split(' ').length <= 1 && !/^\d/.test(t)) return { reply: "Je n'ai pas bien saisi. Tu peux répéter ?", followUp: true };
  ctx.search(raw);
  return { reply: pickOne(["Voici ce que j'ai trouvé sur le web.", "J'ai trouvé ça sur le web.", 'Voilà ce que donne le web.']) };
}

// ───── Actions dans la page active ─────
// Règles fixes, du plus précis au plus général ; le texte reçu est déjà normalisé (sans accents ni ponctuation),
// sauf `raw` (pour garder les accents d'un mot cherché et les décimales d'une vitesse).
const NO_PAGE = "Il n'y a pas de page web ouverte.";
const plural = (n, one, many) => `${n} ${n > 1 ? many : one}`;
const CUR_WORD = { '€': 'euros', '$': 'dollars', '£': 'livres', CHF: 'francs suisses' };
function money(v, cur) {
  const word = CUR_WORD[cur] || cur || 'euros';
  const int = Math.floor(v), cents = Math.round((v - int) * 100);
  return cents ? `${int} ${word} ${String(cents).padStart(2, '0')}` : `${int} ${word}`;
}
const FRAC = { cinq: 0.5, 'vingt cinq': 0.25, 'soixante quinze': 0.75, deux: 0.2, trois: 0.3, quatre: 0.4, six: 0.6, sept: 0.7, huit: 0.8 };
function rateFrom(t, raw) {
  if (/(vitesse normale|normal|1 ?x\b|une fois)$/.test(t) || /remets (la )?vitesse/.test(t)) return { value: 1 };
  if (/(double vitesse|deux fois plus vite|x ?2\b|\b2 ?x\b|fois deux)/.test(t)) return { value: 2 };
  if (/(moitie|deux fois plus lent|demi vitesse)/.test(t)) return { value: 0.5 };
  let m = /(zero|un|deux|trois) virgule (vingt cinq|soixante quinze|\w+)/.exec(t);
  if (m && FRAC[m[2]] != null) return { value: numWord(m[1]) + FRAC[m[2]] };
  m = /(\d+(?:[.,]\d+)?)/.exec(raw);
  if (m) return { value: parseFloat(m[1].replace(',', '.')) };
  if (/(un|une)( fois)? et (demi|demie)/.test(t)) return { value: 1.5 };
  if (/(accelere|plus vite)/.test(t)) return { rel: 0.25 };
  if (/(ralenti|moins vite|plus lent)/.test(t)) return { rel: -0.25 };
  return null;
}
const frNum = (v) => String(Math.round(v * 100) / 100).replace('.', ',');

async function pageCommand(t, raw, ctx) {
  if (!ctx.page) return null;
  let m;

  // 0. Traduction (page entière, retour à l'original, sélection)
  const trSel = /^(?:traduis|traduire|tu peux traduire|peux tu traduire)(?: moi)? (?:ma |la |cette |le |ce )?(?:selection|texte selectionne|passage selectionne|phrase selectionnee|mot selectionne|ce que j ?'? ?ai selectionne)$/.test(t);
  const trOff = /^(?:(?:remets|retourne a|reviens a|reviens sur|affiche|montre|repasse en|remets la page en|remets en) (?:moi )?(?:la |l ?'? ?)?(?:page |version |texte )?(?:originale?|d ?'? ?origine|vo)|(?:annule|arrete|enleve|retire|desactive|coupe) (?:la )?traduction|ne traduis plus)(?: de la page| de cette page)?$/.test(t);
  const trOn = !trOff && !trSel && (/^(?:traduis|traduire|tu peux traduire|peux tu traduire)(?: moi)?(?: toute)? (?:la |cette |ma )?page(?: en francais| entiere)?$/.test(t)
    || /^(?:traduis|traduire|mets|passe)(?: moi)?(?: la page| cette page| tout| ca| le site| ce site)? en francais$/.test(t)
    || /^traduction(?: de la page)?$/.test(t));
  if (trOn || trOff || trSel) {
    const r = await ctx.page('translate', { mode: trSel ? 'selection' : trOff ? 'off' : 'on' });
    if (r?.noPage) return { reply: NO_PAGE };
    if (trSel) return { reply: 'Je traduis ta sélection.' };
    if (trOff) return { reply: r?.was ? 'Voici la page originale.' : "La page n'est pas traduite." };
    if (r?.noEngine && r.reason === 'no-pair') return { reply: "Je ne sais pas encore traduire cette langue sans Internet. Indique un serveur LibreTranslate dans l'accueil, Personnaliser, puis Système." };
    if (r?.noEngine) return { reply: "Il faut d'abord choisir un moteur de traduction : dans l'accueil, Personnaliser, puis Système." };
    if (r?.same) return { reply: 'Cette page est déjà en français.' };
    if (r?.already) return { reply: 'La page est déjà traduite.' };
    if (r?.ok) return { reply: r.from && r.from !== 'auto' ? `Page traduite ${r.fromName}.` : 'Page traduite en français.' };
    return { reply: "Je n'arrive pas à traduire cette page." };
  }

  // 1. Mode lecture
  const readerOff = !/(video|mini)/.test(t) && /((quitte|ferme|sors du|sortir du|enleve|desactive|arrete|coupe|retire) (le |la )?(mode |vue )?(lecture|lecteur)\b|^page normale$|^remets la page( normale| comme avant)?$)/.test(t);
  const readerOn = !readerOff && (/^(nettoie|nettoyer|epure|epurer|simplifie|simplifier|allege|alleger|rends lisible|range)( moi)? (la |cette |ma )?page/.test(t)
    || /^((active|mets|passe en|passe|lance|ouvre) (le |la |en )?)?(mode|vue|affichage) (de )?(lecture|lecteur|zen|epure)$/.test(t)
    || /^(lecture zen|enleve (les |toutes les )?(distractions|pubs et les menus)|cache les distractions)$/.test(t));
  if (readerOn || readerOff) {
    const r = await ctx.page('reader', { mode: readerOff ? 'off' : 'on' });
    if (r?.noPage) return { reply: NO_PAGE };
    if (readerOff) return { reply: r?.closed ? 'Page normale.' : "Le mode lecture n'est pas activé." };
    if (r?.already) return { reply: 'Le mode lecture est déjà activé.' };
    if (r?.ok) return { reply: `Mode lecture. ${plural(r.minutes, 'minute', 'minutes')} de lecture.` };
    return { reply: "Je ne trouve pas d'article à afficher en mode lecture sur cette page." };
  }

  // 2. Prix, liens, images de la page (avant la recherche : « montre-moi les prix sur la page »)
  const kindOf = (w) => (/^(prix|tarifs?)$/.test(w) ? 'prices' : /^liens?$/.test(w) ? 'links' : 'images');
  m = /^(?:montre|affiche|liste|donne|extrais|extrait|recupere|trouve|vois|voir|sors)(?: moi| nous)?(?: tous| toutes)? (?:les|des|tous les|toutes les) (prix|tarifs|liens|images|photos)(?: (?:de|sur|dans) (?:la|cette) page| du site| de l ?'? ?article| de la boutique| ici)?$/.exec(t)
    || /^(?:quels sont|quelles sont|ou sont) les (prix|tarifs|liens|images|photos)(?: (?:de|sur|dans) (?:la|cette) page| ici)?$/.exec(t);
  const kind = m ? kindOf(m[1]) : /^(combien (ca|ça) coute|c ?'? ?est combien|ca coute combien)( ici| sur cette page)?$/.test(t) ? 'prices' : null;
  if (kind) {
    const r = await ctx.page('extract', { kind });
    if (r?.noPage) return { reply: NO_PAGE };
    if (!r?.ok) return { reply: "Je n'arrive pas à lire cette page." };
    if (kind === 'prices') {
      if (!r.count) return { reply: 'Je ne trouve aucun prix sur cette page.' };
      if (r.count === 1 || r.min === r.max) return { reply: `${r.count === 1 ? 'Un seul prix' : plural(r.count, 'prix', 'prix')} : ${money(r.min, r.cur)}.` };
      return { reply: `${r.count} prix trouvés, de ${money(r.min, r.cur)} à ${money(r.max, r.cur)}.` };
    }
    if (kind === 'links') return { reply: r.count ? `Voici ${plural(r.count, 'lien', 'liens')}.` : 'Je ne trouve aucun lien principal sur cette page.' };
    return { reply: r.count ? `Voici ${plural(r.count, 'image', 'images')}.` : 'Je ne trouve aucune image sur cette page.' };
  }

  // 3. Recherche dans la page (Ctrl+F) : surligne et compte
  m = /^(?:cherche|recherche|trouve|surligne|montre moi|montre|ou est|ou sont|ou se trouve|trouve moi|cherche moi)\s+(?:le mot |les mots |l ?'? ?expression |le terme |le texte )?(.+?)\s+(?:sur|dans) (?:la|cette) page$/.exec(t)
    || /^(?:ctrl f|control f|controle f)\s+(.+)$/.exec(t)
    || /^combien de fois (?:y a t il |il y a |on voit |apparait )?(?:le mot )?(.+?)(?: (?:sur|dans) (?:la|cette) page)?(?: apparait)?$/.exec(t);
  if (m) {
    // le mot tel qu'il a été dit (avec ses accents), si on le retrouve dans la phrase d'origine
    const r0 = /(?:cherche|recherche|trouve|surligne|montre|où est|ou est|où sont|ou sont|où se trouve|ou se trouve|ctrl f|control f|contrôle f|combien de fois)(?:[- ]moi)?\s+(?:le mot |les mots |l['’]expression |le terme |le texte |y a-t-il |il y a )?[«"“]?\s*(.+?)\s*[»"”]?\s+(?:sur|dans) (?:la|cette) page\s*[.?!]*$/i.exec(raw)
      || /(?:ctrl f|control f|contrôle f)\s+[«"“]?\s*(.+?)\s*[»"”]?\s*[.?!]*$/i.exec(raw);
    const q = (r0 ? r0[1] : m[1]).trim();
    if (!q) return null;
    const r = await ctx.page('find', { text: q });
    if (r?.noPage) return { reply: NO_PAGE };
    if (r?.count == null) return { reply: `Je cherche « ${q} ».` };
    if (!r.count) return { reply: `Aucun résultat pour « ${q} » sur cette page.` };
    return { reply: `${r.count} ${r.count > 1 ? 'résultats trouvés' : 'résultat trouvé'}.` };
  }

  // 4. Vidéo de la page
  const vid = /(video|film|clip|stream|live|lecteur)/.test(t);
  const videoErr = (r) => (r?.noPage ? NO_PAGE : r?.none ? "Il n'y a pas de vidéo sur cette page." : r?.live ? "C'est un direct : impossible d'avancer ou de reculer." : "Je n'arrive pas à contrôler cette vidéo.");
  if (/(mini ?lecteur|image dans l ?'? ?image|picture in picture|\bpip\b|fenetre flottante|incrustation|petite fenetre)/.test(t)) {
    const off = /(sors|sortir|ferme|quitte|enleve|desactive|arrete|retire|remets la video|agrandis|reviens)/.test(t);
    const r = await ctx.page('pip', { mode: off ? 'off' : 'on' });
    if (r?.noPage) return { reply: NO_PAGE };
    return { reply: {
      ok: 'Mini-lecteur activé.', already: 'La vidéo est déjà en mini-lecteur.', exit: 'Mini-lecteur fermé.', notpip: "La vidéo n'est pas en mini-lecteur.",
      none: "Il n'y a pas de vidéo sur cette page.",
    }[r?.r] || 'Cette vidéo refuse le mini-lecteur.' };
  }
  if (/^((recommence|reprends|relance|remets|redemarre|rejoue) (la |cette )?video (au|du|depuis le) debut|(recommence|reprends|rejoue)( la video)? (du|au|depuis le) debut|recommence la video)$/.test(t)) {
    const r = await ctx.page('video', { action: 'seek', to: 0 });
    return { reply: r?.ok ? 'Retour au début.' : videoErr(r) };
  }
  const sec = parseDuration(t);
  if (sec && (/^(avance|recule|reviens|retourne|rembobine|saute|va|passe|rewind)\b/.test(t) || (vid && /(avance|recule|en arriere|plus loin)/.test(t)))) {
    const back = /^(recule|reviens|retourne|rembobine|rewind)\b|en arriere/.test(t);
    const r = await ctx.page('video', { action: 'seek', value: back ? -sec : sec });
    if (!r?.ok) return { reply: videoErr(r) };
    return { reply: `${back ? 'Je recule' : "J'avance"} de ${ctx.durationText(sec)}.` };
  }
  if (/^(rembobine|reviens un peu en arriere|recule un peu)$/.test(t)) {
    const r = await ctx.page('video', { action: 'seek', value: -10 });
    return { reply: r?.ok ? 'Je recule de 10 secondes.' : videoErr(r) };
  }
  if (!/^(quelle|quel|combien|c ?'? ?est quoi)/.test(t) && (/^((mets|passe|regle|lis|joue|lance) )?(la )?(video |lecture )?(en |a )?(vitesse|x ?\d)/.test(t) || /^(accelere|ralenti)/.test(t) || /(double vitesse|vitesse normale|deux fois plus (vite|lent))/.test(t))) {
    const rate = rateFrom(t, raw);
    if (rate) {
      if (rate.value != null && !(rate.value >= 0.25 && rate.value <= 4)) return { reply: 'Je peux régler la vitesse entre 0,25 et 4.' };
      const r = await ctx.page('video', { action: 'rate', ...rate });
      if (!r?.ok) return { reply: videoErr(r) };
      return { reply: r.rate === 1 ? 'Vitesse normale.' : `Vitesse ${frNum(r.rate)}.` };
    }
  }
  if (/^((mets|met) (la |cette )?video en pause|pause (la |sur la )?video|(arrete|stoppe|fige) (la |cette )?video)$/.test(t)) {
    const r = await ctx.page('video', { action: 'pause' });
    return { reply: r?.ok ? 'Vidéo en pause.' : videoErr(r) };
  }
  if (/^(reprends|relance|remets|continue|joue|lance|rejoue) (la |cette )?video( en route)?$/.test(t)) {
    const r = await ctx.page('video', { action: 'play' });
    return { reply: r?.ok ? "C'est reparti." : videoErr(r) };
  }

  // 5. Sauvegarder la page dans les notes du jour
  if (/^(sauvegarde|sauve|enregistre|garde|ajoute|mets|note|epingle|retiens|copie)( moi)? ((cette|la|ce|cet) (page|site|article|lien|video) )?(dans|a|aux|en|sur) (mes |les |mon |le |ma )?(notes|bloc notes|carnet|pense bete)( du jour)?$/.test(t)
    || /^(note|garde|sauvegarde|enregistre|retiens) (cette|la) page$/.test(t)) {
    const r = await ctx.page('note');
    if (r?.noPage) return { reply: NO_PAGE };
    if (!r?.ok) return { reply: "Je n'ai pas réussi à enregistrer cette page." };
    const title = r.title.length > 60 ? r.title.slice(0, 57).replace(/\s+\S*$/, '') + '…' : r.title;
    return { reply: `C'est noté : « ${title} » est dans tes notes du jour.` };
  }
  return null;
}

// ───── PC : volume, luminosité, médias, applis, verrouillage ─────
function amountIn(t) {
  const m = /(?:a|de|sur)?\s*(\d{1,3}|zero|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix|quinze|vingt|trente|quarante|cinquante|soixante|cent)\s*(?:%|pour ?cent|pourcent)?(?!\s*(?:min|sec|heure|h\b))/.exec(t);
  if (!m) return null;
  let n = numWord(m[1]);
  // « soixante dix », « quatre vingt »
  if (/soixante dix/.test(t)) n = 70; else if (/quatre vingt dix/.test(t)) n = 90; else if (/quatre vingt/.test(t)) n = 80;
  return Number.isNaN(n) ? null : Math.max(0, Math.min(100, n));
}
const APP_NAMES = /(calculatrice|calculette|bloc notes|explorateur( de fichiers)?|mes fichiers|parametres|reglages|gestionnaire des taches|paint|terminal|invite de commandes|horloge|spotify|discord|steam|word|excel|powerpoint|outlook|teams|vlc|obs|epic games|battle ?net|minecraft|visual studio code|vs code|photoshop|blender|audacity|zoom)/;
async function pcCommand(t, ctx) {
  if (!ctx.pc) return null;
  let m;
  // Volume
  const vol = /(volume|le son|du son|ton son|plus fort|moins fort|moins de bruit)/.test(t) && !/(son de la page|cet onglet|l ?'? ?onglet)/.test(t);
  if (vol || /^(mute|coupe tout|silence complet)/.test(t)) {
    if (/(coupe|mute|desactive|eteins|enleve) (le |du )?(son|volume)|^mute|^coupe tout/.test(t)) { await ctx.pc('mute', true); return { reply: 'Son coupé.' }; }
    if (/(remets|reactive|rallume|retablis|active) (le )?son/.test(t) && amountIn(t) === null) { await ctx.pc('mute', false); return { reply: 'Le son est revenu.' }; }
    const cur = (await ctx.pc('volume-get'))?.value ?? 50;
    let target = amountIn(t);
    const step = /(beaucoup|vraiment|a fond|grave)/.test(t) ? 25 : /(un (petit )?peu|legerement|un chouia)/.test(t) ? 6 : 12;
    if (/(a fond|au maximum|au max)/.test(t)) target = 100;
    else if (target === null && /(monte|augmente|plus fort|hausse|plus de son)/.test(t)) target = cur + step;
    else if (target === null && /(baisse|diminue|moins fort|moins de bruit|descend)/.test(t)) target = cur - step;
    else if (target === null && /(quel|combien|a combien|c ?'? ?est quoi|niveau)/.test(t)) return { reply: `Le volume est à ${cur} %.` };
    if (target === null) return null;
    target = Math.max(0, Math.min(100, Math.round(target)));
    const r = await ctx.pc('volume-set', target);
    return { reply: r?.ok === false ? "Je n'arrive pas à régler le volume." : `Volume à ${target} %.` };
  }
  // Luminosité
  if (/(luminosite|lumiere de l ?'? ?ecran|ecran (plus|moins) (clair|lumineux|sombre)|eclaire (plus|moins))/.test(t)) {
    const cur = (await ctx.pc('brightness-get'))?.value;
    let target = amountIn(t);
    if (/(a fond|au maximum|au max)/.test(t)) target = 100;
    else if (target === null && /(monte|augmente|plus (clair|lumineux)|eclaire plus|hausse)/.test(t)) target = (cur ?? 50) + 20;
    else if (target === null && /(baisse|diminue|moins (clair|lumineux)|plus sombre|eclaire moins|reduis)/.test(t)) target = (cur ?? 50) - 20;
    else if (target === null && /(quel|combien|c ?'? ?est quoi|niveau|a combien)/.test(t)) return { reply: cur >= 0 ? `La luminosité est à ${cur} %.` : "Je ne peux pas lire la luminosité de cet écran." };
    if (target === null) return null;
    target = Math.max(5, Math.min(100, Math.round(target)));
    const r = await ctx.pc('brightness-set', target);
    return { reply: r?.ok ? `Luminosité à ${target} %.` : "Ton écran ne me laisse pas régler sa luminosité (sur un écran externe, il faut que le DDC/CI soit activé dans son menu)." };
  }
  // Musique / vidéo
  if (/^(pause|mets (en )?pause|mets sur pause|stoppe la musique|arrete la musique|reprends|reprend|relance la musique|lecture|play)$/.test(t) || /(musique|chanson|morceau|piste|titre|video) (suivante?|precedente?)/.test(t) || /^(suivant|precedent|chanson d ?'? ?avant)$/.test(t)) {
    const v = /(suivant)/.test(t) ? 'suivant' : /(precedent|d ?'? ?avant)/.test(t) ? 'precedent' : 'pause';
    await ctx.pc('media', v);
    return { reply: '', silent: true, done: v };
  }
  // Applications du PC
  if ((m = /^(?:lance|ouvre|demarre|ouvrir|lancer)\s+(?:l ?'? ?appli(?:cation)?|le logiciel|le programme|le jeu)\s+(.+)$/.exec(t)) || ((m = /^(?:lance|ouvre|demarre)\s+(?:la |le |l ?'? ?|les )?(.+)$/.exec(t)) && APP_NAMES.test(m[1]) && !/(site|page)/.test(t))) {
    const name = m[1].replace(/^(la|le|les|l ?'?)\s+/, '').replace(/^calculette$/, 'calculatrice').replace(/^mes fichiers$|^explorateur de fichiers$/, 'explorateur').replace(/^vs code$/, 'visual studio code').trim();
    const explicit = /(appli|logiciel|programme|le jeu)/.test(t);
    if (ctx.openApp) {
      // applis installées (menu Démarrer, Store, jeux) ; sinon, pour « ouvre Spotify » sans l'appli, on ouvre le site
      const r = await ctx.openApp(name, { strict: !explicit });
      if (r?.ok) return { reply: pickOne([`J'ouvre ${r.name}.`, `C'est parti, j'ouvre ${r.name}.`, `${r.name}, c'est parti.`]) };
      if (!explicit) return null;
      return { reply: `Je ne trouve pas « ${name} » parmi tes applications. Tu veux que je cherche un site à la place ?`, followUp: true };
    }
    const r = await ctx.pc('app', name);
    if (r?.ok) return { reply: pickOne(["C'est parti.", 'Je te lance ça.', 'Et voilà.']) };
    return { reply: "Je ne trouve pas cette application sur ton PC. Tu veux que je cherche un site à la place ?", followUp: true };
  }
  // VPN du navigateur
  if (/\b(vpn|v p n)\b/.test(t) || /(passe|navigue|surfe) (par|via|avec|sur) tor\b/.test(t)) {
    if (/(desactive|coupe|arrete|enleve|eteins|stop)/.test(t)) { ctx.vpn?.('off'); return { reply: 'VPN coupé.' }; }
    if (/(est ce que|il est|statut|etat|actif \?|ou en est)/.test(t) && !/(active|allume|mets|lance)/.test(t)) {
      const s = ctx.vpn?.('status');
      return { reply: s?.status === 'on' ? `Oui, le VPN est actif${s.loc ? ', avec une sortie ' + s.loc : ''}.` : 'Non, le VPN est désactivé.' };
    }
    const mode = /\btor\b/.test(t) ? 'tor' : /proton/.test(t) ? 'proton' : /warp|cloudflare/.test(t) ? 'warp' : 'on';
    const r = ctx.vpn?.(mode);
    if (r?.needFile) return { reply: "Pour Proton, il me faut d'abord un fichier WireGuard : clique sur le globe à côté du bouclier, puis « Ajouter un pays Proton VPN »." };
    return { reply: mode === 'tor' ? "Je passe par Tor. Ça peut prendre une demi-minute, et ce sera plus lent." : "J'active le VPN, une seconde." };
  }
  if (/verrouille (l ?'? ?ordi|le pc|l ?'? ?ordinateur|la session|l ?'? ?ecran|tout)/.test(t)) { setTimeout(() => ctx.pc('lock'), 1200); return { reply: 'Je verrouille. À tout de suite !' }; }
  if (/(batterie)/.test(t) && /(combien|reste|niveau|quel|charge|ou en est)/.test(t)) {
    const b = await ctx.pc('battery');
    if (!b?.ok) return { reply: "Je ne trouve pas de batterie sur ce PC." };
    return { reply: `Il te reste ${b.value} % de batterie${b.charging ? ', et le PC est en charge' : ''}.` };
  }
  if (/(mets|passe) (le pc|l ?'? ?ordi|l ?'? ?ordinateur) en veille/.test(t)) { pending = 'sleep'; return { reply: 'Je mets le PC en veille ? Dis oui pour confirmer.', followUp: true }; }
  return null;
}

// Actions demandées par l'IA (balises [VOLUME: …], [APPLI: …]…)
async function weatherReply(city, when, ctx) {
  const w = await ctx.weather(city, when);
  if (w?.ask) { pending = 'weather'; return { reply: 'Pour quelle ville ?', followUp: true }; }
  if (w?.notFound) return { reply: `Je ne trouve pas la ville « ${w.notFound} ». Tu peux répéter ?`, followUp: true, setPending: (pending = 'weather') };
  if (w?.text) return { reply: w.text };
  ctx.search('météo ' + (city || ''));
  return { reply: "Je n'arrive pas à joindre le service météo, voici les résultats du web." };
}

// Phrases et préfixes envoyés au moteur hors ligne pour mieux les reconnaître
function grammar(shortcuts) {
  const sites = ['YouTube', 'Twitch', 'GitHub', 'Claude', 'Gmail', 'Google', 'Wikipédia', 'Netflix', 'Discord', 'Instagram', 'Spotify', 'Amazon', ...(shortcuts || []).map((s) => s.title)];
  const phrases = new Set();
  for (const s of sites) { phrases.add(`ouvre ${s}`); phrases.add(`va sur ${s}`); }
  [
    'passe en mode cours', 'ouvre mon espace travail', 'espace perso', 'écran scindé', 'mets les notes à droite', 'ouvre le planning à droite',
    'permute les écrans', 'quitte l’écran scindé', 'nettoie la page', 'mode lecture', 'cherche sur la page',
    'montre-moi les prix', 'montre-moi les liens', 'montre-moi les images', 'mets la vidéo en mini-lecteur', 'avance de 30 secondes',
    'recule de 10 secondes', 'vitesse 1,5', 'sauvegarde cette page dans mes notes', 'nouvel onglet', "ferme l'onglet", 'onglet privé', 'onglet suivant', 'onglet précédent', 'retour', 'page suivante', 'actualise',
    'descends', 'monte', 'tout en haut', 'tout en bas', 'zoom avant', 'zoom arrière', 'plein écran',
    'quelle heure est-il', 'quel jour sommes-nous', 'mon prochain cours',
    "quels cours aujourd'hui", 'quels cours demain', 'quels cours après-demain', "j'ai quoi demain", "j'ai quoi aujourd'hui",
    ...DAY_NAMES.slice(1, 6).map((d) => `quels cours ${d}`),
    'ouvre mes notes', 'ouvre le planning', "ouvre l'emploi du temps", 'mode clair', 'mode sombre', 'lis la page', 'lis la sélection',
    'arrête', 'merci', 'bonjour', 'raconte-moi une blague', 'quelle est la météo', "qu'est-ce que tu sais faire",
    'mets pause', 'mets la musique en pause', 'mets YouTube en pause', 'reprends', 'relance la musique', 'relance la vidéo', 'chanson suivante', 'chanson précédente',
    "qu'est-ce qui joue", 'coupe le son de YouTube', 'remets le son de YouTube', 'montre-moi la vidéo', 'aide musique', 'aide onglets', 'aide page',
    "combien d'onglets", "rouvre l'onglet fermé", "duplique l'onglet", "épingle l'onglet", 'ferme les autres onglets', "va sur l'onglet",
    'ajoute aux favoris', 'ouvre mes favoris', "ouvre l'historique", 'ouvre mes téléchargements', 'copie le lien', "fais une capture d'écran",
    "c'est quoi ce site", 'combien de mémoire', 'libère la mémoire', 'active le mode performance', 'désactive le mode performance',
    'pile ou face', 'lance un dé', 'combien de jours avant Noël', 'répète', 'tu sais faire quoi',
  ].forEach((p) => phrases.add(p));
  return {
    phrases: [...phrases],
    prefixes: ['cherche', 'recherche', 'note que', 'rappelle-moi de', 'va sur', 'mets', 'météo à', 'qui est', "c'est quoi", "qu'est-ce que", 'parle-moi de', 'combien font', 'minuteur de', 'rappelle-moi dans'],
  };
}

module.exports = { handle, grammar, coursesFor, norm };
