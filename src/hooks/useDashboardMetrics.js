import { useMemo, useCallback } from 'react';
import { FinancialEngine } from '../core/FinancialEngine';
import { computeReceivablesMovements } from '../utils/receivablesReport';
import { sumR, mulR } from '../utils/dinero';
import { getLocalISODate } from '../utils/dateHelpers';
import { isGranelProduct, calculateItemStockDeduction } from '../utils/granel';
import { computeSmartStockAlerts } from '../utils/smartStockAlerts';
import { computeInventoryValuation } from '../utils/inventoryValuation'; // BULTOS-001
import { findOpenCashShift, isRecordInOpenCashShift, isShiftCashMovement } from '../utils/cashShift';

/**
 * Hook de métricas del Dashboard.
 *
 * FIN-013: weekData ya NO excluye VENTA_FIADA (criterio unificado con todayTotalUsd).
 * FIN-019: totalDeudas y topProducts usan sumR/mulR en vez de reduce/multiplicación raw.
 */
export function useDashboardMetrics(sales, customers, products, bcvRate, todayOverride = null) {
    const today = todayOverride || getLocalISODate();

    // Memoize sales with pre-calculated local dates to avoid parsing new Date inside nested loops
    const salesWithLocalDate = useMemo(() => {
        return sales.map(s => {
            const localDate = s.timestamp ? getLocalISODate(new Date(s.timestamp)) : today;
            return {
                ...s,
                localDate
            };
        });
    }, [sales, today]);

    // La caja activa no depende del calendario: sigue abierta después de las
    // 12:00 a. m. hasta que exista un cierre manual.
    const activeOpening = useMemo(() => findOpenCashShift(salesWithLocalDate), [salesWithLocalDate]);
    const isInActiveShift = useCallback((record) => {
        if (activeOpening) return isRecordInOpenCashShift(record, activeOpening);
        return record.localDate === today && record.cajaCerrada !== true;
    }, [activeOpening, today]);

    const todaySales = useMemo(() =>
        salesWithLocalDate.filter(s => {
            if (s.status === 'ANULADA') return false;
            if (s.tipo !== 'VENTA' && s.tipo !== 'VENTA_FIADA' && s.tipo !== 'VENTA_CASHEA') return false;
            return isInActiveShift(s);
        }),
        [salesWithLocalDate, isInActiveShift]
    );

    // Movimientos reales de caja para el cuadre (Ventas + Abonos + Egresos + Apertura)
    const todayCashFlow = useMemo(() =>
        // CAJA-FONDO-001: regla compartida con el fondo en gaveta del cobro.
        salesWithLocalDate.filter(s => isShiftCashMovement(s, activeOpening, today)),
        [salesWithLocalDate, activeOpening, today]
    );

    // Detecta la apertura abierta, aunque haya comenzado en una fecha anterior.
    const todayApertura = useMemo(() => {
        return activeOpening;
    }, [activeOpening]);

    const todayTotalBs = useMemo(() => sumR(todaySales.map(s => s.totalBs || 0)), [todaySales]);
    const todayTotalUsd = useMemo(() => sumR(todaySales.map(s => s.totalUsd || 0)), [todaySales]);
    const todayTotalCop = useMemo(() => sumR(todaySales.map(s => s.totalCop || 0)), [todaySales]);
    const todayItemsSold = useMemo(() => todaySales.reduce((sum, s) => sum + (s.items ? s.items.reduce((is, i) => is + i.qty, 0) : 0), 0), [todaySales]);

    // Egresos del día (pagos a proveedores + gastos internos)
    const todayExpenses = useMemo(() => {
        return salesWithLocalDate.filter(s => {
            if (s.status === 'ANULADA') return false;
            if (s.tipo !== 'PAGO_PROVEEDOR' && s.tipo !== 'GASTO_INTERNO') return false;
            if ((s.tipo === 'PAGO_PROVEEDOR' || s.tipo === 'GASTO_INTERNO') && s.afectaCaja === false) return false;
            return isInActiveShift(s);
        });
    }, [salesWithLocalDate, isInActiveShift]);
    const todayExpensesUsd = useMemo(() => sumR(todayExpenses.map(s => Math.abs(s.totalUsd || 0))), [todayExpenses]);

    // Gastos internos del día (excluyendo proveedores y retiros de inventario/autoconsumo)
    const todayGastos = useMemo(() => {
        return salesWithLocalDate.filter(s => {
            if (s.status === 'ANULADA') return false;
            if (s.tipo !== 'GASTO_INTERNO') return false;
            if (s.afectaCaja === false || s.isAutoconsumo === true) return false;
            return isInActiveShift(s);
        });
    }, [salesWithLocalDate, isInActiveShift]);
    const todayGastosUsd = useMemo(() => sumR(todayGastos.map(s => Math.abs(s.totalUsd || 0))), [todayGastos]);

    const todayProfit = useMemo(() =>
        FinancialEngine.calculateAggregateProfit(todaySales, bcvRate, products),
        [todaySales, bcvRate, products]
    );
    const todayProfitUsd = useMemo(() =>
        FinancialEngine.calculateAggregateProfitUsd(todaySales, bcvRate, products),
        [todaySales, bcvRate, products]
    );

    // Comparación rápida contra ayer (día calendario anterior) para dar contexto en los 4 KPIs
    const yesterdayComparison = useMemo(() => {
        const [y, m, d] = String(today || '').split('-').map(Number);
        const base = (y && m && d) ? new Date(y, m - 1, d) : new Date();
        base.setDate(base.getDate() - 1);
        const yesterdayKey = getLocalISODate(base);

        const ySales = salesWithLocalDate.filter((s) => (
            s.status !== 'ANULADA'
            && (s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA')
            && s.localDate === yesterdayKey
        ));
        const yExpenses = salesWithLocalDate.filter((s) => (
            s.status !== 'ANULADA'
            && (s.tipo === 'PAGO_PROVEEDOR' || s.tipo === 'GASTO_INTERNO')
            && s.afectaCaja !== false
            && s.localDate === yesterdayKey
        ));

        return {
            date: yesterdayKey,
            salesUsd: sumR(ySales.map((s) => s.totalUsd || 0)),
            salesCount: ySales.length,
            profitUsd: FinancialEngine.calculateAggregateProfitUsd(ySales, bcvRate, products),
            expensesUsd: sumR(yExpenses.map((s) => Math.abs(s.totalUsd || 0))),
        };
    }, [salesWithLocalDate, today, bcvRate, products]);

    // Últimas ventas (por defecto todas ordenadas por fecha más reciente, o filtradas por el día seleccionado en la gráfica)
    const getRecentSales = useCallback((selectedChartDate) => {
        const filteredSales = salesWithLocalDate.filter(s => s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA');
        const sorted = [...filteredSales].sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
        if (selectedChartDate) {
            return sorted.filter(s => s.localDate === selectedChartDate);
        }
        return sorted;
    }, [salesWithLocalDate]);

    // Datos últimos 7 días (para gráfica)
    // FIN-013: unificar criterio — INCLUIR VENTA_FIADA como todayTotalUsd hace.
    // Antes weekData excluía VENTA_FIADA mientras todayTotalUsd la incluía →
    // la suma de la gráfica nunca cuadraba con el total del día.
    const weekData = useMemo(() => Array.from({ length: 7 }, (_, i) => {
        const d = new Date();
        d.setDate(d.getDate() - (6 - i));
        const dateStr = getLocalISODate(d);
        const daySales = salesWithLocalDate.filter(s => {
            if (s.status === 'ANULADA') return false;
            if (s.tipo !== 'VENTA' && s.tipo !== 'VENTA_FIADA' && s.tipo !== 'VENTA_CASHEA') return false;
            return s.localDate === dateStr;
        });

        return { date: dateStr, total: sumR(daySales.map(s => s.totalUsd || 0)), count: daySales.length };
    }), [salesWithLocalDate]);

    // Alertas inteligentes de stock (solo productos con rotación real en los últimos 30 días,
    // ordenados por impacto en ventas y cobertura en días — sin ruido de inventario muerto).
    const smartStockAlerts = useMemo(
        () => computeSmartStockAlerts(products, sales),
        [products, sales],
    );
    const outOfStockProducts = smartStockAlerts.outOfStockProducts;
    const lowStockProducts = smartStockAlerts.lowStockProducts;

    // Deudas pendientes totales
    // FIN-019: usar sumR en vez de reduce raw.
    const totalDeudas = useMemo(() => {
        const deudores = customers.filter(c => (c.deuda || 0) > 0.01 || (c.casheaDeuda || 0) > 0.01);
        // Dos contrapartes distintas: los clientes deben `deuda`; Cashea (el
        // financiador) debe `casheaDeuda`. `totalUsd` se conserva como el agregado
        // histórico para no romper consumidores existentes, pero se exponen ambos
        // desglosados para poder mostrarlos por separado.
        const totalClientesUsd = sumR(deudores.map(c => c.deuda || 0));
        const totalCasheaUsd   = sumR(deudores.map(c => c.casheaDeuda || 0));
        const totalUsd = sumR(totalClientesUsd, totalCasheaUsd);
        return {
            count: deudores.length,
            totalUsd,
            totalClientesUsd,
            totalCasheaUsd,
            top5: [...deudores].sort((a, b) => {
                const totalA = sumR(a.deuda || 0, a.casheaDeuda || 0);
                const totalB = sumR(b.deuda || 0, b.casheaDeuda || 0);
                return totalB - totalA;
            }).slice(0, 5)
        };
    }, [customers]);

    // Top productos vendidos (todas las ventas netas — excluye Venta Libre / ítems personalizados)
    // FIN-019: usar mulR + round2 en vez de multiplicación raw.
    const topProducts = useMemo(() => {
        const productSalesMap = {};
        sales.filter(s => (s.tipo === 'VENTA' || s.tipo === 'VENTA_FIADA' || s.tipo === 'VENTA_CASHEA') && s.status !== 'ANULADA').forEach(s => {
            if (s.items) {
                s.items.forEach(item => {
                    const isCustom = item.isCustom || String(item.id || '').startsWith('custom_') || item.name?.toLowerCase()?.trim() === 'venta libre' || item.name?.toLowerCase()?.startsWith('venta libre');
                    if (isCustom) return;
                    if (!productSalesMap[item.name]) productSalesMap[item.name] = { name: item.name, qty: 0, revenue: 0 };
                    productSalesMap[item.name].qty += item.qty;
                    productSalesMap[item.name].revenue = sumR(productSalesMap[item.name].revenue, mulR(item.priceUsd, item.qty));
                });
            }
        });
        return Object.values(productSalesMap).sort((a, b) => b.qty - a.qty).slice(0, 5);
    }, [sales]);

    // Payment method breakdown (today)
    const paymentBreakdown = useMemo(() => {
        return FinancialEngine.calculatePaymentBreakdown(todayCashFlow);
    }, [todayCashFlow]);

    // Solo el fondo de apertura y los aportes de efectivo del turno (sin ventas).
    // Es un subconjunto informativo del bucket de efectivo; no altera los totales.
    const fondoBreakdown = useMemo(() => {
        const fondoMovs = todayCashFlow.filter(s => s.tipo === 'APERTURA_CAJA' || s.tipo === 'APORTE_CAJA');
        return FinancialEngine.calculatePaymentBreakdown(fondoMovs);
    }, [todayCashFlow]);

    // FIA-REPORT-001 (H1/H2): movimientos de cuentas por cobrar del turno. El bucket
    // `fiado` del motor trae el NETO y el motor descarta los buckets en 0, así que la
    // vista no puede depender de él para decidir si hubo movimientos.
    const todayReceivables = useMemo(
        () => computeReceivablesMovements(todayCashFlow),
        [todayCashFlow]
    );

    // Top productos vendidos HOY (para cierre del día — excluye Venta Libre)
    // FIN-019: usar mulR + round2 en vez de multiplicación raw.
    const todayTopProducts = useMemo(() => {
        const todayProductMap = {};
        todaySales.forEach(s => {
            if (s.items) {
                s.items.forEach(item => {
                    const isCustom = item.isCustom || String(item.id || '').startsWith('custom_') || item.name?.toLowerCase()?.trim() === 'venta libre' || item.name?.toLowerCase()?.startsWith('venta libre');
                    if (isCustom) return;
                    if (!todayProductMap[item.name]) todayProductMap[item.name] = { name: item.name, qty: 0, revenue: 0, isWeight: Boolean(isGranelProduct(item) || item.isWeight) };
                    // BULTOS-001: agregados en unidades canónicas (qty en modo bulto son bultos).
                    todayProductMap[item.name].qty += calculateItemStockDeduction(item);
                    todayProductMap[item.name].revenue = sumR(todayProductMap[item.name].revenue, mulR(item.priceUsd, item.qty));
                });
            }
        });
        return Object.values(todayProductMap).sort((a, b) => b.qty - a.qty).slice(0, 10);
    }, [todaySales]);

    // Métricas financieras del inventario en stock.
    // BULTOS-001: valorización canónica compartida (stock en unidades, precio y
    // costo por bulto se dividen por unitsPerPackage) — utils/inventoryValuation.
    const inventoryMetrics = useMemo(() => computeInventoryValuation(products), [products]);

    return {
        today,
        todaySales,
        todayCashFlow,
        todayApertura,
        todayTotalBs,
        todayTotalUsd,
        todayTotalCop,
        todayItemsSold,
        todayExpenses,
        todayExpensesUsd,
        todayGastos,
        todayGastosUsd,
        todayProfit,
        todayProfitUsd,
        yesterdayComparison,
        getRecentSales,
        weekData,
        outOfStockProducts,
        lowStockProducts,
        totalDeudas,
        topProducts,
        paymentBreakdown,
        fondoBreakdown,
        todayReceivables,
        todayTopProducts,
        inventoryMetrics,
    };
}
