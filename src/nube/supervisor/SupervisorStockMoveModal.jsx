import { useEffect, useMemo, useState } from 'react';
import {
    ArrowDownCircle, ArrowUpCircle, Check, ChevronDown, ClipboardCheck,
    Loader2, Minus, Plus, RotateCcw, X, AlertTriangle, Layers,
} from 'lucide-react';
import {
    composeBaseStock,
    computeFactorToBase,
    decomposeStockByLevels,
    pluralizePresentationName,
    resolveProductPresentations,
} from '../../utils/presentations';
import { isGranelProduct } from '../../utils/granel';

const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

const MODE_OPTIONS = [
    {
        id: 'in',
        reason: 'COMPRA',
        label: '+ Ingreso',
        hint: 'Sumar mercancía al inventario',
        icon: ArrowUpCircle,
        activeClass: 'bg-emerald-600 text-white shadow-sm',
        previewBadge: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200/70 dark:border-emerald-900/50',
        btnClass: 'bg-emerald-600 hover:bg-emerald-700 shadow-emerald-600/20',
    },
    {
        id: 'out',
        reason: 'AJUSTE',
        label: '- Egreso',
        hint: 'Descontar merma, daño o salida',
        icon: ArrowDownCircle,
        activeClass: 'bg-rose-600 text-white shadow-sm',
        previewBadge: 'bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 border-rose-200/70 dark:border-rose-900/50',
        btnClass: 'bg-rose-600 hover:bg-rose-700 shadow-rose-600/20',
    },
    {
        id: 'count',
        reason: 'CONTEO',
        label: '= Conteo',
        hint: 'Fijar existencia física exacta',
        icon: ClipboardCheck,
        activeClass: 'bg-brand text-white shadow-sm',
        previewBadge: 'bg-brand/10 text-brand border-brand/25',
        btnClass: 'bg-brand hover:bg-brand-dark shadow-brand/20',
    },
];

const NOTE_CHIPS = {
    in: ['Compra proveedor', 'Reposición', 'Devolución cliente'],
    out: ['Merma / vencido', 'Producto dañado', 'Consumo interno'],
    count: ['Conteo físico', 'Auditoría de caja'],
};

const EMPTY_SEDES = [];

export default function SupervisorStockMoveModal({
    product,
    sedes = EMPTY_SEDES,
    defaultSedeId = '',
    saving = false,
    onSubmit,
    onClose,
}) {
    const [mode, setMode] = useState('in');
    const [sedeId, setSedeId] = useState(defaultSedeId || sedes[0]?.id || '');
    const [sedeMenuOpen, setSedeMenuOpen] = useState(false);
    const [levelQtys, setLevelQtys] = useState({});
    const [simpleQty, setSimpleQty] = useState('');
    const [note, setNote] = useState('');
    const [localError, setLocalError] = useState(null);

    const presentationInfo = useMemo(() => {
        if (!product) return { isGranel: false, levels: [], descLevels: [], baseLevel: { id: 'unit', name: 'Unidad', factorToBase: 1 }, hasMultilevel: false };
        const merged = {
            ...(product.raw && typeof product.raw === 'object' ? product.raw : {}),
            unit: product.unit || product.raw?.unit,
            unitsPerPackage: product.unitsPerPackage ?? product.raw?.unitsPerPackage,
        };
        const isGranel = isGranelProduct(merged);
        const resolved = isGranel ? [] : computeFactorToBase(resolveProductPresentations(merged));
        const hasMultilevel = !isGranel && resolved.length > 1;
        const baseLevel = resolved[0] || { id: 'unit', name: isGranel ? (merged.granelUnit || 'kg') : (product.unit || 'Unidad'), factorToBase: 1 };
        const descLevels = [...resolved].reverse();
        return { isGranel, levels: resolved, descLevels, baseLevel, hasMultilevel };
    }, [product]);

    useEffect(() => {
        setMode('in');
        setSedeId(defaultSedeId || sedes[0]?.id || '');
        setSedeMenuOpen(false);
        setLevelQtys({});
        setSimpleQty('');
        setNote('');
        setLocalError(null);
    }, [product?.id, defaultSedeId, sedes]);

    if (!product) return null;

    const currentStock = sedes.length > 1
        ? (Number(product.stockBySedeId?.[sedeId] ?? 0) || 0)
        : (Number(product.totalStock) || 0);

    const { isGranel, levels, descLevels, baseLevel, hasMultilevel } = presentationInfo;
    const baseUnitName = isGranel ? (product.raw?.granelUnit || 'kg') : baseLevel.name;

    const totalUnits = hasMultilevel
        ? composeBaseStock(levelQtys, levels)
        : Math.max(0, round4(Number(String(simpleQty).replace(',', '.')) || 0));

    const signedDelta = mode === 'in'
        ? totalUnits
        : mode === 'out'
            ? -totalUnits
            : round4(totalUnits - currentStock);

    const resultingStock = mode === 'count'
        ? totalUnits
        : round4(currentStock + signedDelta);

    const activeModeMeta = MODE_OPTIONS.find((m) => m.id === mode) || MODE_OPTIONS[0];
    const selectedSede = sedes.find((s) => s.id === sedeId) || sedes[0] || null;

    const canSubmit = !saving && (mode === 'count' ? (hasMultilevel || simpleQty !== '') : totalUnits > 0);

    const updateLevelQty = (lvlId, rawVal) => {
        setLocalError(null);
        const parsed = rawVal === '' ? '' : Math.max(0, Math.trunc(Number(rawVal) || 0));
        setLevelQtys((prev) => ({ ...prev, [lvlId]: parsed }));
    };

    const stepLevel = (lvlId, delta) => {
        setLocalError(null);
        setLevelQtys((prev) => {
            const cur = Math.max(0, Math.trunc(Number(prev[lvlId]) || 0));
            const next = Math.max(0, cur + delta);
            return { ...prev, [lvlId]: next === 0 ? '' : next };
        });
    };

    const loadCurrentIntoLevels = () => {
        setLocalError(null);
        if (hasMultilevel) {
            const decomp = decomposeStockByLevels(Math.max(0, currentStock), levels);
            const nextMap = {};
            for (const pt of decomp.parts) {
                if (pt.qty > 0) nextMap[pt.id] = pt.qty;
            }
            setLevelQtys(nextMap);
        } else {
            setSimpleQty(String(Math.max(0, currentStock)));
        }
    };

    const bumpSimpleQty = (delta) => {
        setLocalError(null);
        const cur = Number(String(simpleQty).replace(',', '.')) || 0;
        const next = round4(Math.max(0, cur + delta));
        setSimpleQty(next > 0 ? String(next) : '');
    };

    const buildSummaryBreakdown = () => {
        if (!hasMultilevel) return '';
        const parts = descLevels
            .map((lvl) => {
                const q = Math.max(0, Math.trunc(Number(levelQtys[lvl.id]) || 0));
                return q > 0 ? `${q} ${pluralizePresentationName(lvl.name, q)}` : null;
            })
            .filter(Boolean);
        return parts.join(', ');
    };

    const handleSubmit = (e) => {
        e.preventDefault();
        setLocalError(null);

        if (mode !== 'count' && !(totalUnits > 0)) {
            setLocalError('Ingresa una cantidad mayor a 0.');
            return;
        }
        if (mode === 'count' && !hasMultilevel && simpleQty === '') {
            setLocalError('Indica la cantidad contada.');
            return;
        }

        const payloadQty = mode === 'out' ? -totalUnits : totalUnits;
        const breakdownText = buildSummaryBreakdown();
        const baseNote = note.trim();
        const finalNote = breakdownText
            ? (baseNote ? `${baseNote} (${breakdownText})` : `${activeModeMeta.reason === 'COMPRA' ? 'Ingreso' : activeModeMeta.reason === 'AJUSTE' ? 'Egreso' : 'Conteo'}: ${breakdownText}`)
            : baseNote;

        onSubmit?.({
            reason: activeModeMeta.reason,
            qty: payloadQty,
            note: finalNote,
            sedeId: sedeId || null,
        });
    };

    const currentBreakdownText = hasMultilevel ? decomposeStockByLevels(currentStock, levels).text : null;
    const resultingBreakdownText = hasMultilevel && resultingStock >= 0 ? decomposeStockByLevels(resultingStock, levels).text : null;
    const quickSteps = isGranel ? [0.25, 0.5, 1, 5] : [1, 5, 10, 20];

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`Mover stock · ${product.name}`}
            data-testid="supervisor-stock-modal"
        >
            <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl border border-slate-100 dark:border-slate-800 max-h-[92vh] overflow-y-auto overflow-x-hidden">
                <div className="flex items-start justify-between gap-2 mb-3.5">
                    <div className="min-w-0">
                        <span className="text-[10px] font-black uppercase tracking-wider text-brand block">Movimiento de inventario</span>
                        <h2 className="text-base font-black text-slate-800 dark:text-white truncate">{product.name}</h2>
                    </div>
                    <button
                        type="button"
                        onClick={onClose}
                        aria-label="Cerrar"
                        className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                    >
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3.5" data-testid="supervisor-stock-form">
                    {localError && (
                        <p role="alert" className="text-xs font-bold text-rose-600 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 rounded-2xl px-3 py-2">
                            {localError}
                        </p>
                    )}

                    {/* Selector visual redondeado de tipo de movimiento */}
                    <div className="grid grid-cols-3 gap-1.5 rounded-2xl bg-slate-100 dark:bg-slate-800/80 p-1" role="tablist" aria-label="Tipo de movimiento">
                        {MODE_OPTIONS.map((opt) => {
                            const Icon = opt.icon;
                            const selected = mode === opt.id;
                            return (
                                <button
                                    key={opt.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={selected}
                                    data-testid={`supervisor-stock-mode-${opt.id}`}
                                    onClick={() => { setMode(opt.id); setLocalError(null); }}
                                    className={`py-2 px-2 rounded-xl text-xs font-black flex items-center justify-center gap-1 transition-all cursor-pointer ${
                                        selected
                                            ? opt.activeClass
                                            : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                                    }`}
                                >
                                    <Icon size={14} className="shrink-0" />
                                    <span className="truncate">{opt.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Selector de sede con dropdown custom de bordes redondeados */}
                    {sedes.length > 1 && (
                        <div className="relative">
                            <label className="text-[10px] font-black uppercase tracking-wider text-slate-400 ml-1 mb-1 block">
                                Sede
                            </label>
                            <select
                                value={sedeId}
                                onChange={(e) => setSedeId(e.target.value)}
                                data-testid="supervisor-stock-sede"
                                aria-label="Sede"
                                className="sr-only"
                                tabIndex={-1}
                            >
                                {sedes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                            </select>
                            <button
                                type="button"
                                onClick={() => setSedeMenuOpen((o) => !o)}
                                aria-expanded={sedeMenuOpen}
                                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-bold text-slate-800 dark:text-white flex items-center justify-between gap-2 cursor-pointer hover:border-brand/60 transition-colors"
                            >
                                <span className="truncate">{selectedSede?.name || 'Seleccionar sede'}</span>
                                <span className="flex items-center gap-2 shrink-0">
                                    <span className="text-[11px] font-black text-slate-400 tabular-nums">
                                        Existencia: {currentStock}
                                    </span>
                                    <ChevronDown size={16} className={`text-slate-400 transition-transform ${sedeMenuOpen ? 'rotate-180' : ''}`} />
                                </span>
                            </button>
                            {sedeMenuOpen && (
                                <div
                                    className="mt-1.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-1.5 shadow-xl space-y-1"
                                    role="listbox"
                                    aria-label="Lista de sedes"
                                >
                                    {sedes.map((s) => {
                                        const isCurrent = s.id === sedeId;
                                        const sedeQty = Number(product.stockBySedeId?.[s.id] ?? 0) || 0;
                                        return (
                                            <button
                                                key={s.id}
                                                type="button"
                                                role="option"
                                                aria-selected={isCurrent}
                                                onClick={() => { setSedeId(s.id); setSedeMenuOpen(false); }}
                                                className={`w-full rounded-xl px-3 py-2 text-xs font-bold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                                                    isCurrent
                                                        ? 'bg-brand/10 text-brand'
                                                        : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                                                }`}
                                            >
                                                <span className="flex items-center gap-1.5 truncate">
                                                    {isCurrent && <Check size={13} className="shrink-0" />}
                                                    <span className="truncate">{s.name}</span>
                                                </span>
                                                <span className="text-[11px] font-black text-slate-400 tabular-nums shrink-0">
                                                    {sedeQty} u.
                                                </span>
                                            </button>
                                        );
                                    })}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Entrada inteligente: Multinivel vs Simple/Granel */}
                    {hasMultilevel ? (
                        <div className="space-y-2 rounded-2xl bg-slate-50/90 dark:bg-slate-800/40 border border-slate-200/70 dark:border-slate-800 p-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                                    <Layers size={13} className="text-brand" /> Cantidades por presentación
                                </span>
                                {mode === 'count' && (
                                    <button
                                        type="button"
                                        onClick={loadCurrentIntoLevels}
                                        data-testid="supervisor-stock-load-current"
                                        className="inline-flex items-center gap-1 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1 text-[10px] font-black text-brand hover:border-brand cursor-pointer"
                                    >
                                        <RotateCcw size={11} /> Cargar actual
                                    </button>
                                )}
                            </div>

                            <div className="space-y-2">
                                {descLevels.map((lvl) => {
                                    const val = levelQtys[lvl.id] ?? '';
                                    const num = Math.max(0, Math.trunc(Number(val) || 0));
                                    const subtotal = num * lvl.factorToBase;
                                    const isBase = lvl.id === baseLevel.id;
                                    return (
                                        <div
                                            key={lvl.id}
                                            className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 flex items-center justify-between gap-2"
                                        >
                                            <div className="min-w-0 flex-1">
                                                <div className="flex items-center gap-1.5 flex-wrap">
                                                    <span className="text-xs font-black text-slate-800 dark:text-white truncate">
                                                        {pluralizePresentationName(lvl.name, 2)}
                                                    </span>
                                                    {lvl.factorToBase > 1 && (
                                                        <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                                                            ×{lvl.factorToBase} {pluralizePresentationName(baseLevel.name, lvl.factorToBase)}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] font-bold text-slate-400 mt-0.5 tabular-nums">
                                                    {num > 0
                                                        ? `= ${subtotal} ${pluralizePresentationName(baseLevel.name, subtotal)}`
                                                        : (lvl.factorToBase > 1 ? `1 = ${lvl.factorToBase} ${pluralizePresentationName(baseLevel.name, lvl.factorToBase)}` : 'Unidad base')}
                                                </p>
                                            </div>

                                            <div className="flex items-center gap-1 shrink-0">
                                                <button
                                                    type="button"
                                                    aria-label={`Restar ${lvl.name}`}
                                                    onClick={() => stepLevel(lvl.id, -1)}
                                                    className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                                                >
                                                    <Minus size={14} />
                                                </button>
                                                <input
                                                    type="number"
                                                    min="0"
                                                    step="1"
                                                    inputMode="numeric"
                                                    placeholder="0"
                                                    aria-label={`Cantidad en ${lvl.name}`}
                                                    data-testid={isBase ? 'supervisor-stock-qty' : `supervisor-stock-level-${lvl.id}`}
                                                    value={val}
                                                    onChange={(e) => updateLevelQty(lvl.id, e.target.value)}
                                                    className="w-16 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 py-1.5 px-2 text-center text-sm font-black tabular-nums text-slate-800 dark:text-white outline-none focus:border-brand"
                                                />
                                                <button
                                                    type="button"
                                                    aria-label={`Sumar ${lvl.name}`}
                                                    onClick={() => stepLevel(lvl.id, 1)}
                                                    className="w-8 h-8 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center cursor-pointer"
                                                >
                                                    <Plus size={14} />
                                                </button>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ) : (
                        <div className="space-y-2">
                            <div className="flex items-center justify-between gap-2">
                                <label htmlFor="supervisor-stock-simple-input" className="text-[11px] font-black uppercase tracking-wider text-slate-500 ml-1">
                                    {mode === 'count' ? `Cantidad real (${baseUnitName})` : `Cantidad (${baseUnitName})`}
                                </label>
                                {mode === 'count' && (
                                    <button
                                        type="button"
                                        onClick={loadCurrentIntoLevels}
                                        className="inline-flex items-center gap-1 rounded-full bg-slate-100 dark:bg-slate-800 px-2.5 py-1 text-[10px] font-black text-brand cursor-pointer"
                                    >
                                        <RotateCcw size={11} /> Cargar actual ({currentStock})
                                    </button>
                                )}
                            </div>
                            <input
                                id="supervisor-stock-simple-input"
                                type="number"
                                step={isGranel ? 'any' : '1'}
                                min="0"
                                inputMode={isGranel ? 'decimal' : 'numeric'}
                                placeholder={mode === 'count' ? String(Math.max(0, currentStock)) : '0'}
                                value={simpleQty}
                                onChange={(e) => { setSimpleQty(e.target.value); setLocalError(null); }}
                                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-4 py-3 text-lg font-black text-slate-800 dark:text-white outline-none focus:border-brand tabular-nums"
                                data-testid="supervisor-stock-qty"
                            />
                            <div className="flex flex-wrap gap-1.5">
                                {quickSteps.map((step) => (
                                    <button
                                        key={step}
                                        type="button"
                                        onClick={() => bumpSimpleQty(step)}
                                        className="px-3 py-1.5 rounded-full bg-slate-100 hover:bg-brand/10 hover:text-brand dark:bg-slate-800 text-xs font-black text-slate-700 dark:text-slate-200 cursor-pointer tabular-nums"
                                    >
                                        +{step}
                                    </button>
                                ))}
                            </div>
                        </div>
                    )}

                    {/* Vista previa inteligente Actual -> Nuevo */}
                    <div
                        className={`rounded-2xl border p-3 grid grid-cols-2 gap-2.5 tabular-nums ${activeModeMeta.previewBadge}`}
                        data-testid="supervisor-stock-preview"
                    >
                        <div className="min-w-0">
                            <span className="text-[10px] font-black uppercase opacity-75 block">Existencia actual</span>
                            <strong className="text-base font-black block truncate">
                                {currentStock} {pluralizePresentationName(baseUnitName, currentStock)}
                            </strong>
                            {currentBreakdownText && (
                                <span className="text-[10px] font-bold opacity-80 block truncate">{currentBreakdownText}</span>
                            )}
                        </div>
                        <div className="min-w-0 text-right">
                            <span className="text-[10px] font-black uppercase opacity-75 block">
                                Existencia final ({signedDelta > 0 ? `+${signedDelta}` : signedDelta})
                            </span>
                            <strong className={`text-base font-black block truncate ${resultingStock < 0 ? 'text-rose-600' : ''}`}>
                                {resultingStock} {pluralizePresentationName(baseUnitName, Math.abs(resultingStock))}
                            </strong>
                            {resultingBreakdownText && (
                                <span className="text-[10px] font-bold opacity-80 block truncate">{resultingBreakdownText}</span>
                            )}
                            {resultingStock < 0 && (
                                <span className="inline-flex items-center gap-1 text-[10px] font-black text-rose-600 mt-0.5">
                                    <AlertTriangle size={11} /> Quedará en negativo
                                </span>
                            )}
                        </div>
                    </div>

                    {/* Chips de nota rápida + Nota libre */}
                    <div className="space-y-1.5">
                        <div className="flex flex-wrap gap-1.5">
                            {(NOTE_CHIPS[mode] || []).map((chip) => (
                                <button
                                    key={chip}
                                    type="button"
                                    onClick={() => setNote(chip)}
                                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold cursor-pointer border transition-colors ${
                                        note === chip
                                            ? 'border-brand bg-brand/10 text-brand'
                                            : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300'
                                    }`}
                                >
                                    {chip}
                                </button>
                            ))}
                        </div>
                        <input
                            placeholder="Nota opcional (ej. Factura proveedor)"
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                            className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand"
                        />
                    </div>

                    <button
                        type="submit"
                        disabled={!canSubmit}
                        data-testid="supervisor-stock-save"
                        className={`w-full rounded-2xl text-white font-black py-3 text-sm disabled:opacity-50 flex items-center justify-center gap-2 shadow-lg transition-all cursor-pointer ${activeModeMeta.btnClass}`}
                    >
                        {saving && <Loader2 size={16} className="animate-spin" />}
                        <span>
                            {mode === 'in'
                                ? `Registrar ingreso (+${totalUnits} ${pluralizePresentationName(baseUnitName, totalUnits)})`
                                : mode === 'out'
                                    ? `Registrar egreso (-${totalUnits} ${pluralizePresentationName(baseUnitName, totalUnits)})`
                                    : `Fijar conteo (${totalUnits} ${pluralizePresentationName(baseUnitName, totalUnits)})`}
                        </span>
                    </button>
                </form>
            </div>
        </div>
    );
}
