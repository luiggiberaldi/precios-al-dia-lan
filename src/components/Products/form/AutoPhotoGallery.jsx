import React, { useEffect, useState } from 'react';
import { Sparkles, Globe, Search, X, Loader2, WifiOff } from 'lucide-react';

/**
 * AutoPhotoGallery — Galería unificada de opciones de foto automática para Caja y Supervisor.
 * Incluye:
 *  - Mini buscador para probar otras palabras sin cambiar el nombre real del producto
 *  - Botón «Buscar más en internet» para forzar búsqueda en tiendas venezolanas y web
 *  - Bloqueo anti doble toque y estado «Guardando...» al elegir una miniatura
 *  - Aviso claro si las miniaturas fallan al cargar o si no hay internet
 */
export default function AutoPhotoGallery({
    productName = '',
    barcode = '',
    matches = [],
    isSearching = false,
    selectingUri = '',
    onSearch,
    onSelect,
    onClose,
}) {
    const [customQuery, setCustomQuery] = useState(productName);
    const [brokenUrls, setBrokenUrls] = useState(() => new Set());
    const [loadedUrls, setLoadedUrls] = useState(() => new Set());
    const [directFallbackUrls, setDirectFallbackUrls] = useState(() => new Set());
    const [lastForcedWeb, setLastForcedWeb] = useState(false);

    useEffect(() => {
        setBrokenUrls((prev) => (prev.size === 0 ? prev : new Set()));
        setLoadedUrls((prev) => (prev.size === 0 ? prev : new Set()));
        setDirectFallbackUrls((prev) => (prev.size === 0 ? prev : new Set()));
    }, [matches]);

    useEffect(() => {
        if (!matches.length) {
            setCustomQuery(productName || '');
            setLastForcedWeb(false);
        }
    }, [productName, matches.length]);

    if (!Array.isArray(matches) || matches.length === 0) return null;

    const visibleMatches = matches.filter((m) => m && !brokenUrls.has(m.previewUrl || m.dataUri));
    const isBusy = isSearching || Boolean(selectingUri);
    const isOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    const triggerSearch = (forceWeb = false) => {
        if (typeof onSearch !== 'function' || isBusy) return;
        const q = (customQuery || productName || '').trim();
        setLastForcedWeb(forceWeb);
        onSearch(q, { barcode, forceWeb });
    };

    return (
        <div
            data-testid="auto-photo-gallery"
            className="bg-surface-50 dark:bg-surface-800/50 border border-brand/25 dark:border-brand/35 rounded-2xl p-3 space-y-2.5 select-none"
        >
            {/* Cabecera */}
            <div className="flex justify-between items-center gap-2">
                <span className="text-[11px] font-black text-brand-dark dark:text-brand uppercase tracking-wider flex items-center gap-1.5">
                    <Sparkles size={13} aria-hidden="true" />
                    <span>
                        {visibleMatches.length > 0
                            ? `Elige la foto correcta (${visibleMatches.length})`
                            : 'No se pudieron cargar las miniaturas'}
                    </span>
                </span>
                <button
                    type="button"
                    onClick={() => onClose?.()}
                    disabled={Boolean(selectingUri)}
                    aria-label="Cerrar sugerencias de foto"
                    className="min-h-[44px] min-w-[44px] px-2.5 rounded-xl text-[11px] font-extrabold text-surface-500 hover:text-surface-800 dark:hover:text-surface-100 hover:bg-surface-200/60 dark:hover:bg-surface-700/60 flex items-center justify-center gap-1 cursor-pointer transition-colors disabled:opacity-50"
                >
                    <X size={14} aria-hidden="true" />
                    <span>Cerrar</span>
                </button>
            </div>

            {/* Mini buscador para refinar sin dañar el nombre del producto */}
            {typeof onSearch === 'function' && (
                <div className="flex gap-2 items-center">
                    <div className="relative flex-1 min-w-0">
                        <Search
                            size={14}
                            aria-hidden="true"
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-surface-400 pointer-events-none"
                        />
                        <input
                            type="text"
                            value={customQuery}
                            onChange={(e) => setCustomQuery(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                    e.preventDefault();
                                    triggerSearch(lastForcedWeb);
                                }
                            }}
                            placeholder="Probar otras palabras (ej: Harina Pan)"
                            aria-label="Buscar foto con otras palabras"
                            className="w-full min-h-[44px] pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 text-xs font-bold text-surface-800 dark:text-white outline-none focus-visible:ring-2 focus-visible:ring-brand/50"
                        />
                    </div>
                    <button
                        type="button"
                        onClick={() => triggerSearch(false)}
                        disabled={isBusy}
                        className="min-h-[44px] px-3 rounded-xl bg-brand/10 hover:bg-brand/20 text-brand-dark dark:text-brand border border-brand/30 text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 shrink-0"
                    >
                        {isSearching ? <Loader2 size={14} className="animate-spin" /> : <Search size={14} aria-hidden="true" />}
                        <span>Buscar</span>
                    </button>
                </div>
            )}

            {/* Tira de miniaturas o estado de error honesto */}
            {visibleMatches.length > 0 ? (
                <div className="flex gap-2.5 overflow-x-auto pb-1.5 items-stretch">
                    {visibleMatches.map((m) => {
                        const previewKey = m.previewUrl || m.dataUri;
                        const isPickingThis = selectingUri === m.dataUri;
                        const rawProvider = m.provider || (m.source === 'cloud' ? 'Catálogo' : 'Web');
                        const badgeLabel = m.source === 'local'
                            ? 'Local'
                            : (rawProvider === 'OpenFoodFacts' ? 'Web' : rawProvider);
                        const badgeStyle = m.source === 'local'
                            ? 'bg-emerald-100 dark:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300'
                            : 'bg-brand/15 dark:bg-brand/25 text-brand-dark dark:text-brand';

                        return (
                            <button
                                key={previewKey}
                                type="button"
                                disabled={isBusy}
                                onClick={() => onSelect?.(m.dataUri)}
                                className="flex-shrink-0 w-32 min-h-[128px] bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 rounded-xl p-2 cursor-pointer hover:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/50 transition-colors flex flex-col items-center justify-between gap-1.5 text-center relative disabled:opacity-60 disabled:cursor-wait"
                            >
                                <div className="w-full flex justify-end">
                                    <span
                                        className={`px-1.5 py-0.5 rounded-md text-[8px] font-black uppercase leading-none truncate max-w-full ${badgeStyle}`}
                                    >
                                        {badgeLabel}
                                    </span>
                                </div>
                                <div className="w-20 h-20 rounded-xl overflow-hidden bg-white border border-slate-100 dark:border-slate-800 flex items-center justify-center shrink-0 relative">
                                    {!loadedUrls.has(previewKey) && (
                                        <div className="absolute inset-0 bg-slate-100/80 dark:bg-slate-800/70 animate-pulse flex items-center justify-center">
                                            <Loader2 size={16} className="animate-spin text-slate-400" />
                                        </div>
                                    )}
                                    <img
                                        src={directFallbackUrls.has(previewKey) ? m.dataUri : previewKey}
                                        referrerPolicy="no-referrer"
                                        className={`w-full h-full object-contain p-1 bg-white transition-opacity duration-150 ${loadedUrls.has(previewKey) ? 'opacity-100' : 'opacity-0'}`}
                                        style={{ color: 'transparent' }}
                                        alt=""
                                        loading="eager"
                                        onLoad={(e) => {
                                            if (e.currentTarget.naturalWidth > 0) {
                                                setLoadedUrls((prev) => {
                                                    if (prev.has(previewKey)) return prev;
                                                    const next = new Set(prev);
                                                    next.add(previewKey);
                                                    return next;
                                                });
                                            }
                                        }}
                                        onError={() => {
                                            // Si falla el proxy, intentar la URL directa HTTPS antes de ocultar la opción
                                            if (
                                                !directFallbackUrls.has(previewKey)
                                                && m.dataUri
                                                && m.dataUri !== previewKey
                                                && /^https?:\/\//i.test(String(m.dataUri))
                                            ) {
                                                setDirectFallbackUrls((prev) => {
                                                    const next = new Set(prev);
                                                    next.add(previewKey);
                                                    return next;
                                                });
                                                return;
                                            }
                                            setBrokenUrls((prev) => {
                                                if (prev.has(previewKey)) return prev;
                                                const next = new Set(prev);
                                                next.add(previewKey);
                                                return next;
                                            });
                                        }}
                                    />
                                    {isPickingThis && (
                                        <div className="absolute inset-0 bg-black/55 flex flex-col items-center justify-center text-white text-[9px] font-black gap-1">
                                            <Loader2 size={16} className="animate-spin" />
                                            <span>Guardando</span>
                                        </div>
                                    )}
                                </div>
                                <span className="text-[10px] font-bold text-surface-700 dark:text-surface-200 leading-tight line-clamp-2 w-full">
                                    {m.title}
                                </span>
                            </button>
                        );
                    })}
                </div>
            ) : (
                <div className="rounded-xl bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-700 p-3 text-center space-y-2">
                    <p className="text-xs font-bold text-surface-600 dark:text-surface-300">
                        Estas fotos externas no respondieron. Puedes probar con otras palabras o buscar de nuevo en internet.
                    </p>
                </div>
            )}

            {/* Pie: botón «Buscar más en internet» o aviso sin internet */}
            {typeof onSearch === 'function' && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    {isOffline ? (
                        <span className="text-[11px] font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                            <WifiOff size={13} aria-hidden="true" />
                            <span>Sin internet: mostrando solo fotos guardadas en el equipo</span>
                        </span>
                    ) : (
                        <button
                            type="button"
                            data-testid="auto-photo-force-web-btn"
                            disabled={isBusy}
                            onClick={() => triggerSearch(true)}
                            className="min-h-[44px] px-3.5 rounded-xl bg-white dark:bg-surface-900 hover:bg-brand/10 border border-brand/35 text-brand-dark dark:text-brand text-xs font-black flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50"
                        >
                            {isSearching && lastForcedWeb ? (
                                <Loader2 size={14} className="animate-spin" />
                            ) : (
                                <Globe size={14} aria-hidden="true" />
                            )}
                            <span>{lastForcedWeb ? 'Volver a buscar en internet' : 'Buscar más en internet'}</span>
                        </button>
                    )}
                </div>
            )}
        </div>
    );
}
