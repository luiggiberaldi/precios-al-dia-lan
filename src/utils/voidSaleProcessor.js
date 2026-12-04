import { storageService } from './storageService.js';
import { logEvent } from '../services/auditService.js';
import { useAuthStore } from '../hooks/store/useAuthStore.js';
import { sumR, round2, round3, round0 } from './dinero.js';
import { isGranelProduct, adjustStockValue, calculateItemStockDeduction } from './granel.js'; // GRANEL-001
import { withLock } from './withLock.js';
import { nubeVoidSale } from '../nube/checkoutBridge.js';
import { adjustNubeStockBaseline } from '../nube/localWriteHook.js';
import { deepFreeze } from './deepFreeze.js';
import { applyCustomerMovementsWithinLock } from '../services/customerWalletService.js';
import { CUSTOMER_LEDGER_KEY, CUSTOMER_MOVEMENT_TYPES } from './customerLedger.js';
import { appendCasheaMovementWithinLock } from './casheaLedger.js';

const SALES_KEY = 'bodega_sales_v1';
const CUSTOMERS_KEY = 'bodega_customers_v1';
const PRODUCTS_KEY = 'bodega_products_v1';

function legacyReversalMovements(sale) {
    const fiadoAmountUsd = round2(sale.fiadoUsd || (sale.tipo === 'VENTA_FIADA' ? sale.totalUsd : 0) || 0);
    const favorUsed = sumR((sale.payments?.filter(p => p.methodId === 'saldo_favor') || []).map(p => p.amountUsd));
    const changeCredited = round2(sale.vueltoParaMonedero || 0);
    const isCobroDeuda = sale.tipo === 'COBRO_DEUDA';
    const amount = isCobroDeuda ? round2(sale.totalUsd || 0) : 0;
    const movements = [];

    if (isCobroDeuda && amount > 0) {
        movements.push({
            type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
            direction: 'DEBIT',
            amountUsd: amount,
            sourceType: 'REVERSAL',
            sourceId: `legacy-reversal:${sale.id}:cobro`,
            sourceSaleId: sale.id,
            reason: 'Reversión de abono histórico',
        });
        return movements;
    }

    // Reverse in opposite order to restore the balance before a mixed sale.
    if (changeCredited > 0) movements.push({
        type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
        direction: 'DEBIT',
        amountUsd: changeCredited,
        sourceType: 'REVERSAL',
        sourceId: `legacy-reversal:${sale.id}:vuelto`,
        sourceSaleId: sale.id,
        reason: 'Reversión de vuelto acreditado histórico',
    });
    if (fiadoAmountUsd > 0) movements.push({
        type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
        direction: 'CREDIT',
        amountUsd: fiadoAmountUsd,
        sourceType: 'REVERSAL',
        sourceId: `legacy-reversal:${sale.id}:fiado`,
        sourceSaleId: sale.id,
        reason: 'Reversión de venta fiada histórica',
    });
    if (favorUsed > 0) movements.push({
        type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
        direction: 'CREDIT',
        amountUsd: favorUsed,
        sourceType: 'REVERSAL',
        sourceId: `legacy-reversal:${sale.id}:favor`,
        sourceSaleId: sale.id,
        reason: 'Reversión de saldo a favor usado histórico',
    });
    return movements;
}

/**
 * Movimientos de cartera que deshacen una venta al anularla. Las ventas nuevas
 * usan sus movimientos exactos del ledger (en orden inverso); las históricas sin
 * movimientos enlazados se mapean de forma conservadora. Exportada para que la
 * vista previa del aviso de anulación (F3, `voidImpact.js`) use la misma regla.
 */
export function buildVoidReversalMovements(sale, ledger) {
    const ledgerMovements = (Array.isArray(ledger) ? ledger : []).filter(m => m.customerId === sale.customerId
        && (m.sourceSaleId === sale.id || m.sourceId?.startsWith(`${sale.id}:`))
        && m.type !== CUSTOMER_MOVEMENT_TYPES.REVERSAL);

    return ledgerMovements.length > 0
        ? ledgerMovements.slice().reverse().map(original => ({
            id: `void-rev:${original.id}`,
            type: CUSTOMER_MOVEMENT_TYPES.REVERSAL,
            direction: original.direction === 'CREDIT' ? 'DEBIT' : 'CREDIT',
            amountUsd: original.amountUsd,
            sourceType: 'REVERSAL',
            sourceId: `reversal:${original.id}`,
            sourceSaleId: sale.id,
            reversalOf: original.id,
            reason: `Anulación de ${original.reason || original.type}`,
        }))
        : legacyReversalMovements(sale);
}

/**
 * @param {object} [options]
 * @param {object} [options.voidInfo] Datos de quién/por qué se anuló (p. ej.
 *   anulación remota del Supervisor); quedan en el registro de la venta.
 */
export async function processVoidSale(saleParam, currentSales, currentProducts, options = {}) {
    const sale = (saleParam && typeof saleParam === 'object' && saleParam.sale) ? saleParam.sale : saleParam;
    if (!sale) throw new Error('Sale object is required to void.');
    if (sale.status === 'ANULADA') throw new Error('Esta venta ya fue anulada.');

    return withLock('pos_write_lock', async () => {
        const freshSales = await storageService.getItem(SALES_KEY, []);
        const freshSale = freshSales.find(s => s.id === sale.id);
        if (!freshSale || freshSale.status === 'ANULADA') throw new Error('Esta venta ya fue anulada.');

        // Precios al Día Nube (F3): primero se anula en el servidor (movimiento inverso).
        // CASO-011: sin conexión se anula igual en la caja y la orden queda en cola, firmada
        // por quien autorizó (carnet o PIN). Sin firma, se pide antes de tocar nada.
        const nubeVoid = await nubeVoidSale(freshSale, options?.reason, options?.auth);
        if (nubeVoid?.needsAuth) {
            throw Object.assign(new Error(nubeVoid.message), { code: 'VOID_NEEDS_AUTH' });
        }
        if (nubeVoid?.rejected) throw new Error(nubeVoid.message);
        const offlineVoidInfo = (nubeVoid?.queued || nubeVoid?.local)
            ? {
                offline: true,
                pendingUpload: Boolean(nubeVoid.queued),
                removedFromQueue: Boolean(nubeVoid.local),
                authorizedBy: options?.auth?.name || null,
                authMethod: options?.auth?.method || null,
                reason: options?.reason || null,
                at: new Date().toISOString(),
            }
            : null;

        const freshProducts = await storageService.getItem(PRODUCTS_KEY, currentProducts || []);
        // Plan de stock delta: la restauración se calcula primero porque sus
        // efectos inversos viajan embebidos en el registro de venta anulado.
        const voidAt = new Date().toISOString();
        const voidEffects = [];
        let updatedProducts = freshProducts;
        if (freshSale.items?.length > 0 || freshSale.stockEffects?.length > 0) {
            updatedProducts = freshProducts.map(p => {
                const itemsInSale = (freshSale.items || []).filter(i => (i._originalId || i.id) === p.id);
                const recordedDeltas = (Array.isArray(freshSale.stockEffects) ? freshSale.stockEffects : [])
                    .filter(e => String(e.productId) === String(p.id));
                if (itemsInSale.length === 0 && recordedDeltas.length === 0) return p;
                // BULTOS-001/TAREA 4B: si la venta trae stockEffects registrados, se
                // invierte el delta REAL aplicado en su momento — correcto incluso para
                // ventas pre-fix cuya deducción fue menor (no inflar el stock al anular).
                // Si no hay deltas registrados, se recalcula con la fórmula canónica
                // (con la salvedad documentada para ventas históricas muy antiguas).
                let totalToRestore;
                if (recordedDeltas.length > 0) {
                    const raw = recordedDeltas.reduce((sum, e) => sum + (Number(e.delta) || 0), 0);
                    totalToRestore = isGranelProduct(p) ? round3(-raw) : round0(-raw);
                } else {
                    // GRANEL-001: la suma a restaurar se acumula a 3 decimales para no
                    // perder el tercer decimal del peso vendido (0.125 kg → 0.13 con sumR).
                    totalToRestore = itemsInSale.reduce((sum, item) => {
                        const deduction = calculateItemStockDeduction(item);
                        if (isGranelProduct(item)) return round3(sum + deduction);
                        return sum + deduction;
                    }, 0);
                }
                // GRANEL-001: granel restaura hasta 3 decimales sin drift;
                // el resto permanece entero estricto.
                const stockBefore = p.stock || 0;
                const stockAfter = adjustStockValue(stockBefore, totalToRestore, isGranelProduct(p));
                // Efecto inverso REAL aplicado (post-redondeo), con su propio `at`:
                // cuenta aunque la venta original sea anterior al baseline del
                // catálogo (ver plan de stock delta §4).
                voidEffects.push({
                    productId: p.id,
                    delta: isGranelProduct(p) ? round3(stockAfter - stockBefore) : round0(stockAfter - stockBefore),
                    stockBefore,
                    stockAfter,
                    at: voidAt,
                });
                return { ...p, stock: stockAfter };
            });
        }

        // El registro viaja como reemplazo completo (convención existente) con su
        // log append-only: los efectos del cobro más los inversos de la anulación.
        const updatedSales = freshSales.map(s => s.id === sale.id
            ? {
                ...s,
                status: 'ANULADA',
                ...(options?.voidInfo ? { voidInfo: options.voidInfo } : {}),
                ...(offlineVoidInfo && !options?.voidInfo ? { voidInfo: offlineVoidInfo } : {}),
                stockEffects: [...(Array.isArray(s.stockEffects) ? s.stockEffects : []), ...voidEffects],
            }
            : s);

        const savedCustomers = await storageService.getItem(CUSTOMERS_KEY, []);
        let updatedCustomers = savedCustomers;
        const savedLedger = await storageService.getItem(CUSTOMER_LEDGER_KEY, []);
        const reversalMovements = buildVoidReversalMovements(freshSale, savedLedger);

        // Cashea is a separate counterparty and remains outside the customer ledger.
        const casheaVentaUsd = freshSale.tipo === 'VENTA_CASHEA' ? round2(freshSale.casheaUsd || 0) : 0;
        const casheaRemesaUsd = freshSale.tipo === 'COBRO_CASHEA' ? round2(freshSale.totalUsd || 0) : 0;

        if (freshSale.customerId && reversalMovements.length > 0) {
            const customerStillExists = savedCustomers.some((c) => c.id === freshSale.customerId);
            if (customerStillExists) {
                const walletResult = await applyCustomerMovementsWithinLock({
                    customerId: freshSale.customerId,
                    customers: savedCustomers,
                    user: useAuthStore.getState().usuarioActivo,
                    movements: reversalMovements,
                });
                updatedCustomers = walletResult.updatedCustomers;
            } else {
                // A5: el cliente fue eliminado antes de anular; continuar la anulación local
                // de venta y stock para no quedar divergente con el servidor ya anulado.
                console.warn('[voidSaleProcessor] Cliente no encontrado al revertir cartera de venta anulada:', freshSale.customerId);
            }
        }

        if (freshSale.customerId && (casheaVentaUsd > 0 || casheaRemesaUsd > 0)) {
            updatedCustomers = updatedCustomers.map(customer => {
                if (customer.id !== freshSale.customerId) return customer;
                return {
                    ...customer,
                    casheaDeuda: Math.max(0, round2(
                        (customer.casheaDeuda || 0) - casheaVentaUsd + casheaRemesaUsd
                    )),
                };
            });
            await appendCasheaMovementWithinLock({
                storage: storageService,
                id: `cashea-void:${freshSale.id}`,
                customerId: freshSale.customerId,
                type: 'ANULACION_CASHEA',
                deltaUsd: round2(casheaRemesaUsd - casheaVentaUsd),
                sourceSaleId: freshSale.id,
                reason: `Anulación ${freshSale.tipo || 'Cashea'}`,
            });
        }

        await storageService.setItem(SALES_KEY, updatedSales);
        await storageService.setItem(CUSTOMERS_KEY, updatedCustomers);
        // Plan de stock delta: la restauración ya viaja dentro del registro de
        // venta anulado; el catálogo local se escribe SIN re-publicarse.
        await storageService.setItem(PRODUCTS_KEY, updatedProducts, { skipSyncPush: true });
        if (voidEffects.length > 0) {
            await adjustNubeStockBaseline(
                Object.fromEntries(voidEffects.map((e) => [String(e.productId), e.delta]))
            );
        }

        deepFreeze(updatedProducts);
        deepFreeze(updatedCustomers);

        const user = useAuthStore.getState().usuarioActivo;
        const tipDonadaUsd = round2(freshSale.tipDonated?.amountUsd || 0);
        logEvent('VENTA', 'VENTA_ANULADA',
            `Venta #${freshSale.saleNumber || '?'} anulada - $${round2(freshSale.totalUsd || 0)}`
            + (tipDonadaUsd > 0
                ? ` - ATENCION: incluia propina donada de $${tipDonadaUsd}. Verifica el efectivo en caja.`
                : ''),
            user,
            {
                saleId: freshSale.id, tipo: freshSale.tipo, totalUsd: freshSale.totalUsd, tipDonatedUsd: tipDonadaUsd,
                reason: options?.reason || null,
                authorizedBy: options?.auth?.name || null,
                authMethod: options?.auth?.method || null,
                offline: Boolean(offlineVoidInfo),
            }
        );

        return { success: true, updatedSales, updatedProducts, updatedCustomers, offline: offlineVoidInfo };
    });
}
