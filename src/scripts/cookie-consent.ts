/**
 * CookieConsent — runtime helper
 * Datum: 2026-04-30, úprava 2026-12-07 (REG-048: verze a platnost volby, evidence v Registračce,
 * GA až po souhlasu, mazání `_ga*` po odvolání)
 *
 * Spravuje stav souhlasu s cookies v localStorage:
 *
 *   pp.cookie.consent = {
 *     id: string (UUID v4, zůstává stejné pro všechny volby téhož prohlížeče),
 *     v: string (verze textu, CONSENT_VERSION),
 *     date: string (ISO, čas volby),
 *     exp: number (ms, konec platnosti volby),
 *     method: 'accept_all' | 'reject_all' | 'custom' | 'withdraw',
 *     necessary: true (vždy),
 *     analytics: boolean,
 *     marketing: boolean,
 *     external: boolean
 *   }
 *
 * Volba jiné verze nebo po platnosti se nebere → znovu se zobrazí lišta.
 * Každá volba se zapíše do evidence souhlasů Registračky (`POST /api/v1/consents`,
 * bez cookies a bez osobních údajů), pokud je nastavený `PUBLIC_CONSENT_ENDPOINT`.
 *
 * Panel otevírá cokoli s `data-cookie-action="open-panel"` (kolečko vlevo dole,
 * „Nastavit podrobně“ v liště, „Nastavení cookies“ v patičce).
 */

import {
  CONSENT_ENDPOINT,
  CONSENT_SITE,
  CONSENT_STORAGE_KEY,
  CONSENT_VALIDITY_DAYS,
  CONSENT_VERSION,
} from '@data/cookie-consent';
import { applyAnalytics } from '@scripts/analytics';

const DAY_MS = 24 * 60 * 60 * 1000;
const CONSENT_LANGS = ['cs', 'en', 'de', 'sk', 'uk'];

export type CookieCategory = 'necessary' | 'analytics' | 'marketing' | 'external';
type OptionalCategory = Exclude<CookieCategory, 'necessary'>;
const OPTIONAL: OptionalCategory[] = ['analytics', 'marketing', 'external'];

export type ConsentMethod = 'accept_all' | 'reject_all' | 'custom' | 'withdraw';

export interface CookieConsent {
  id: string;
  v: string;
  date: string;
  exp: number;
  method: ConsentMethod;
  necessary: true;
  analytics: boolean;
  marketing: boolean;
  external: boolean;
}

declare global {
  interface Window {
    ppConsent?: CookieConsent;
  }
}

function generateUUID(): string {
  if (typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Starší prohlížeče: UUID v4 z crypto.getRandomValues (endpoint přijímá jen v4)
  const a = new Uint8Array(16);
  crypto.getRandomValues(a);
  a[6] = (a[6] & 0x0f) | 0x40;
  a[8] = (a[8] & 0x3f) | 0x80;
  const h = Array.from(a, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** Uložený záznam bez ohledu na platnost (kvůli zachování čísla souhlasu a zjištění odvolání). */
function readStored(): Partial<CookieConsent> | null {
  try {
    const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CookieConsent>;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

/** Platná volba: stejná verze textu a neprošlá platnost. */
function isValid(c: Partial<CookieConsent> | null): c is CookieConsent {
  return Boolean(
    c &&
      typeof c.id === 'string' &&
      c.v === CONSENT_VERSION &&
      typeof c.exp === 'number' &&
      Date.now() < c.exp,
  );
}

function saveConsent(consent: CookieConsent) {
  window.ppConsent = consent;
  try {
    localStorage.setItem(CONSENT_STORAGE_KEY, JSON.stringify(consent));
  } catch {
    /* localStorage zakázaný (soukromý režim) — volba platí jen pro tuto stránku */
  }
}

function pageLang(): string {
  const l = (document.documentElement.lang || 'cs').slice(0, 2).toLowerCase();
  return CONSENT_LANGS.includes(l) ? l : 'cs';
}

/** Zápis volby do evidence souhlasů Registračky. Chyba nesmí rozbít web, proto se ignoruje. */
function recordConsent(c: CookieConsent) {
  if (!CONSENT_ENDPOINT) return;
  const body = JSON.stringify({
    consent_id: c.id,
    version: c.v,
    method: c.method,
    categories: { necessary: true, analytics: c.analytics, marketing: c.marketing, external: c.external },
    lang: pageLang(),
    site: CONSENT_SITE,
    page: window.location.pathname,
  });
  try {
    // credentials: 'omit' — žádné cookies ani relace; keepalive — zápis doběhne i při odchodu ze stránky.
    fetch(CONSENT_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      credentials: 'omit',
      mode: 'cors',
      keepalive: true,
    }).catch(() => {
      /* výpadek evidence se pozná v přehledu Registračky */
    });
  } catch {
    /* starý prohlížeč bez fetch */
  }
}

function formatDate(value: string | number, lang: string): string {
  try {
    return new Date(value).toLocaleDateString(lang === 'uk' ? 'uk-UA' : lang, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  } catch {
    return String(value);
  }
}

// — UI ———————————————————————————————————————————

function init() {
  const banner = document.querySelector<HTMLElement>('[data-cookie-banner]');
  const root = document.querySelector<HTMLElement>('[data-cookie-consent]');
  const panel = document.querySelector<HTMLElement>('#cookie-panel');
  if (!banner || !root || !panel) return;

  const lang = pageLang();
  const checkboxes = Array.from(panel.querySelectorAll<HTMLInputElement>('[data-cookie-cat]'));
  const meta = panel.querySelector<HTMLElement>('[data-cookie-meta]');
  const dateEl = panel.querySelector<HTMLElement>('[data-cookie-date]');
  const validEl = panel.querySelector<HTMLElement>('[data-cookie-valid]');
  const versionEl = panel.querySelector<HTMLElement>('[data-cookie-version]');
  const idEl = panel.querySelector<HTMLElement>('[data-cookie-id]');
  const openBtn = root.querySelector<HTMLButtonElement>('[data-cookie-action="open-panel"]');

  const stored = readStored();
  let current: CookieConsent | null = isValid(stored) ? stored : null;
  // Číslo souhlasu se drží i po změně verze nebo vypršení → historie voleb jednoho prohlížeče v evidenci.
  const consentId = stored && typeof stored.id === 'string' && UUID_V4.test(stored.id) ? stored.id : generateUUID();

  const syncUI = (consent: CookieConsent | null) => {
    checkboxes.forEach((cb) => {
      const cat = cb.dataset.cookieCat as OptionalCategory;
      cb.checked = consent ? Boolean(consent[cat]) : false; // nikdy předzaškrtnuté
    });
    if (consent && meta) {
      if (dateEl) dateEl.textContent = formatDate(consent.date, lang);
      if (validEl) validEl.textContent = formatDate(consent.exp, lang);
      if (versionEl) versionEl.textContent = consent.v;
      if (idEl) idEl.textContent = consent.id;
      meta.removeAttribute('hidden');
    } else if (meta) {
      meta.setAttribute('hidden', '');
    }
  };

  let lastFocus: HTMLElement | null = null;
  const isOpen = () => !panel.classList.contains('hidden');
  const setPanelOpen = (open: boolean) => {
    if (open && !isOpen()) lastFocus = document.activeElement as HTMLElement | null;
    panel.classList.toggle('hidden', !open);
    root.classList.toggle('is-open', open);
    openBtn?.setAttribute('aria-expanded', String(open));
    if (open) {
      syncUI(current);
      panel.querySelector<HTMLElement>('button, input')?.focus();
    }
  };
  const closePanel = () => {
    if (!isOpen()) return;
    setPanelOpen(false);
    (lastFocus && document.contains(lastFocus) ? lastFocus : openBtn)?.focus();
  };

  const showBanner = (visible: boolean) => {
    banner.toggleAttribute('hidden', !visible);
  };

  const decide = (requested: ConsentMethod, cats: Record<OptionalCategory, boolean>) => {
    const prevAny = Boolean(current && OPTIONAL.some((c) => current?.[c]));
    const anyNow = OPTIONAL.some((c) => cats[c]);
    let method: ConsentMethod = requested;
    // Odmítnutí po dřívějším souhlasu = odvolání (v evidenci odlišené od prvního odmítnutí).
    if (!anyNow) method = prevAny ? 'withdraw' : 'reject_all';

    const now = Date.now();
    const consent: CookieConsent = {
      id: consentId,
      v: CONSENT_VERSION,
      date: new Date(now).toISOString(),
      exp: now + CONSENT_VALIDITY_DAYS * DAY_MS,
      method,
      necessary: true,
      analytics: cats.analytics,
      marketing: cats.marketing,
      external: cats.external,
    };
    current = consent;
    saveConsent(consent);
    recordConsent(consent);
    applyAnalytics(consent, true);
    syncUI(consent);
    showBanner(false);
    closePanel();
    document.dispatchEvent(new CustomEvent('pp-consent-change', { detail: consent }));
  };

  // — Akce ————————————————————————————————————————

  document.addEventListener('click', (e) => {
    const target = (e.target as HTMLElement | null)?.closest<HTMLElement>('[data-cookie-action]');
    if (!target) {
      // Klik mimo panel jej zavře
      if (isOpen() && !root.contains(e.target as Node)) setPanelOpen(false);
      return;
    }
    const action = target.dataset.cookieAction;

    if (action === 'open-panel') {
      e.preventDefault();
      // Kolečko panel přepíná; odkaz v patičce nebo v liště ho vždy otevře.
      if (target === openBtn) setPanelOpen(!isOpen());
      else setPanelOpen(true);
    } else if (action === 'close-panel') {
      closePanel();
    } else if (action === 'accept-all') {
      decide('accept_all', { analytics: true, marketing: true, external: true });
    } else if (action === 'reject-non-essential') {
      decide('reject_all', { analytics: false, marketing: false, external: false });
    } else if (action === 'save') {
      const cats: Record<OptionalCategory, boolean> = { analytics: false, marketing: false, external: false };
      checkboxes.forEach((cb) => {
        const cat = cb.dataset.cookieCat as OptionalCategory;
        if (OPTIONAL.includes(cat)) cats[cat] = cb.checked;
      });
      decide('custom', cats);
    }
  });

  // Esc zavře panel
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen()) closePanel();
  });

  // Odkaz s #nastaveni-cookies (např. ze stránky Cookies) otevře panel
  if (window.location.hash === '#nastaveni-cookies') setPanelOpen(true);

  // — Init ————————————————————————————————————————

  if (current) {
    window.ppConsent = current;
    syncUI(current);
    showBanner(false);
    applyAnalytics(current);
  } else {
    // Bez platné volby (první návštěva, nová verze textu, vypršelo): nic nepovinného, staré cookies pryč.
    syncUI(null);
    showBanner(true);
    applyAnalytics({ analytics: false, marketing: false });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
  init();
}
