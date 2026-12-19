import { CheckCircle, Printer, Wallet } from 'lucide-react';

/**
 * PaymentFooter — Footer del modo POS con botón PAGAR (y en PC, IMPRIMIR [F10]).
 */
export default function PaymentFooter({
    modo,
    faltaPorPagar,
    clienteSeleccionado,
    totalPagadoGlobalUSD,
    cambioUSD = 0,
    onProcesar,
    isProcessing = false,
    rateError = false,
    changeAllocationComplete = true,
    totalUsd = null,
    // 'side': bajo el resumen en la columna izquierda (PC). 'bottom': barra fija abajo (móvil).
    placement = 'bottom',
}) {
    const isSide = placement === 'side';

    // M-2: sin tasa BCV válida no se cobra (paridad con el modo básico).
    const creditOverpayment = modo === 'credito' && cambioUSD > 0.01;
    const disabled = isProcessing || rateError || creditOverpayment || (modo === 'contado'
        ? faltaPorPagar > 0.01 || !changeAllocationComplete
        : !clienteSeleccionado);

    return (
        <div className={isSide
            ? 'px-3 pt-2.5 pb-3 bg-slate-50 dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2 shrink-0'
            : 'px-3 sm:px-5 pt-3 sm:pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-4 bg-white/95 dark:bg-slate-950/95 backdrop-blur border-t border-slate-100 dark:border-slate-800 flex justify-end items-center gap-3 shrink-0 shadow-[0_-4px_10px_rgba(0,0,0,0.04)] dark:shadow-[0_-4px_10px_rgba(0,0,0,0.2)]'}>
            {/* Solo PC: Cobrar e Imprimir directo (F10) */}
            {isSide && (
                <button
                    type="button"
                    onClick={() => onProcesar(true, { skipReceipt: true })}
                    disabled={disabled}
                    aria-disabled={disabled}
                    title="Cobrar, imprimir ticket y pasar a nueva venta (F10)"
                    className={`min-h-[60px] px-3.5 py-3 rounded-xl font-bold text-sm flex items-center justify-center gap-1.5 border-2 transition-all active:scale-[0.97] shrink-0
                        ${disabled
                            ? 'bg-slate-100 dark:bg-slate-900 text-slate-400 dark:text-slate-600 border-slate-200 dark:border-slate-800 cursor-not-allowed'
                            : 'bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-brand hover:text-brand dark:hover:border-brand dark:hover:text-brand shadow-sm'
                        }`}
                >
                    <Printer size={18} />
                    <span>IMPRIMIR</span>
                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                        F10
                    </span>
                </button>
            )}

            {/* Pagar / Fiar */}
            <button
                type="button"
                onClick={() => onProcesar(false, { skipReceipt: isSide })}
                disabled={disabled}
                aria-disabled={disabled}
                className={`px-4 sm:px-6 py-3.5 rounded-xl font-black flex items-center gap-2 shadow-lg transition-all active:scale-[0.97] flex-1 justify-center
                    ${isSide ? 'min-h-[60px] text-base xl:text-lg max-w-none' : 'min-h-[52px] text-sm sm:text-base max-w-none sm:max-w-xs'}
                    ${disabled
                        ? 'bg-slate-200 dark:bg-slate-800 !text-slate-700 dark:!text-slate-300 border-2 border-dashed border-slate-300 dark:border-slate-600 cursor-not-allowed shadow-none'
                        : modo === 'credito'
                            ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-amber-500/25'
                            : 'bg-emerald-500 hover:bg-emerald-600 text-white shadow-emerald-500/25'
                    }`}
            >
                {isProcessing ? (
                    <><span className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></span> PROCESANDO...</>
                ) : modo === 'credito' ? (
                    !clienteSeleccionado
                        ? <><Wallet size={20} /> ELIGE UN CLIENTE PARA FIAR</>
                        : creditOverpayment
                            ? <><Wallet size={20} /> PAGO EXCEDE LA VENTA</>
                            : <><Wallet size={20} /> {faltaPorPagar > 0.01
                                ? (totalPagadoGlobalUSD > 0.01 ? 'PROCESAR CON ABONO' : 'FIAR TOTALMENTE')
                                : 'REGISTRAR VENTA'}</>
                ) : (
                    faltaPorPagar > 0.01
                        ? <>FALTAN ${faltaPorPagar.toFixed(2)}</>
                        : changeAllocationComplete
                            ? <>
                                <CheckCircle size={22} />
                                <span>{totalUsd != null ? `COBRAR $${Number(totalUsd).toFixed(2)}` : 'COBRAR'}</span>
                                {isSide && (
                                    <span className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-white/20 text-white">
                                        F9
                                    </span>
                                )}
                            </>
                            : <><Wallet size={20} /> CONFIRMA EL CAMBIO</>
                )}
            </button>
        </div>
    );
}
