import { allocatePaymentsToInvoices } from './supplierAllocation';
import { round2, sumR } from './dinero';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Calcula facturas de proveedores con saldo pendiente que ya vencieron
 * o vencen dentro de los próximos `withinDays` días (por defecto 5).
 * Reutiliza la asignación FIFO canónica (`allocatePaymentsToInvoices`)
 * para evitar divergencias con Gestión › Proveedores.
 */
export function computeSupplierDueAlerts(
    suppliers = [],
    invoices = [],
    sales = [],
    { now = new Date(), withinDays = 5 } = {}
) {
    const safeInvoices = Array.isArray(invoices) ? invoices : [];
    if (safeInvoices.length === 0) {
        return {
            totalCount: 0,
            overdueCount: 0,
            dueSoonCount: 0,
            totalRemainingUsd: 0,
            items: [],
        };
    }

    const supplierNameById = new Map(
        (Array.isArray(suppliers) ? suppliers : []).map((s) => [String(s.id), s.name || 'Proveedor'])
    );

    const invoicesBySupplier = new Map();
    for (const inv of safeInvoices) {
        if (!inv || !inv.supplierId || !inv.dueDate) continue;
        const key = String(inv.supplierId);
        if (!invoicesBySupplier.has(key)) invoicesBySupplier.set(key, []);
        invoicesBySupplier.get(key).push(inv);
    }

    if (invoicesBySupplier.size === 0) {
        return {
            totalCount: 0,
            overdueCount: 0,
            dueSoonCount: 0,
            totalRemainingUsd: 0,
            items: [],
        };
    }

    // Todos los pagos a proveedor registrados en sales (excluyendo anulados)
    const paymentsBySupplier = new Map();
    for (const s of Array.isArray(sales) ? sales : []) {
        if (!s || s.tipo !== 'PAGO_PROVEEDOR' || s.status === 'ANULADA' || !s.supplierId) continue;
        const key = String(s.supplierId);
        if (!paymentsBySupplier.has(key)) paymentsBySupplier.set(key, []);
        paymentsBySupplier.get(key).push(s);
    }

    const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const items = [];

    for (const [supplierId, supInvoices] of invoicesBySupplier.entries()) {
        // Para asignación FIFO correcta necesitamos TODAS las facturas del proveedor (con o sin dueDate)
        const allSupInvoices = safeInvoices.filter((inv) => inv && String(inv.supplierId) === supplierId);
        const supPayments = paymentsBySupplier.get(supplierId) || [];
        const { byInvoice } = allocatePaymentsToInvoices(allSupInvoices, supPayments);

        for (const inv of supInvoices) {
            const alloc = byInvoice.get(inv.id);
            const fallbackAmount = Number(inv.amountUsd) || 0;
            const remainingUsd = round2(alloc ? alloc.remainingUsd : fallbackAmount);
            if (remainingUsd <= 0.005) continue;

            const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(inv.dueDate).trim());
            if (!parts) continue;
            const dueUtc = Date.UTC(Number(parts[1]), Number(parts[2]) - 1, Number(parts[3]));
            if (Number.isNaN(dueUtc)) continue;

            const daysUntilDue = (dueUtc - todayUtc) / MS_PER_DAY;
            if (daysUntilDue > withinDays) continue;

            items.push({
                id: inv.id,
                supplierId,
                supplierName: supplierNameById.get(supplierId) || inv.supplierName || 'Proveedor',
                invoiceNumber: inv.invoiceNumber || inv.number || '',
                dueDate: inv.dueDate,
                daysUntilDue,
                remainingUsd,
                isOverdue: daysUntilDue < 0,
            });
        }
    }

    items.sort((a, b) => {
        if (a.daysUntilDue !== b.daysUntilDue) return a.daysUntilDue - b.daysUntilDue;
        return b.remainingUsd - a.remainingUsd;
    });

    const overdueCount = items.filter((i) => i.isOverdue).length;
    const dueSoonCount = items.length - overdueCount;
    const totalRemainingUsd = sumR(items.map((i) => i.remainingUsd));

    return {
        totalCount: items.length,
        overdueCount,
        dueSoonCount,
        totalRemainingUsd,
        items,
    };
}
