import { normalizeSearchText } from './searchMatch';
import { saleNubeNumber, saleSellerName } from './saleHistoryInfo';
import { round2 } from './dinero';

/**
 * Buscador inteligente de ventas para historial (Reportes → Ventas).
 * Puntúa coincidencias por: correlativo oficial (C1-00035), número local,
 * cliente (nombre/cédula/teléfono), producto/código de barras, método de pago,
 * monto exacto (USD o Bs), cajero y caja.
 */
export function searchSalesHistory(sales, rawQuery) {
    if (!Array.isArray(sales) || sales.length === 0) return [];
    const rawTerm = String(rawQuery || '').trim();
    if (!rawTerm) return sales;

    const norm = normalizeSearchText;
    const term = norm(rawTerm);
    const termNoHash = term.replace(/^#+/, '').trim();
    const termOnlyDigits = termNoHash.replace(/^0+/, '');
    const numericCandidate = termNoHash.replace(',', '.');
    const isNumeric = /^\d+(\.\d+)?$/.test(numericCandidate);
    const searchAmount = isNumeric ? round2(Number(numericCandidate)) : null;

    const scoredResults = [];

    for (const sale of sales) {
        let score = 0;

        // 1. Correlativo oficial (C1-00035 / A-00035), número de ticket, factura e ID
        const saleNum = sale.saleNumber != null ? String(sale.saleNumber) : '';
        const paddedNum = saleNum ? saleNum.padStart(7, '0') : '';
        const officialCode = saleNubeNumber(sale);
        const rawOfficial = sale?.nube?.number ? String(sale.nube.number).replace(/^#/, '') : '';
        const officialNorm = officialCode ? norm(officialCode) : '';
        const rawOfficialNorm = rawOfficial ? norm(rawOfficial) : '';
        const officialDigits = officialNorm.includes('-') ? officialNorm.split('-').pop().replace(/^0+/, '') : '';

        if (officialNorm) {
            if (termNoHash && (officialNorm === termNoHash || rawOfficialNorm === termNoHash)) {
                score += 1000;
            } else if (termOnlyDigits && officialDigits && officialDigits === termOnlyDigits) {
                score += 950;
            } else if (termNoHash && (officialNorm.includes(termNoHash) || rawOfficialNorm.includes(termNoHash))) {
                score += 750;
            }
        }

        if (saleNum) {
            if (termOnlyDigits && saleNum === termOnlyDigits) {
                score += 1000;
            } else if (termNoHash && paddedNum === termNoHash) {
                score += 900;
            } else if (termNoHash && paddedNum.endsWith(termNoHash)) {
                score += 700;
            } else if (termNoHash && paddedNum.includes(termNoHash)) {
                score += 500;
            }
        }

        if (sale.invoiceNumber) {
            const inv = norm(sale.invoiceNumber);
            if (inv === termNoHash) score += 800;
            else if (inv.includes(termNoHash)) score += 400;
        }

        if (sale.id && norm(sale.id).includes(termNoHash)) {
            score += 350;
        }

        // 2. Cliente (nombre, cédula/RIF, teléfono)
        const customer = norm(sale.customerName || sale.clientName || 'Consumidor Final');
        if (customer) {
            if (customer === term) score += 600;
            else if (customer.startsWith(term)) score += 450;
            else if (customer.includes(term)) score += 350;
        }
        if (sale.clientDocument && norm(sale.clientDocument).includes(termNoHash)) score += 400;
        if (sale.clientPhone && norm(sale.clientPhone).includes(termNoHash)) score += 400;

        // 3. Productos (nombre o código de barras)
        if (Array.isArray(sale.items)) {
            for (const item of sale.items) {
                const itemName = norm(item.name);
                const barcode = item.barcode ? String(item.barcode).trim() : '';
                if (itemName && itemName.includes(term)) {
                    score += 300;
                    break;
                }
                if (barcode && (barcode === rawTerm || barcode.includes(termNoHash))) {
                    score += 350;
                    break;
                }
            }
        }

        // 4. Métodos de pago y modalidades
        const isCashea = sale.tipo === 'VENTA_CASHEA'
            || (sale.casheaUsd > 0)
            || (Array.isArray(sale.payments) && sale.payments.some((p) => p.isCashea || norm(p.methodId).includes('cashea') || norm(p.methodLabel).includes('cashea')));
        if (term === 'cashea' && isCashea) score += 300;
        if ((term === 'fiado' || term === 'deuda' || term === 'por cobrar') && sale.tipo === 'VENTA_FIADA') score += 300;
        if ((term === 'anulada' || term === 'cancelada') && sale.status === 'ANULADA') score += 300;
        if (term === 'mixto' && Array.isArray(sale.payments) && sale.payments.length > 1) score += 300;

        if (Array.isArray(sale.payments)) {
            for (const p of sale.payments) {
                if (norm(p.methodLabel).includes(term) || norm(p.methodId).includes(term)) {
                    score += 200;
                    break;
                }
            }
        }
        if (sale.paymentMethod && norm(sale.paymentMethod).includes(term)) score += 200;

        // 5. Monto exacto en USD o Bs
        if (searchAmount != null) {
            const usdTotal = sale.totalUsd != null ? round2(sale.totalUsd) : null;
            const bsTotal = sale.totalBs != null ? round2(sale.totalBs) : null;
            if ((usdTotal != null && usdTotal === searchAmount) || (bsTotal != null && bsTotal === searchAmount)) {
                score += 250;
            }
        }

        // 6. Cajero / vendedor y caja
        const seller = saleSellerName(sale) || sale.cashier?.nombre || '';
        if (seller && norm(seller).includes(term)) score += 200;
        if (sale._cajaName && norm(sale._cajaName).includes(term)) score += 180;

        if (score > 0) {
            scoredResults.push({ sale, score });
        }
    }

    scoredResults.sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return new Date(b.sale.timestamp || 0) - new Date(a.sale.timestamp || 0);
    });

    return scoredResults.map((entry) => entry.sale);
}
