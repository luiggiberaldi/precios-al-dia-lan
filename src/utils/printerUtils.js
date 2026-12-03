/**
 * Utilidades para impresión térmica silenciosa (Electron / LAN) y fallback via ventana/iframe.
 *
 * Fix SEC-020: El template HTML inserta campos dinámicos (nombre de producto,
 * cliente, etc.) directamente en el HTML enviado a `document.write`. Si un campo
 * contiene `<script>` o `"><img onerror=...>`, se ejecuta en el contexto del
 * popup/iframe. Aunque el contexto está aislado del opener por la misma política
 * de origen, sigue siendo un vector de XSS para modificar el ticket impreso o
 * explotar el DOM del navegador. Se introduce `escapeHtml()` para neutralizar
 * caracteres peligrosos antes de interpolar.
 *
 * @module utils/printerUtils
 */
import { getElectronPrinterApi, isLanModeEnabled } from '../lan/lanConfig';
import { getDeviceClient } from '../nube/nubeSupabase';

export const PRINTER_SILENT_KEY = 'printer_silent_enabled';
export const PRINTER_DEVICE_KEY = 'printer_device_name';
export const PRINTER_LAN_ENABLED_KEY = 'printer_lan_enabled';
export const PRINTER_LAN_DEVICE_KEY = 'printer_lan_device_name';

export function isSilentPrintEnabled() {
    try {
        const raw = globalThis.localStorage?.getItem(PRINTER_SILENT_KEY);
        // En Electron activado por defecto (si no se desactivó explícitamente).
        return raw === null ? true : raw === 'true';
    } catch {
        return true;
    }
}

export function setSilentPrintEnabled(enabled) {
    try {
        globalThis.localStorage?.setItem(PRINTER_SILENT_KEY, enabled ? 'true' : 'false');
    } catch { /* ignore */ }
}

export function getSavedPrinterName() {
    try {
        return globalThis.localStorage?.getItem(PRINTER_DEVICE_KEY) || '';
    } catch {
        return '';
    }
}

export function setSavedPrinterName(name) {
    try {
        globalThis.localStorage?.setItem(PRINTER_DEVICE_KEY, String(name || ''));
    } catch { /* ignore */ }
}

export function isLanPrintEnabled() {
    try {
        return globalThis.localStorage?.getItem(PRINTER_LAN_ENABLED_KEY) === 'true';
    } catch {
        return false;
    }
}

export function setLanPrintEnabled(enabled) {
    try {
        globalThis.localStorage?.setItem(PRINTER_LAN_ENABLED_KEY, enabled ? 'true' : 'false');
    } catch { /* ignore */ }
}

export function getSavedLanPrinterName() {
    try {
        return globalThis.localStorage?.getItem(PRINTER_LAN_DEVICE_KEY) || '';
    } catch {
        return '';
    }
}

export function setSavedLanPrinterName(name) {
    try {
        globalThis.localStorage?.setItem(PRINTER_LAN_DEVICE_KEY, String(name || ''));
    } catch { /* ignore */ }
}

/**
 * Escapa caracteres HTML peligrosos para evitar XSS al interpolar en un template.
 *
 * @param {string|number|undefined|null} str
 * @returns {string} String seguro para insertar en HTML.
 */
export function escapeHtml(str) {
    if (str === null || str === undefined) return '';
    const s = String(str);
    return s
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Abre una ventana de impresion, escribe el HTML y dispara window.print().
 * Si la ventana emergente es bloqueada, usa un iframe oculto como fallback.
 *
 * SEC-020: El caller es responsable de sanitizar con `escapeHtml()` cualquier
 * campo dinámico ANTES de pasarlo en `html`. Se expone el helper para tal fin.
 *
 * @param {string} html
 */
export function openPrintWindow(html) {
    const printWindow = window.open('', '_blank', 'width=350,height=600');
    if (!printWindow) {
        // Fallback: iframe oculto
        const iframe = document.createElement('iframe');
        iframe.style.cssText = 'position:fixed;top:-9999px;left:-9999px;width:80mm;height:auto;';
        document.body.appendChild(iframe);
        iframe.contentDocument.open();
        iframe.contentDocument.write(html);
        iframe.contentDocument.close();
        iframe.onload = () => {
            setTimeout(() => {
                iframe.contentWindow.print();
                setTimeout(() => document.body.removeChild(iframe), 2000);
            }, 300);
        };
        return;
    }

    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();

    // Escuchar el evento afterprint para cerrar la ventana tan pronto termine
    printWindow.addEventListener('afterprint', () => {
        try { printWindow.close(); } catch(_) {}
    });

    // Esperar a que cargue la imagen del logo antes de imprimir
    printWindow.onload = () => {
        setTimeout(() => {
            printWindow.print();
        }, 400);
    };

    // Fallback si onload no dispara
    setTimeout(() => {
        try { printWindow.print(); } catch(_) {}
    }, 1500);
}

/**
 * Imprime HTML en cascada inteligente:
 *  1. Ticketera de Caja Principal por LAN (si está activado en Ajustes).
 *  2. Impresión silenciosa local en Electron (sin diálogo de Windows).
 *  3. Fallback automático a `openPrintWindow(html)` (diálogo del navegador).
 *
 * @param {string} html
 * @param {{ paperWidth?: string, silent?: boolean }} [opts]
 * @returns {Promise<{ ok: boolean, mode: 'lan'|'electron'|'browser', error?: string }>}
 */
export async function printHtmlSmart(html, { paperWidth = '58', silent } = {}) {
    const allowSilent = silent !== false;

    // 1. Impresión remota hacia la Caja Principal (LAN) si el usuario la activó.
    if (allowSilent && isLanPrintEnabled() && isLanModeEnabled()) {
        try {
            const client = getDeviceClient();
            if (client?.lan?.printTicketHtml) {
                const res = await client.lan.printTicketHtml({
                    html,
                    deviceName: getSavedLanPrinterName(),
                    paperWidth,
                });
                if (res?.ok) {
                    return { ok: true, mode: 'lan' };
                }
            }
        } catch (err) {
            console.warn('[printerUtils] Falló impresión LAN, usando respaldo:', err?.message || err);
        }
    }

    // 2. Impresión silenciosa directa en Electron (PC Windows local).
    const electronPrinter = getElectronPrinterApi();
    if (allowSilent && electronPrinter?.printSilent && isSilentPrintEnabled()) {
        try {
            const res = await electronPrinter.printSilent({
                html,
                deviceName: getSavedPrinterName(),
                paperWidth,
            });
            if (res?.ok) {
                return { ok: true, mode: 'electron' };
            }
            console.warn('[printerUtils] Falló impresión silenciosa Electron, usando respaldo:', res?.error);
        } catch (err) {
            console.warn('[printerUtils] Error IPC printer:printSilent, usando respaldo:', err?.message || err);
        }
    }

    // 3. Fallback clásico del navegador.
    openPrintWindow(html);
    return { ok: true, mode: 'browser' };
}

export default {
    openPrintWindow,
    printHtmlSmart,
    escapeHtml,
    isSilentPrintEnabled,
    setSilentPrintEnabled,
    getSavedPrinterName,
    setSavedPrinterName,
    isLanPrintEnabled,
    setLanPrintEnabled,
    getSavedLanPrinterName,
    setSavedLanPrinterName,
};
