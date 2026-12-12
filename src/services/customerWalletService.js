import { storageService } from '../utils/storageService.js';
import { withLock } from '../utils/withLock.js';
import { round2 } from '../utils/dinero.js';
import { can, PERMISSIONS } from '../security/permissions.js';
import {
    CUSTOMER_LEDGER_KEY,
    CUSTOMER_MOVEMENT_TYPES,
    calculateLedgerBalance,
    createCustomerLedgerMovement,
    deterministicInitialMovementId,
    getCustomerBalance,
    hasLedgerSource,
    normalizeCustomer,
    rebuildCustomersFromLedger,
    snapshotCustomerBalance,
    transitionCustomerBalance,
} from '../utils/customerLedger.js';

const CUSTOMERS_KEY = 'bodega_customers_v1';

function currentUser(user) {
    return user || { id: 'SYSTEM', nombre: 'Sistema' };
}

function validateMovement(movement, user, { requireLogin = true } = {}) {
    if (!movement?.type) throw new Error('La operación de cartera requiere un tipo.');
    if (
        movement.sourceType === 'ADMIN_ADJUSTMENT'
        && user?.rol
        && !can(user, PERMISSIONS.CUSTOMERS_DELETE, { requireLogin })
    ) {
        throw new Error('No tienes permiso para realizar ajustes administrativos de cartera.');
    }
    const amount = Number(movement.amountUsd);
    if (!Number.isFinite(amount) || amount < 0) {
        throw new Error('El monto de cartera debe ser un número no negativo.');
    }
    if (!movement.sourceId) {
        throw new Error('La operación de cartera requiere sourceId para garantizar idempotencia.');
    }
}

/**
 * Applies one or more movements while the caller already owns pos_write_lock.
 * This is the only low-level write path for customer.deuda/favor.
 */
export async function applyCustomerMovementsWithinLock({
    customerId,
    movements,
    user,
    requireLogin = true,
    customers: suppliedCustomers,
    ledger: suppliedLedger,
}) {
    if (!customerId) throw new Error('Se requiere cliente para modificar cartera.');
    if (!Array.isArray(movements) || movements.length === 0) {
        throw new Error('La operación de cartera no contiene movimientos.');
    }
    movements.forEach(movement => validateMovement(movement, user, { requireLogin }));

    const customers = suppliedCustomers || await storageService.getItem(CUSTOMERS_KEY, []);
    const ledger = suppliedLedger || await storageService.getItem(CUSTOMER_LEDGER_KEY, []);
    const customer = customers.find(c => c.id === customerId);
    if (!customer) throw new Error('El cliente no existe o fue eliminado.');

    let workingCustomer = normalizeCustomer(customer);
    const createdMovements = [];
    const skippedMovements = [];
    let workingLedger = Array.isArray(ledger) ? [...ledger] : [];

    // Lazy baseline protects existing customers before the one-time migration runs.
    if (!workingLedger.some(m => m.customerId === customerId)) {
        const initialBalance = getCustomerBalance(workingCustomer);
        if (initialBalance !== 0) {
            const initial = createCustomerLedgerMovement({
                id: deterministicInitialMovementId(customerId),
                customerId,
                type: CUSTOMER_MOVEMENT_TYPES.INITIAL,
                direction: initialBalance >= 0 ? 'CREDIT' : 'DEBIT',
                amountUsd: Math.abs(initialBalance),
                balanceBeforeUsd: 0,
                balanceAfterUsd: initialBalance,
                sourceType: 'MIGRATION',
                sourceId: `customer_ledger_migration_v1:${customerId}`,
                reason: 'Saldo inicial importado',
                user: { id: 'SYSTEM', nombre: 'Sistema' },
                migrationVersion: 'v1',
            });
            workingLedger.push(initial);
        }
    }

    for (const movement of movements) {
        if (hasLedgerSource(workingLedger, movement.sourceId)) {
            skippedMovements.push(movement.sourceId);
            continue;
        }

        const amount = Number(movement.amountUsd);
        if (movement.type === CUSTOMER_MOVEMENT_TYPES.CREDIT_USED) {
            const available = Number(workingCustomer.favor) || 0;
            if (round2(amount) > round2(available)) {
                throw new Error(`El saldo a favor disponible es insuficiente. Disponible: $${available.toFixed(2)}.`);
            }
        }

        const before = getCustomerBalance(workingCustomer);
        const nextCustomer = transitionCustomerBalance(workingCustomer, movement);
        const after = getCustomerBalance(nextCustomer);
        const created = createCustomerLedgerMovement({
            ...movement,
            customerId,
            amountUsd: amount,
            balanceBeforeUsd: before,
            balanceAfterUsd: after,
            user: currentUser(user),
        });

        workingCustomer = nextCustomer;
        workingLedger.push(created);
        createdMovements.push(created);
    }

    // Always normalize the snapshot, including idempotent retries.
    workingCustomer = normalizeCustomer(workingCustomer);
    const updatedCustomers = customers.map(c => c.id === customerId ? workingCustomer : c);
    await storageService.setItem(CUSTOMERS_KEY, updatedCustomers);
    if (createdMovements.length > 0 || !suppliedLedger) {
        await storageService.setItem(CUSTOMER_LEDGER_KEY, workingLedger);
    }

    return {
        updatedCustomer: workingCustomer,
        updatedCustomers,
        createdMovements,
        skippedMovements,
        ledger: workingLedger,
    };
}

export async function applyCustomerMovement({ customerId, movement, user, requireLogin = true }) {
    return withLock('pos_write_lock', () => applyCustomerMovementsWithinLock({
        customerId,
        movements: [movement],
        user,
        requireLogin,
    }));
}

export async function applyCustomerMovements({ customerId, movements, user, requireLogin = true }) {
    return withLock('pos_write_lock', () => applyCustomerMovementsWithinLock({
        customerId,
        movements,
        user,
        requireLogin,
    }));
}

export async function reverseCustomerMovement({ movement, user, reason = 'Anulación de movimiento' }) {
    if (!movement?.id || !movement.customerId) throw new Error('Movimiento inválido para reversión.');
    return applyCustomerMovement({
        customerId: movement.customerId,
        user,
        movement: {
            type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
            direction: movement.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
            amountUsd: movement.amountUsd,
            sourceType: 'REVERSAL',
            sourceId: `reversal:${movement.id}`,
            sourceSaleId: movement.sourceSaleId || null,
            reason,
            reversalOf: movement.id,
        },
    });
}

export async function rebuildCustomerSnapshot(customerId) {
    return withLock('pos_write_lock', async () => {
        const customers = await storageService.getItem(CUSTOMERS_KEY, []);
        const ledger = await storageService.getItem(CUSTOMER_LEDGER_KEY, []);
        const customer = customers.find(c => c.id === customerId);
        if (!customer) throw new Error('El cliente no existe.');
        const customerMovements = ledger.filter(m => m.customerId === customerId && m.status !== 'VOIDED');
        const balance = customerMovements.length > 0
            ? calculateLedgerBalance(ledger, customerId)
            : getCustomerBalance(customer);
        const updatedCustomer = snapshotCustomerBalance(normalizeCustomer(customer), balance);
        const updatedCustomers = customers.map(c => c.id === customerId ? updatedCustomer : c);
        await storageService.setItem(CUSTOMERS_KEY, updatedCustomers);
        return { updatedCustomer, updatedCustomers, ledger };
    });
}

/**
 * «Reparar cartera» (Reportes): deja el saldo guardado de cada cliente igual al
 * último saldo de su ledger. ERR-016: lee clientes y ledger frescos DENTRO del
 * candado (nunca lo que una pantalla tenga en memoria, que puede venir de antes
 * de una venta hecha en otra pestaña) y solo reescribe a los descuadrados.
 * No borra ni modifica movimientos.
 */
export async function rebuildAllCustomersFromLedger() {
    return withLock('pos_write_lock', async () => {
        const customers = await storageService.getItem(CUSTOMERS_KEY, []);
        const ledger = await storageService.getItem(CUSTOMER_LEDGER_KEY, []);
        const list = Array.isArray(customers) ? customers : [];
        const rebuilt = rebuildCustomersFromLedger(list, ledger);
        const repairedIds = [];
        const updatedCustomers = list.map((customer, index) => {
            const next = rebuilt[index];
            const same = getCustomerBalance(customer) === getCustomerBalance(next)
                && (Number(customer?.deuda) || 0) === next.deuda
                && (Number(customer?.favor) || 0) === next.favor;
            if (same) return customer;
            repairedIds.push(customer.id);
            return { ...next, accountVersion: (Number(customer?.accountVersion) || 0) + 1 };
        });
        if (repairedIds.length > 0) {
            await storageService.setItem(CUSTOMERS_KEY, updatedCustomers);
        }
        return { customers: updatedCustomers, ledger: Array.isArray(ledger) ? ledger : [], repairedIds };
    });
}

export { CUSTOMERS_KEY };
