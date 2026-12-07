/**
 * customerStatementTicket.js — Impresión térmica del estado de cuenta de un cliente.
 *
 * Reutiliza exactamente la misma configuración del ticket de venta:
 *   - ancho de papel (`printer_paper_width`: 58mm / 80mm vía `getPaperConfig`),
 *   - datos del negocio (`business_name`, `business_rif`, `business_address`, `business_phone`, `business_instagram`),
 *   - modo de moneda (`receipt_currency_mode`: `bs` | `usd` | `both`),
 *   - motor de impresión inteligente (`printHtmlSmart`: ticketera LAN → Electron silenciosa → navegador).
 *
 * @module utils/customerStatementTicket
 */
import { formatBs, formatCop, formatUsd } from './calculatorUtils.js';
import { getPaperConfig } from './ticketConstants.js';
import { printHtmlSmart, escapeHtml } from './printerUtils.js';
import { getLogoSrc } from './brandLogo.js';
import { mulR } from './dinero.js';

const DEFAULT_MAX_MOVEMENTS = 15;

/**
 * Construye el HTML térmico (58mm u 80mm) para el estado de cuenta de un cliente.
 */
export function buildCustomerStatementHtml(customer, sales = [], {
    bcvRate = 0,
    tasaCop = 0,
    copEnabled = false,
    paperConfig = getPaperConfig('58'),
    settings = {},
    receiptCurrencyMode,
    maxMovements = DEFAULT_MAX_MOVEMENTS,
    now = new Date(),
} = {}) {
    const {
        is80, cssPageSize, cssBodyWidth, cssLogoW,
        fDisclaimer, fTiny, fSmall, fBase, fTitle, fTotalU, fTotalB,
    } = paperConfig;

    const currencyMode = receiptCurrencyMode
        || (typeof localStorage !== 'undefined' ? localStorage.getItem('receipt_currency_mode') : null)
        || 'bs';
    const rate = Number(bcvRate) || 0;
    const isCop = Boolean(copEnabled && Number(tasaCop) > 0);
    const fmtUsd = (v) => (isCop ? `USD ${formatUsd(v)}` : `$${formatUsd(v)}`);

    const fecha = now.toLocaleDateString('es-VE');
    const hora = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true });

    const deuda = Math.max(0, Number(customer?.deuda) || 0);
    const favor = Math.max(0, Number(customer?.favor) || 0);
    const casheaDeuda = Math.max(0, Number(customer?.casheaDeuda) || 0);

    let statusTitle = 'ESTADO DE CUENTA';
    let statusMainHtml = `<div class="total-usd">AL DÍA</div>`;
    if (deuda > 0) {
        statusTitle = 'DEUDA PENDIENTE';
        const bsVal = rate > 0 ? mulR(deuda, rate) : 0;
        const copVal = isCop ? mulR(deuda, tasaCop) : 0;
        if (currencyMode === 'usd') {
            statusMainHtml = `<div class="total-usd">-${fmtUsd(deuda)}</div>`;
        } else if (currencyMode === 'bs' && rate > 0) {
            statusMainHtml = `
                <div class="total-usd">-Bs ${formatBs(bsVal)}</div>
                <div class="total-bs">-${fmtUsd(deuda)}</div>`;
        } else {
            statusMainHtml = `
                <div class="total-usd">-${fmtUsd(deuda)}</div>
                ${isCop ? `<div class="total-bs">-COP ${formatCop(copVal)}</div>` : ''}
                ${rate > 0 ? `<div class="total-bs">-Bs ${formatBs(bsVal)}</div>` : ''}`;
        }
    } else if (favor > 0) {
        statusTitle = 'SALDO A FAVOR';
        const bsVal = rate > 0 ? mulR(favor, rate) : 0;
        const copVal = isCop ? mulR(favor, tasaCop) : 0;
        if (currencyMode === 'usd') {
            statusMainHtml = `<div class="total-usd">+${fmtUsd(favor)}</div>`;
        } else if (currencyMode === 'bs' && rate > 0) {
            statusMainHtml = `
                <div class="total-usd">+Bs ${formatBs(bsVal)}</div>
                <div class="total-bs">+${fmtUsd(favor)}</div>`;
        } else {
            statusMainHtml = `
                <div class="total-usd">+${fmtUsd(favor)}</div>
                ${isCop ? `<div class="total-bs">+COP ${formatCop(copVal)}</div>` : ''}
                ${rate > 0 ? `<div class="total-bs">+Bs ${formatBs(bsVal)}</div>` : ''}`;
        }
    }

    const totalMovements = Array.isArray(sales) ? sales.length : 0;
    const visibleSales = (Array.isArray(sales) ? sales : []).slice(0, maxMovements);

    const movementsHtml = visibleSales.length === 0
        ? `<tr><td colspan="2" style="text-align:center;font-size:${fSmall};padding:8px 0;">Sin movimientos registrados</td></tr>`
        : visibleSales.map((sale) => {
            const d = sale.timestamp ? new Date(sale.timestamp) : now;
            const dateStr = d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit' });
            const timeStr = d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: false });

            const isCobro = sale.tipo === 'COBRO_DEUDA';
            const isFiada = sale.tipo === 'VENTA_FIADA';
            const isCashea = sale.tipo === 'VENTA_CASHEA';
            const isAnulada = sale.status === 'ANULADA';
            const rawItemsText = Array.isArray(sale.items) && sale.items.length > 0
                ? sale.items.map((i) => i.name).filter(Boolean).join(', ')
                : '';
            const isSaldoInicial = /saldo inicial migrado/i.test(rawItemsText);
            const cleanItemsText = isSaldoInicial ? 'Saldo anterior del cliente' : rawItemsText;
            const typeLabel = isSaldoInicial
                ? 'Saldo inicial'
                : isCobro
                    ? 'Abono de deuda'
                    : isFiada
                        ? 'Venta fiada'
                        : isCashea
                            ? 'Venta Cashea'
                            : 'Venta';
            const signPrefix = isCobro ? '+' : (isFiada || isSaldoInicial) ? '-' : '';
            const amountUsd = Math.abs(Number(sale.totalUsd) || 0);
            const amountBs = rate > 0 ? mulR(amountUsd, rate) : 0;
            const strikeStyle = isAnulada ? 'text-decoration:line-through;' : '';
            const primaryAmt = currencyMode === 'bs' && rate > 0
                ? `${signPrefix}Bs ${formatBs(amountBs)}`
                : `${signPrefix}${fmtUsd(amountUsd)}`;
            const secondaryAmt = !isAnulada && rate > 0
                ? (currencyMode === 'bs' ? `${signPrefix}${fmtUsd(amountUsd)}` : `${signPrefix}Bs ${formatBs(amountBs)}`)
                : '';
            const detailTrimmed = cleanItemsText.length > 64
                ? `${cleanItemsText.slice(0, 61)}...`
                : cleanItemsText;

            return `
                <tr>
                    <td style="text-align:left;font-size:${fSmall};padding:5px 4px 1px 0;vertical-align:top;${strikeStyle}">
                        ${escapeHtml(typeLabel)}${isAnulada ? ' (ANULADA)' : ''}
                    </td>
                    <td style="text-align:right;font-size:${fSmall};padding:5px 0 1px 0;white-space:nowrap;vertical-align:top;${strikeStyle}">
                        ${escapeHtml(primaryAmt)}
                    </td>
                </tr>
                <tr>
                    <td style="text-align:left;font-size:${fTiny};padding:0 4px 5px 0;border-bottom:1px dotted #000;line-height:1.25;">
                        ${detailTrimmed ? `<div>${escapeHtml(detailTrimmed)}</div>` : ''}
                        <div>${escapeHtml(dateStr)} · ${escapeHtml(timeStr)}</div>
                    </td>
                    <td style="text-align:right;font-size:${fTiny};padding:0 0 5px 0;border-bottom:1px dotted #000;white-space:nowrap;vertical-align:bottom;">
                        ${secondaryAmt ? escapeHtml(secondaryAmt) : ''}
                    </td>
                </tr>`;
        }).join('');

    const casheaHtml = casheaDeuda > 0
        ? `
        <hr class="dash">
        <div class="center" style="font-size:${fTiny};line-height:1.35;margin:4px 0;">
            <div>FINANCIAMIENTO CASHEA: ${escapeHtml(fmtUsd(casheaDeuda))}</div>
            <div>(Lo remesa Cashea al negocio, no es deuda directa)</div>
        </div>`
        : '';

    const moreNoteHtml = totalMovements > visibleSales.length
        ? `<div class="center" style="font-size:${fTiny};margin-top:4px;">Mostrando últimos ${visibleSales.length} de ${totalMovements} movimientos</div>`
        : '';

    const customerName = escapeHtml(customer?.name || 'Cliente');

    return `<!DOCTYPE html>
<html>
<head>
<meta charset="UTF-8">
<title>Estado de Cuenta - ${customerName}</title>
<style>
    @page {
        size: ${cssPageSize};
        margin: 0;
    }
    * {
        margin: 0;
        padding: 0;
        box-sizing: border-box;
        font-weight: bold !important;
        color: #000 !important;
    }
    body {
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
        font-weight: bold;
        width: ${cssBodyWidth};
        max-width: ${cssBodyWidth};
        margin: 0 auto;
        padding: 4mm 2mm;
        color: #000;
        background: #fff;
        -webkit-print-color-adjust: exact;
        print-color-adjust: exact;
    }
    .center { text-align: center; }
    .bold { font-weight: bold; }
    .dash {
        border: none;
        border-top: 1px dashed #000 !important;
        margin: ${is80 ? '8px 0' : '6px 0'};
    }
    .total-usd {
        font-size: ${fTotalU};
        font-weight: 900;
        color: #000;
        text-align: center;
        margin: 4px 0;
    }
    .total-bs {
        font-size: ${fTotalB};
        font-weight: bold;
        text-align: center;
        margin-bottom: 3px;
    }
    table { width: 100%; border-collapse: collapse; }
    @media print {
        body { width: ${cssBodyWidth}; max-width: ${cssBodyWidth}; }
    }
    @media screen {
        body {
            border: 1px solid #ccc;
            margin-top: 10px;
            box-shadow: 0 2px 8px rgba(0,0,0,0.15);
        }
    }
</style>
</head>
<body>
    <div class="center" style="margin-bottom:6px;">
        <img src="${getLogoSrc()}" alt="Logo" style="max-width:${cssLogoW};max-height:16mm;" onerror="this.style.display='none'">
    </div>

    <div class="center" style="margin-bottom:6px;line-height:1.2;">
        ${settings.name ? `<div class="bold" style="font-size:${fTitle};text-transform:uppercase;">${escapeHtml(settings.name)}</div>` : ''}
        ${settings.rif ? `<div style="font-size:${fTiny};">RIF: ${escapeHtml(settings.rif)}</div>` : ''}
        ${settings.address ? `<div style="font-size:${fTiny};">${escapeHtml(settings.address)}</div>` : ''}
        ${settings.phone ? `<div style="font-size:${fTiny};">Tel: ${escapeHtml(settings.phone)}</div>` : ''}
        ${settings.instagram ? `<div style="font-size:${fTiny};">Ig: ${escapeHtml(settings.instagram)}</div>` : ''}
    </div>

    <hr class="dash">

    <div class="center bold" style="font-size:${fBase};letter-spacing:0.5px;margin-bottom:3px;">ESTADO DE CUENTA</div>
    <div style="font-size:${fTiny};margin-bottom:2px;">Fecha: ${escapeHtml(fecha)} ${escapeHtml(hora)}</div>
    ${rate > 0 ? `<div style="font-size:${fTiny};margin-bottom:3px;">Tasa ref.: Bs ${escapeHtml(formatBs(rate))}</div>` : ''}
    <div style="font-size:${fSmall};margin:3px 0 2px;">Cliente: ${customerName}</div>
    ${customer?.documentId ? `<div style="font-size:${fTiny};">C.I/RIF: ${escapeHtml(customer.documentId)}</div>` : ''}
    ${customer?.phone ? `<div style="font-size:${fTiny};">Tel: ${escapeHtml(customer.phone)}</div>` : ''}

    <hr class="dash">

    <div style="margin:6px 0;">
        <div class="center bold" style="font-size:${fSmall};margin-bottom:2px;">${statusTitle}</div>
        ${statusMainHtml}
    </div>
    ${casheaHtml}

    <hr class="dash">

    <div style="font-size:${fTiny};margin-bottom:3px;">HISTORIAL DE MOVIMIENTOS</div>
    <table style="width:100%;">${movementsHtml}</table>
    ${moreNoteHtml}

    <hr class="dash">

    <div class="center bold" style="font-size:${fSmall};margin:6px 0 3px;">Gracias por su confianza!</div>
    <div class="center" style="font-size:${fDisclaimer};margin-top:4px;line-height:1.4;">Este documento no constituye factura fiscal.<br>Estado de cuenta de control interno sin validez tributaria.</div>
</body>
</html>`;
}

/**
 * Imprime el estado de cuenta de un cliente en impresora térmica usando
 * exactamente la misma configuración del ticket de venta (58mm/80mm, LAN/Electron/Navegador).
 */
export function printCustomerStatementThermal(customer, sales = [], { bcvRate = 0, tasaCop = 0, copEnabled = false } = {}) {
    const paperWidth = (typeof localStorage !== 'undefined' ? localStorage.getItem('printer_paper_width') : null) || '58';
    const paperConfig = getPaperConfig(paperWidth);

    const settings = {
        name: (typeof localStorage !== 'undefined' ? localStorage.getItem('business_name') : null) || 'Mi Negocio',
        rif: (typeof localStorage !== 'undefined' ? localStorage.getItem('business_rif') : null) || '',
        address: (typeof localStorage !== 'undefined' ? localStorage.getItem('business_address') : null) || '',
        phone: (typeof localStorage !== 'undefined' ? localStorage.getItem('business_phone') : null) || '',
        instagram: (typeof localStorage !== 'undefined' ? localStorage.getItem('business_instagram') : null) || '',
    };

    const html = buildCustomerStatementHtml(customer, sales, {
        bcvRate,
        tasaCop,
        copEnabled,
        paperConfig,
        settings,
    });
    return printHtmlSmart(html, { paperWidth });
}
