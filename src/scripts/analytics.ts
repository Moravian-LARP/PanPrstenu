/**
 * Google Analytics 4 — načtení až po souhlasu (Consent Mode v2 v režimu basic)
 * Datum: 2026-12-07
 *
 * REG-048: Dřív se gtag.js načítal vždy (advanced režim, cookieless pingy před souhlasem).
 * Teď se před souhlasem s analytikou nenačte nic a na Google neodejde žádný požadavek.
 * Po souhlasu se nastaví výchozí stav „denied“, hned po něm „update“ podle volby
 * a teprve pak se vloží gtag.js. Po odvolání se měření vypne (`ga-disable-<ID>`)
 * a smažou se cookies `_ga*`, `_gid`, `_gat*` (a `_gcl_*` u marketingu).
 */

import { CONSENT_CLEANUP, GA4_ID } from '@data/cookie-consent';

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean | undefined;
  }
}

export interface AnalyticsChoice {
  analytics: boolean;
  marketing: boolean;
}

let loaded = false;
let revision = 0;

function gtag(..._args: unknown[]) {
  // gtag.js vyžaduje objekt `arguments`, ne pole — proto push(arguments).
  window.dataLayer = window.dataLayer || [];
  // eslint-disable-next-line prefer-rest-params
  window.dataLayer.push(arguments);
}

function consentState(c: AnalyticsChoice) {
  return {
    analytics_storage: c.analytics ? 'granted' : 'denied',
    ad_storage: c.marketing ? 'granted' : 'denied',
    ad_user_data: c.marketing ? 'granted' : 'denied',
    ad_personalization: c.marketing ? 'granted' : 'denied',
  };
}

/** Smaže cookies podle vzorů jmen ve všech variantách domény, kde je mohl gtag.js založit. */
export function deleteCookies(patterns: RegExp[]) {
  if (!patterns.length || !document.cookie) return;
  const host = window.location.hostname;
  const parts = host.split('.');
  const domains = new Set<string>(['', host, `.${host}`]);
  if (parts.length >= 2) domains.add(`.${parts.slice(-2).join('.')}`);

  document.cookie.split(';').forEach((pair) => {
    const name = pair.split('=')[0]?.trim();
    if (!name || !patterns.some((re) => re.test(name))) return;
    domains.forEach((d) => {
      document.cookie = `${name}=; Max-Age=0; path=/${d ? `; domain=${d}` : ''}; SameSite=Lax`;
    });
  });
}

/**
 * Uplatní volbu: se souhlasem s analytikou načte (nebo znovu zapne) GA4,
 * bez něj měření vypne a smaže jeho cookies.
 * `immediate` = volba právě teď (klik) → načíst hned; jinak až v klidu po načtení stránky.
 */
export function applyAnalytics(choice: AnalyticsChoice, immediate = false) {
  if (!choice.analytics) deleteCookies(CONSENT_CLEANUP.analytics);
  if (!choice.marketing) deleteCookies(CONSENT_CLEANUP.marketing);
  if (!GA4_ID) return;

  const current = ++revision;
  const disableKey = `ga-disable-${GA4_ID}` as const;

  if (!choice.analytics) {
    window[disableKey] = true;
    if (loaded) gtag('consent', 'update', consentState(choice));
    return;
  }

  window[disableKey] = false;
  if (loaded) {
    gtag('consent', 'update', consentState(choice));
    return;
  }

  const inject = () => {
    // Mezitím mohl návštěvník souhlas změnit nebo odvolat.
    if (current !== revision || loaded) return;
    loaded = true;
    window.gtag = gtag;
    gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      ad_user_data: 'denied',
      ad_personalization: 'denied',
      functionality_storage: 'granted',
      security_storage: 'granted',
    });
    gtag('consent', 'update', consentState(choice));
    gtag('js', new Date());
    gtag('config', GA4_ID);

    const s = document.createElement('script');
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA4_ID)}`;
    document.head.appendChild(s);
  };

  if (immediate) {
    inject();
    return;
  }
  // Vracející se návštěvník se souhlasem: gtag.js (~155 KiB) až po načtení stránky v klidu,
  // aby neblokoval první vykreslení. Hity mezitím čekají v dataLayer.
  const schedule = () => {
    if (typeof window.requestIdleCallback === 'function') window.requestIdleCallback(inject, { timeout: 4000 });
    else setTimeout(inject, 1500);
  };
  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
}
