import { buildSalesCsv, buildLibroVentasCsv } from '../utils/reportsFilters';

/**
 * Hook that encapsulates PDF / CSV (Excel) export logic for the Reports view.
 * Extracted from ReportsView to keep the view lean.
 */
export function useReportExport({ triggerHaptic }) {
    /**
     * Generate and download a daily-close PDF.
     *
     * @param {Object} opts
     * @param {Array}  opts.salesForCashFlow
     * @param {Array}  opts.salesForStats
     * @param {number} opts.bcvRate
     * @param {Object} opts.paymentBreakdown
     * @param {Array}  opts.topProducts
     * @param {number} opts.totalUsd
     * @param {number} opts.totalBs
     * @param {number} opts.profit
     * @param {number} opts.totalItems
     */
    const handleExportPDF = async ({
        salesForCashFlow,
        salesForStats,
        bcvRate,
        paymentBreakdown,
        topProducts,
        totalUsd,
        totalBs,
        profit,
        totalItems,
        carteraUsd = null,
        from = '',
        to = '',
        cashierLabel = '',
        timeFilterLabel = '',
        businessName = '',
    }) => {
        triggerHaptic && triggerHaptic();
        try {
            const { generateDailyClosePDF } = await import('../utils/dailyCloseGenerator');
            await generateDailyClosePDF({
                sales: salesForCashFlow,
                allSales: salesForStats,
                bcvRate,
                paymentBreakdown,
                topProducts,
                todayTotalUsd: totalUsd,
                todayTotalBs: totalBs,
                todayProfit: profit,
                todayItemsSold: totalItems,
                carteraUsd,
                from,
                to,
                cashierLabel,
                timeFilterLabel,
                businessName,
                action: 'download',
            });
        } catch (e) {
            console.error('Error generando PDF:', e);
        }
    };

    const handleExportCSV = ({ sales = [], from = '', to = '', bcvRate = 0 }) => {
        triggerHaptic && triggerHaptic();
        try {
            const csv = buildSalesCsv(sales, { bcvRate });
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const safeFrom = from || 'inicio';
            const safeTo = to || safeFrom;
            link.href = url;
            link.download = `reporte_ventas_${safeFrom}_a_${safeTo}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            console.error('Error exportando CSV:', e);
        }
    };

    const handleExportLibroVentas = ({ sales = [], from = '', to = '', bcvRate = 0 }) => {
        triggerHaptic && triggerHaptic();
        try {
            const csv = buildLibroVentasCsv(sales, { bcvRate });
            const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            const safeFrom = from || 'inicio';
            const safeTo = to || safeFrom;
            link.href = url;
            link.download = `libro_ventas_${safeFrom}_a_${safeTo}.csv`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (e) {
            console.error('Error exportando Libro de Ventas:', e);
        }
    };

    return { handleExportPDF, handleExportCSV, handleExportLibroVentas };
}
