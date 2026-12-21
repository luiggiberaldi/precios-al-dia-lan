import React, { useState, useRef, useEffect } from 'react';
import { Tag, AlertTriangle, Minus, Plus, Pencil, Trash2, Package, Layers, Clock, Printer, History } from 'lucide-react';
import { CATEGORY_COLORS, CATEGORY_ICONS, UNITS } from '../../config/categories';
import { formatUsd, formatBs, formatCop, getCop, getUsd } from '../../utils/calculatorUtils';
import { mulR, round0 } from '../../utils/dinero.js';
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
    canViewStock = true,

    onEdit,
    onDelete,
    mobileLayout = 'list',
}) {
    // GRANEL-001: edición inline rápida del stock al tocar el número.
    const isGranel = isGranelProduct(p);
    const levels = isGranel ? [] : resolveProductPresentations(p);
    const sellables = isGranel ? [] : getSellablePresentations(levels);
    const baseName = levels[0]?.name || 'Unidad';
    const hasHierarchy = !isGranel && levels.length > 1;
    // El stock granel vive en kg/L aunque el producto se rotule en g/ml.
    const unitShort = isGranel
        ? granelStockUnitLabel(p)
        : (baseName !== 'Unidad' ? pluralizePresentationName(baseName, p.stock ?? 0) : 'uds');

    // Nivel activo para ajustar stock (+/−) y previsualizar precio (solo lectura).
    // Siempre arranca en la unidad base para evitar saltos accidentales.
    const [selectedLevelId, setSelectedLevelId] = useState(null);
    const [touchedNonBaseLevel, setTouchedNonBaseLevel] = useState(false);
    const activeLevel = hasHierarchy
        ? (levels.find((l) => l.id === selectedLevelId) || levels[0])
        : null;
    const activeStep = activeLevel?.factorToBase || 1;
    const hasUserPickedLevel = Boolean(hasHierarchy && selectedLevelId && activeLevel);
    const previewingLevelPrice = Boolean(
        hasUserPickedLevel
        && activeLevel?.sellable
        && ((Number(activeLevel.priceUsd) || 0) > 0 || (Number(activeLevel.priceCop) || 0) > 0),
    );
    const [isEditingStock, setIsEditingStock] = useState(false);
    const [stockDraft, setStockDraft] = useState('');
    const stockInputRef = useRef(null);

    const commitStockEdit = () => {
        setIsEditingStock(false);
        const parsed = parseStockInput(stockDraft, isGranel);
        if (parsed !== null && parsed >= 0) {
            const delta = adjustStockValue(parsed, -currentStock, isGranel);
            if (delta !== 0) {
                setPendingDelta(delta);
                setSelectedReason(null);
                setTouchedNonBaseLevel(false);
            } else {
                cancelPending();
            }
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
    const [confirmingSnapshot, setConfirmingSnapshot] = useState(null);
    const currentStock = Number(p.stock ?? 0) || 0;
    const displayFromStock = confirming && confirmingSnapshot ? confirmingSnapshot.from : currentStock;
    const previewStock = confirming && confirmingSnapshot
        ? confirmingSnapshot.to
        : (pendingDelta !== 0 ? adjustStockValue(currentStock, pendingDelta, isGranel) : currentStock);
    const stockDecomposition = hasHierarchy && previewStock > 0
        ? decomposeStockByLevels(previewStock, levels)
        : null;
    const allowNegStock = typeof window !== 'undefined' && localStorage.getItem('allow_negative_stock') === 'true';
    const canDecrement = allowNegStock || adjustStockValue(currentStock, adjustStockValue(pendingDelta, -activeStep, isGranel), isGranel) >= 0;

    const tapStock = (step) => {
        if (hasHierarchy && activeStep > 1) {
            setTouchedNonBaseLevel(true);
        }
        setPendingDelta((prev) => {
            const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
            const next = adjustStockValue(prev, step, isGranel);
            // Sin stock negativo no se baja de 0 (mismo tope que al guardar).
            if (!allowNeg && adjustStockValue(currentStock, next, isGranel) < 0) return prev;
            if (next === 0 || (prev > 0 && next < 0) || (prev < 0 && next > 0)) {
                setSelectedReason(null);
            }
            if (next === 0) {
                setTouchedNonBaseLevel(false);
            }
            return next;
        });
    };
    const cancelPending = () => {
        setPendingDelta(0);
        setSelectedReason(null);
        setTouchedNonBaseLevel(false);
    };

    const formatPendingDeltaContext = (delta) => {
        const absDelta = Math.abs(delta);
        const sign = delta > 0 ? '+' : '-';
        if (!hasHierarchy || absDelta <= 1) {
            return `${delta > 0 ? '+' : ''}${formatStockDisplay(delta, isGranel)}`;
        }
        if (activeLevel && activeStep > 1 && absDelta % activeStep === 0) {
            const qtyLvl = absDelta / activeStep;
            return `${sign}${qtyLvl} ${pluralizePresentationName(activeLevel.name, qtyLvl)} · ${sign}${absDelta}`;
        }
        if (touchedNonBaseLevel) {
            const dec = decomposeStockByLevels(absDelta, levels);
            return `${sign}${absDelta} (${dec.text})`;
        }
        return `${delta > 0 ? '+' : ''}${formatStockDisplay(delta, isGranel)}`;
    };

    const confirmPending = async () => {
        if (!pendingDelta || confirming) return;
        const delta = pendingDelta;
        const levelContext = hasHierarchy && (touchedNonBaseLevel || activeStep > 1)
            ? formatPendingDeltaContext(delta)
            : null;
        let meta = null;
        if (selectedReason) {
            meta = {
                reason: selectedReason.reason,
                note: levelContext ? `${selectedReason.note} (${levelContext})` : selectedReason.note,
            };
        } else if (levelContext) {
            meta = {
                reason: 'AJUSTE',
                note: `${delta > 0 ? 'Ajuste de entrada' : 'Ajuste de salida'} (${levelContext})`,
            };
        }
        setConfirmingSnapshot({
            from: currentStock,
            to: adjustStockValue(currentStock, delta, isGranel),
        });
        setConfirming(true);
        try {
            if (meta) {
                await onAdjustStock(p.id, delta, meta);
            } else {
                await onAdjustStock(p.id, delta);
            }
            setPendingDelta(0);
            setSelectedReason(null);
            setTouchedNonBaseLevel(false);
        } finally {
            setConfirmingSnapshot(null);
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
    const displayUsd = previewingLevelPrice
        ? (Number(activeLevel.priceUsd) || (tasaCop > 0 && activeLevel.priceCop ? activeLevel.priceCop / tasaCop : effectiveUsd))
        : effectiveUsd;
    const valBs = mulR(displayUsd, effectiveRate);
    const valCop = previewingLevelPrice
        ? (activeLevel.priceCop || (tasaCop > 0 ? round0(mulR(displayUsd, tasaCop)) : 0))
        : getCop(p, tasaCop);
    const stockStatus = getInventoryStockStatus(p, daysRemaining);
    const cardBorderClass = !canViewStock
        ? 'border-slate-100 dark:border-slate-800'
        : stockStatus === 'negative'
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
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-slate-800 dark:text-slate-100';
    const effectiveCostUsd = p.costUsd || (p.costBs && effectiveRate > 0 ? p.costBs / effectiveRate : 0);
    // Mismo criterio que el formulario y el dashboard: margen sobre el precio de venta.
    const margin = marginOverPricePercent(effectiveUsd, effectiveCostUsd);
    const catInfo = categories.find(c => c.id === p.category);
    const unitInfo = UNITS.find(u => u.id === p.unit);
    const [photoReady, setPhotoReady] = useState(false);

    const isListMobile = mobileLayout === 'list';

    return (
        <div className={`h-full bg-white dark:bg-slate-900 rounded-2xl shadow-sm border flex flex-col overflow-hidden group ${cardBorderClass} ${isSelected ? 'ring-2 ring-brand border-brand shadow-brand/20 bg-brand/5 dark:bg-brand/10' : ''}`}>
            {/* Cabecera de tarjeta (checkbox + categoría + estado) separada de la foto para no pisar la imagen */}
            <div className={`${isListMobile ? 'hidden sm:flex' : 'flex'} items-center justify-between gap-1 px-2 pt-2 pb-1 bg-white dark:bg-slate-900 shrink-0`}>
                <div className="flex items-center gap-1.5 min-w-0">
                    <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={onToggleSelect}
                        aria-label={`Seleccionar ${p.name}`}
                        className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer shadow-2xs shrink-0"
                    />
                    {catInfo && catInfo.id !== 'otros' && (
                        <div className={`text-[9px] font-bold px-1.5 py-0.5 rounded flex items-center gap-0.5 truncate max-w-full ${CATEGORY_COLORS[catInfo.color] || ''}`}>
                            <span className="shrink-0">{(() => { const CatIcon = CATEGORY_ICONS[catInfo.id]; return CatIcon ? <CatIcon size={9} /> : catInfo.icon; })()}</span>
                            <span className="truncate">{catInfo.label}</span>
                        </div>
                    )}
                </div>
                {canViewStock && stockStatus === 'negative' && (
                    <div className="shrink-0 bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Negativo
                    </div>
                )}
                {canViewStock && stockStatus === 'out' && (
                    <div className="shrink-0 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Agotado
                    </div>
                )}
                {canViewStock && stockStatus === 'low' && (
                    <div className="shrink-0 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                        <AlertTriangle size={9} /> Bajo
                    </div>
                )}
            </div>

            {/* Image (oculta en modo lista móvil; compacta en tarjetas móvil cuando no hay foto) */}
            <div className={`${isListMobile ? 'hidden sm:block' : 'block'} w-full ${photoReady ? 'h-20 lg:h-[72px]' : 'h-2 sm:h-20 lg:h-[72px]'} bg-white dark:bg-slate-900 overflow-hidden relative shrink-0 transition-[height] duration-150`}>
                <SmartImage
                    src={p.image}
                    product={p}
                    alt={p.name}
                    onLoadStateChange={setPhotoReady}
                    className="w-full h-full object-contain px-2 pb-1 bg-white"
                    fallbackIcon={
                        <div className="hidden sm:flex w-full h-full items-center justify-center text-slate-300 dark:text-slate-600">
                            <Tag size={24} />
                        </div>
                    }
                />
            </div>

            {/* Info */}
            <div className="p-2.5 sm:p-3 lg:p-2.5 flex flex-col flex-1">
                {/* Fila superior: en lista móvil muestra checkbox + nombre + badge de estado en 1 sola línea limpia */}
                <div className={`${isListMobile ? 'flex items-start gap-2 mb-1.5 sm:block sm:mb-0' : 'contents'}`}>
                    {isListMobile && (
                        <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={onToggleSelect}
                            aria-label={`Seleccionar ${p.name}`}
                            className="sm:hidden mt-0.5 w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand cursor-pointer shrink-0"
                        />
                    )}
                    <h3 className={`font-bold text-slate-700 dark:text-slate-200 text-[13px] lg:text-[12px] leading-tight line-clamp-2 ${isListMobile ? 'flex-1 min-w-0 sm:min-h-[2.45em] sm:mb-2' : 'min-h-[2.45em] mb-1.5 sm:mb-2'}`}>{p.name}</h3>
                    {isListMobile && canViewStock && stockStatus === 'negative' && (
                        <span className="sm:hidden shrink-0 bg-red-600 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <AlertTriangle size={9} /> Neg.
                        </span>
                    )}
                    {isListMobile && canViewStock && stockStatus === 'out' && (
                        <span className="sm:hidden shrink-0 bg-rose-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <AlertTriangle size={9} /> 0
                        </span>
                    )}
                    {isListMobile && canViewStock && stockStatus === 'low' && (
                        <span className="sm:hidden shrink-0 bg-amber-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded flex items-center gap-0.5">
                            <AlertTriangle size={9} /> Bajo
                        </span>
                    )}
                </div>

                {/* Presentaciones configuradas */}
                {hasHierarchy && (
                    <div className={`${isListMobile ? 'hidden sm:flex' : 'flex'} items-center gap-1 text-[10px] font-bold text-brand dark:text-brand mb-2 mt-[-4px]`}>
                        <Package size={11} />
                        {levels.length >= 3
                            ? `${levels[2].name} ${levels[2].factorToBase} · ${levels[1].name} ${levels[1].factorToBase}`
                            : `${levels[1].name} · ${levels[1].factorToBase} ${pluralizePresentationName(baseName, levels[1].factorToBase)}`}
                    </div>
                )}

                <div className={`${isListMobile ? 'flex flex-row items-center justify-between gap-2 mb-1.5 sm:mb-3' : 'flex justify-between items-end mb-3'}`}>
                    <div className="min-w-0">
                        {copEnabled && tasaCop > 0 ? (
                            copPrimary ? (
                                <>
                                    <p className="text-lg lg:text-base font-black text-amber-600 dark:text-amber-400 leading-none">
                                        {formatCop(valCop)} <span className="text-[10px] font-bold text-amber-700/70 dark:text-amber-400/70">COP {previewingLevelPrice ? `/ ${activeLevel.name}` : ((p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : '')}</span>
                                    </p>
                                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/20 px-1.5 py-0.5 rounded">{formatUsd(displayUsd)} USD</span>
                                        <span className="text-[10px] font-bold text-brand-dark dark:text-brand bg-brand-light dark:bg-surface-800/20 px-1.5 py-0.5 rounded">{formatBs(valBs)} Bs</span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <p className="text-lg lg:text-base font-black text-emerald-600 dark:text-emerald-400 leading-none">
                                        {formatUsd(displayUsd)} <span className="text-[10px] font-bold text-emerald-700/70 dark:text-emerald-400/70">USD {previewingLevelPrice ? `/ ${activeLevel.name}` : ((p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : '')}</span>
                                    </p>
                                    <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
                                        <span className="text-[10px] font-bold text-amber-700 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/20 px-1.5 py-0.5 rounded">{formatCop(valCop)} COP</span>
                                        <span className="text-[10px] font-bold text-brand-dark dark:text-brand bg-brand-light dark:bg-surface-800/20 px-1.5 py-0.5 rounded">{formatBs(valBs)} Bs</span>
                                    </div>
                                </>
                            )
                        ) : (
                            <>
                                <p className="text-lg lg:text-base font-black text-emerald-600 dark:text-emerald-400 leading-none">
                                    {formatUsd(displayUsd)} <span className="text-[10px] font-bold text-emerald-700/70 dark:text-emerald-400/70">USD {previewingLevelPrice ? `/ ${activeLevel.name}` : ((p.unit === 'kg' || p.unit === 'litro') ? `/ ${unitInfo?.short || 'ud'}` : '')}</span>
                                </p>
                                {!previewingLevelPrice && p.pricingMode === 'dual_usd' && p.priceBsUsdRef > 0 ? (
                                    <p className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 mt-1">
                                        {formatBs(mulR(p.priceBsUsdRef, effectiveRate))} Bs <span className="text-[9px] font-normal text-slate-600 dark:text-slate-400">(${p.priceBsUsdRef} Ref Bs)</span>
                                    </p>
                                ) : (
                                    <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 mt-1">{formatBs(valBs)} Bs</p>
                                )}
                            </>
                        )}
                        {hasUserPickedLevel && activeLevel && !activeLevel.sellable && (
                            <p className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                {activeLevel.name}: solo compra / inventario
                            </p>
                        )}
                        {sellables.length > 1 ? (() => {
                            const shownLevelId = previewingLevelPrice
                                ? activeLevel?.id
                                : sellables[sellables.length - 1]?.id;
                            const otherSellables = [...sellables]
                                .filter((lvl) => lvl.id !== shownLevelId)
                                .reverse();
                            return otherSellables.length > 0 ? (
                                <p className="text-[10px] font-bold text-brand dark:text-brand mt-0.5 flex items-center gap-1 flex-wrap">
                                    <Layers size={10} className="shrink-0" />
                                    {otherSellables.map((lvl, idx) => (
                                        <span key={lvl.id}>
                                            {idx > 0 ? ' · ' : ''}
                                            {lvl.name}{' '}
                                            {copEnabled && tasaCop > 0 && copPrimary
                                                ? `${formatCop(lvl.priceCop || Math.round((lvl.priceUsd || 0) * tasaCop))} COP`
                                                : `$${(lvl.priceUsd || 0).toFixed(2)}`}
                                        </span>
                                    ))}
                                </p>
                            ) : null;
                        })() : p.unit === 'paquete' && p.sellByUnit && (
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
                    {/* Píldora de nivel (solo productos con 2 o 3 niveles): ajusta stock por nivel y previsualiza precio */}
                    {hasHierarchy && (!readOnly || sellables.length > 1) && (
                        <div
                            data-testid="stock-level-selector"
                            role="group"
                            aria-label={`Nivel de ajuste para ${p.name}`}
                            className="flex items-center gap-0.5 p-0.5 mb-1.5 rounded-xl bg-slate-100/90 dark:bg-slate-800/80 border border-slate-200/60 dark:border-slate-700/60"
                        >
                            {levels.map((lvl) => {
                                const isActive = activeLevel?.id === lvl.id;
                                const isCompact3 = levels.length >= 3;
                                const compactName = isCompact3
                                    ? (lvl.name === 'Paquete' ? 'Paq' : lvl.name === 'Display' ? 'Disp' : lvl.name === 'Blíster' ? 'Blíst' : lvl.name)
                                    : lvl.name;
                                const shortLabel = lvl.factorToBase > 1
                                    ? `${compactName} ×${lvl.factorToBase}`
                                    : (lvl.name === 'Unidad' ? 'Ud' : compactName);
                                const isShortBase = isCompact3 && lvl.factorToBase === 1 && shortLabel.length <= 3;
                                return (
                                    <button
                                        key={lvl.id}
                                        type="button"
                                        aria-pressed={isActive}
                                        data-testid={`stock-level-pill-${lvl.id}`}
                                        onClick={() => setSelectedLevelId(lvl.id)}
                                        className={`${isShortBase ? 'shrink-0 px-2.5' : 'flex-1 min-w-0 px-1.5'} py-1 rounded-lg text-[10px] font-bold truncate transition-all cursor-pointer ${
                                            isActive
                                                ? 'bg-white dark:bg-slate-700 text-brand dark:text-brand shadow-2xs'
                                                : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'
                                        }`}
                                        title={lvl.factorToBase > 1 ? `Ajustar de a ${lvl.factorToBase} (${lvl.name})` : `Ajustar por ${lvl.name}`}
                                    >
                                        {shortLabel}
                                    </button>
                                );
                            })}
                        </div>
                    )}

                    {canViewStock && (
                    <div className="flex items-center justify-between bg-slate-50 dark:bg-slate-800/50 rounded-xl p-1">
                        {!readOnly && (
                        <button
                            type="button"
                            onClick={() => tapStock(-activeStep)}
                            disabled={confirming || !canDecrement}
                            aria-label={activeStep > 1 ? `Restar 1 ${activeLevel.name} (-${activeStep}) a ${p.name}` : `Restar 1 a ${p.name}`}
                            className="w-11 h-11 rounded-lg bg-white dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 hover:text-red-500 shadow-sm active:scale-95 transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                        >
                            <Minus size={18} strokeWidth={2.5} />
                        </button>
                        )}
                        <div className="flex flex-col items-center justify-center px-1.5 text-center min-w-[52px]">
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
                                    className={`text-base font-black leading-none mb-0.5 ${pendingDelta !== 0 ? 'text-amber-600 dark:text-amber-400' : stockTextClass} ${readOnly ? '' : 'cursor-text hover:text-brand'}`}
                                >
                                    {formatStockDisplay(previewStock, isGranel)}
                                </button>
                            )}
                            <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 leading-none">
                                {isEditingStock ? `en ${unitShort}` : unitShort}
                            </span>
                            {pendingDelta === 0 && (
                                <span className="text-[9px] text-slate-500 dark:text-slate-400 leading-tight mt-0.5">{formatLowStockAlert(p)}</span>
                            )}
                            {stockDecomposition && (
                                <span className={`text-[9px] font-medium leading-tight text-center mt-0.5 ${pendingDelta !== 0 ? 'text-amber-700 dark:text-amber-300 font-bold' : 'text-slate-500 dark:text-slate-400'}`}>= {stockDecomposition.text}</span>
                            )}
                        </div>
                        {!readOnly && (
                        <button
                            type="button"
                            onClick={() => tapStock(activeStep)}
                            disabled={confirming}
                            aria-label={activeStep > 1 ? `Sumar 1 ${activeLevel.name} (+${activeStep}) a ${p.name}` : `Sumar 1 a ${p.name}`}
                            className="w-11 h-11 rounded-lg bg-white dark:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 hover:text-emerald-500 shadow-sm active:scale-95 transition-colors disabled:opacity-40 cursor-pointer"
                        >
                            <Plus size={18} strokeWidth={2.5} />
                        </button>
                        )}
                    </div>
                    )}

                    {!readOnly && pendingDelta !== 0 && (
                        <div data-testid="stock-pending" className="mt-1.5 rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-900/20 p-1.5">
                            <p className="text-center text-xs font-black text-amber-800 dark:text-amber-300">
                                {formatStockDisplay(displayFromStock, isGranel)} → {formatStockDisplay(previewStock, isGranel)}{' '}
                                ({formatPendingDeltaContext(pendingDelta)})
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
                    {canViewStock && daysRemaining !== null && daysRemaining !== undefined && (
                        <div
                            title={`Proyección estimada según ventas de los últimos 30 días: quedan aprox. ${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'} de existencia`}
                            className={`flex items-center justify-center gap-1 mt-1.5 py-1 px-2 rounded-lg text-[11px] font-bold cursor-help ${
                                daysRemaining <= 3
                                    ? 'bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400'
                                    : daysRemaining <= 7
                                        ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                                        : 'bg-brand-light dark:bg-surface-800/20 text-brand-dark dark:text-brand'
                            }`}
                        >
                            <Clock size={11} />
                            {daysRemaining > 90
                                ? 'Dura +90 días (est.)'
                                : `Dura ~${daysRemaining} ${daysRemaining === 1 ? 'día' : 'días'} (est.)`
                            }
                        </div>
                    )}
                </div>
            </div>

            {/* Actions */}
            <div className="flex items-stretch border-t border-slate-100 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-800/20">
                <button
                    type="button"
                    onClick={onPrint}
                    className={`flex-1 ${isListMobile ? 'min-h-[42px] gap-1' : 'min-h-[44px]'} py-1 flex ${isListMobile ? 'flex-row sm:flex-col' : 'flex-col'} items-center justify-center sm:gap-0.5 text-slate-600 dark:text-slate-300 hover:text-brand hover:bg-brand/10 transition-colors border-r border-slate-100 dark:border-slate-800 cursor-pointer`}
                    title="Imprimir etiqueta"
                    aria-label={`Imprimir etiqueta de ${p.name}`}
                >
                    <Printer size={14} />
                    <span className={`${isListMobile ? 'text-[10px] sm:text-[9px]' : 'hidden sm:inline text-[9px]'} font-bold leading-none`}>Etiqueta</span>
                </button>

                {canViewStock && onOpenKardex && (
                    <button
                        type="button"
                        onClick={() => onOpenKardex(p)}
                        className={`flex-1 ${isListMobile ? 'min-h-[42px] gap-1' : 'min-h-[44px]'} py-1 flex ${isListMobile ? 'flex-row sm:flex-col' : 'flex-col'} items-center justify-center sm:gap-0.5 text-slate-600 dark:text-slate-300 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/30 transition-colors border-r border-slate-100 dark:border-slate-800 cursor-pointer`}
                        title="Ver movimientos de este producto"
                        aria-label={`Ver movimientos de ${p.name}`}
                    >
                        <History size={14} />
                        <span className={`${isListMobile ? 'text-[10px] sm:text-[9px]' : 'hidden sm:inline text-[9px]'} font-bold leading-none`}>Movim.</span>
                    </button>
                )}

                {!readOnly && (
                    <button
                        type="button"
                        onClick={() => onEdit(p)}
                        className={`flex-1 ${isListMobile ? 'min-h-[42px] gap-1' : 'min-h-[44px]'} py-1 flex ${isListMobile ? 'flex-row sm:flex-col' : 'flex-col'} items-center justify-center sm:gap-0.5 text-slate-600 dark:text-slate-300 hover:text-amber-600 hover:bg-amber-50 dark:hover:bg-amber-950/30 transition-colors border-r border-slate-100 dark:border-slate-800 sm:border-r-0 cursor-pointer`}
                        title="Editar producto"
                        aria-label={`Editar ${p.name}`}
                    >
                        <Pencil size={14} />
                        <span className={`${isListMobile ? 'text-[10px] sm:text-[9px]' : 'hidden sm:inline text-[9px]'} font-bold leading-none`}>Editar</span>
                    </button>
                )}
                {!readOnly && (
                    <div className="ml-2 pl-2 border-l border-slate-200 dark:border-slate-700 flex items-center shrink-0">
                        <button
                            type="button"
                            onClick={() => onDelete(p.id)}
                            className="w-11 shrink-0 min-h-[44px] flex items-center justify-center text-rose-500/80 dark:text-rose-400/80 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors cursor-pointer"
                            title="Eliminar producto"
                            aria-label={`Eliminar ${p.name}`}
                        >
                            <Trash2 size={15} />
                        </button>
                    </div>
                )}
            </div>
        </div >
    );
}
