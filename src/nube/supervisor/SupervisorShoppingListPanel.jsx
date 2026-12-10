import { useEffect, useMemo, useRef, useState } from 'react';
import {
    Check, ChevronDown, Copy, MessageCircle, Package, Plus,
    RotateCcw, Search, ShoppingCart, X,
} from 'lucide-react';
import SmartImage from '../../components/SmartImage';
import { computeSmartShoppingList } from '../../utils/shoppingListEngine';

const PURCHASED_STORAGE_PREFIX = 'pda_sup_purchased_v1_';
const MANUAL_STORAGE_PREFIX = 'pda_sup_manual_buy_v1_';

function getTodayDateSuffix() {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

function loadTodayJson(prefix, fallback) {
    try {
        const raw = localStorage.getItem(`${prefix}${getTodayDateSuffix()}`);
        if (!raw) return fallback;
        const parsed = JSON.parse(raw);
        return parsed ?? fallback;
    } catch {
        return fallback;
    }
}

function saveTodayJson(prefix, value) {
    try {
        localStorage.setItem(`${prefix}${getTodayDateSuffix()}`, JSON.stringify(value));
    } catch {
        /* sin almacenamiento */
    }
}

function formatRemainingText(item) {
    if (item.isManualNote) {
        return 'Agregado a mano';
    }
    const unitLabel = item.unit === 'unidad' ? 'ud' : item.unit;
    if (item.stock <= 0) {
        return `Quedan 0 ${unitLabel} · Agotado`;
    }
    if (item.coverageDays !== null && item.coverageDays !== undefined) {
        const days = Math.max(1, Math.round(item.coverageDays));
        return `Quedan ${item.stock} ${unitLabel} · se acaba en ~${days} día${days === 1 ? '' : 's'}`;
    }
    return `Quedan ${item.stock} ${unitLabel} · por acabarse`;
}

function buildCleanListText(pendingItems = [], accountName = '') {
    if (!pendingItems.length) return '';
    const header = accountName ? `*Lista de compra · ${accountName}*` : '*Lista de compra*';
    const lines = pendingItems.map((it) => {
        if (it.isManualNote) return `• ${it.name}`;
        return `• ${it.name} — ${formatRemainingText(it)}`;
    });
    return `${header}\n\n${lines.join('\n')}\n\nPendientes: ${pendingItems.length}`;
}

export default function SupervisorShoppingListPanel({
    products = [],
    rotationByProductId = null,
    recentSales = [],
    accountName = '',
}) {
    const [search, setSearch] = useState('');
    const [purchasedIds, setPurchasedIds] = useState(() => {
        const loaded = loadTodayJson(PURCHASED_STORAGE_PREFIX, {});
        return loaded && typeof loaded === 'object' && !Array.isArray(loaded) ? loaded : {};
    });
    const [manualItems, setManualItems] = useState(() => {
        const loaded = loadTodayJson(MANUAL_STORAGE_PREFIX, []);
        return Array.isArray(loaded) ? loaded : [];
    });
    const [extraIncludedIds, setExtraIncludedIds] = useState({});
    const [showPurchased, setShowPurchased] = useState(false);
    const [showDormant, setShowDormant] = useState(false);
    const [showAddBox, setShowAddBox] = useState(false);
    const [manualQuery, setManualQuery] = useState('');
    const [undoToast, setUndoToast] = useState(null);
    const [copied, setCopied] = useState(false);
    const undoTimerRef = useRef(null);

    useEffect(() => {
        saveTodayJson(PURCHASED_STORAGE_PREFIX, purchasedIds);
    }, [purchasedIds]);

    useEffect(() => {
        saveTodayJson(MANUAL_STORAGE_PREFIX, manualItems);
    }, [manualItems]);

    useEffect(() => () => {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    }, []);

    const analysis = useMemo(() => computeSmartShoppingList({
        products,
        rotationByProductId,
        recentSales,
        targetDays: 7,
    }), [products, rotationByProductId, recentSales]);

    const allDisplayItems = useMemo(() => {
        const existingIds = new Set(analysis.items.map((i) => String(i.id)));
        const extras = analysis.dormantOutOfStock
            .filter((d) => extraIncludedIds[d.id] && !existingIds.has(String(d.id)))
            .map((d) => {
                existingIds.add(String(d.id));
                return {
                    ...d,
                    coverageDays: null,
                    urgency: 'urgent',
                    isManualDormant: true,
                };
            });
        const manuals = manualItems
            .filter((m) => m && m.id && !existingIds.has(String(m.id)))
            .map((m) => ({
                ...m,
                urgency: 'manual',
            }));
        return [...manuals, ...analysis.items, ...extras];
    }, [analysis, extraIncludedIds, manualItems]);

    const manualCatalogSuggestions = useMemo(() => {
        const q = manualQuery.trim().toLowerCase();
        if (q.length < 2) return [];
        const alreadyInList = new Set(allDisplayItems.map((i) => String(i.id)));
        return (Array.isArray(products) ? products : [])
            .filter((p) => p && !alreadyInList.has(String(p.id)))
            .filter((p) => String(p.name || '').toLowerCase().includes(q))
            .slice(0, 5);
    }, [manualQuery, products, allDisplayItems]);

    const filteredItems = useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return allDisplayItems;
        return allDisplayItems.filter((it) => String(it.name || '').toLowerCase().includes(q));
    }, [allDisplayItems, search]);

    const pendingItems = useMemo(
        () => filteredItems.filter((it) => !purchasedIds[it.id]),
        [filteredItems, purchasedIds],
    );
    const purchasedItems = useMemo(
        () => filteredItems.filter((it) => Boolean(purchasedIds[it.id])),
        [filteredItems, purchasedIds],
    );
    const allPendingItems = useMemo(
        () => allDisplayItems.filter((it) => !purchasedIds[it.id]),
        [allDisplayItems, purchasedIds],
    );
    const totalPurchasedCount = allDisplayItems.length - allPendingItems.length;

    const triggerUndoToast = (item) => {
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setUndoToast({ id: item.id, name: item.name });
        undoTimerRef.current = setTimeout(() => {
            setUndoToast((cur) => (cur?.id === item.id ? null : cur));
        }, 4000);
    };

    const togglePurchased = (item) => {
        const willBePurchased = !purchasedIds[item.id];
        setPurchasedIds((prev) => {
            const next = { ...prev };
            if (willBePurchased) next[item.id] = true;
            else delete next[item.id];
            return next;
        });
        if (willBePurchased) {
            triggerUndoToast(item);
        } else if (undoToast?.id === item.id) {
            setUndoToast(null);
        }
    };

    const handleUndoLast = () => {
        if (!undoToast) return;
        const targetId = undoToast.id;
        setPurchasedIds((prev) => {
            const next = { ...prev };
            delete next[targetId];
            return next;
        });
        setUndoToast(null);
    };

    const addManualNote = (e) => {
        e?.preventDefault?.();
        const clean = manualQuery.trim();
        if (!clean) return;
        const id = `manual-${Date.now()}`;
        setManualItems((prev) => [{ id, name: clean, isManualNote: true, stock: 0, unit: 'unidad' }, ...prev]);
        setManualQuery('');
        setShowAddBox(false);
    };

    const addCatalogProduct = (prod) => {
        const stock = Number(prod.totalStock ?? prod.stock ?? 0) || 0;
        setManualItems((prev) => [
            {
                id: prod.id,
                name: prod.name,
                unit: prod.unit || 'unidad',
                stock,
                image: prod.image || null,
                imagePath: prod.raw?.image_path || null,
                coverageDays: null,
                isManualProduct: true,
            },
            ...prev.filter((m) => String(m.id) !== String(prod.id)),
        ]);
        setManualQuery('');
        setShowAddBox(false);
    };

    const removeManualItem = (id) => {
        setManualItems((prev) => prev.filter((m) => String(m.id) !== String(id)));
        setPurchasedIds((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
        });
    };

    const clearPurchased = () => {
        setPurchasedIds({});
        setUndoToast(null);
    };

    const handleCopy = async () => {
        const text = buildCleanListText(allPendingItems, accountName);
        if (!text) return;
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
            } else {
                const ta = document.createElement('textarea');
                ta.value = text;
                ta.style.position = 'fixed';
                ta.style.opacity = '0';
                document.body.appendChild(ta);
                ta.select();
                document.execCommand('copy');
                document.body.removeChild(ta);
            }
            setCopied(true);
            setTimeout(() => setCopied(false), 2500);
        } catch {
            /* sin portapapeles */
        }
    };

    const handleWhatsApp = () => {
        const text = buildCleanListText(allPendingItems, accountName);
        if (!text) return;
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    };

    const renderItemCard = (item, isPurchased) => {
        const isUrgent = item.urgency === 'urgent';
        const isManual = Boolean(item.isManualNote || item.isManualProduct);

        return (
            <li
                key={item.id}
                data-testid={`shopping-item-${item.id}`}
                className={`relative overflow-hidden rounded-2xl border bg-white dark:bg-slate-900 pl-4 pr-3 py-3 shadow-xs transition-all flex items-center gap-2 ${
                    isPurchased
                        ? 'border-emerald-200/70 dark:border-emerald-900/40 bg-emerald-50/30 dark:bg-emerald-950/10 opacity-70'
                        : 'border-slate-200/80 dark:border-slate-800'
                }`}
            >
                <div
                    className={`w-1.5 absolute left-0 top-0 bottom-0 ${
                        isPurchased
                            ? 'bg-emerald-500'
                            : isUrgent
                                ? 'bg-rose-500'
                                : isManual
                                    ? 'bg-brand'
                                    : 'bg-amber-500'
                    }`}
                    aria-hidden="true"
                />

                <button
                    type="button"
                    role="checkbox"
                    aria-checked={isPurchased}
                    onClick={() => togglePurchased(item)}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left cursor-pointer"
                >
                    <span
                        className={`w-7 h-7 rounded-xl border-2 flex items-center justify-center shrink-0 transition-colors ${
                            isPurchased
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-950'
                        }`}
                        aria-hidden="true"
                    >
                        {isPurchased && <Check size={16} strokeWidth={3} />}
                    </span>

                    <SmartImage
                        src={item.image}
                        product={{ image: item.image, image_path: item.imagePath }}
                        alt=""
                        className="w-10 h-10 rounded-xl object-cover bg-slate-100 dark:bg-slate-800 shrink-0"
                        fallbackIcon={
                            <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center shrink-0">
                                <Package size={16} />
                            </div>
                        }
                    />

                    <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <p className={`font-black text-xs sm:text-sm uppercase leading-snug break-words ${
                                isPurchased
                                    ? 'line-through text-slate-400 dark:text-slate-500'
                                    : 'text-slate-800 dark:text-white'
                            }`}>
                                {item.name}
                            </p>
                            {isPurchased ? (
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 shrink-0">
                                    Comprado
                                </span>
                            ) : isManual ? (
                                <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-brand-light text-brand shrink-0">
                                    Manual
                                </span>
                            ) : (
                                <span className={`text-[10px] font-black uppercase px-2 py-0.5 rounded-full shrink-0 ${
                                    isUrgent
                                        ? 'bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-300'
                                        : 'bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                                }`}>
                                    {isUrgent ? 'Urgente' : 'Por acabarse'}
                                </span>
                            )}
                        </div>
                        <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            {formatRemainingText(item)}
                        </p>
                    </div>
                </button>

                {isManual && (
                    <button
                        type="button"
                        aria-label={`Quitar ${item.name}`}
                        onClick={() => removeManualItem(item.id)}
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 shrink-0 cursor-pointer"
                    >
                        <X size={15} />
                    </button>
                )}
            </li>
        );
    };

    return (
        <div className="space-y-3 pb-10" data-testid="supervisor-shopping-panel">
            {/* Cabecera limpia: pendientes + + Agregar + WhatsApp / Copiar */}
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                        <h2 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-1.5">
                            <ShoppingCart size={16} className="text-brand shrink-0" />
                            <span>Lista de compra</span>
                        </h2>
                        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                            {allPendingItems.length === 0 && allDisplayItems.length > 0
                                ? '¡Listo! Ya marcaste todo como comprado hoy.'
                                : `${allPendingItems.length} por comprar${totalPurchasedCount > 0 ? ` · ${totalPurchasedCount} comprado${totalPurchasedCount === 1 ? '' : 's'}` : ''}`}
                        </p>
                    </div>
                    <button
                        type="button"
                        data-testid="shopping-add-manual-toggle"
                        onClick={() => setShowAddBox((v) => !v)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-brand/10 hover:bg-brand/20 text-brand px-3 py-2 text-xs font-black shrink-0 cursor-pointer"
                    >
                        {showAddBox ? <X size={14} /> : <Plus size={14} />}
                        <span>{showAddBox ? 'Cerrar' : 'Agregar'}</span>
                    </button>
                </div>

                {showAddBox && (
                    <form onSubmit={addManualNote} className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800" data-testid="shopping-add-manual-form">
                        <div className="flex gap-2">
                            <input
                                autoFocus
                                type="text"
                                value={manualQuery}
                                onChange={(e) => setManualQuery(e.target.value)}
                                placeholder="Escribe un producto o nota (ej. Bolsas negras)…"
                                data-testid="shopping-add-manual-input"
                                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950 px-3 py-2 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand"
                            />
                            <button
                                type="submit"
                                disabled={!manualQuery.trim()}
                                data-testid="shopping-add-manual-submit"
                                className="px-4 py-2 rounded-xl bg-brand hover:bg-brand-dark disabled:opacity-40 text-white text-xs font-black shrink-0 cursor-pointer"
                            >
                                Sumar
                            </button>
                        </div>
                        {manualCatalogSuggestions.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {manualCatalogSuggestions.map((p) => (
                                    <button
                                        key={p.id}
                                        type="button"
                                        onClick={() => addCatalogProduct(p)}
                                        className="px-2.5 py-1.5 rounded-xl bg-slate-100 hover:bg-brand/10 hover:text-brand dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                                    >
                                        + {p.name} ({p.totalStock ?? 0})
                                    </button>
                                ))}
                            </div>
                        )}
                    </form>
                )}

                {allPendingItems.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            data-testid="shopping-whatsapp-btn"
                            onClick={handleWhatsApp}
                            className="flex-1 min-h-11 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-black flex items-center justify-center gap-2 shadow-sm cursor-pointer"
                        >
                            <MessageCircle size={16} />
                            <span>Enviar lista por WhatsApp</span>
                        </button>
                        <button
                            type="button"
                            data-testid="shopping-copy-btn"
                            onClick={handleCopy}
                            className="min-h-11 px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs sm:text-sm font-black flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                            {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                            <span>{copied ? '¡Copiada!' : 'Copiar'}</span>
                        </button>
                    </div>
                )}
            </div>

            {allDisplayItems.length > 5 && (
                <div className="relative">
                    <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="search"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Buscar en la lista de compra…"
                        className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 py-2.5 text-sm font-semibold text-slate-800 dark:text-white outline-none focus:border-brand"
                    />
                </div>
            )}

            {/* Pendientes arriba */}
            {pendingItems.length > 0 ? (
                <ul className="space-y-2" data-testid="shopping-items-list">
                    {pendingItems.map((item) => renderItemCard(item, false))}
                </ul>
            ) : allDisplayItems.length === 0 ? (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-8 text-center space-y-2" data-testid="shopping-empty">
                    <div className="w-12 h-12 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 mx-auto flex items-center justify-center">
                        <ShoppingCart size={22} />
                    </div>
                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Todo bien surtido!</p>
                    <p className="text-xs text-slate-500">
                        Ningún producto con ventas recientes se acaba en los próximos 7 días.
                    </p>
                </div>
            ) : (
                <div className="rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 p-5 text-center space-y-1">
                    <p className="text-sm font-black text-emerald-800 dark:text-emerald-300">¡Compra completada!</p>
                    <p className="text-xs text-emerald-700/80 dark:text-emerald-400">
                        No te queda ningún artículo pendiente por marcar hoy.
                    </p>
                </div>
            )}

            {/* Acordeón separado para los ya comprados */}
            {purchasedItems.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5 space-y-2.5" data-testid="shopping-purchased-section">
                    <div className="flex items-center justify-between gap-2">
                        <button
                            type="button"
                            onClick={() => setShowPurchased((v) => !v)}
                            aria-expanded={showPurchased}
                            className="flex-1 flex items-center gap-2 text-left cursor-pointer"
                        >
                            <span className="text-xs font-black text-emerald-700 dark:text-emerald-300">
                                Comprados hoy ({purchasedItems.length})
                            </span>
                            <ChevronDown size={15} className={`text-slate-400 transition-transform ${showPurchased ? 'rotate-180' : ''}`} />
                        </button>
                        <button
                            type="button"
                            onClick={clearPurchased}
                            data-testid="shopping-clear-purchased"
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 px-2.5 py-1 text-[11px] font-black text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                        >
                            <RotateCcw size={11} />
                            <span>Desmarcar</span>
                        </button>
                    </div>
                    {showPurchased && (
                        <ul className="space-y-2">
                            {purchasedItems.map((item) => renderItemCard(item, true))}
                        </ul>
                    )}
                </div>
            )}

            {/* Productos en 0 sin ventas recientes (apartados para no ensuciar la lista) */}
            {analysis.dormantOutOfStock.length > 0 && (
                <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-100 dark:border-slate-800 p-3.5">
                    <button
                        type="button"
                        onClick={() => setShowDormant((v) => !v)}
                        aria-expanded={showDormant}
                        className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
                    >
                        <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                            Ver {analysis.dormantOutOfStock.length} producto{analysis.dormantOutOfStock.length === 1 ? '' : 's'} en 0 sin ventas recientes
                        </span>
                        <ChevronDown size={15} className={`text-slate-400 transition-transform ${showDormant ? 'rotate-180' : ''}`} />
                    </button>
                    {showDormant && (
                        <ul className="divide-y divide-slate-100 dark:divide-slate-800 mt-2.5">
                            {analysis.dormantOutOfStock.slice(0, 30).map((d) => {
                                const added = Boolean(extraIncludedIds[d.id]);
                                return (
                                    <li key={d.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                                        <span className="font-bold text-slate-700 dark:text-slate-200 truncate">{d.name}</span>
                                        <button
                                            type="button"
                                            onClick={() => setExtraIncludedIds((prev) => ({ ...prev, [d.id]: !prev[d.id] }))}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-black shrink-0 cursor-pointer ${
                                                added
                                                    ? 'bg-emerald-50 text-emerald-700'
                                                    : 'bg-slate-100 hover:bg-brand/10 hover:text-brand text-slate-600'
                                            }`}
                                        >
                                            {added ? 'En lista' : '+ Agregar'}
                                        </button>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </div>
            )}

            {/* Barrita flotante de Deshacer (4 segundos) ante toques accidentales */}
            {undoToast && (
                <div
                    role="status"
                    data-testid="shopping-undo-toast"
                    className="fixed bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 z-50 w-[min(92vw,420px)] rounded-2xl bg-slate-900 text-white px-4 py-3 shadow-2xl flex items-center justify-between gap-3"
                >
                    <span className="text-xs font-bold truncate">
                        «{undoToast.name}» marcado como comprado
                    </span>
                    <button
                        type="button"
                        onClick={handleUndoLast}
                        data-testid="shopping-undo-btn"
                        className="px-3 py-1.5 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black shrink-0 cursor-pointer"
                    >
                        Deshacer
                    </button>
                </div>
            )}
        </div>
    );
}
