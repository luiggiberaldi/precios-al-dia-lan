/**
 * botDetection.js — Detección ligera de navegadores automatizados, bots y escáneres.
 *
 * Evita que crawlers (HeadlessChrome, Foregenix, Playwright, Puppeteer, etc.)
 * disparen `auto_register_device`, heartbeats o sesiones anónimas en Supabase.
 */

const AUTOMATED_UA_RE = /HeadlessChrome|PhantomJS|Foregenix|Playwright|Puppeteer|Selenium|Lighthouse|bot\b|crawler|spider|slurp|bingpreview|facebookexternalhit|whatsapp|telegrambot|uptimerobot|pingdom|censys|shodan|zgrab|curl|wget/i;

/**
 * Devuelve `true` si el entorno parece un navegador automatizado o escáner web.
 * @returns {boolean}
 */
export function isAutomatedBrowser() {
    if (typeof window === 'undefined' || !window.navigator) return false;
    if (window.navigator.webdriver === true) return true;
    const ua = window.navigator.userAgent || '';
    return AUTOMATED_UA_RE.test(ua);
}
