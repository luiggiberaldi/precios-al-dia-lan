import { memo, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle, DollarSign, Banknote, Shuffle, HandCoins, Wallet, Zap, Sparkles } from 'lucide-react';
import { round2 } from '../../../../utils/dinero';
import AvisoFondoGaveta from '../../AvisoFondoGaveta';

const fmtBs = (n) => round2(n).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * ChangeCard — «¿Cómo entregas el vuelto?» (CASO-056).
 * Cinco opciones de un toque. Solo «En $ y Bs» muestra los dos campos para
 * repartir a mano; ahí el resto puede ir a la billetera o quedarse (propina).
 * Las cuentas las hace el hook (elegirVuelto, handleVueltoDistChange…).
 * Al escribir en un campo, el otro se llena solo con lo que falta (si el cajero no lo
 * cambió a mano); «⚡ Completar» vuelve a llenar un campo con lo que falta.
 */
function ChangeCard({
    cambioUSD, tasaSegura,
    distVueltoUSD, distVueltoBS, handleVueltoDistChange, elegirVuelto, completarVuelto,
    autoCampo = null, restoLoDeja, restoABilletera, sugerido = null,
    isTipDonated, toggleTipDonated, cashKeptUsd,
    isChangeCredited, handleCreditChange, setIsChangeCredited, walletRemainderUsd,
    remainingChangeUsd, remainingChangeBs, clienteSeleccionado,
    currentFloatUsd = null, currentFloatBs = null,
    isTouch = false, onFocusField, activeField = null,
}) {
    const [mixtoAbierto, setMixtoAbierto] = useState(false);
    const usdInputRef = useRef(null);
    const usd = Math.max(0, parseFloat(distVueltoUSD) || 0);
    const bs = Math.max(0, parseFloat(distVueltoBS) || 0);
    const full = round2(cambioUSD);
    const fullBs = round2(full * tasaSegura);
    const todoEnCaja = isTipDonated && cashKeptUsd >= full - 0.009;
    const faltaRepartir = isChangeCredited ? 0 : Math.max(0, remainingChangeUsd);

    let elegida = null;
    if (mixtoAbierto) elegida = 'mixto';
    else if (todoEnCaja) elegida = 'propina';
    else if (sugerido && usd === sugerido.usdPart && bs === sugerido.bsPart && !isChangeCredited && faltaRepartir <= 0.001) elegida = 'sugerido';
    else if (isChangeCredited && usd === 0 && bs === 0 && !isTipDonated) elegida = 'billetera';
    else if (usd > 0 && bs === 0 && !isTipDonated && !isChangeCredited && faltaRepartir <= 0.001) elegida = 'usd';
    else if (bs > 0 && usd === 0 && !isTipDonated && !isChangeCredited && faltaRepartir <= 0.001) elegida = 'bs';
    else if (usd > 0 || bs > 0 || isTipDonated || isChangeCredited) elegida = 'mixto';
    const verCampos = elegida === 'mixto';

    // Al abrir «En $ y Bs» en PC, enfocar directo el campo de dólares para escribir sin un segundo clic.
    useEffect(() => {
        if (verCampos && !isTouch) {
            usdInputRef.current?.focus();
            usdInputRef.current?.select?.();
        }
    }, [verCampos, isTouch]);

    const elegir = (op) => {
        setMixtoAbierto(op === 'mixto');
        elegirVuelto(op);
    };

    const volverAOpciones = () => {
        setMixtoAbierto(false);
        elegirVuelto('mixto');
    };

    const sinCliente = !clienteSeleccionado;
    // Mejora #1: en efectivo USD no circulan monedas/centavos. «Todo en $» solo se ofrece
    // cuando el vuelto es un monto entero de dólares (ej. $5.00), evitando descuadres por $5.75.
    const isWholeUsd = full >= 1 && Math.abs(full - Math.trunc(full)) < 0.005;
    const opciones = [
        ...(sugerido ? [{ id: 'sugerido', label: `Sugerido: $${sugerido.usdPart} + Bs ${fmtBs(sugerido.bsPart)}`, Icon: Sparkles, tone: 'teal', tier: 'hero' }] : []),
        ...(isWholeUsd ? [{ id: 'usd', label: 'Todo en $', sublabel: `$${full.toFixed(2)}`, Icon: DollarSign, tone: 'emerald', tier: 'primary' }] : []),
        { id: 'bs', label: 'Todo en Bs', sublabel: `Bs ${fmtBs(fullBs)}`, Icon: Banknote, tone: 'blue', tier: 'primary' },
        { id: 'mixto', label: 'En $ y Bs', Icon: Shuffle, tone: 'slate', tier: 'secondary' },
        { id: 'propina', label: 'Lo deja (propina)', Icon: HandCoins, tone: 'amber', tier: 'secondary' },
        { id: 'billetera', label: sinCliente ? 'Billetera · elegir cliente →' : 'A su billetera', Icon: Wallet, tone: 'brand', tier: 'secondary', needsCustomer: sinCliente },
    ];
    const toneOn = {
        teal: 'bg-teal-700 border-teal-700 text-white shadow-sm',
        emerald: 'bg-emerald-600 border-emerald-600 text-white shadow-sm',
        blue: 'bg-blue-600 border-blue-600 text-white shadow-sm',
        slate: 'bg-slate-700 border-slate-700 text-white',
        amber: 'bg-amber-500 border-amber-500 text-white',
        brand: 'bg-brand border-brand text-white',
    };
    const toneOff = {
        teal: 'bg-teal-50/90 dark:bg-teal-950/40 border-teal-500 text-teal-950 dark:text-teal-100 hover:bg-teal-100/80 dark:hover:bg-teal-950/60',
        emerald: 'bg-white dark:bg-slate-900 border-emerald-300 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-50/60',
        blue: 'bg-white dark:bg-slate-900 border-blue-300 text-blue-800 dark:text-blue-300 hover:bg-blue-50/60',
        slate: 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-300',
        amber: 'bg-white/80 dark:bg-slate-900/70 border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 hover:border-amber-300',
        brand: 'bg-white/80 dark:bg-slate-900/70 border-brand/30 text-brand-dark dark:text-brand hover:border-brand/60',
    };

    const campo = (moneda) => {
        const esUsd = moneda === 'usd';
        const id = esUsd ? '__vuelto_usd' : '__vuelto_bs';
        return (
            <div className="min-w-0">
                <div className="flex items-center justify-between gap-1 mb-1">
                    <label className={`text-xs font-black ${esUsd ? 'text-emerald-800 dark:text-emerald-300' : 'text-blue-800 dark:text-blue-300'}`}>
                        {esUsd ? 'En dólares' : 'En bolívares'}
                    </label>
                    {completarVuelto && (
                        <button
                            type="button"
                            onClick={() => completarVuelto(moneda)}
                            title="Poner aquí lo que falta del vuelto"
                            aria-label={esUsd ? 'Completar el vuelto en dólares' : 'Completar el vuelto en bolívares'}
                            className={`min-h-[36px] px-2.5 rounded-[10px] border text-[11px] font-black inline-flex items-center gap-0.5 bg-white dark:bg-slate-900 active:scale-95
                                ${esUsd ? 'border-emerald-300 text-emerald-700 dark:text-emerald-300' : 'border-blue-300 text-blue-700 dark:text-blue-300'}`}
                        >
                            <Zap size={12} /> Completar
                        </button>
                    )}
                </div>
                <div className="relative">
                    <span className={`absolute left-3 top-1/2 -translate-y-1/2 text-sm font-black pointer-events-none ${esUsd ? 'text-emerald-600' : 'text-blue-600'}`}>
                        {esUsd ? '$' : 'Bs'}
                    </span>
                    <input
                        ref={esUsd ? usdInputRef : undefined}
                        type="text"
                        inputMode={isTouch ? 'none' : 'decimal'}
                        value={esUsd ? distVueltoUSD : distVueltoBS}
                        onChange={e => handleVueltoDistChange(moneda, e.target.value)}
                        onFocus={e => { e.target.select(); onFocusField && onFocusField(id); }}
                        placeholder="0"
                        aria-label={esUsd ? 'Vuelto en dólares' : 'Vuelto en bolívares'}
                        className={`w-full h-12 pl-9 ${autoCampo === moneda ? 'pr-11' : 'pr-2'} rounded-xl border-2 bg-white dark:bg-slate-900 font-black text-base outline-none transition-all ${autoCampo === moneda ? 'text-slate-500 dark:text-slate-400 italic' : 'text-slate-800 dark:text-white'}
                            ${activeField === id ? (esUsd ? 'border-emerald-500 ring-2 ring-emerald-500/20' : 'border-blue-500 ring-2 ring-blue-500/20') : (esUsd ? 'border-emerald-300' : 'border-blue-300')}`}
                    />
                    {autoCampo === moneda && (
                        <span title="Se llenó solo con lo que falta" className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-700 text-[10px] font-black text-slate-600 dark:text-slate-300 pointer-events-none">auto</span>
                    )}
                </div>
            </div>
        );
    };

    return (
        <div className="p-3.5 rounded-[16px] border-2 border-emerald-200 dark:border-emerald-800/40 bg-emerald-50 dark:bg-emerald-950/20 shadow-sm" data-testid="pos-change-card">
            {/* Cabecera: en celular muestra el monto (en PC ya está en el resumen) */}
            <div className="flex items-center justify-between gap-2">
                <div>
                    <div className="flex items-baseline gap-1.5 lg:hidden">
                        <span className="text-xs font-black uppercase text-emerald-700">Vuelto</span>
                        <span className="text-xl font-black text-emerald-700 dark:text-emerald-400">${full.toFixed(2)}</span>
                        <span className="text-xs font-bold text-emerald-600">Bs {fmtBs(full * tasaSegura)}</span>
                    </div>
                    <p className="text-sm font-black text-emerald-900 dark:text-emerald-200">
                        {verCampos ? 'Repartir vuelto en $ y Bs' : '¿Cómo entregas el vuelto?'}
                    </p>
                </div>
                {verCampos ? (
                    <button
                        type="button"
                        onClick={volverAOpciones}
                        data-testid="pos-change-back-options"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[36px] rounded-xl bg-white dark:bg-slate-900 border border-emerald-300/80 dark:border-emerald-700 text-xs font-extrabold text-emerald-800 dark:text-emerald-200 hover:bg-emerald-100/60 dark:hover:bg-emerald-950/60 active:scale-95 transition-colors cursor-pointer shrink-0"
                    >
                        <ArrowLeft size={13} /> Otras opciones
                    </button>
                ) : elegida && elegida !== 'mixto' && (
                    <span className="inline-flex items-center gap-1 text-xs font-black text-emerald-700 dark:text-emerald-300">
                        <CheckCircle size={16} /> Listo
                    </span>
                )}
            </div>

            {/* Opciones de un toque (se ocultan al entrar a «En $ y Bs» para que los campos nunca se corten abajo):
                Principal: Sugerido + Todo en Bs lado a lado en 1 fila (y Todo en $ solo si es entero).
                Secundario: En $ y Bs · Lo deja (propina) · Billetera. */}
            {!verCampos && (() => {
                const boton = ({ id, label, sublabel, Icon, tone, tier }) => {
                    const on = elegida === id;
                    const isSecondary = tier === 'secondary';
                    const isHero = tier === 'hero';
                    return (
                        <button
                            key={id}
                            type="button"
                            onClick={() => elegir(id)}
                            aria-pressed={on}
                            className={`rounded-[12px] border-2 inline-flex items-center justify-center text-center leading-tight transition-all active:scale-95 cursor-pointer
                                ${isHero
                                    ? 'min-h-[48px] px-2.5 xl:px-3 py-1.5 text-[12px] xl:text-[13px] font-black gap-1.5'
                                    : isSecondary
                                        ? 'min-h-[40px] px-2 py-1.5 text-[11px] font-bold gap-1'
                                        : 'min-h-[48px] px-2.5 xl:px-3 py-1.5 text-[12px] xl:text-[13px] font-black gap-1.5 xl:gap-2'
                                }
                                ${on ? toneOn[tone] : toneOff[tone]}`}
                        >
                            <Icon size={isSecondary ? 14 : 16} className="shrink-0" />
                            <span className="flex flex-col items-center leading-tight">
                                <span>{label}</span>
                                {sublabel && (
                                    <span className="text-[11px] xl:text-xs font-black tabular-nums opacity-95 mt-0.5">
                                        {sublabel}
                                    </span>
                                )}
                            </span>
                        </button>
                    );
                };
                const sug = opciones.find(o => o.tier === 'hero');
                const primarias = opciones.filter(o => o.tier === 'primary');
                const secundarias = opciones.filter(o => o.tier === 'secondary');
                const pairSugAndPrimary = Boolean(sug && primarias.length === 1);
                return (
                    <div className="mt-2.5 space-y-2">
                        {pairSugAndPrimary ? (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                {boton(sug)}
                                {boton(primarias[0])}
                            </div>
                        ) : (
                            <>
                                {sug && <div className="grid grid-cols-1">{boton(sug)}</div>}
                                {primarias.length > 0 && (
                                    <div className={`grid gap-2 ${primarias.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
                                        {primarias.map(boton)}
                                    </div>
                                )}
                            </>
                        )}
                        <div className="pt-1 border-t border-emerald-200/60 dark:border-emerald-800/40 grid grid-cols-3 gap-1.5">
                            {secundarias.map(boton)}
                        </div>
                    </div>
                );
            })()}

            {elegida && elegida !== 'mixto' && (() => {
                const summaryText = elegida === 'usd'
                    ? `Entregas: $${full.toFixed(2)} en efectivo`
                    : elegida === 'bs'
                        ? `Entregas: Bs ${fmtBs(fullBs)}`
                        : elegida === 'sugerido' && sugerido
                            ? `Entregas: $${sugerido.usdPart} + Bs ${fmtBs(sugerido.bsPart)}`
                            : elegida === 'propina'
                                ? `Queda en caja (propina): $${full.toFixed(2)}`
                                : `Se acredita a billetera: $${full.toFixed(2)}`;
                return (
                    <div
                        data-testid="pos-change-delivery-summary"
                        className="mt-2.5 rounded-xl bg-white/90 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-800/60 px-3 py-2 flex items-center gap-2 text-xs font-black text-emerald-800 dark:text-emerald-200 tabular-nums"
                    >
                        <CheckCircle size={15} className="shrink-0 text-emerald-600" />
                        <span>{summaryText}</span>
                    </div>
                );
            })()}

            {/* Reparto a mano: solo con «En $ y Bs» */}
            {verCampos && (
                <div className="mt-2.5">
                    <div className="grid grid-cols-2 gap-2">
                        {campo('usd')}
                        {campo('bs')}
                    </div>

                    {faltaRepartir > 0.001 ? (
                        <div className="mt-2 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-xs font-black text-amber-800 dark:text-amber-300">
                                <AlertTriangle size={14} />
                                Falta repartir ${faltaRepartir.toFixed(2)} · Bs {fmtBs(remainingChangeBs)}
                            </span>
                            <span className="text-xs font-bold text-slate-600 dark:text-slate-300">El resto:</span>
                            <button
                                type="button"
                                onClick={toggleTipDonated}
                                className="min-h-[40px] px-3 rounded-[10px] border-2 border-amber-300 bg-white dark:bg-slate-900 text-xs font-black text-amber-800 dark:text-amber-300 active:scale-95"
                            >
                                Lo deja
                            </button>
                            {!sinCliente && (
                                <button
                                    type="button"
                                    onClick={handleCreditChange}
                                    className="min-h-[40px] px-3 rounded-[10px] border-2 border-brand/40 bg-white dark:bg-slate-900 text-xs font-black text-brand-dark dark:text-brand active:scale-95"
                                >
                                    A su billetera
                                </button>
                            )}
                        </div>
                    ) : (
                        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-black text-emerald-700 dark:text-emerald-300">
                            {(autoCampo === 'usd' || autoCampo === 'bs') && (autoCampo === 'usd' ? usd : bs) > 0 && restoLoDeja ? (
                                <span className="inline-flex flex-wrap items-center gap-1.5 font-bold text-slate-600 dark:text-slate-300">
                                    <CheckCircle size={14} className="text-emerald-600" />
                                    {autoCampo === 'usd' ? '¿No le das los $?' : '¿No le das los Bs?'}
                                    <button
                                        type="button"
                                        onClick={restoLoDeja}
                                        className="min-h-[36px] px-2.5 rounded-[10px] border-2 border-amber-300 bg-white dark:bg-slate-900 text-xs font-black text-amber-800 dark:text-amber-300 active:scale-95"
                                    >
                                        El resto lo deja
                                    </button>
                                    {!sinCliente && restoABilletera && (
                                        <button
                                            type="button"
                                            onClick={restoABilletera}
                                            className="min-h-[36px] px-2.5 rounded-[10px] border-2 border-brand/40 bg-white dark:bg-slate-900 text-xs font-black text-brand-dark dark:text-brand active:scale-95"
                                        >
                                            A su billetera
                                        </button>
                                    )}
                                </span>
                            ) : (
                                <span className="inline-flex items-center gap-1"><CheckCircle size={14} /> Vuelto repartido</span>
                            )}
                            {isTipDonated && (
                                <button type="button" onClick={toggleTipDonated} className="underline underline-offset-2">
                                    Deja ${cashKeptUsd.toFixed(2)} · quitar
                                </button>
                            )}
                            {isChangeCredited && (
                                <button type="button" onClick={() => setIsChangeCredited(false)} className="underline underline-offset-2">
                                    Billetera ${walletRemainderUsd.toFixed(2)} · quitar
                                </button>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* CAJA-FONDO-002: aviso legible de efectivo insuficiente (fondo null = desconocido: no avisa). */}
            <AvisoFondoGaveta
                usdGiven={distVueltoUSD}
                bsGiven={distVueltoBS}
                floatUsd={currentFloatUsd}
                floatBs={currentFloatBs}
            />
        </div>
    );
}

export default memo(ChangeCard);
