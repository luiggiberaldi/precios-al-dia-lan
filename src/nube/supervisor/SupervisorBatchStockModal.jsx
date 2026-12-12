import { useDeferredValue, useMemo, useState } from 'react';
import { Loader2, PackagePlus, Search, Trash2, X } from 'lucide-react';
import CustomSelect from '../../components/CustomSelect';

const INPUT = 'w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand';

const round4 = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

export default function SupervisorBatchStockModal({
    products = [],
    sedes = [],
    defaultSedeId = '',
    saving = false,
    onSubmit,
    onClose,
}) {
    const [direction, setDirection] = useState('in'); // in (COMPRA) | out (AJUSTE/MERMA)
    const [sedeId, setSedeId] = useState(defaultSedeId || sedes?.[0]?.id || '');
    const [note, setNote] = useState('');
    const [search, setSearch] = useState('');
    const deferredSearch = useDeferredValue(search);
    const [lines, setLines] = useState([]);

    const selectedIds = useMemo(() => new Set(lines.map((l) => l.productId)), [lines]);

    const matches = useMemo(() => {
        const q = deferredSearch.trim().toLowerCase();
        const pool = products.filter((p) => !selectedIds.has(p.id));
        if (!q) return pool.slice(0, 6);
        return pool
            .filter((p) => (p.searchText || `${p.name} ${p.barcode || ''}`.toLowerCase()).includes(q))
            .slice(0, 8);
    }, [products, selectedIds, deferredSearch]);

    const addLine = (p) => {
        setLines((prev) => [
            ...prev,
            {
                productId: p.id,
                name: p.name,
                currentStock: Number(p.totalStock) || 0,
                unitsPerPackage: Math.max(1, Number(p.unitsPerPackage) || 1),
                qty: '1',
                usePackages: false,
            },
        ]);
        setSearch('');
    };

    const computed = useMemo(() => {
        const sign = direction === 'out' ? -1 : 1;
        return lines.map((line) => {
            const rawQty = Number(line.qty);
            const mult = line.usePackages && line.unitsPerPackage > 1 ? line.unitsPerPackage : 1;
            const units = Number.isFinite(rawQty) && rawQty > 0 ? round4(rawQty * mult) : 0;
            return {
                ...line,
                effectiveUnits: units,
                signedQty: units > 0 ? round4(units * sign) : 0,
            };
        });
    }, [lines, direction]);

    const validItems = computed.filter((l) => l.effectiveUnits > 0);
    const totalUnits = round4(validItems.reduce((sum, l) => sum + l.effectiveUnits, 0));

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!validItems.length || !onSubmit) return;
        const reason = direction === 'out' ? 'AJUSTE' : 'COMPRA';
        onSubmit({
            reason,
            note: note.trim() || (direction === 'out' ? 'Egreso por lote (Supervisor)' : 'Ingreso por lote (Supervisor)'),
            sedeId: sedeId || null,
            items: validItems.map((l) => ({
                productId: l.productId,
                qty: l.signedQty,
                note: l.usePackages && l.unitsPerPackage > 1
                    ? `${note.trim() || reason} (${l.qty} bulto × ${l.unitsPerPackage})`
                    : undefined,
            })),
        });
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/60 p-0 sm:p-4"
            role="dialog"
            aria-modal="true"
            aria-label="Movimiento de stock por lote"
            data-testid="supervisor-batch-modal"
        >
            <div className="w-full sm:max-w-lg bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl p-4 sm:p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl border border-slate-100 dark:border-slate-800 h-[86dvh] sm:h-[80vh] max-h-[760px] flex flex-col overflow-hidden">
                <div className="flex items-center justify-between gap-2 mb-4 shrink-0">
                    <div className="flex items-center gap-2">
                        <PackagePlus size={18} className="text-brand" />
                        <h2 className="text-base font-black text-slate-800 dark:text-white">Movimiento por lote</h2>
                    </div>
                    <button type="button" onClick={onClose} aria-label="Cerrar" className="p-2 rounded-full text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800">
                        <X size={18} />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="flex-1 min-h-0 flex flex-col gap-3" data-testid="supervisor-batch-form">
                    <div className="flex-1 min-h-0 overflow-y-auto space-y-3 pr-0.5">
                    <div className="grid grid-cols-2 gap-2">
                        <button
                            type="button"
                            data-testid="supervisor-batch-dir-in"
                            onClick={() => setDirection('in')}
                            className={`rounded-xl border-2 px-3 py-2 text-xs font-black cursor-pointer ${
                                direction === 'in'
                                    ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            + Ingreso / Compra
                        </button>
                        <button
                            type="button"
                            data-testid="supervisor-batch-dir-out"
                            onClick={() => setDirection('out')}
                            className={`rounded-xl border-2 px-3 py-2 text-xs font-black cursor-pointer ${
                                direction === 'out'
                                    ? 'border-rose-600 bg-rose-50 dark:bg-rose-950/40 text-rose-700'
                                    : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                        >
                            - Egreso / Merma
                        </button>
                    </div>

                    {sedes.length > 1 && (
                        <CustomSelect
                            value={sedeId}
                            onChange={setSedeId}
                            testId="supervisor-batch-sede"
                            ariaLabel="Sede"
                            buttonClassName="!rounded-xl !border-slate-200 dark:!border-slate-700 !bg-white dark:!bg-slate-950 !px-3 !py-2 !text-sm !font-semibold !text-slate-800 dark:!text-white !shadow-none"
                            options={sedes.map((s) => ({ value: s.id, label: s.name }))}
                        />
                    )}

                    <input
                        placeholder="Nota general (ej. Factura #104 / Merma del día)"
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        className={INPUT}
                        data-testid="supervisor-batch-note"
                    />

                    <div className="space-y-1.5">
                        <div className="relative">
                            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                                type="search"
                                placeholder="Buscar y agregar producto al lote…"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                className={`${INPUT} pl-9`}
                                data-testid="supervisor-batch-search"
                            />
                        </div>
                        {matches.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1" data-testid="supervisor-batch-suggestions">
                                {matches.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        data-testid={`supervisor-batch-add-${p.id}`}
                                        onClick={() => addLine(p)}
                                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-brand/10 hover:text-brand dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer text-left"
                                    >
                                        + {p.name} <span className="text-[10px] text-slate-400">({p.totalStock})</span>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    {computed.length > 0 ? (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800 rounded-2xl border border-slate-100 dark:border-slate-800 max-h-56 overflow-y-auto" data-testid="supervisor-batch-lines">
                            {computed.map((line) => (
                                <li key={line.productId} className="p-2.5 flex items-center justify-between gap-2 text-xs">
                                    <div className="min-w-0 flex-1">
                                        <p className="font-black text-slate-800 dark:text-white truncate">{line.name}</p>
                                        <p className="text-[11px] text-slate-400">
                                            Actual: {line.currentStock}
                                            {line.usePackages && line.unitsPerPackage > 1 && ` → ${line.effectiveUnits} u.`}
                                        </p>
                                        {line.unitsPerPackage > 1 && (
                                            <label className="inline-flex items-center gap-1 mt-1 text-[11px] font-bold text-brand cursor-pointer">
                                                <input
                                                    type="checkbox"
                                                    checked={line.usePackages}
                                                    data-testid={`supervisor-batch-bulto-${line.productId}`}
                                                    onChange={(e) => setLines((prev) => prev.map((it) => (
                                                        it.productId === line.productId
                                                            ? { ...it, usePackages: e.target.checked }
                                                            : it
                                                    )))}
                                                />
                                                Por bulto (×{line.unitsPerPackage})
                                            </label>
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <input
                                            type="number"
                                            step="any"
                                            min="0.0001"
                                            value={line.qty}
                                            data-testid={`supervisor-batch-qty-${line.productId}`}
                                            onChange={(e) => setLines((prev) => prev.map((it) => (
                                                it.productId === line.productId
                                                    ? { ...it, qty: e.target.value }
                                                    : it
                                            )))}
                                            className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-black text-right"
                                        />
                                        <button
                                            type="button"
                                            aria-label={`Quitar ${line.name}`}
                                            onClick={() => setLines((prev) => prev.filter((it) => it.productId !== line.productId))}
                                            className="p-1.5 rounded-lg text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                                        >
                                            <Trash2 size={14} />
                                        </button>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="text-xs text-slate-400 text-center py-4 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl">
                            Selecciona uno o más productos arriba para armar el lote.
                        </p>
                    )}
                    </div>

                    <div className="shrink-0 space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-500">
                        <span>{validItems.length} producto{validItems.length === 1 ? '' : 's'} válido{validItems.length === 1 ? '' : 's'}</span>
                        <span className={direction === 'out' ? 'text-rose-600' : 'text-emerald-600'}>
                            {direction === 'out' ? `-${totalUnits}` : `+${totalUnits}`} unidades totales
                        </span>
                    </div>

                    <button
                        type="submit"
                        disabled={saving || validItems.length === 0}
                        data-testid="supervisor-batch-submit"
                        className="w-full rounded-xl bg-brand hover:bg-brand-dark text-white font-black py-3 text-sm disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                    >
                        {saving && <Loader2 size={16} className="animate-spin" />}
                        Aplicar movimiento ({validItems.length})
                    </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
