import { memo } from 'react';
import { mulR, round2, subR } from '../../../../utils/dinero';
import CasheaIcon from '../../../CasheaIcon';

// Porcentajes oficiales Club Cashea Más (cashea.app):
// N1 = 60%, N2 = 50%, N3–N6 estándar = 40%, más promos de comercio (25%, 20%, 0%).
const CASHEA_PRESETS = [
    { pct: 60, sub: 'Nivel 1', levels: [1] },
    { pct: 50, sub: 'Nivel 2', levels: [2] },
    { pct: 40, sub: 'Nivel 3+', levels: [3, 4, 5, 6] },
    { pct: 25, sub: 'Promo', levels: [] },
    { pct: 20, sub: 'Promo', levels: [] },
    { pct: 0, sub: 'Sin inicial', levels: [] },
];

const fmtBs = (n) => round2(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * CasheaPanel — Bloque de financiamiento Cashea en la zona de cobro POS.
 * - Siempre visible si Cashea está habilitado en el negocio (nunca desaparece en silencio).
 * - Botones táctiles (44px) con porcentaje + Nivel (N1–N6).
 * - Muestra la inicial en USD y Bs para cantársela directo al cliente.
 */
function CasheaPanel({
    casheaEnabled,
    casheaMeetsMinimum,
    casheaMinAmount = 0,
    hasCustomer,
    customerCasheaLevel = null,
    casheaActive,
    setCasheaActive,
    casheaPercent,
    setCasheaPercent,
    casheaCustomInitialUsd = '',
    setCasheaCustomInitialUsd,
    casheaAmountUsd,
    totalUSD,
    tasaSegura,
}) {
    if (!casheaEnabled) return null;

    const canActivate = hasCustomer && casheaMeetsMinimum;
    const isCustomInitial = String(casheaCustomInitialUsd ?? '').trim() !== '';
    const inicialUsd = round2(Math.max(0, subR(totalUSD, casheaAmountUsd)));
    const inicialBs = tasaSegura > 0 ? round2(mulR(inicialUsd, tasaSegura)) : 0;

    return (
        <div
            data-testid="pos-cashea-panel"
            className={`rounded-xl border transition-all ${
                casheaActive
                    ? 'p-3 bg-purple-50/90 dark:bg-purple-950/25 border-purple-300 dark:border-purple-800/60 space-y-2.5'
                    : canActivate
                        ? 'px-3 py-1.5 bg-purple-50/50 dark:bg-purple-950/15 border-purple-200/80 dark:border-purple-900/40'
                        : 'px-3 py-2 bg-slate-100/70 dark:bg-slate-800/40 border-slate-200/80 dark:border-slate-800'
            }`}
        >
            <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                    <CasheaIcon size={18} />
                    <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                            <span className={`font-extrabold text-xs uppercase tracking-wide ${
                                canActivate ? 'text-purple-900 dark:text-purple-200' : 'text-slate-500 dark:text-slate-400'
                            }`}>
                                Cashea
                            </span>
                            {customerCasheaLevel && canActivate && (
                                <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-900/50 text-purple-700 dark:text-purple-300 leading-none">
                                    Nivel {customerCasheaLevel}
                                </span>
                            )}
                        </div>
                        {!hasCustomer && (
                            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-tight mt-0.5">
                                Elige un cliente arriba para activar Cashea
                            </p>
                        )}
                        {hasCustomer && !casheaMeetsMinimum && (
                            <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-400 leading-tight mt-0.5">
                                Compra mínima de ${round2(casheaMinAmount).toFixed(2)} para Cashea
                            </p>
                        )}
                    </div>
                </div>

                <button
                    type="button"
                    role="switch"
                    aria-checked={casheaActive}
                    aria-label="Activar Cashea"
                    disabled={!canActivate}
                    onClick={() => canActivate && setCasheaActive(!casheaActive)}
                    className={`min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1 shrink-0 select-none focus:outline-none transition-transform ${
                        canActivate ? 'cursor-pointer active:scale-95' : 'opacity-40 cursor-not-allowed'
                    }`}
                >
                    <span className={`relative inline-flex h-6 w-11 items-center rounded-full p-0.5 transition-colors duration-200 ease-in-out ${
                        casheaActive ? 'bg-purple-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}>
                        <span className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow ring-0 transition duration-200 ease-in-out ${
                            casheaActive ? 'translate-x-5' : 'translate-x-0'
                        }`} />
                    </span>
                </button>
            </div>

            {casheaActive && canActivate && (
                <div className="space-y-2.5 animate-in slide-in-from-top-1 duration-200">
                    <div>
                        <span className="block text-[11px] font-bold text-purple-800 dark:text-purple-300 mb-1.5">
                            Cuota inicial (estándar o promo)
                        </span>
                        <div className="grid grid-cols-3 gap-1.5">
                            {CASHEA_PRESETS.map(({ pct, sub, levels }) => {
                                const isSelected = !isCustomInitial && casheaPercent === pct;
                                const isClientLevel = levels.includes(Number(customerCasheaLevel));
                                return (
                                    <button
                                        key={pct}
                                        type="button"
                                        aria-pressed={isSelected}
                                        onClick={() => {
                                            setCasheaCustomInitialUsd?.('');
                                            setCasheaPercent(pct);
                                        }}
                                        className={`min-h-[44px] px-2 py-1.5 rounded-xl flex flex-col items-center justify-center leading-tight transition-all active:scale-95 ${
                                            isSelected
                                                ? 'bg-purple-600 text-white shadow-sm ring-2 ring-purple-600/30'
                                                : isClientLevel
                                                    ? 'bg-purple-100/80 dark:bg-purple-900/40 text-purple-900 dark:text-purple-200 border-2 border-purple-400 dark:border-purple-600'
                                                    : 'bg-white dark:bg-slate-800 text-purple-800 dark:text-purple-200 border border-purple-200 dark:border-purple-900/50 hover:bg-purple-100/70 dark:hover:bg-purple-900/30'
                                        }`}
                                    >
                                        <span className="text-sm font-black tabular-nums">{pct}%</span>
                                        <span className={`text-[10px] font-bold ${isSelected ? 'text-purple-100' : 'text-purple-500 dark:text-purple-400'}`}>
                                            {sub}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {/* Inicial flexible / línea parcial: monto exacto que muestra la app del cliente */}
                    {setCasheaCustomInitialUsd && (
                        <div className="flex items-center gap-2">
                            <label className="text-[11px] font-bold text-purple-800 dark:text-purple-300 shrink-0">
                                Inicial exacta ($):
                            </label>
                            <div className="relative flex-1">
                                <input
                                    type="number"
                                    inputMode="decimal"
                                    min={0}
                                    max={totalUSD}
                                    step="0.01"
                                    data-testid="cashea-custom-initial"
                                    value={casheaCustomInitialUsd}
                                    onChange={(e) => setCasheaCustomInitialUsd(e.target.value)}
                                    placeholder={`Ej. ${inicialUsd.toFixed(2)} (opcional)`}
                                    className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-800/70 text-xs font-bold text-slate-800 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-purple-500/30 tabular-nums"
                                />
                            </div>
                            {isCustomInitial && (
                                <button
                                    type="button"
                                    onClick={() => setCasheaCustomInitialUsd('')}
                                    className="text-[11px] font-bold text-purple-700 dark:text-purple-300 hover:underline shrink-0"
                                >
                                    Usar %
                                </button>
                            )}
                        </div>
                    )}

                    <div className="p-2.5 bg-white dark:bg-slate-900 border border-purple-200/80 dark:border-purple-900/40 rounded-xl space-y-1.5 text-xs">
                        <div className="flex items-baseline justify-between gap-2">
                            <span className="font-semibold text-slate-600 dark:text-slate-400">Paga hoy (Inicial):</span>
                            <div className="text-right tabular-nums">
                                <span className="font-black text-sm text-slate-900 dark:text-white">
                                    ${inicialUsd.toFixed(2)}
                                </span>
                                {tasaSegura > 0 && (
                                    <span className="ml-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                        · Bs {fmtBs(inicialBs)}
                                    </span>
                                )}
                            </div>
                        </div>
                        <div className="flex items-baseline justify-between gap-2 pt-1 border-t border-purple-100 dark:border-purple-900/30">
                            <span className="font-semibold text-slate-600 dark:text-slate-400">Financiado Cashea:</span>
                            <span className="font-black text-sm text-purple-700 dark:text-purple-300 tabular-nums">
                                ${round2(casheaAmountUsd).toFixed(2)}
                            </span>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default memo(CasheaPanel);
