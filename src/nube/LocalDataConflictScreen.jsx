/**
 * Pantalla de confirmación cuando una PC trae productos o datos locales previos
 * al vincularse o abrir sesión contra una Caja Principal.
 *
 * Evita que inventarios viejos (p. ej. de otro negocio) se absorban solos en el
 * inventario general: el usuario elige explícitamente entre:
 *   1) Usar solo lo de la Caja Principal (recomendado, preseleccionado)
 *   2) Fusionar ambos inventarios
 */
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Layers, Loader2, Server, ShieldAlert } from 'lucide-react';
import { NubeError, NubeShell } from './NubeScreens';

export default function LocalDataConflictScreen({
    conflict,
    busy = false,
    error = null,
    onResolve,
    onChangeLanServer,
}) {
    const [choice, setChoice] = useState('primary_only'); // 'primary_only' | 'merge'
    const accountName = conflict?.accountName || 'Caja Principal';
    const localOnly = Number(conflict?.localOnlyProductsCount) || 0;
    const localTotal = Number(conflict?.localProductsCount) || 0;
    const serverCount = Number(conflict?.serverProductsCount) || 0;
    const customersCount = Number(conflict?.localCustomersCount) || 0;
    const suppliersCount = Number(conflict?.localSuppliersCount) || 0;
    const sampleNames = Array.isArray(conflict?.sampleNames) ? conflict.sampleNames : [];

    const extraParts = [];
    if (customersCount > 0) extraParts.push(`${customersCount} cliente${customersCount === 1 ? '' : 's'}`);
    if (suppliersCount > 0) extraParts.push(`${suppliersCount} proveedor${suppliersCount === 1 ? '' : 'es'}`);

    return (
        <NubeShell
            title="Esta PC tiene datos guardados"
            subtitle={`Antes de sincronizar con ${accountName}, confirma qué quieres hacer con lo que ya estaba guardado en este equipo.`}
            wide
        >
            <NubeError message={error} />

            {/* Comparativa rápida */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5">
                <div className="rounded-2xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/70 dark:bg-amber-950/30 p-4">
                    <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 text-xs font-black uppercase tracking-wide mb-1.5">
                        <AlertTriangle size={14} /> En esta PC (locales)
                    </div>
                    <p className="text-2xl font-black text-slate-800 dark:text-white leading-none">
                        {localOnly > 0 ? localOnly : localTotal}{' '}
                        <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                            producto{(localOnly || localTotal) === 1 ? '' : 's'}
                        </span>
                    </p>
                    {extraParts.length > 0 && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                            Además: {extraParts.join(' y ')}
                        </p>
                    )}
                    {sampleNames.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5">
                            {sampleNames.map((name, idx) => (
                                <span
                                    key={`${name}-${idx}`}
                                    className="inline-block max-w-full truncate rounded-full bg-white/90 dark:bg-slate-900 border border-amber-200/80 dark:border-amber-800/60 px-2.5 py-0.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                >
                                    {name}
                                </span>
                            ))}
                        </div>
                    )}
                </div>

                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-4 flex flex-col justify-between">
                    <div>
                        <div className="flex items-center gap-2 text-brand dark:text-teal-300 text-xs font-black uppercase tracking-wide mb-1.5">
                            <Server size={14} /> En {accountName}
                        </div>
                        <p className="text-2xl font-black text-slate-800 dark:text-white leading-none">
                            {serverCount}{' '}
                            <span className="text-sm font-bold text-slate-500 dark:text-slate-400">
                                producto{serverCount === 1 ? '' : 's'}
                            </span>
                        </p>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-2.5">
                        Inventario oficial que comparten todas las cajas conectadas a este negocio.
                    </p>
                </div>
            </div>

            {/* Opciones de resolución */}
            <div className="space-y-3 mb-5" role="radiogroup" aria-label="Cómo resolver los datos locales">
                <button
                    type="button"
                    role="radio"
                    aria-checked={choice === 'primary_only'}
                    disabled={busy}
                    data-testid="conflict-choice-primary-only"
                    onClick={() => setChoice('primary_only')}
                    className={`w-full text-left rounded-2xl border-2 p-4 transition-all cursor-pointer disabled:opacity-60 ${
                        choice === 'primary_only'
                            ? 'border-brand bg-brand/5 dark:bg-brand/15 shadow-sm'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                >
                    <div className="flex items-start gap-3">
                        <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                            choice === 'primary_only'
                                ? 'border-brand bg-brand text-white'
                                : 'border-slate-300 dark:border-slate-600'
                        }`}>
                            {choice === 'primary_only' && <CheckCircle2 size={14} />}
                        </div>
                        <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                                <span className="font-black text-slate-800 dark:text-white text-sm">
                                    Usar solo lo de la Caja Principal
                                </span>
                                <span className="rounded-full bg-brand/15 text-brand dark:text-teal-300 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide">
                                    Recomendado
                                </span>
                            </div>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                Limpia los datos viejos guardados en esta PC y descarga únicamente el inventario real de{' '}
                                <strong>{accountName}</strong>. Úsalo si estos productos eran de otro negocio o pruebas viejas.
                            </p>
                        </div>
                    </div>
                </button>

                <button
                    type="button"
                    role="radio"
                    aria-checked={choice === 'merge'}
                    disabled={busy}
                    data-testid="conflict-choice-merge"
                    onClick={() => setChoice('merge')}
                    className={`w-full text-left rounded-2xl border-2 p-4 transition-all cursor-pointer disabled:opacity-60 ${
                        choice === 'merge'
                            ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 shadow-sm'
                            : 'border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600'
                    }`}
                >
                    <div className="flex items-start gap-3">
                        <div className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                            choice === 'merge'
                                ? 'border-amber-500 bg-amber-500 text-white'
                                : 'border-slate-300 dark:border-slate-600'
                        }`}>
                            {choice === 'merge' && <Layers size={12} />}
                        </div>
                        <div className="min-w-0 flex-1">
                            <span className="font-black text-slate-800 dark:text-white text-sm">
                                Fusionar ambos inventarios
                            </span>
                            <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                                Conserva los datos de esta PC y los suma al inventario general de{' '}
                                <strong>{accountName}</strong> al entrar como Dueño o Administrador.
                            </p>
                        </div>
                    </div>
                </button>
            </div>

            {choice === 'merge' && (
                <div
                    role="alert"
                    data-testid="conflict-merge-warning"
                    className="mb-5 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5"
                >
                    <ShieldAlert size={16} className="shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                    <span>
                        <strong>Atención:</strong> los productos locales de esta PC se añadirán al inventario general
                        y aparecerán en todas las cajas conectadas.
                    </span>
                </div>
            )}

            <div className="space-y-2.5">
                <button
                    type="button"
                    disabled={busy}
                    data-testid="conflict-confirm-btn"
                    onClick={() => onResolve?.(choice)}
                    className={`w-full rounded-[12px] disabled:opacity-50 text-white font-black py-3 min-h-[48px] flex items-center justify-center gap-2 transition-all shadow-md active:scale-[0.99] cursor-pointer ${
                        choice === 'merge'
                            ? 'bg-amber-600 hover:bg-amber-700 shadow-amber-600/20'
                            : 'bg-brand hover:bg-brand-dark shadow-brand/20'
                    }`}
                >
                    {busy ? (
                        <>
                            <Loader2 size={18} className="animate-spin" /> Aplicando…
                        </>
                    ) : choice === 'primary_only' ? (
                        'Limpiar esta PC y usar la Caja Principal'
                    ) : (
                        'Confirmar y fusionar ambos inventarios'
                    )}
                </button>

                {onChangeLanServer && (
                    <button
                        type="button"
                        disabled={busy}
                        onClick={onChangeLanServer}
                        className="w-full rounded-[12px] border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 font-bold py-2.5 text-xs hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                    >
                        Cancelar y cambiar dirección de la Caja Principal
                    </button>
                )}
            </div>
        </NubeShell>
    );
}
