/**
 * Konfigurace souhlasu s cookies (lišta, Google Analytics, evidence souhlasů v Registračce)
 * Datum: 2026-12-07
 *
 * REG-048 (roadmapa Registračky R10): gtag.js až po souhlasu (Consent Mode v2 basic),
 * verze a platnost volby, zápis do evidence souhlasů Registračky, mazání `_ga*` po odvolání.
 *
 * Proměnné prostředí (všechny volitelné, inlineují se při buildu):
 *   PUBLIC_CONSENT_ENDPOINT  plná adresa `POST /api/v1/consents` v Registračce,
 *                            např. https://www.registracka.cz/api/v1/consents.
 *                            Prázdné = volba se do evidence nezapisuje (jen localStorage).
 *   PUBLIC_CONSENT_SITE      identifikátor webu v evidenci (sloupec api_clients.web), výchozí panprstenu.cz
 *   PUBLIC_GA4_ID            měřicí ID GA4; prázdné = měření vypnuté
 *   PUBLIC_NOINDEX           'true' = prostředí bez měření (NEW preprod)
 */

/**
 * Verze textu lišty a stránky Cookies. Zvyš ji při změně účelů, nástrojů nebo kategorií;
 * uloženou volbu jiné verze web nebere a zeptá se znovu.
 * Stejná verze musí existovat v Registračce v `cookie_consent_texts` pro web `CONSENT_SITE`
 * (zakládá ji admin Registračky), jinak endpoint zápis odmítne (422 unknown_version).
 */
export const CONSENT_VERSION = '1';

/** Platnost volby (přijetí i odmítnutí) ve dnech – 12 měsíců (rozhodnutí ZC2, Q18 Registračky). */
export const CONSENT_VALIDITY_DAYS = 365;

/** Klíč v localStorage (stejný jako dřív, staré záznamy bez verze se berou jako neplatné). */
export const CONSENT_STORAGE_KEY = 'pp.cookie.consent';

const env = import.meta.env;

export const CONSENT_ENDPOINT: string = (env.PUBLIC_CONSENT_ENDPOINT as string | undefined)?.trim() || '';
export const CONSENT_SITE: string = (env.PUBLIC_CONSENT_SITE as string | undefined)?.trim() || 'panprstenu.cz';

const gaId = (env.PUBLIC_GA4_ID as string | undefined) ?? 'G-MS0YG5PXGE';
/** GA4 ID, nebo '' když se v tomto prostředí neměří. */
export const GA4_ID: string = env.PUBLIC_NOINDEX === 'true' ? '' : gaId.trim();

/** Cookies, které se smažou po odvolání (nebo bez platného souhlasu) dané kategorie. */
export const CONSENT_CLEANUP: Record<'analytics' | 'marketing', RegExp[]> = {
  analytics: [/^_ga($|_)/, /^_gid$/, /^_gat/],
  marketing: [/^_gcl_/],
};
