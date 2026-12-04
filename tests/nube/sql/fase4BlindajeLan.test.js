/**
 * Fase 4 "Reloj Suizo" (CASO-017) — Blindaje SQL en PGlite real (migraciones 033 y 034):
 *  - Anti-NaN y anti-negativos/tasa<=0 en process_checkout, push_customer_movements y push_supplier_movements.
 *  - Idempotencia de reversión ANULACION por `reversal_of` (evita doble crédito al anular fiados).
 *  - Trigger de inmutabilidad BEFORE UPDATE OR DELETE en public.supplier_movements.
 *  - Cierre monotónico en caja compartida: movimiento rezagado de turno cerrado entra como cajaCerrada=true.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { createDb, createUser, q, expectError } from './harness.js';

async function setup(db) {
    const owner = await createUser(db, { email: `${randomUUID()}@x.test` });
    const [{ create_account: accountId }] = await q(
        db,
        owner,
        'select public.create_account($1,$2,$3,$4)',
        ['Reloj Suizo', 'Sede A', 'Dueño', '482913'],
    );
    await q(db, 'service', 'update public.account_licenses set max_cajas = 5 where account_id = $1', [accountId]);
    const [{ upsert_member: adminId }] = await q(
        db,
        owner,
        'select public.upsert_member(null,$1,$2,$3)',
        ['Admin', 'administrador', '246801'],
    );
    const user = await createUser(db, { anonymous: true });
    await q(db, owner, 'select * from public.register_device($1, $2, $3, $4)', [user.id, 'Caja A', 'caja', null]);
    const [sa] = await q(db, user, 'select * from public.member_login_pin($1,$2)', [adminId, '246801']);
    return { owner, accountId, user, adminSession: sa.session_token };
}

describe('Fase 4 (CASO-017) · Blindaje LAN en Postgres/PGlite', () => {
    let db;
    beforeAll(async () => { db = await createDb(); }, 60_000);

    it('1. process_checkout rechaza qty NaN, total_usd negativo/NaN y rate <= 0 con 22023', async () => {
        const { user, adminSession } = await setup(db);
        const call = (sale) => q(
            db,
            user,
            'select * from public.process_checkout($1, $2::jsonb, false, true)',
            [adminSession, JSON.stringify(sale)],
        );

        await expectError(
            call({ id: randomUUID(), items: [{ product_id: 'p1', qty: 'NaN' }], total_usd: 10, total_bs: 400, rate: 40 }),
            '22023',
        );
        await expectError(
            call({ id: randomUUID(), items: [{ product_id: 'p1', qty: 1 }], total_usd: -10, total_bs: 400, rate: 40 }),
            '22023',
        );
        await expectError(
            call({ id: randomUUID(), items: [{ product_id: 'p1', qty: 1 }], total_usd: 'NaN', total_bs: 400, rate: 40 }),
            '22023',
        );
        await expectError(
            call({ id: randomUUID(), items: [{ product_id: 'p1', qty: 1 }], total_usd: 10, total_bs: 400, rate: 0 }),
            '22023',
        );
    });

    it('2. push_customer_movements rechaza NaN y evita doble crédito por reversal_of aunque cambie el id', async () => {
        const { user, adminSession } = await setup(db);
        const pushCust = (movs) => q(
            db,
            user,
            'select * from public.push_customer_movements($1, $2::jsonb)',
            [adminSession, JSON.stringify(movs)],
        );

        await expectError(
            pushCust([{ id: randomUUID(), customer_id: 'c1', type: 'VENTA_FIADA', amount_usd: 'NaN' }]),
            '22023',
        );

        const origId = randomUUID();
        await pushCust([{ id: origId, customer_id: 'c1', type: 'VENTA_FIADA', amount_usd: 100 }]);
        // Primera anulación (como la que hace process_void)
        const [rev1] = await pushCust([{
            id: `void-rev:${origId}`,
            customer_id: 'c1',
            type: 'ANULACION',
            direction: 'CREDIT',
            amount_usd: 100,
            reversal_of: origId,
        }]);
        expect(Number(rev1.balance_after)).toBe(0);
        expect(rev1.already_registered).toBe(false);

        // Segunda anulación con OTRO UUID pero mismo reversal_of → idempotente, NO regala +$100
        const [rev2] = await pushCust([{
            id: randomUUID(),
            customer_id: 'c1',
            type: 'ANULACION',
            direction: 'CREDIT',
            amount_usd: 100,
            reversal_of: origId,
        }]);
        expect(Number(rev2.balance_after)).toBe(0);
        expect(rev2.already_registered).toBe(true);
    });

    it('3. push_supplier_movements rechaza NaN y supplier_movements es inmutable ante UPDATE/DELETE', async () => {
        const { user, adminSession } = await setup(db);
        const pushSup = (movs) => q(
            db,
            user,
            'select * from public.push_supplier_movements($1, $2::jsonb)',
            [adminSession, JSON.stringify(movs)],
        );

        await expectError(
            pushSup([{ id: randomUUID(), supplier_id: 'sup1', type: 'FACTURA', amount_usd: 'NaN' }]),
            '22023',
        );

        const movId = randomUUID();
        const [ok] = await pushSup([{ id: movId, supplier_id: 'sup1', type: 'FACTURA', amount_usd: 50 }]);
        expect(Number(ok.debt_after)).toBe(50);

        await expectError(
            q(db, 'service', 'update public.supplier_movements set amount_usd = 1 where id = $1', [movId]),
            '42501',
        );
        await expectError(
            q(db, 'service', 'delete from public.supplier_movements where id = $1', [movId]),
            '42501',
        );
    });

    it('4. push_records_v2 en caja compartida marca cajaCerrada=true si llega un movimiento rezagado de un turno ya cerrado', async () => {
        const { accountId, user, adminSession } = await setup(db);
        // Activar modo caja compartida en la cuenta y crear un turno ya cerrado
        await q(
            db,
            'service',
            `insert into public.account_records (account_id, collection, id, data)
             values ($1, 'settings', 'pdn_business_config_v1', '{"cash_drawer_mode":"shared"}'::jsonb)
             on conflict (account_id, collection, id) do update set data = excluded.data`,
            [accountId],
        );
        const shiftId = `shift_${randomUUID()}`;
        await q(
            db,
            'service',
            `insert into public.shared_cash_shifts (id, account_id, status, opened_at, closed_at)
             values ($1, $2, 'closed', now() - interval '2 hours', now() - interval '1 hour')`,
            [shiftId, accountId],
        );

        const lateId = `sale_${randomUUID()}`;
        const [res] = await q(
            db,
            user,
            `select * from public.push_records_v2($1, 'cash', $2::jsonb)`,
            [adminSession, JSON.stringify([{
                id: lateId,
                data: {
                    id: lateId,
                    tipo: 'VENTA',
                    totalUsd: 25,
                    shiftId,
                    cajaCerrada: false,
                },
            }])],
        );

        expect(res.merged).toBe(true);
        expect(res.data.cajaCerrada).toBe(true);
        expect(res.data.lateAfterClose).toBe(true);
    });
});
