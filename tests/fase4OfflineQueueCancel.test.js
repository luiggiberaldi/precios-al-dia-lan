// tests/fase4OfflineQueueCancel.test.js
// Verifica que customerLedgerSync cancela a $0 neto un par (VENTA_FIADA + ANULACION)
// que nunca alcanzó a subir al servidor (ERR-054 / CASO-017).

import { describe, it, expect, vi } from 'vitest';
import { createCustomerLedgerSync } from '../src/nube/customerLedgerSync.js';

function memoryStore() {
    const map = new Map();
    return {
        getItem: async (k, fallback = null) => (map.has(k) ? map.get(k) : fallback),
        setItem: async (k, v) => { map.set(k, v); },
    };
}

describe('Fase 4 (CASO-017) — Cancelación de par offline en customerLedgerSync', () => {
    it('elimina de la cola local el par VENTA_FIADA + ANULACION que nunca subió al servidor', async () => {
        const store = memoryStore();
        const rpc = vi.fn(async () => ({ data: [], error: null }));
        const sync = createCustomerLedgerSync({
            client: { rpc },
            store,
            // Sin sesión al escribir: nada se flushea todavía (simula modo offline).
            getSession: () => null,
        });

        const orig = {
            id: 'mov-offline-1',
            customerId: 'cust-1',
            type: 'VENTA_FIADA',
            direction: 'DEBIT',
            amountUsd: 50,
            timestamp: new Date().toISOString(),
        };
        await sync.onLedgerWrite([orig]);

        const rev = {
            id: 'void-rev:mov-offline-1',
            customerId: 'cust-1',
            type: 'ANULACION',
            direction: 'CREDIT',
            amountUsd: 50,
            reversalOf: 'mov-offline-1',
            timestamp: new Date().toISOString(),
        };
        const added = await sync.onLedgerWrite([orig, rev]);
        expect(added).toBe(0);

        const state = await store.getItem('pdn_customer_ledger_v1');
        expect(state.queue).toHaveLength(0);
        expect(rpc).not.toHaveBeenCalled();
    });
});
