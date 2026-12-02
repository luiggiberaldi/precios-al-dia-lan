/**
 * CASO-011 · `nubeVoidSale`: qué hace la caja al anular según conexión y autorización.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nubeVoidSale, setNubeSaleSubmitter, setNubeVoider } from '../../src/nube/checkoutBridge';
import { computeVoidProof } from '../../src/nube/badgeAuth';

afterEach(() => {
    setNubeSaleSubmitter(null);
    setNubeVoider(null);
});

function submitterMock(over = {}) {
    return {
        rejected: async () => [],
        discardRejected: vi.fn(async () => true),
        cancelQueued: vi.fn(async () => false),
        replay: vi.fn(async () => []),
        voidAuthorized: vi.fn(async () => ({ ok: true, queued: true })),
        ...over,
    };
}

describe('nubeVoidSale (CASO-011)', () => {
    it('fase 1: venta aún en cola → se saca de la cola, sin llamar al servidor', async () => {
        const voider = vi.fn();
        const sub = submitterMock({ cancelQueued: vi.fn(async () => true) });
        setNubeVoider(voider);
        setNubeSaleSubmitter(sub);
        const res = await nubeVoidSale({ nube: { saleId: 's1', pending: true } }, 'x');
        expect(res).toEqual({ local: true });
        expect(voider).not.toHaveBeenCalled();
    });

    it('sin conexión y sin firma → pide carnet o PIN', async () => {
        setNubeVoider(async () => ({ ok: false, network: true, message: 'Sin conexión' }));
        setNubeSaleSubmitter(submitterMock());
        const res = await nubeVoidSale({ nube: { saleId: 's1', pending: false } }, 'x');
        expect(res.needsAuth).toBe(true);
    });

    it('con carnet → firma y va por la vía autorizada (cola si no hay red); la llave no viaja', async () => {
        const sub = submitterMock();
        setNubeVoider(vi.fn());
        setNubeSaleSubmitter(sub);
        const key = 'a'.repeat(64);
        const res = await nubeVoidSale({ nube: { saleId: 's1', pending: false } }, 'devolución',
            { method: 'badge', memberId: 'm1', name: 'Elena', proofKey: key });
        expect(res).toEqual({ queued: true });
        const entry = sub.voidAuthorized.mock.calls[0][0];
        expect(entry).toMatchObject({ saleId: 's1', reason: 'devolución', auth: { method: 'badge', member_id: 'm1' } });
        expect(entry.auth.proof).toBe(computeVoidProof(key, entry.id, 's1'));
        expect(JSON.stringify(entry)).not.toContain(key);
    });

    it('PIN en línea de un encargado → anula con su sesión temporal', async () => {
        const voider = vi.fn(async () => ({ ok: true }));
        setNubeVoider(voider);
        setNubeSaleSubmitter(submitterMock());
        const res = await nubeVoidSale({ nube: { saleId: 's1' } }, 'x', { method: 'session', token: 'tok', memberId: 'm1' });
        expect(res).toBeNull();
        expect(voider).toHaveBeenCalledWith('s1', 'x', 'tok');
    });

    it('rechazo del servidor → rejected', async () => {
        setNubeVoider(async () => ({ ok: false, message: 'Solo el dueño o un administrador anulan ventas' }));
        setNubeSaleSubmitter(submitterMock());
        const res = await nubeVoidSale({ nube: { saleId: 's1' } }, 'x');
        expect(res).toEqual({ rejected: true, message: 'Solo el dueño o un administrador anulan ventas' });
    });
});
