import { describe, expect, it } from 'vitest';
import { matchVoiceToProducts, parseVoiceCommand } from '../src/utils/voiceCommandMatcher';

const CATALOG = [
    { id: '1', name: 'Harina PAN 1kg', priceUsd: 1.2 },
    { id: '2', name: 'Aceite de Soya Vatel 1L', priceUsd: 3.5 },
    { id: '3', name: 'Aceite de Soya Naturoil 850ml', priceUsd: 3.4 },
    { id: '4', name: 'Arroz Blanco Tradicional Mary 900g', priceUsd: 1.06 },
    { id: '5', name: 'Queso Blanco Duro', priceUsd: 6.5, isWeight: true },
];

describe('voiceCommandMatcher (Modo A — Inteligente mixto)', () => {
    it('extrae cantidad hablada y limpia muletillas venezolanas', () => {
        expect(parseVoiceCommand('dame dos harinas pan por favor')).toMatchObject({ qty: 2, query: 'harinas pan' });
        expect(parseVoiceCommand('ponme 3 arroz mary')).toMatchObject({ qty: 3, query: 'arroz mary' });
        expect(parseVoiceCommand('medio kilo de queso')).toMatchObject({ qty: 0.5, query: 'queso' });
    });

    it('agrega directo cuando hay coincidencia clara tolerando errores de dictado (b/v, s/z, plurales, 1 letra)', () => {
        const r1 = matchVoiceToProducts('dame dos harinas pam', CATALOG);
        expect(r1.action).toBe('add');
        expect(r1.product.id).toBe('1');
        expect(r1.qty).toBe(2);

        const r2 = matchVoiceToProducts('un aceite batel', CATALOG);
        expect(r2.action).toBe('add');
        expect(r2.product.id).toBe('2');
        expect(r2.qty).toBe(1);

        const r3 = matchVoiceToProducts('tres arros mari', CATALOG);
        expect(r3.action).toBe('add');
        expect(r3.product.id).toBe('4');
        expect(r3.qty).toBe(3);
    });

    it('filtra el buscador cuando hay varios productos parecidos (ej. "aceite") sin agregar el equivocado', () => {
        const r = matchVoiceToProducts('dame un aceite', CATALOG);
        expect(r.action).toBe('search');
        expect(r.product).toBeNull();
        expect(r.query).toBe('aceite');
        expect(r.matches.length).toBe(2);
    });

    it('devuelve action none si no encuentra coincidencias y conserva query limpio', () => {
        const r = matchVoiceToProducts('buscar chocolate suizo', CATALOG);
        expect(r.action).toBe('none');
        expect(r.query).toBe('chocolate suizo');
    });
});
