import { FinancialEngine } from '../core/FinancialEngine.js';
import { divR, round2, subR, sumR } from '../utils/dinero.js';
import { getGeneratedWalletCredit } from '../utils/customerLedger.js';

const SALE_TYPES = Object.freeze(['VENTA', 'VENTA_FIADA', 'VENTA_CASHEA']);
export const SUPERVISOR_PAYMENT_TYPES = Object.freeze([
    ...SALE_TYPES,
    'COBRO_DEUDA',
    'COBRO_CASHEA',
    'PAGO_PROVEEDOR',
    'GASTO_INTERNO',
    'AVANCE_EFECTIVO',
    'APERTURA_CAJA',
    'APORTE_CAJA',
]);
const SUPERVISOR_TURN_INCOME_TYPES = Object.freeze([
    ...SALE_TYPES,
    'COBRO_DEUDA',
    'COBRO_CASHEA',
]);
const CASH_FLOW_TYPES = Object.freeze([
    ...SALE_TYPES,
    'COBRO_DEUDA',
    'COBRO_CASHEA',
    'PAGO_PROVEEDOR',
    'GASTO_INTERNO',
    'APERTURA_CAJA',
    'AVANCE_EFECTIVO', 'APORTE_CAJA',
]);

const finite = (value, fallback = 0) => {
    const number = Number(value);
    return Number.isFinite(number) ? number : fallback;
};

const nullableFinite = (value) => {
    if (value == null || value === '') return null;
    const number = Number(value);
    return Number.isFinite(number) ? number : null;
};

export const normalizeProduct = (product = {}) => ({
    ...product,
    id: product?.id ?? null,
    name: typeof product?.name === 'string' ? product.name : '',
    stock: finite(product?.stock),
    priceUsd: finite(product?.priceUsd ?? product?.priceUsdt),
    costUsd: finite(product?.costUsd ?? product?.costPrice),
    lowStockAlert: finite(product?.lowStockAlert ?? product?.minStock, 5),
});

export const normalizeSale = (sale = {}) => ({
    ...sale,
    totalUsd: finite(sale?.totalUsd),
    totalBs: finite(sale?.totalBs),
    totalCop: finite(sale?.totalCop),
    changeUsd: finite(sale?.changeUsd),
    changeBs: finite(sale?.changeBs),
    tasaCop: finite(sale?.tasaCop),
    items: Array.isArray(sale?.items)
        ? sale.items.map(item => ({
            ...item,
            qty: finite(item?.qty),
            priceUsd: finite(item?.priceUsd ?? item?.priceUsdt),
            costUsd: finite(item?.costUsd ?? item?.costPrice),
        }))
        : [],
});

export const normalizeReconciliation = (reconData) => {
    if (!reconData || typeof reconData !== 'object') return null;
    return {
        ...reconData,
        expectedUsd: finite(reconData.expectedUsd),
        expectedBs: finite(reconData.expectedBs),
        expectedCop: finite(reconData.expectedCop),
        cashUsd: nullableFinite(reconData.cashUsd ?? reconData.declaredUsd),
        cashBs: nullableFinite(reconData.cashBs ?? reconData.declaredBs),
        cashCop: nullableFinite(reconData.cashCop ?? reconData.declaredCop),
        diffUsd: nullableFinite(reconData.diffUsd),
        diffBs: nullableFinite(reconData.diffBs),
        diffCop: nullableFinite(reconData.diffCop),
    };
};

export const isSale = (sale) => SALE_TYPES.includes(sale?.tipo);
export const isSupervisorPaymentMovement = (sale) => {
    if (!sale || sale.status === 'ANULADA') return false;
    if (!SUPERVISOR_PAYMENT_TYPES.includes(sale?.tipo)) return false;
    if (['PAGO_PROVEEDOR', 'GASTO_INTERNO'].includes(sale.tipo) && sale.afectaCaja === false) return false;
    return true;
};
export const isSupervisorTurnIncomeMovement = (sale) => SUPERVISOR_TURN_INCOME_TYPES.includes(sale?.tipo);

export const isCashFlowMovement = (sale) => {
    if (!CASH_FLOW_TYPES.includes(sale?.tipo)) return false;
    return !(['PAGO_PROVEEDOR', 'GASTO_INTERNO'].includes(sale.tipo) && sale.afectaCaja === false);
};

export const getSaleTypes = () => [...SALE_TYPES];
export const getCashFlowTypes = () => [...CASH_FLOW_TYPES];

export function calculateSupervisorSalesMetrics(sales = [], products = [], bcvRate = 1) {
    const normalizedSales = (Array.isArray(sales) ? sales : []).map(normalizeSale);
    const saleRows = normalizedSales.filter(sale => (isSale(sale) || !sale.tipo) && sale.status !== 'ANULADA');
    const normalizedProducts = (Array.isArray(products) ? products : []).map(normalizeProduct);
    const safeRate = finite(bcvRate, 1) > 0 ? finite(bcvRate, 1) : 1;
    const profitBs = FinancialEngine.calculateAggregateProfit(saleRows, safeRate, normalizedProducts);
    const hasItemPrices = saleRows.some(sale => sale.items.some(item => item.priceUsd > 0));

    // Legacy fixtures may contain only totalUsd and productId. Keep their
    // revenue-minus-cost fallback, while real POS rows use FinancialEngine.
    let profitUsd;
    if (hasItemPrices) {
        profitUsd = FinancialEngine.calculateAggregateProfitUsd(saleRows, safeRate, normalizedProducts);
    } else {
        const productById = new Map(normalizedProducts.map(product => [product.id, product]));
        const costUsd = saleRows.reduce((total, sale) => total + sale.items.reduce((itemsTotal, item) => {
            const product = productById.get(item.productId) || productById.get(item.id);
            return itemsTotal + finite(item.costUsd || product?.costUsd) * finite(item.qty);
        }, 0), 0);
        profitUsd = round2(Math.max(0, sumR(saleRows.map(sale => sale.totalUsd)) - costUsd));
    }

    // Gastos operativos (GASTO_INTERNO excluyendo autoconsumo de inventario) para ganancia neta real.
    const operatingExpensesUsd = sumR(
        normalizedSales
            .filter(s => s.status !== 'ANULADA' && s.tipo === 'GASTO_INTERNO' && s.isAutoconsumo !== true)
            .map(s => Math.abs(finite(s.totalUsd))),
    );
    const netProfitUsd = subR(profitUsd, operatingExpensesUsd);

    return {
        revenueUsd: sumR(saleRows.map(sale => sale.totalUsd)),
        revenueBs: sumR(saleRows.map(sale => sale.totalBs)),
        totalCop: sumR(saleRows.map(sale => sale.totalCop)),
        operatingExpensesUsd,
        netProfitUsd,
        costUsd: round2(Math.max(0, sumR(saleRows.map(sale => sale.totalUsd)) - profitUsd)),
        profitUsd: round2(profitUsd),
        profitBs: round2(profitBs),
        count: saleRows.length,
    };
}

export function calculateSupervisorPaymentBreakdown(sales = [], bcvRate = 1) {
    const breakdown = {};
    const add = (methodId, amountUsd, amountBs, label, currency, flags = {}, amountCop = 0) => {
        if (!breakdown[methodId]) breakdown[methodId] = { totalUsd: 0, totalBs: 0, totalCop: 0, count: 0, label, currency, ...flags };
        breakdown[methodId].totalUsd = round2(breakdown[methodId].totalUsd + finite(amountUsd));
        breakdown[methodId].totalBs = round2(breakdown[methodId].totalBs + finite(amountBs));
        if (currency === 'COP' || finite(amountCop) !== 0) {
            breakdown[methodId].totalCop = round2((breakdown[methodId].totalCop || 0) + finite(amountCop));
        }
        breakdown[methodId].count += 1;
    };

    for (const sale of sales) {
        if (!isSupervisorPaymentMovement(sale)) continue;

        if (sale.tipo === 'APERTURA_CAJA') {
            if (finite(sale.openingUsd) > 0) add('efectivo_usd', sale.openingUsd, 0, 'Efectivo $', 'USD');
            if (finite(sale.openingBs) > 0) add('efectivo_bs', 0, sale.openingBs, 'Efectivo Bs', 'BS');
            if (finite(sale.openingCop) > 0) add('efectivo_cop', 0, 0, 'Efectivo COP', 'COP', {}, sale.openingCop);
            continue;
        }
        if (sale.tipo === 'APORTE_CAJA') {
            if (finite(sale.aporteUsd) > 0) add('efectivo_usd', sale.aporteUsd, 0, 'Efectivo $', 'USD');
            if (finite(sale.aporteBs) > 0) add('efectivo_bs', 0, sale.aporteBs, 'Efectivo Bs', 'BS');
            if (finite(sale.aporteCop) > 0) add('efectivo_cop', 0, 0, 'Efectivo COP', 'COP', {}, sale.aporteCop);
            continue;
        }
        if (sale.tipo === 'AVANCE_EFECTIVO') {
            const isBs = sale.currency === 'BS';
            const isUsd = sale.currency === 'USD';
            const cashMethod = isBs ? 'efectivo_bs' : (isUsd ? 'efectivo_usd' : 'efectivo_cop');
            const cashCurrency = isBs ? 'BS' : (isUsd ? 'USD' : 'COP');
            const cashLabel = isBs ? 'Efectivo Bs' : (isUsd ? 'Efectivo $' : 'Efectivo COP');
            const cashOut = finite(sale.montoEfectivo);
            add(cashMethod, isUsd ? -cashOut : 0, isBs ? -cashOut : 0, cashLabel, cashCurrency, {}, (!isBs && !isUsd) ? -cashOut : 0);

            const payMethod = sale.metodoPago || 'pago_movil';
            const payIsUsd = payMethod.includes('usd') || payMethod.includes('zelle') || payMethod.includes('binance');
            const payIsCop = payMethod.includes('cop');
            const payCurrency = payIsUsd ? 'USD' : (payIsCop ? 'COP' : 'BS');
            const totalIn = finite(sale.totalCobrado);
            add(payMethod, payIsUsd ? totalIn : 0, (!payIsUsd && !payIsCop) ? totalIn : 0, payMethod, payCurrency, {}, payIsCop ? totalIn : 0);
            continue;
        }
        if (sale.tipo === 'VENTA_FIADA') {
            add('fiado', sale.fiadoUsd != null ? sale.fiadoUsd : sale.totalUsd, sale.fiadoUsd != null ? sale.fiadoUsd * (sale.rate || bcvRate || 1) : sale.totalBs, 'Fiado (Por Cobrar)', 'FIADO', { isReceivable: true });
        }
        // Las cobranzas reducen la cuenta por cobrar y, por separado, registran
        // el medio físico/electrónico recibido abajo. Sin este ajuste el reporte
        // del Supervisor mostraba el efectivo correcto pero inflaba el fiado.
        if (sale.tipo === 'COBRO_DEUDA') {
            add('fiado', -finite(sale.totalUsd), -finite(sale.totalBs), 'Fiado (Por Cobrar)', 'FIADO', { isReceivable: true });
        }
        if (sale.tipo === 'COBRO_CASHEA') {
            add('cashea', -finite(sale.totalUsd), -finite(sale.totalBs), 'Cashea (Por Cobrar)', 'FIADO', { isReceivable: true });
        }
        if (Array.isArray(sale.payments) && sale.payments.length > 0) {
            for (const payment of sale.payments) {
                const amountUsd = payment.amountUsd != null
                    ? payment.amountUsd
                    : payment.currency === 'USD'
                        ? payment.amount
                        : divR(payment.amount, sale.rate || bcvRate || 1);
                const amountBs = payment.amountBs != null
                    ? payment.amountBs
                    : payment.currency === 'BS'
                        ? payment.amount
                        : finite(payment.amount) * (sale.rate || bcvRate || 1);
                const amountCop = payment.currency === 'COP'
                    ? (payment.amountCop != null
                        ? payment.amountCop
                        : (payment.amountInputCurrency === 'COP' && payment.amountInput != null
                            ? payment.amountInput
                            : finite(sale.tasaCop) > 0 ? round2(finite(amountUsd) * finite(sale.tasaCop)) : 0))
                    : 0;
                if (payment.methodId === 'saldo_favor' || payment.isInternalCredit || payment.currency === 'INTERNAL_CREDIT') {
                    add('saldo_favor', amountUsd, 0, 'Saldo a Favor Utilizado', 'INTERNAL_CREDIT', {
                        isInternalCredit: true,
                        isCash: false,
                        isRevenue: false,
                    });
                    continue;
                }
                add(
                    payment.methodId || 'efectivo_bs',
                    amountUsd,
                    amountBs,
                    payment.methodLabel || payment.methodId || 'Efectivo Bs',
                    payment.currency || 'BS',
                    {},
                    amountCop,
                );
            }
        } else {
            const rawMethod = String(sale.paymentMethod || sale.metodoPago || '').toLowerCase();
            const isCreditOnly = (sale.tipo === 'VENTA_FIADA' || sale.tipo === 'VENTA_CASHEA')
                && (!rawMethod || rawMethod === 'fiado' || rawMethod === 'cashea' || rawMethod.includes('credito') || rawMethod.includes('crédito'));
            if (!isCreditOnly) {
                const methodId = sale.paymentMethod || sale.metodoPago || 'efectivo_bs';
                const isUsd = methodId.includes('usd') || methodId.includes('zelle') || methodId.includes('binance');
                const isCop = methodId.includes('cop');
                add(
                    methodId,
                    isUsd ? sale.totalUsd : isCop ? 0 : divR(sale.totalBs, sale.rate || bcvRate || 1),
                    isUsd ? 0 : isCop ? 0 : sale.totalBs,
                    methodId === 'efectivo_bs' ? 'Efectivo Bs' : methodId,
                    isUsd ? 'USD' : isCop ? 'COP' : 'BS',
                    {},
                    isCop ? finite(sale.totalCop) : 0,
                );
            }
        }

        // Descontar vueltos físicos entregados para reflejar el efectivo neto real (CASO-014).
        if (finite(sale.totalUsd) > 0 || finite(sale.totalBs) > 0) {
            const changeUsd = round2(finite(sale.changeUsd));
            const changeBs = round2(finite(sale.changeBs));
            if (changeUsd > 0) {
                add('efectivo_usd', -changeUsd, 0, 'Efectivo $', 'USD');
            }
            if (changeBs > 0) {
                add('efectivo_bs', 0, -changeBs, 'Efectivo Bs', 'BS');
            }
        }

        const generatedWalletCredit = getGeneratedWalletCredit(sale);
        if (generatedWalletCredit > 0) {
            add(
                'saldo_favor_generado',
                generatedWalletCredit,
                0,
                'Saldo a Favor Generado',
                'INTERNAL_CREDIT',
                { isInternalCredit: true, isWalletCredit: true, isCash: false, isRevenue: false },
            );
        }
    }

    return Object.entries(breakdown).sort(([, left], [, right]) => right.totalUsd - left.totalUsd);
}

export function buildSupervisorRegisterCloses(sales = [], products = [], bcvRate = 1) {
    const normalized = (Array.isArray(sales) ? sales : []).map(normalizeSale);
    const explicitCloses = normalized.filter(sale => sale.tipo === 'REGISTRO_CIERRE');
    const groups = new Map();

    const ensureGroup = (cierreId) => {
        const key = String(cierreId);
        if (!groups.has(key)) groups.set(key, { cierreId, sales: [], explicit: null });
        return groups.get(key);
    };

    for (const sale of normalized) {
        if (sale.cierreId != null) {
            const group = ensureGroup(sale.cierreId);
            if (sale.tipo === 'REGISTRO_CIERRE') group.explicit = sale;
            else group.sales.push(sale);
        }
    }
    for (const close of explicitCloses) {
        ensureGroup(close.cierreId).explicit = close;
    }

    return [...groups.values()].map(group => {
        const explicit = group.explicit;
        const transactionRows = group.sales;
        const salesForStats = transactionRows.filter(isSale).filter(sale => sale.status !== 'ANULADA');
        const salesForCashFlow = transactionRows.filter(isCashFlowMovement).filter(sale => sale.status !== 'ANULADA');
        const metrics = calculateSupervisorSalesMetrics(salesForStats, products, bcvRate);
        const canonicalBreakdown = FinancialEngine.calculatePaymentBreakdown(salesForCashFlow);
        const summary = explicit?.summary || {};
        const reconData = normalizeReconciliation(summary.reconData);
        const allRows = explicit ? [...transactionRows] : transactionRows;

        return {
            cierreId: group.cierreId,
            cierreNumber: explicit?.cierreNumber || null,
            timestamp: explicit?.timestamp || new Date(Number(group.cierreId)).toISOString(),
            sales: salesForStats,
            totalUsd: metrics.revenueUsd,
            totalBs: metrics.revenueBs,
            totalCop: metrics.totalCop,
            totalItems: salesForStats.reduce((total, sale) => total + sale.items.reduce((items, item) => items + item.qty, 0), 0),
            profitUsd: metrics.profitUsd,
            costUsd: metrics.costUsd,
            paymentBreakdown: calculateSupervisorPaymentBreakdown(salesForCashFlow, bcvRate),
            canonicalBreakdown,
            cashFlow: allRows,
            apertura: transactionRows.find(sale => sale.tipo === 'APERTURA_CAJA') || null,
            reconData,
            cashier: summary.cashier || { nombre: 'Cajero', rol: 'CAJERO' },
        };
    }).sort((left, right) => Number(right.cierreId) - Number(left.cierreId));
}

export default {
    normalizeProduct,
    normalizeSale,
    normalizeReconciliation,
    calculateSupervisorSalesMetrics,
    buildSupervisorRegisterCloses,
    calculateSupervisorPaymentBreakdown,
    isSale,
    isCashFlowMovement,
};
