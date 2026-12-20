import { describe, expect, it } from 'vitest';
import { createBarcodeConsensus, isValidScannedBarcode } from '../src/utils/barcodeCameraValidation';

describe('barcodeCameraValidation', () => {
    it('valida checksum GS1 en EAN-13, UPC-A y EAN-8 y rechaza códigos alterados', () => {
        // EAN-13 reales (Venezuela 759...): 759100100001 -> suma 38 -> dígito verificador 2
        expect(isValidScannedBarcode('7591001000012')).toBe(true);
        expect(isValidScannedBarcode('7591001000016')).toBe(false); // último dígito malo

        // UPC-A (12 dígitos)
        expect(isValidScannedBarcode('036000291452')).toBe(true);
        expect(isValidScannedBarcode('036000291459')).toBe(false);

        // EAN-8 (8 dígitos)
        expect(isValidScannedBarcode('96385074')).toBe(true);
        expect(isValidScannedBarcode('96385075')).toBe(false);

        // CODE_128 alfanumérico válido y ruido corto inválido
        expect(isValidScannedBarcode('PROD-1042')).toBe(true);
        expect(isValidScannedBarcode('12')).toBe(false);
    });

    it('exige 2 lecturas idénticas dentro de la ventana y descarta lecturas falsas sueltas', () => {
        const c = createBarcodeConsensus({ requiredMatches: 2, windowMs: 900 });

        // Lectura inválida (checksum roto) se ignora
        expect(c.push('7591001000016', 1000)).toEqual({ valid: false, confirmed: false, code: '' });

        // 1.ª lectura válida todavía no confirma
        expect(c.push('7591001000012', 1100)).toEqual({ valid: true, confirmed: false, code: '7591001000012' });

        // 2.ª lectura idéntica a los 150 ms sí confirma
        expect(c.push('7591001000012', 1250)).toEqual({ valid: true, confirmed: true, code: '7591001000012' });
    });

    it('reinicia el conteo si pasa demasiado tiempo o cambia el código', () => {
        const c = createBarcodeConsensus({ requiredMatches: 2, windowMs: 900 });
        expect(c.push('7591001000012', 1000).confirmed).toBe(false);
        // Más de 900 ms después: vuelve a 1
        expect(c.push('7591001000012', 2500).confirmed).toBe(false);
        // Ahora sí confirma en el siguiente frame
        expect(c.push('7591001000012', 2650).confirmed).toBe(true);
    });
});
