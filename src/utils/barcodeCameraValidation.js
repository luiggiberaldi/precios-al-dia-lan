/**
 * barcodeCameraValidation.js — Validación matemática y consenso multi-fotograma
 * para el escáner de códigos de barras por cámara móvil.
 *
 * Evita falsos positivos de cámara (reflejos, desenfoque, dígitos confundidos)
 * exigiendo:
 *   1. Dígito verificador GS1 válido para EAN-13, UPC-A (12) y EAN-8.
 *   2. Dos lecturas idénticas consecutivas dentro de una ventana corta (~900 ms).
 */

/**
 * Verifica el dígito verificador GS1 módulo 10 para códigos GTIN (EAN-8, UPC-A, EAN-13).
 * Para códigos alfanuméricos (CODE_128 / QR) o longitudes distintas a 8/12/13,
 * valida que tenga al menos 4 caracteres imprimibles.
 */
export function isValidScannedBarcode(raw) {
    const code = String(raw || '').trim();
    if (code.length < 4) return false;
    for (let i = 0; i < code.length; i += 1) {
        const cp = code.charCodeAt(i);
        if (cp < 32 || cp === 127) return false;
    }

    // Solo aplicamos checksum GS1 a códigos puramente numéricos de 8, 12 o 13 dígitos
    if (/^\d+$/.test(code) && (code.length === 8 || code.length === 12 || code.length === 13)) {
        const digits = code.split('').map(Number);
        const checkDigit = digits[digits.length - 1];
        let sum = 0;
        // GS1 estándar: de derecha a izquierda (sin el dígito verificador),
        // posiciones impares (1.ª, 3.ª, 5.ª...) multiplican por 3 y pares por 1.
        for (let i = digits.length - 2, pos = 1; i >= 0; i -= 1, pos += 1) {
            sum += digits[i] * (pos % 2 === 1 ? 3 : 1);
        }
        const expected = (10 - (sum % 10)) % 10;
        return checkDigit === expected;
    }

    return true;
}

/**
 * Crea un filtro de consenso para lecturas consecutivas de cámara.
 * Exige `requiredMatches` lecturas idénticas válidas dentro de `windowMs`.
 */
export function createBarcodeConsensus({ requiredMatches = 2, windowMs = 900 } = {}) {
    let lastCode = '';
    let count = 0;
    let firstTs = 0;

    return {
        push(raw, now = Date.now()) {
            const code = String(raw || '').trim();
            if (!isValidScannedBarcode(code)) {
                return { valid: false, confirmed: false, code: '' };
            }

            if (code === lastCode && now - firstTs <= windowMs) {
                count += 1;
            } else {
                lastCode = code;
                count = 1;
                firstTs = now;
            }

            if (count >= requiredMatches) {
                return { valid: true, confirmed: true, code };
            }
            return { valid: true, confirmed: false, code };
        },
        reset() {
            lastCode = '';
            count = 0;
            firstTs = 0;
        },
    };
}
