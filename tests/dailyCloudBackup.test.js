import { describe, expect, it, vi } from 'vitest';
import zlib from 'node:zlib';
import {
    buildPortableBackupFromLanSnapshot,
    createDailyCloudBackupManager,
} from '../desktop/server/dailyCloudBackup.mjs';

function makeSampleSnapshot({ stockQty = 12, extraSale = false } = {}) {
    return {
        format: 'preciosaldia-lan-snapshot-v1',
        tables: {
            accounts: [{ id: '11111111-1111-4111-8111-111111111111', name: 'Abasto El Sol' }],
            account_records: [
                {
                    id: 'p1',
                    collection: 'products',
                    deleted_at: null,
                    data: { id: 'p1', name: 'Harina PAN', price: 1.5, stock: 0 },
                },
                {
                    id: 'c1',
                    collection: 'customers',
                    deleted_at: null,
                    data: { id: 'c1', name: 'María Pérez' },
                },
                {
                    id: 'my_categories_v1',
                    collection: 'settings',
                    deleted_at: null,
                    data: ['Víveres'],
                },
            ],
            stock_levels: [{ product_id: 'p1', qty: stockQty }],
            customer_balances: [{ customer_id: 'c1', debt: 5.5, favor: 0 }],
            sales: [
                { id: 's1', deleted_at: null, payload: { id: 's1', total: 10 } },
                ...(extraSale ? [{ id: 's2', deleted_at: null, payload: { id: 's2', total: 20 } }] : []),
            ],
        },
        ownerCredentials: [{ email: 'secret@owner.test', password_hash: 'NO_DEBE_SALIR' }],
        offlineVerifiers: [{ member_id: 'm1', hash: 'NO_DEBE_SALIR_PIN' }],
    };
}

describe('dailyCloudBackup (Caja Principal -> Cloudflare R2)', () => {
    it('construye respaldo portable 2.0 con stock/saldo real y sin contraseñas ni PIN', () => {
        const built = buildPortableBackupFromLanSnapshot(makeSampleSnapshot({ stockQty: 25 }));
        expect(built).not.toBeNull();
        expect(built.accountId).toBe('11111111-1111-4111-8111-111111111111');
        expect(built.businessName).toBe('Abasto El Sol');
        expect(built.payload.data.idb.bodega_products_v1[0].stock).toBe(25);
        expect(built.payload.data.idb.bodega_customers_v1[0].deuda).toBe(5.5);
        expect(built.counts).toEqual({ products: 1, customers: 1, sales: 1 });

        const serialized = JSON.stringify(built.payload);
        expect(serialized).not.toContain('NO_DEBE_SALIR');
        expect(serialized).not.toContain('NO_DEBE_SALIR_PIN');
    });

    it('sube 1 vez comprimido con gzip y omite si no hubo cambios', async () => {
        const meta = new Map();
        const lanDb = {
            getMeta: vi.fn(async (k) => meta.get(k) || null),
            setMeta: vi.fn(async (k, v) => { meta.set(k, v); }),
            exportJsonSnapshot: vi.fn(async () => makeSampleSnapshot()),
        };

        const uploads = [];
        const fakeFetch = vi.fn(async (_url, opts) => {
            uploads.push(JSON.parse(opts.body));
            return {
                ok: true,
                status: 200,
                json: async () => ({ ok: true, skipped: false, lastBackupAt: '2026-12-12T22:00:00.000Z' }),
            };
        });

        const mgr = createDailyCloudBackupManager({
            lanDb,
            endpointBase: 'https://example.workers.dev',
            fetchImpl: fakeFetch,
            log: { info: vi.fn(), warn: vi.fn() },
        });

        const first = await mgr.runBackup({ force: false });
        expect(first.ok).toBe(true);
        expect(first.skipped).toBe(false);
        expect(uploads).toHaveLength(1);

        // Verificar que el cuerpo subido es gzip válido que descomprime al formato 2.0
        const decoded = JSON.parse(zlib.gunzipSync(Buffer.from(uploads[0].data, 'base64')).toString('utf8'));
        expect(decoded.version).toBe('2.0');
        expect(decoded.data.idb.bodega_products_v1[0].name).toBe('Harina PAN');

        // Segunda llamada mismo día sin cambios: se omite sin llamar a la red
        const second = await mgr.runBackup({ force: false });
        expect(second.ok).toBe(true);
        expect(second.skipped).toBe(true);
        expect(fakeFetch).toHaveBeenCalledTimes(1);
    });
});
