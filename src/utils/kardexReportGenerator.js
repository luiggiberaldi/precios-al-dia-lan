// PDF «Kardex de Inventario»: movimientos filtrados por período, producto, motivo y empleado.
import { KARDEX_REASONS } from '../services/productKardexService';
import { formatStockDisplay } from './granel';
import { round3 } from './dinero';

const fmtDate = (iso) => {
    const [y, m, d] = String(iso || '').split('-');
    return d && m && y ? `${d}/${m}/${y}` : String(iso || '');
};

const fmtDateTimeShort = (ts) => {
    if (!ts) return '-';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '-';
    return (
        d.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit' })
        + ' '
        + d.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: false })
    );
};

/**
 * Genera y descarga el reporte PDF del Kardex General (solo PDF, sin CSV).
 * @param {{movements:Array, from?:string, to?:string, filtersSummary?:string, businessName?:string}} params
 */
export async function generateKardexReportPDF({
    movements = [],
    from = '',
    to = '',
    filtersSummary = '',
    businessName = '',
}) {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF('p', 'mm', 'letter');
    const WIDTH = 215.9;
    const HEIGHT = 279.4;
    const M = 14;
    const RIGHT = WIDTH - M;
    let y = 15;
    let pageNum = 1;

    const INK = [33, 37, 41];
    const BODY = [73, 80, 87];
    const MUTED = [134, 142, 150];
    const BRAND = [1, 105, 111];
    const GREEN = [16, 128, 80];
    const RED = [180, 40, 50];
    const RULE = [222, 226, 230];
    const BAND = [245, 247, 250];

    let totalIn = 0;
    let totalOut = 0;
    for (const m of movements) {
        const q = Number(m?.qty) || 0;
        if (q > 0) totalIn = round3(totalIn + q);
        else if (q < 0) totalOut = round3(totalOut + Math.abs(q));
    }

    const addFooter = (pNum) => {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(
            `Precios Al Día · Kardex de Inventario · Página ${pNum}`,
            WIDTH / 2,
            HEIGHT - 10,
            { align: 'center' },
        );
    };

    const drawTableHeader = () => {
        doc.setFillColor(...BAND);
        doc.rect(M, y - 3.5, RIGHT - M, 6, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(...BRAND);
        doc.text('FECHA', M + 1.5, y);
        doc.text('PRODUCTO', M + 28, y);
        doc.text('MOTIVO', M + 96, y);
        doc.text('CANT.', M + 124, y, { align: 'right' });
        doc.text('USUARIO / CAJA', M + 128, y);
        doc.text('REF / NOTA', M + 160, y);
        y += 4;
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.3);
        doc.line(M, y, RIGHT, y);
        y += 4;
    };

    const ensure = (needed) => {
        if (y + needed > HEIGHT - 18) {
            addFooter(pageNum);
            doc.addPage();
            pageNum += 1;
            y = 15;
            drawTableHeader();
        }
    };

    // ── Cabecera ──
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(...INK);
    doc.text('KARDEX DE INVENTARIO', M, y);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...MUTED);
    doc.text(`Emitido: ${new Date().toLocaleString('es-VE')}`, RIGHT, y, { align: 'right' });
    y += 5.5;

    if (businessName) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(...BODY);
        doc.text(businessName, M, y);
        y += 4.5;
    }

    const periodText = from && to ? `Período: ${fmtDate(from)} al ${fmtDate(to)}` : 'Período: Reciente';
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...BODY);
    doc.text(periodText, M, y);
    y += 4.5;

    if (filtersSummary) {
        doc.setFontSize(8);
        doc.setTextColor(...MUTED);
        doc.text(`Filtros: ${filtersSummary}`, M, y);
        y += 4.5;
    }

    // ── Resumen numérico ──
    y += 1.5;
    doc.setFillColor(...BAND);
    doc.roundedRect(M, y, RIGHT - M, 10, 2, 2, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(...INK);
    doc.text(`Movimientos: ${movements.length}`, M + 4, y + 6.3);
    doc.setTextColor(...GREEN);
    doc.text(`Entradas: +${formatStockDisplay(totalIn, totalIn % 1 !== 0)}`, M + 68, y + 6.3);
    doc.setTextColor(...RED);
    doc.text(`Salidas: -${formatStockDisplay(totalOut, totalOut % 1 !== 0)}`, M + 132, y + 6.3);
    y += 15;

    // ── Tabla ──
    drawTableHeader();

    for (let i = 0; i < movements.length; i += 1) {
        const m = movements[i];
        ensure(6.5);

        const isPos = (Number(m.qty) || 0) > 0;
        const absQty = Math.abs(Number(m.qty) || 0);
        const qtyStr = `${isPos ? '+' : '-'}${formatStockDisplay(absQty, Boolean(m.isGranel))}`;
        const reasonLabel = (KARDEX_REASONS[m.reason]?.label || m.reason || 'Ajuste').toUpperCase();
        const actorStr = [m.actorName, m.cajaLabel].filter(Boolean).join(' · ') || '-';
        const noteStr = [m.reference, m.note].filter(Boolean).join(' · ') || '-';

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...BODY);
        doc.text(fmtDateTimeShort(m.timestamp), M + 1.5, y);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...INK);
        doc.text(doc.splitTextToSize(String(m.productName || '-'), 65)[0], M + 28, y);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...BODY);
        doc.text(reasonLabel, M + 96, y);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(...(isPos ? GREEN : RED));
        doc.text(qtyStr, M + 124, y, { align: 'right' });

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...BODY);
        doc.text(doc.splitTextToSize(actorStr, 30)[0], M + 128, y);

        doc.setTextColor(...MUTED);
        doc.text(doc.splitTextToSize(noteStr, 28)[0], M + 160, y);

        y += 5.5;
        doc.setDrawColor(...RULE);
        doc.setLineWidth(0.15);
        doc.line(M, y - 1.5, RIGHT, y - 1.5);
    }

    addFooter(pageNum);

    const filename = `kardex_${from || 'inicio'}_a_${to || 'hoy'}.pdf`;
    const blob = doc.output('blob');
    const file = new File([blob], filename, { type: 'application/pdf' });
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
            await navigator.share({ title: 'Kardex de Inventario', files: [file] });
            return filename;
        } catch {
            // Si el usuario canceló compartir o falló, descargar normal
        }
    }
    doc.save(filename);
    return filename;
}
