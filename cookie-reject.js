'use strict';
// ─────────────────────────── Rejet automatique des bannières de cookies ───────────────────────────
// Moteur léger dans l'esprit de Consent-O-Matic / autoconsent :
//   1. règles par gestionnaire de consentement (OneTrust, Didomi, Cookiebot, Sourcepoint…) ;
//   2. à défaut, détection générique : un bloc qui parle de cookies + un bouton dont le texte
//      correspond EXACTEMENT à un refus (« Tout refuser », « Continuer sans accepter », « Reject all »…).
//      Jamais de clic sur un bouton « Accepter » (sauf « accepter uniquement les nécessaires »).
//   3. si aucun bouton de refus : le bandeau est masqué (aucun consentement donné).
// Ensuite le défilement est rétabli (overflow: hidden / classes de blocage posées par le bandeau).
// Exécuté par main.js dans un monde isolé (les scripts du site ne le voient pas), sur chaque page.

const WORLD = 1004;

// Gestionnaires connus. d = détection (visible), r = boutons de refus (dans l'ordre),
// o = ouvrir les réglages puis r2, h = conteneur à masquer, l = classes qui bloquent le défilement.
const RULES = [
  { n: 'OneTrust', d: '#onetrust-banner-sdk, #onetrust-pc-sdk', r: ['#onetrust-reject-all-handler', '.ot-pc-refuse-all-handler'], o: '#onetrust-pc-btn-handler', r2: ['.ot-pc-refuse-all-handler', '.save-preference-btn-handler'], h: '#onetrust-consent-sdk', l: ['ot-overflow-hidden'] },
  { n: 'Didomi', d: '#didomi-notice, .didomi-popup-container', r: ['#didomi-notice-disagree-button', '.didomi-continue-without-agreeing', '[data-testid="notice-disagree-button"]', '.didomi-button-standard[aria-label*="efuser" i]'], h: '#didomi-host', l: ['didomi-popup-open', 'didomi-popup-open-ios'] },
  { n: 'Cookiebot', d: '#CybotCookiebotDialog', r: ['#CybotCookiebotDialogBodyButtonDecline', '#CybotCookiebotDialogBodyLevelButtonLevelOptinDeclineAll', '[data-cookiebanner="reject_button"]'], h: '#CybotCookiebotDialog, #CybotCookiebotDialogBodyUnderlay', l: ['CybotCookiebotDialogActive'] },
  { n: 'Usercentrics', d: '#usercentrics-root, #usercentrics-cmp-ui', r: ['[data-testid="uc-deny-all-button"]', 'button.deny', '#deny'], h: '#usercentrics-root, #usercentrics-cmp-ui', l: ['overflowHidden'] },
  { n: 'Quantcast', d: '.qc-cmp2-container', r: ['.qc-cmp2-summary-buttons button[mode="secondary"]:not([aria-label*="option" i])'], h: '.qc-cmp2-container', l: ['qc-cmp-ui-showing'] },
  { n: 'TrustArc', d: '#truste-consent-track, .truste_box_overlay', r: ['#truste-consent-required', '.truste-button2'], h: '#truste-consent-track, .truste_box_overlay, .truste_overlay' },
  { n: 'Axeptio', d: '#axeptio_overlay .axeptio_widget, #axeptio_main_button', r: ['#axeptio_btn_dismiss', 'button[aria-label*="refuser" i]'], h: '#axeptio_overlay' },
  { n: 'tarteaucitron', d: '#tarteaucitronRoot #tarteaucitronAlertBig, #tarteaucitronRoot #tarteaucitron', r: ['#tarteaucitronAllDenied2', '.tarteaucitronDeny', '#tarteaucitronAllDenied'], h: '#tarteaucitronRoot', l: ['tarteaucitron-modal-open'] },
  { n: 'CookieYes', d: '.cky-consent-container:not(.cky-hide), #cookie-law-info-bar', r: ['.cky-btn-reject', '#cookie_action_close_header_reject', '.cli_action_button[data-cli_action="reject"]'], h: '.cky-consent-container, .cky-overlay, #cookie-law-info-bar' },
  { n: 'Complianz', d: '.cmplz-cookiebanner:not(.cmplz-hidden)', r: ['.cmplz-btn.cmplz-deny'], h: '.cmplz-cookiebanner, #cmplz-cookiebanner-container' },
  { n: 'iubenda', d: '#iubenda-cs-banner', r: ['.iubenda-cs-reject-btn'], h: '#iubenda-cs-banner', l: ['iubenda-cs-visible'] },
  { n: 'Google Funding Choices', d: '.fc-consent-root', r: ['.fc-cta-do-not-consent', '.fc-button.fc-cta-do-not-consent'], o: '.fc-cta-manage-options', r2: ['.fc-confirm-choices'], h: '.fc-consent-root', l: ['fc-consent-root-open'] },
  { n: 'Klaro', d: '.klaro .cookie-notice, .klaro .cookie-modal', r: ['.klaro .cn-decline', '.klaro .cm-btn-decline'], h: '.klaro' },
  { n: 'Osano', d: '.osano-cm-window .osano-cm-dialog:not(.osano-cm-dialog--hidden)', r: ['.osano-cm-denyAll', '.osano-cm-button--type_denyAll'], h: '.osano-cm-window' },
  { n: 'Borlabs', d: '#BorlabsCookieBox ._brlbs-block-content, #BorlabsCookieBox .brlbs-cmpnt-dialog', r: ['a[data-cookie-refuse]', '._brlbs-refuse-btn a', '.brlbs-btn-accept-only-essential'], h: '#BorlabsCookieBox' },
  { n: 'consentmanager', d: '#cmpbox, #cmpwrapper', r: ['.cmpboxbtnno', 'a.cmpboxbtn.cmpboxbtnno', '.cmpboxbtnyescustomchoices'], h: '#cmpbox, #cmpbox2, #cmpwrapper' },
  { n: 'Termly', d: '[data-tid="banner-decline"]', r: ['[data-tid="banner-decline"]'] },
  { n: 'Evidon', d: '#_evidon_banner, #_evidon-banner', r: ['#_evidon-decline-button'], h: '#_evidon_banner, #_evidon-banner' },
  { n: 'Commanders Act', d: '#popin_tc_privacy, #footer_tc_privacy', r: ['#popin_tc_privacy_button_2', '#footer_tc_privacy_button_2', '#footer_tc_privacy_button_3'], h: '#popin_tc_privacy, #footer_tc_privacy, #privacy-overlay' },
  { n: 'Sourcepoint', d: '[id^="sp_message_container"]', r: [], h: '[id^="sp_message_container"], .sp_veil', l: ['sp-message-open'] },
  { n: 'Shopify', d: '.shopify-pc__banner__dialog', r: ['.shopify-pc__banner__btn-decline'], h: '.shopify-pc__banner__dialog' },
  { n: 'Amazon', d: '#sp-cc', r: ['#sp-cc-rejectall-link'], h: '#sp-cc' },
  { n: 'Sirdata', d: '#sd-cmp', r: [], h: '#sd-cmp' },
  { n: 'Ketch', d: '#lanyard_root', r: ['#lanyard_root button[aria-label*="reject" i]'], h: '#lanyard_root' },
];

// Iframes de consentement (autre origine) : le même moteur y est lancé (seulement le clic de refus).
const FRAME_HOSTS = /(^|\.)(privacy-mgmt\.com|sourcepoint\.com|consent-pref\.trustarc\.com|consent\.trustarc\.com|cmp\.inmobi\.com|consentmanager\.net|consent\.cookiebot\.com|cdn\.privacy-mgmt\.com|consent\.google\.[a-z.]+|consent\.youtube\.com)$/i;

function engine(opt) {
  const FRAME = !!opt.frame;
  if (window.__nexaCookieRun) return window.__nexaCookieRun;
  const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/[\s ]+/g, ' ').replace(/^[^a-z0-9]+|[^a-z0-9)]+$/g, '').trim();
  // refus (texte entier du bouton, sans accents ni ponctuation aux bords)
  const REJECT = new RegExp('^(' + [
    'tout refuser', 'refuser tout', 'tout rejeter', 'rejeter tout', 'refuser', 'rejeter', 'je refuse', 'refuser et fermer', 'fermer et refuser',
    'refuser les cookies', 'refuser tous les cookies', 'refuser les cookies (optionnels|facultatifs|non essentiels|non necessaires|publicitaires)',
    'refuser (les )?(traceurs|cookies et traceurs)', 'continuer sans accepter( les cookies)?', 'poursuivre sans accepter', 'continuer sans consentir',
    'non merci', 'non,? merci', 'refuser et continuer', 'je ne (veux|souhaite) pas', '(accepter |utiliser |autoriser )?uniquement les (cookies |traceurs )?(strictement )?(necessaires|essentiels|indispensables)',
    '(cookies )?(strictement )?(necessaires|essentiels) uniquement', 'seulement les (cookies )?(necessaires|essentiels)', 'seulement necessaires',
    'reject all', 'reject', 'reject all cookies', 'reject (optional|non-essential|non essential|additional|unnecessary) cookies', 'decline', 'decline all',
    'decline (optional|all|non-essential) cookies', 'deny', 'deny all', 'refuse all', 'refuse', 'i do not accept', 'do not accept', 'disagree', 'i disagree',
    'only (strictly )?(necessary|essential|required)( cookies)?', '(strictly )?(necessary|essential|required) cookies only', '(allow|accept|use) (only )?(strictly )?(necessary|essential|required) cookies( only)?',
    'continue without (accepting|agreeing|consent)', 'no,? thanks', 'necessary only', 'essential only',
    'alle ablehnen', 'ablehnen', 'nur (notwendige|erforderliche|essenzielle)( cookies)?( akzeptieren| zulassen)?', 'rechazar( todo| todas| todas las cookies)?', 'rifiuta( tutto| tutti)?',
    'alles weigeren', 'weigeren', 'rejeitar( tudo| todos)?', 'odmietnut vsetko', 'odrzuc wszystkie',
  ].join('|') + ')$');
  const COOKIE_TXT = /cookie|consent|traceur|rgpd|gdpr|donnees personnelles|vie privee|privacy|tracking|datenschutz|privacidad/;
  const LOCKS = ['modal-open', 'noscroll', 'no-scroll', 'overflow-hidden', 'scroll-lock', 'cmp-open', 'cookie-open', 'cookies-open', 'consent-open', 'has-cookie-banner', 'cookie-consent-open', 'is-cookie-banner-open', 'disable-scroll', 'stop-scrolling'];

  const visible = (el) => {
    if (!el || !el.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05;
  };
  // cherche aussi dans les shadow DOM ouverts (Usercentrics…)
  const qsaDeep = (root, sel, out = []) => {
    try { root.querySelectorAll(sel).forEach((e) => out.push(e)); } catch { return out; }
    const all = root.querySelectorAll('*');
    for (const e of all) if (e.shadowRoot) qsaDeep(e.shadowRoot, sel, out);
    return out;
  };
  const first = (sels, root = document) => { for (const s of sels) { for (const e of qsaDeep(root, s)) if (visible(e)) return e; } return null; };
  const label = (b) => norm(b.innerText || b.textContent || b.value || b.getAttribute('aria-label') || b.title || '');
  const CLICKABLE = 'button, a, [role="button"], input[type="button"], input[type="submit"], span[tabindex], div[tabindex]';
  const rejectButton = (root) => {
    const list = qsaDeep(root, CLICKABLE).filter((b) => visible(b) && !b.disabled);
    let best = null, bestRank = 99;
    for (const b of list) {
      const t = label(b);
      if (!t || t.length > 70 || !REJECT.test(t)) continue;
      const rank = /tout|all|alle|todo|tutto/.test(t) ? 0 : /sans accepter|without/.test(t) ? 1 : 2;
      if (rank < bestRank) { best = b; bestRank = rank; }
    }
    return best;
  };
  const click = (el) => {
    try { el.scrollIntoView?.({ block: 'nearest' }); } catch {}
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) {
      try { el.dispatchEvent(new (type.startsWith('pointer') ? PointerEvent : MouseEvent)(type, { bubbles: true, cancelable: true, view: window })); } catch {}
    }
    el.click();
  };
  const hide = (el) => { if (el) el.style.setProperty('display', 'none', 'important'); };
  let handled = 0;
  const done = [];
  const unlock = (extra = []) => {
    const html = document.documentElement, body = document.body;
    for (const el of [html, body]) {
      if (!el) continue;
      for (const c of [...LOCKS, ...extra]) el.classList.remove(c);
      for (const p of ['overflow', 'overflow-y']) if (/hidden|clip/.test(el.style.getPropertyValue(p))) el.style.removeProperty(p);
      if (el === body && el.style.position === 'fixed') {   // bandeau qui fige la page en position: fixed
        const top = -parseInt(el.style.top || '0', 10) || 0;
        el.style.removeProperty('position'); el.style.removeProperty('top'); el.style.removeProperty('width');
        if (top) window.scrollTo(0, top);
      }
    }
    // toujours bloqué alors que la page est plus haute que la fenêtre → on redonne la barre de défilement
    const tall = Math.max(html.scrollHeight, body?.scrollHeight || 0) > innerHeight + 40;
    for (const el of [html, body]) {
      if (el && tall && /hidden|clip/.test(getComputedStyle(el).overflowY)) el.style.setProperty('overflow-y', 'auto', 'important');
    }
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const waitFor = async (sels, ms = 2500) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const e = first(sels); if (e) return e; await sleep(150); } return null; };

  async function tryRules() {
    for (const R of RULES) {
      if (done.includes(R.n)) continue;
      const box = first([R.d]);
      if (!box) continue;
      done.push(R.n);
      let how = null;
      let b = first(R.r || []);
      if (!b && R.r?.length) b = rejectButton(box.closest(R.h || R.d) || box);   // libellé maison : on cherche « Tout refuser » dans le bandeau
      if (b) { click(b); how = 'reject'; }
      else if (R.o && first([R.o])) {
        click(first([R.o]));
        const b2 = await waitFor(R.r2 || []);
        if (b2) { click(b2); how = 'reject'; }
      }
      await sleep(700);
      if (!how || visible(first([R.d]))) {
        for (const s of (R.h || R.d).split(',')) for (const e of qsaDeep(document, s.trim())) hide(e);
        how = how || 'hide';
      }
      unlock(R.l || []);
      handled++;
      return { cmp: R.n, how };
    }
    return null;
  }
  function tryGeneric() {
    const sel = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i], [id*="rgpd" i], [class*="rgpd" i], [aria-label*="cookie" i], [aria-label*="consent" i], [role="dialog"], [role="alertdialog"], [aria-modal="true"], dialog[open]';
    const cands = qsaDeep(document, sel).filter((e) => e !== document.body && e !== document.documentElement && visible(e));
    // les plus extérieurs d'abord, une seule fois par bandeau
    const roots = cands.filter((e) => !cands.some((o) => o !== e && o.contains(e)));
    for (const root of roots) {
      if (root.dataset.nexaCk) continue;
      const txt = norm(root.innerText || '').slice(0, 5000);
      if (!COOKIE_TXT.test(txt) || txt.length > 4500) continue;
      const b = rejectButton(root);
      const cs = getComputedStyle(root);
      const floating = /fixed|sticky/.test(cs.position) || root.matches('[role="dialog"], [aria-modal="true"], dialog');
      if (!b && !floating) continue;
      root.dataset.nexaCk = '1';
      if (b) click(b); else hide(root);
      handled++;
      setTimeout(() => { if (visible(root) && /fixed|sticky/.test(getComputedStyle(root).position)) hide(root); unlock(); }, 700);
      return { cmp: 'générique', how: b ? 'reject' : 'hide' };
    }
    return null;
  }
  async function frameOnly() {   // dans l'iframe d'un gestionnaire (Sourcepoint…) : uniquement le bouton de refus
    const b = rejectButton(document);
    if (!b) return null;
    click(b); handled++;
    return { cmp: 'iframe ' + location.hostname, how: 'reject' };
  }

  window.__nexaCookieRun = new Promise((resolve) => {
    const results = [];
    let busy = false, last = 0, quietUntil = 0;
    const t0 = Date.now();
    const scan = async () => {
      if (busy) return;
      busy = true;
      try {
        const r = FRAME ? await frameOnly() : (await tryRules()) || tryGeneric();
        if (r) { results.push(r); quietUntil = Date.now() + 2500; }
      } catch {}
      busy = false;
      last = Date.now();
    };
    let mo = null;
    const finish = () => { clearInterval(iv); mo?.disconnect(); resolve({ handled, results }); };
    // les bandeaux arrivent souvent après le chargement : on surveille 12 s (puis 2,5 s après chaque bandeau traité)
    const iv = setInterval(() => {
      const now = Date.now();
      if ((now - t0 > 12000 && now > quietUntil) || (handled && now > quietUntil && now - t0 > 4000)) return finish();
      if (now - last > 400) scan();
    }, 300);
    try { mo = new MutationObserver(() => { if (Date.now() - last > 250) scan(); }); mo.observe(document.documentElement, { childList: true, subtree: true }); } catch {}
    scan();
  });
  return window.__nexaCookieRun;
}

// le moteur lit RULES : la liste est recopiée dans le code envoyé (la fonction est sérialisée, sans accès au module)
function build(frame) {
  return `(() => { const RULES = ${JSON.stringify(RULES)}; return (${engine.toString()})(${JSON.stringify({ frame })}); })()`;
}

module.exports = { WORLD, RULES, FRAME_HOSTS, pageScript: () => build(false), frameScript: () => build(true) };
