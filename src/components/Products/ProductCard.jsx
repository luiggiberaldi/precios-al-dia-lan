import React, { useState, useRef, useEffect } from 'react';
import { Tag, Banknote, AlertTriangle, Box, Minus, Plus, Pencil, Trash2, Package, Layers, Clock, Printer, FileText, History } from 'lucide-react';
import { CATEGORY_COLORS, CATEGORY_ICONS, UNITS } from '../../config/categories';
import { formatUsd, formatBs, formatCop, smartCashRounding, getCop, getUsd } from '../../utils/calculatorUtils';
import { showToast } from '../Toast';
import SmartImage from '../SmartImage';
import { isGranelProduct, granelStockUnitLabel, parseStockInput, formatStockDisplay, formatLowStockAlert, adjustStockValue } from '../../utils/granel'; // GRANEL-001
import { getInventoryStockStatus } from '../../utils/inventoryStockStatus';
import { marginOverPricePercent } from '../../utils/productCostFactor';
import {
    resolveProductPresentations,
    getSellablePresentations,
    decomposeStockByLevels,
    pluralizePresentationName,
} from '../../utils/presentations';

const STOCK_IN_REASONS = [
    { id: 'compra', label: 'Compra', reason: 'COMPRA', note: 'Compra / reposición' },
    { id: 'devolucion', label: 'Devolución', reason: 'AJUSTE', note: 'Devolución de cliente' },
    { id: 'ajuste_in', label: 'Ajuste', reason: 'AJUSTE', note: 'Ajuste de entrada' },
];

const STOCK_OUT_REASONS = [
    { id: 'merma', label: 'Merma / daño', reason: 'AJUSTE', note: 'Merma / producto dañado' },
    { id: 'consumo', label: 'Consumo', reason: 'AJUSTE', note: 'Consumo interno' },
    { id: 'ajuste_out', label: 'Ajuste', reason: 'AJUSTE', note: 'Ajuste de salida' },
];

export default function ProductCard({
    product: p,
    effectiveRate,
    streetRate,
    categories,
    onAdjustStock,
    onSetDirectStock,
    copEnabled,
    copPrimary,
    tasaCop,
    daysRemaining,
    isSelected,
    onToggleSelect,
    onPrint,
    onOpenKardex,
    readOnly = false,

    onEdit,
    onDelete
}) {
    // GRANEL-001: edición inline rápida del stock al tocar el número.
    const isGranel = isGranelProduct(p);
    const levels = isGranel ? [] : resolveProductPresentations(p);
    const sellables = isGranel ? [] : getSellablePresentations(levels);
    const baseName = levels[0]?.name || 'Unidad';
    const hasHierarchy = !isGranel && levels.length > 1;
    const stockDecomposition = hasHierarchy && (p.stock ?? 0) > 0
        ? decomposeStockByLevels(p.stock ?? 0, levels)
        : null;
    // El stock granel vive en kg/L aunque el producto se rotule en g/ml.
    const unitShort = isGranel
        ? granelStockUnitLabel(p)
        : (baseName !== 'Unidad' ? pluralizePresentationName(baseName, p.stock ?? 0).toUpperCase() : 'UND');
    const [isEditingStock, setIsEditingStock] = useState(false);
    const [stockDraft, setStockDraft] = useState('');
    const stockInputRef = useRef(null);

    const commitStockEdit = () => {
        setIsEditingStock(false);
        const parsed = parseStockInput(stockDraft, isGranel);
        if (parsed !== null && parsed >= 0) {
            onSetDirectStock?.(p.id, parsed);
        } else if (stockDraft.trim() !== '') {
            showToast('Valor de stock inválido', 'error');
        }
        setStockDraft('');
    };

    // Los toques de − / + se acumulan como cambio pendiente; solo «Confirmar» guarda,
    // en un solo ajuste con la diferencia (en la nube: UN movimiento AJUSTE).
    const [pendingDelta, setPendingDelta] = useState(0);
    const [selectedReason, setSelectedReason] = useState(null);
    const [confirming, setConfirming] = useState(false);
    const currentStock = Number(p.stock ?? 0) || 0;
    const tapStock = (step) => {
        setPendingDelta((prev) => {
            const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
            const next = adjustStockValue(prev, step, isGranel);
            // Sin stock negativo no se baja de 0 (mismo tope que al guardar).
            if (!allowNeg && adjustStockValue(currentStock, next, isGranel) < 0) return prev;
            if (next === 0 || (prev > 0 && next < 0) || (prev < 0 && next > 0)) {
                setSelectedReason(null);
            }
            return next;
        });
    };
    const cancelPending = () => {
        setPendingDelta(0);
        setSelectedReason(null);
    };
    const confirmPending = async () => {
        if (!pendingDelta || confirming) return;
        const delta = pendingDelta;
        const meta = selectedReason ? { reason: selectedReason.reason, note: selectedReason.note } : null;
        setConfirming(true);
        try {
            if (meta) {
                await onAdjustStock(p.id, delta, meta);
            } else {
                await onAdjustStock(p.id, delta);
            }
            setPendingDelta(0);
            setSelectedReason(null);
        } finally {
            setConfirming(false);
        }
    };
    // Salir de la pantalla con un cambio sin confirmar: se descarta y se avisa.
    const pendingRef = useRef(0);
    pendingRef.current = pendingDelta;
    useEffect(() => () => {
        if (pendingRef.current) showToast(`Se descartó el cambio de stock sin confirmar de ${p.name || 'un producto'}`, 'warning');
    }, []); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => {
        if (!pendingDelta) return undefined;
        const warn = (e) => { e.preventDefault(); e.returnValue = ''; };
        window.addEventListener('beforeunload', warn);
        return () => window.removeEventListener('beforeunload', warn);
    }, [pendingDelta]);

    const effectiveUsd = getUsd(p, tasaCop);
    const valBs = effectiveUsd * effectiveRate;
    const valCop = getCop(p, tasaCop);
    const stockStatus = getInventoryStockStatus(p, daysRemaining);
    const cardBorderClass =
        stockStatus === 'negative'
            ? 'border-red-400 dark:border-red-700'
            : stockStatus === 'out'
                ? 'border-rose-300 dark:border-rose-800'
                : stockStatus === 'low'
                    ? 'border-amber-300 dark:border-amber-700'
                    : 'border-slate-100 dark:border-slate-800';
    const stockTextClass =
        stockStatus === 'negative'
            ? 'text-red-600 dark:text-red-400'
            : stockStatus === 'out'
                ? 'text-rose-600 dark:text-rose-400'
                : stockStatus === 'low'
                    ? 'text-amber-500'
                    : 'text-slate-700 dark:text-slate-200';
    const effectiveCostUsd = p.costUsd || (p.costBs && effectiveRate > 0 ? p.costBs / effectiveRate : 0);
    // Mismo criterio que el formulario y el dashboard: margen sobre el precio de venta.
    const margin = marginOverPricePercent(effectiveUsd, effectiveCostUsd);
    const catInfo = categories.find(c => c.id === p.category);
    const unitInfo = UNITS.find(u => u.id === p.unit);
    const efectivoPrecio = streetRate > 0 ? `$${smartCashRounding(valBs / streetRate)}` : null;

    const copyTicketDebugLog = (e) => {
        e.stopPropagation();
        const paperWidth = localStorage.getItem('printer_paper_width') || '58';
        const mode = localStorage.getItem('label_currency_mode') || 'mixto';
        const isMixto = mode === 'mixto';

        let suffix, LABEL_W, labelH, marginX, marginY, centerX;
        let defNameX, defNameY, defPriceX, defPriceY, defSecPriceX, defSecPriceY, defFooterX, defFooterY;
        let defFontName, defFontPrice, defFontSecPrice, defFontFooter;

        const hasSecondaryPrice = copEnabled && tasaCop > 0;

        if (paperWidth === '80') {
            suffix = isMixto ? '_80_mixto' : '_80_unico';
            LABEL_W = 80;
            labelH = isMixto ? 80 : (hasSecondaryPrice ? 68 : 60);
            marginX = 6;
            marginY = 4.5;
            centerX = 40.0;

            defNameX = '0';
            defNameY = '0';
            defPriceX = '0';
            defPriceY = isMixto ? '-6' : '-2';
            defSecPriceX = '0';
            defSecPriceY = isMixto ? '-3' : '2';
            defFooterX = '0';
            defFooterY = '0';

            defFontName = '4';
            defFontPrice = '14';
            defFontSecPrice = isMixto ? '12' : '0';
            defFontFooter = '3';
        } else {
            suffix = isMixto ? '_mixto' : '_unico';
            LABEL_W = 58;
            labelH = isMixto ? 60 : (hasSecondaryPrice ? 50 : 44);
            marginX = 4.5;
            marginY = 3.5;
            centerX = isMixto ? (LABEL_W / 2 - 3) : (LABEL_W / 2 + 0.5);

            defNameX = isMixto ? '-1.5' : '1';
            defNameY = isMixto ? '2' : '0';
            defPriceX = isMixto ? '-1.5' : '1';
            defPriceY = isMixto ? '-7.5' : '-3';
            defSecPriceX = isMixto ? '-1.5' : '1';
            defSecPriceY = isMixto ? '-3' : '2';
            defFooterX = isMixto ? '-1.5' : '1';
            defFooterY = isMixto ? '-1' : '1';

            defFontName = isMixto ? '5' : '5';
            defFontPrice = isMixto ? '10' : '10';
            defFontSecPrice = isMixto ? '12.5' : '0';
            defFontFooter = isMixto ? '4' : '4';
        }

        const nameX = parseFloat(localStorage.getItem(`label_offset_name_x${suffix}`) || defNameX);
        const nameY = parseFloat(localStorage.getItem(`label_offset_name_y${suffix}`) || defNameY);
        const priceX = parseFloat(localStorage.getItem(`label_offset_price_x${suffix}`) || defPriceX);
        const priceYOffset = parseFloat(localStorage.getItem(`label_offset_price_y${suffix}`) || defPriceY);
        const secPriceX = parseFloat(localStorage.getItem(`label_offset_sec_price_x${suffix}`) || defSecPriceX);
        const secPriceYOffset = parseFloat(localStorage.getItem(`label_offset_sec_price_y${suffix}`) || defSecPriceY);
        const footerX = parseFloat(localStorage.getItem(`label_offset_footer_x${suffix}`) || defFooterX);
        const footerYOffset = parseFloat(localStorage.getItem(`label_offset_footer_y${suffix}`) || defFooterY);

        const fontName = parseFloat(localStorage.getItem(`label_offset_font_name${suffix}`) || defFontName);
        const fontPrice = parseFloat(localStorage.getItem(`label_offset_font_price${suffix}`) || defFontPrice);
        const fontSecPrice = parseFloat(localStorage.getItem(`label_offset_font_sec_price${suffix}`) || defFontSecPrice);
        const fontFooter = parseFloat(localStorage.getItem(`label_offset_font_footer${suffix}`) || defFontFooter);

        // --- CÁLCULO FÍSICO DE COORDENADAS REALES ---
        const maxHalfWidth = Math.min(centerX, LABEL_W - centerX);
        const printableWidth = (maxHalfWidth - marginX) * 2;

        // 1. TÍTULO
        const titleStartY = marginY + 2.5;
        const finalTitleY = titleStartY + nameY;
        let baseTitleFontSize = paperWidth === '80' ? (isMixto ? 14 : 17) : ((mode === 'bs' || mode === 'usd') ? 11.5 : 10);
        let calcTitleFontSize = baseTitleFontSize + fontName;
        if (calcTitleFontSize < 5) calcTitleFontSize = 5;
        // Altura del bloque de título
        const isLongName = p.name.length > (paperWidth === '80' ? 24 : 18);
        const linesCount = isLongName ? 2 : 1;
        const titleHeight = linesCount * (calcTitleFontSize * 0.3527 * 1.25);
        const titleEndY = titleStartY + titleHeight;

        // 2. FOOTER
        const footerY = labelH - marginY - 2;
        const finalFooterY = footerY + footerYOffset;
        const footerStartY = hasSecondaryPrice ? footerY - 5.5 : footerY - 1.5;

        // 3. PRECIOS
        const freeSpace = footerStartY - titleEndY;
        let basePriceFontSize = paperWidth === '80' ? (isMixto ? 32 : 42) : ((mode === 'bs' || mode === 'usd') ? 28 : 24);
        let finalPriceFontSize = basePriceFontSize + fontPrice;
        if (finalPriceFontSize < 5) finalPriceFontSize = 5;

        let baseSecPriceFontSize = paperWidth === '80' ? (isMixto ? 18 : 11) : 11;
        let finalSecondaryFontSize = baseSecPriceFontSize + fontSecPrice;
        if (finalSecondaryFontSize < 5) finalSecondaryFontSize = 5;

        let priceHeight = finalPriceFontSize * 0.3527 * 0.75;
        let secondaryHeight = finalSecondaryFontSize * 0.3527 * 0.75;
        const showSecondary = isMixto;
        let priceBlockHeight = showSecondary ? (priceHeight + secondaryHeight + 3.5) : priceHeight;

        // Proporcional
        const maxAllowedBlockHeight = freeSpace * 0.82;
        if (priceBlockHeight > maxAllowedBlockHeight && maxAllowedBlockHeight > 4) {
            const scaleFactor = maxAllowedBlockHeight / priceBlockHeight;
            finalPriceFontSize = Math.max(5, finalPriceFontSize * scaleFactor);
            finalSecondaryFontSize = Math.max(5, finalSecondaryFontSize * scaleFactor);
            priceHeight = finalPriceFontSize * 0.3527 * 0.75;
            secondaryHeight = finalSecondaryFontSize * 0.3527 * 0.75;
            priceBlockHeight = showSecondary ? (priceHeight + secondaryHeight + 3.5) : priceHeight;
        }

        const calculatedPriceY = titleEndY + ((freeSpace - priceBlockHeight) / 2) + priceHeight;
        const finalPriceY = calculatedPriceY + priceYOffset;

        const calculatedSecPriceY = calculatedPriceY + secondaryHeight + 3.5;
        const finalSecPriceY = calculatedSecPriceY + secPriceYOffset;

        const baseFooterFontSize = paperWidth === '80' ? 8.5 : 6.5;

        // Formatear texto del log con coordenadas reales en mm
        const logString = `=== COORDENADAS FÍSICAS DE ETIQUETA REAL (jsPDF) ===
Producto: ${p.name.toUpperCase()}
Modo Moneda: ${mode.toUpperCase()}
Dimensiones de Hoja: ${LABEL_W}mm ancho x ${labelH}mm alto
Tasa BCV: ${effectiveRate} Bs | Tasa COP: ${tasaCop || 'N/A'}
Margen Horizontal Central (Compensado): X = ${centerX.toFixed(2)} mm

--- ELEMENTOS Y COORDENADAS FÍSICAS EN PAPEL ---
[TÍTULO DEL PRODUCTO]
  * X Central (Base): ${centerX.toFixed(2)} mm  |  Con Desplazamiento X: ${(centerX + nameX).toFixed(2)} mm
  * Y Baseline (Base): ${titleStartY.toFixed(2)} mm  |  Con Calibración Y: ${finalTitleY.toFixed(2)} mm
  * Tamaño Fuente: ${calcTitleFontSize.toFixed(1)} pt  |  Líneas Estimadas: ${linesCount}

[PRECIO PRINCIPAL]
  * X Central (Base): ${centerX.toFixed(2)} mm  |  Con Desplazamiento X: ${(centerX + priceX).toFixed(2)} mm
  * Y Baseline (Base): ${calculatedPriceY.toFixed(2)} mm  |  Con Calibración Y: ${finalPriceY.toFixed(2)} mm
  * Tamaño Fuente: ${finalPriceFontSize.toFixed(1)} pt

${showSecondary ? `[PRECIO SECUNDARIO]
  * X Central (Base): ${centerX.toFixed(2)} mm  |  Con Desplazamiento X: ${(centerX + secPriceX).toFixed(2)} mm
  * Y Baseline (Base): ${calculatedSecPriceY.toFixed(2)} mm  |  Con Calibración Y: ${finalSecPriceY.toFixed(2)} mm
  * Tamaño Fuente: ${finalSecondaryFontSize.toFixed(1)} pt` : '[PRECIO SECUNDARIO]: Inactivo en este modo'}

[PIE DE PÁGINA (BARCODE/FECHA)]
  * X Central (Base): ${centerX.toFixed(2)} mm  |  Con Desplazamiento X: ${(centerX + footerX).toFixed(2)} mm
  * Y Baseline (Base): ${footerY.toFixed(2)} mm  |  Con Calibración Y: ${finalFooterY.toFixed(2)} mm
  * Tamaño Fuente: ${(baseFooterFontSize + fontFooter).toFixed(1)} pt`;

        navigator.clipboard.writeText(logString).then(() => {
            showToast('¡Coordenadas reales copiadas al portapapeles!', 'success');
        }).catch((err) => {
            console.error('Error al copiar log:', err);
            showToast('Error al copiar coordenadas reales', 'error');
        });
    };

    return (
        <div className={`h-full bg-white dark:bg-slate-900 rounded-2xl shadow-sm border flex flex-col overflow-hidden group ${cardBorderClass} ${isSelected ? 'ring-2 ring-brand border-brand shadow-brand/20 bg-brand/5 dark:bg-brand/10' : ''}`}>
            {/* Image */}
            <div className="w-full h-24 lg:h-20 bg-white dark:bg-slate-900 overflow-hidden relative shrink-0">
                {/* Select Checkbox */}
                <div className="absolute top-1 left-1 z-10 w-6 h-6 flex items-center justify-center bg-white/95 dark:bg-slate-900/95 rounded">
                    <input type="checkbox" checked={isSelected} onChange={onToggleSelect} className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer shadow-sm" />
                </div>
                <SmartImage
                    src={p.image}
                    product={p}
                    alt={p.name}
                    className="w-full h-full object-contain p-1"
                    fallbackIcon={
                        <div className="w-full h-full flex items-center justify-center text-slate-300 dark:text-slate-600">
                            <Tag size={24} />
                        </div>
                    }
                />
                {/* Category badge */}
                {catInfo && catInfo.id !== 'otros' && (
                    <div className={`absolute top-1 left-8 text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 ${CATEGORY_COLORS[catInfo.color] || ''}`}>
                        {(() => { const CatIcon = CATEGORY_ICONS[catInfo.id]; return CatIcon ? <CatIcon size={9} /> : catInfo.icon; })()} {catInfo.label}
                    </div>
                )}
                {/* Stock status alert */}
                {stockStatus === 'negative' && (
                    <div className="absolute top-1 right-1 bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Negativo
                    </div>
                )}
                {stockStatus === 'out' && (
                    <div className="absolute top-1 right-1 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Agotado
                    </div>
                )}
                {stockStatus === 'low' && (
                    <div className="absolute top-1 right-1 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Bajo
                    </div>
                )}
            </div>

            {/* Info */}
            <div className="p-3 lg:p-2.5 flex flex-col flex-1">
                <h3 className="font-bold text-slate-700 dark:text-slate-200 text-[13px] lg:text-[12px] leading-tight line-clamp-2 min-h-[2.45em] mb-2">{p.name}</h3>

                {/* Presentaciones configuradas */}
                {hasHierarchy && (
                    <div className="flex items-center gap-1 text-[10px] font-bold text-brand dark:text-brand mb-2 mt-[-4px]">
                        <Package size={11} />
                        {levels.length >= 3
                            ? `${levels[2].name} ${levels[2].factorToBase} · ${levels[1].name} ${levels[1].factorToBase}`
                            : `${levels[1].name} · ${levels[1].factorToBase} ${pluralizePresentationName(baseName, levels[1].factorToBase)}`}
                    </div>
                )}

                <div className="flex justify-between items-end mb-3">
                    <div>
                        {copEnabled && tasaCop > 0 ? (
                            copPrimary ? (
                                <>
                                    <p className="text-lg lg:text-base font-black text-amber-600 dark:text-amber-400 leading-none">
                                        {formatCop(valCop)} <span className="text-[10px] font-bold text-amber-600/50 dark:text-amber-400/50">COP {(p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : ''}</span>
                                    </p>
                                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 px-1.5 py-0.5 rounded">{formatUsd(effectiveUsd)} USD</span>
                                        <span className="text-[10px] font-bold text-brand-dark dark:text-brand bg-brand-light dark:bg-surface-800/20 px-1.5 py-0.5 rounded">{formatBs(valBs)} Bs</span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <p className="text-lg lg:text-base font-black text-emerald-600 dark:text-emerald-400 leading-none">
                                        {formatUsd(effectiveUsd)} <span className="text-[10px] font-bold text-emerald-600/50 dark:text-emerald-400/50">USD {(p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : ''}</span>
                                    </p>
                                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-1.5 py-0.5 rounded">{formatCop(valCop)} COP</span>
                                        <span className="text-[10px] font-bold text-brand-dark dark:text-brand bg-brand-light dark:bg-surface-800/20 px-1.5 py-0.5 rounded">{formatBs(valBs)} Bs</span>
                                    </div>
                                </>
                            )
                        ) : (
                            <>
                                <p className="text-lg lg:text-base font-black text-emerald-600 dark:text-emerald-400 leading-none">
                                    {formatUsd(effectiveUsd)} <span className="text-[10px] font-bold text-emerald-600/50 dark:text-emerald-400/50">USD {(p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : ''}</span>
                                </p>
                                {p.pricingMode === 'dual_usd' && p.priceBsUsdRef > 0 ? (
                                    <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                                        {formatBs(p.priceBsUsdRef * effectiveRate)} Bs <span className="text-[9px] font-normal text-slate-500 dark:text-slate-400">(${p.priceBsUsdRef} Ref Bs)</span>
                                    </p>
                                ) : (
                                    <p className="text-[11px] font-bold text-slate-400 mt-1">{formatBs(valBs)} Bs</p>
                                )}
                            </>
                        )}
                        {sellables.length > 1 ? (
                            <p className="text-[10px] font-bold text-brand dark:text-brand mt-0.5 flex items-center gap-1 flex-wrap">
                                <Layers size={10} className="shrink-0" />
                                {[...sellables].slice(0, -1).reverse().map((lvl, idx) => (
                                    <span key={lvl.id}>
                                        {idx > 0 ? ' · ' : ''}
                                        {lvl.name}{' '}
                                        {copEnabled && tasaCop > 0 && copPrimary
                                            ? `${formatCop(lvl.priceCop || Math.round((lvl.priceUsd || 0) * tasaCop))} COP`
                                            : `$${(lvl.priceUsd || 0).toFixed(2)}`}
                                    </span>
                                ))}
                            </p>
                        ) : p.unit === 'paquete' && p.sellByUnit && (
                            <p className="text-[10px] font-bold text-brand dark:text-brand mt-0.5 flex items-center gap-0.5">
                                <Layers size={10} />
                                {copEnabled && tasaCop > 0
                                    ? copPrimary
                                        ? `${formatCop(p.unitPriceCop || (p.priceCop ? Math.round(p.priceCop / (p.unitsPerPackage || 1)) : Math.round((p.unitPriceUsd ?? effectiveUsd / (p.unitsPerPackage || 1)) * tasaCop)))} COP / ud · $${(p.unitPriceUsd ?? effectiveUsd / (p.unitsPerPackage || 1)).toFixed(2)}`
                                        : `$${(p.unitPriceUsd ?? effectiveUsd / (p.unitsPerPackage || 1)).toFixed(2)} / ud · ${formatCop(p.unitPriceCop || (p.priceCop ? Math.round(p.priceCop / (p.unitsPerPackage || 1)) : Math.round((p.unitPriceUsd ?? effectiveUsd / (p.unitsPerPackage || 1)) * tasaCop)))} COP`
                                    : `$${(p.unitPriceUsd ?? effectiveUsd / (p.unitsPerPackage || 1)).toFixed(2)} / ud`
                                }
                            </p>
                        )}
                    </div>
                    {!readOnly && margin !== null && (
                        <span className={`text-[10px] font-black px-2 py-1 rounded-lg ${margin >= 0 ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/20 dark:text-emerald-400' : 'bg-red-50 text-red-600 dark:bg-red-900/20 dark:text-red-400'}`}>
                            {margin >= 0 ? '+' : ''}{margin.toFixed(0)}%
                        </span>
                    )}
                </div>

                {/* Stock Control Prominente */}
                <div className="mt-auto pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 rounded-xl p-1">
                        {!readOnly && (
                        <button onClick={() => tapStock(-1)} disabled={confirming} aria-label={`Restar 1 a ${p.name}`} className="w-10 h-10 rounded-lg bg-white dark:bg-slate-700 flex items-center justify-center text-slate-500 hover:text-red-500 shadow-sm active:scale-95 transition-colors">
                            <Minus size={18} strokeWidth={2.5} />
                        </button>
                        )}
                        <div className="flex flex-col items-center justify-center px-2 text-center min-w-[50px]">
                            {!readOnly && isEditingStock ? (
                                <input
                                    ref={stockInputRef}
                                    type="number"
                                    autoFocus
                                    step={isGranel ? 'any' : '1'}
                                    inputMode={isGranel ? 'decimal' : 'numeric'}
                                    value={stockDraft}
                                    placeholder={String(p.stock ?? 0)}
                                    onChange={(e) => setStockDraft(e.target.value)}
                                    onBlur={commitStockEdit}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
                                        if (e.key === 'Escape') { setStockDraft(''); setIsEditingStock(false); }
                                    }}
                                    className="w-16 h-6 text-base font-black text-center bg-white dark:bg-slate-700 border border-brand/50 rounded-lg outline-none focus:ring-2 focus:ring-brand/40 text-slate-800 dark:text-white placeholder:text-slate-400/60 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                                />
                            ) : (
                                <button
                                    type="button"
                                    disabled={readOnly}
                                    onClick={() => { setStockDraft(''); setIsEditingStock(true); }}
                                    title="Toca para editar el stock"
                                    className={`text-base font-black leading-none mb-0.5 ${stockTextClass} ${readOnly ? '' : 'cursor-text hover:text-brand'}`}
                                >
                                    {formatStockDisplay(p.stock ?? 0, isGranel)}
                                </button>
                            )}
                            <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider leading-none">{unitShort}</span>
                            <span className="text-[8px] text-slate-400 leading-none">{formatLowStockAlert(p)}</span>
                            {stockDecomposition && (
                                <span className="text-[8px] text-slate-400 leading-tight text-center mt-0.5">= {stockDecomposition.text}</span>
                            )}
                        </div>
                        {!readOnly && (
                        <button onClick={() => tapStock(1)} disabled={confirming} aria-label={`Sumar 1 a ${p.name}`} className="w-10 h-10 rounded-lg bg-white dark:bg-slate-700 flex items-center justify-center text-slate-500 hover:text-emerald-500 shadow-sm active:scale-95 transition-colors">
                            <Plus size={18} strokeWidth={2.5} />
                        </button>
                        )}
                    </div>

                    {!readOnly && pendingDelta !== 0 && (
                        <div data-testid="stock-pending" className="mt-1.5 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 p-1.5">
                            <p className="text-center text-xs font-black text-amber-700 dark:text-amber-300">
                                {formatStockDisplay(currentStock, isGranel)} → {formatStockDisplay(adjustStockValue(currentStock, pendingDelta, isGranel), isGranel)}{' '}
                                ({pendingDelta > 0 ? '+' : ''}{formatStockDisplay(pendingDelta, isGranel)})
                            </p>
                            <div className="mt-1 flex flex-wrap justify-center gap-1" data-testid="stock-reason-chips">
                                {(pendingDelta > 0 ? STOCK_IN_REASONS : STOCK_OUT_REASONS).map((opt) => {
                                    const active = selectedReason?.id === opt.id;
                                    return (
                                        <button
                                            key={opt.id}
                                            type="button"
                                            disabled={confirming}
                                            onClick={() => setSelectedReason(active ? null : opt)}
                                            className={`px-1.5 py-0.5 rounded-md text-[10px] font-bold border transition-all active:scale-95 ${
                                                active
                                                    ? 'bg-amber-600 text-white border-amber-600 shadow-sm'
                                                    : 'bg-white/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-amber-200/80 dark:border-slate-700 hover:border-amber-400'
                                            }`}
                                        >
                                            {opt.label}
                                        </button>
                                    );
                                })}
                            </div>
                            <div className="mt-1.5 flex gap-1">
                                <button type="button" onClick={cancelPending} disabled={confirming} className="flex-1 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-700 text-slate-600 dark:text-slate-200 active:scale-95 transition-all">
                                    Cancelar
                                </button>
                                <button type="button" onClick={confirmPending} disabled={confirming} className="flex-1 py-1.5 rounded-lg text-[11px] font-bold bg-brand text-white active:scale-95 transition-all disabled:opacity-60">
                                    {confirming ? 'Guardando…' : 'Confirmar'}
                                </button>
                            </div>
                        </div>
                    )}

                    {/* Days Remaining Badge */}
                    {daysRemaining !== null && daysRemaining !== undefined && (
                        <div className={`flex items-center justify-center gap-1 mt-1.5 py-1 rounded-lg text-[10px] font-bold ${
                            daysRemaining <= 3
                                ? 'bg-red-50 dark:bg-red-900/20 text-red-500'
                                : daysRemaining <= 7
                                    ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-500'
                                    : 'bg-brand-light dark:bg-surface-800/20 text-brand'
                        }`}>
                            <Clock size={10} />
                            {daysRemaining <= 3
                                ? `Agotado en ~${daysRemaining}d`
                                : `~${daysRemaining} días de stock`
                            }
                        </div>
                    )}
                </div>
            </div>

            {/* Actions */}
            <div className="flex items-stretch border-t border-slate-100 dark:border-slate-800 bg-slate-50/30 dark:bg-slate-800/20">
                <button
                    type="button"
                    onClick={onPrint}
                    className="flex-1 min-h-[44px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-brand hover:bg-brand/10 transition-colors border-r border-slate-100 dark:border-slate-800"
                    title="Imprimir etiqueta"
                    aria-label={`Imprimir etiqueta de ${p.name}`}
                >
                    <Printer size={15} />
                </button>

                {onOpenKardex && (
                    <button
                        type="button"
                        onClick={() => onOpenKardex(p)}
                        className="flex-1 min-h-[44px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition-colors border-r border-slate-100 dark:border-slate-800"
                        title="Ver Kardex (historial de stock)"
                        aria-label={`Ver Kardex de ${p.name}`}
                    >
                        <History size={15} />
                    </button>
                )}

                {!readOnly && (
                    <button
                        type="button"
                        onClick={() => onEdit(p)}
                        className="flex-1 min-h-[44px] flex items-center justify-center text-slate-500 dark:text-slate-400 hover:text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors"
                        title="Editar producto"
                        aria-label={`Editar ${p.name}`}
                    >
                        <Pencil size={15} />
                    </button>
                )}
                {!readOnly && (
                    <button
                        type="button"
                        onClick={() => onDelete(p.id)}
                        className="w-11 shrink-0 min-h-[44px] ml-2 border-l border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-400 dark:text-slate-500 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors"
                        title="Eliminar producto"
                        aria-label={`Eliminar ${p.name}`}
                    >
                        <Trash2 size={15} />
                    </button>
                )}
            </div>
        </div >
    );
}
