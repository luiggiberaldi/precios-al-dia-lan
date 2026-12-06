import { useEffect, useMemo, useState } from 'react';
import {
    Wallet, Eye, EyeOff, ChevronLeft, ChevronRight, ShoppingBag,
    Banknote, HandCoins, Gift, MinusCircle, Clock, ShieldCheck,
} from 'lucide-react';
import { Modal } from '../Modal';
import { formatBs, formatUsd } from '../../utils/calculatorUtils';
import { mulR, sumR } from '../../utils/dinero';
import {
    computePeriodBalance, periodIdFor, periodLabel, shortPeriodLabel,
    nextPeriodId, previousPeriodId, FRECUENCIA_LABELS, ENTRY_TYPE_LABELS, GOODS_TYPE,
} from '../../utils/payrollModel';
import { loadPayroll } from '../../services/payrollService';

const ESTADO = {
    PAGADO: { label: 'Pagado', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' },
    EN_CURSO: { label: 'En curso', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300' },
    SIN_MOVIMIENTOS: { label: 'Sin movimientos', cls: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300' },
};

const TYPE_META = {
    PAGO: { Icon: Banknote, cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300', sign: '−' },
    ADELANTO: { Icon: HandCoins, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300', sign: '−' },
    [GOODS_TYPE]: { Icon: ShoppingBag, cls: 'bg-orange-100 text-orange-700 dark:bg-orange-950/60 dark:text-orange-300', sign: '−' },
    BONO: { Icon: Gift, cls: 'bg-sky-100 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300', sign: '+' },
    DESCUENTO: { Icon: MinusCircle, cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300', sign: '−' },
};

function formatDateTime(iso) {
    if (!iso) return '';
    try {
        return new Date(iso).toLocaleString('es-VE', {
            day: '2-digit',
            month: 'short',
            hour: '2-digit',
            minute: '2-digit',
        });
    } catch {
        return '';
    }
}

/**
 * Vista personal de solo lectura ("Mi nómina") accesible desde el perfil del usuario.
 * Muestra únicamente la ficha vinculada al usuario que inició sesión, nunca la de otros empleados.
 */
export default function MyPayrollModal({ isOpen, onClose, usuarioActivo, rate = 0 }) {
    const [loading, setLoading] = useState(false);
    const [employee, setEmployee] = useState(null);
    const [entries, setEntries] = useState([]);
    const [periodId, setPeriodId] = useState('');
    const [hideAmounts, setHideAmounts] = useState(false);

    useEffect(() => {
        if (!isOpen || !usuarioActivo?.id) return;
        let cancelled = false;
        setLoading(true);
        loadPayroll()
            .then(({ employees, entries: allEntries }) => {
                if (cancelled) return;
                const uid = String(usuarioActivo.id);
                const own = (employees || []).find(
                    (e) => e.activo !== false && e.linkedUserId && String(e.linkedUserId) === uid
                ) || null;
                setEmployee(own);
                setEntries(own ? (allEntries || []).filter((m) => m.employeeId === own.id) : []);
                setPeriodId(own ? periodIdFor(new Date(), own.frecuencia) : '');
            })
            .catch(() => {
                if (!cancelled) {
                    setEmployee(null);
                    setEntries([]);
                }
            })
            .finally(() => {
                if (!cancelled) setLoading(false);
            });
        return () => { cancelled = true; };
    }, [isOpen, usuarioActivo?.id]);

    const currentPeriod = useMemo(
        () => (employee ? periodIdFor(new Date(), employee.frecuencia) : ''),
        [employee]
    );
    const activePeriod = periodId || currentPeriod;
    const isCurrent = activePeriod === currentPeriod;

    const balance = useMemo(() => {
        if (!employee || !activePeriod) return null;
        return computePeriodBalance(entries, employee, activePeriod);
    }, [employee, entries, activePeriod]);

    const periodEntries = useMemo(() => {
        if (!activePeriod) return [];
        return entries
            .filter((m) => m.periodoId === activePeriod && m.status !== 'ANULADO')
            .sort((a, b) => String(b.timestamp || '').localeCompare(String(a.timestamp || '')));
    }, [entries, activePeriod]);

    const maskUsd = (val) => (hideAmounts ? '••••' : `$${formatUsd(val)}`);
    const maskBs = (val) => (hideAmounts ? 'Bs ••••' : `Bs ${formatBs(mulR(val, rate))}`);

    const totalDescontado = balance
        ? sumR([balance.adelantosUsd, balance.mercanciaUsd, balance.descuentosUsd, balance.pagosUsd])
        : 0;
    const est = balance ? ESTADO[balance.estado] : ESTADO.SIN_MOVIMIENTOS;

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Mi nómina"
            size="max-w-lg"
        >
            {loading ? (
                <div className="py-10 text-center text-sm font-semibold text-slate-400">
                    Cargando tu resumen…
                </div>
            ) : !employee || !balance ? (
                <div className="py-8 text-center space-y-2" data-testid="my-payroll-unlinked">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                        <Wallet size={22} />
                    </div>
                    <p className="font-bold text-slate-800 dark:text-white">Tu usuario aún no tiene ficha de nómina</p>
                    <p className="text-xs text-slate-500 max-w-xs mx-auto">
                        Pide al administrador que asocie tu usuario en Gestión → Nómina para consultar tu saldo y movimientos aquí.
                    </p>
                </div>
            ) : (
                <div className="space-y-4" data-testid="my-payroll-content">
                    {/* Encabezado: datos del empleado + ojito de privacidad */}
                    <div className="flex items-center justify-between gap-3">
                        <div className="min-w-0">
                            <p className="font-black text-base text-slate-900 dark:text-white truncate capitalize">
                                {employee.nombre}
                            </p>
                            <p className="text-xs text-slate-500 truncate">
                                {employee.cargo && <span className="capitalize">{employee.cargo}</span>}
                                {employee.cargo ? ' · ' : ''}
                                {FRECUENCIA_LABELS[employee.frecuencia]}
                            </p>
                        </div>
                        <button
                            type="button"
                            onClick={() => setHideAmounts((h) => !h)}
                            data-testid="my-payroll-toggle-privacy"
                            title={hideAmounts ? 'Mostrar montos' : 'Ocultar montos'}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 hover:border-brand/50 hover:text-brand transition-colors shrink-0 cursor-pointer"
                        >
                            {hideAmounts ? <Eye size={14} /> : <EyeOff size={14} />}
                            <span>{hideAmounts ? 'Mostrar' : 'Ocultar'}</span>
                        </button>
                    </div>

                    {/* Selector de periodo */}
                    <div className="flex items-center justify-between gap-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/60 px-2.5 py-2">
                        <button
                            type="button"
                            onClick={() => setPeriodId(previousPeriodId(activePeriod))}
                            aria-label="Periodo anterior"
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        >
                            <ChevronLeft size={18} />
                        </button>
                        <div className="text-center min-w-0">
                            <p className="text-xs font-black text-slate-800 dark:text-white truncate" title={periodLabel(activePeriod)}>
                                {shortPeriodLabel(activePeriod)}
                            </p>
                            <p className="text-[10px] font-semibold text-slate-400">
                                {isCurrent ? 'Periodo actual' : 'Periodo anterior'}
                            </p>
                        </div>
                        <button
                            type="button"
                            disabled={isCurrent}
                            onClick={() => setPeriodId(nextPeriodId(activePeriod))}
                            aria-label="Periodo siguiente"
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-slate-500 hover:bg-white dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white disabled:opacity-30 disabled:cursor-not-allowed transition-colors cursor-pointer"
                        >
                            <ChevronRight size={18} />
                        </button>
                    </div>

                    {/* Tarjeta principal: saldo por cobrar */}
                    <div className="rounded-2xl border border-brand/20 bg-brand-light/50 dark:bg-brand/10 p-4 flex items-center justify-between gap-3">
                        <div>
                            <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Por cobrar este periodo
                            </p>
                            <p className="font-sans tabular-nums text-2xl font-black text-brand leading-tight mt-0.5" data-testid="my-payroll-saldo">
                                {maskUsd(Math.max(0, balance.saldoUsd))}
                            </p>
                            {rate > 0 && (
                                <p className="font-sans tabular-nums text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                    {maskBs(Math.max(0, balance.saldoUsd))}
                                </p>
                            )}
                        </div>
                        <span className={`text-xs font-black px-2.5 py-1 rounded-full shrink-0 ${est.cls}`}>
                            {est.label}
                        </span>
                    </div>

                    {/* Resumen en 3 bloques */}
                    <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                            <p className="text-[10px] font-bold uppercase text-slate-400">Sueldo</p>
                            <p className="font-sans tabular-nums text-sm font-black text-slate-800 dark:text-white mt-0.5">
                                {maskUsd(balance.sueldoPeriodoUsd)}
                            </p>
                        </div>
                        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                            <p className="text-[10px] font-bold uppercase text-slate-400">Bonos</p>
                            <p className="font-sans tabular-nums text-sm font-black text-sky-600 dark:text-sky-400 mt-0.5">
                                {balance.bonosUsd > 0 ? `+${maskUsd(balance.bonosUsd)}` : maskUsd(0)}
                            </p>
                        </div>
                        <div className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 p-2.5">
                            <p className="text-[10px] font-bold uppercase text-slate-400">Recibido / Desc.</p>
                            <p className="font-sans tabular-nums text-sm font-black text-amber-600 dark:text-amber-400 mt-0.5">
                                {totalDescontado > 0 ? `−${maskUsd(totalDescontado)}` : maskUsd(0)}
                            </p>
                        </div>
                    </div>

                    {/* Historial de movimientos */}
                    <div className="space-y-2">
                        <div className="flex items-center justify-between">
                            <h3 className="text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                                Movimientos del periodo ({periodEntries.length})
                            </h3>
                        </div>

                        {periodEntries.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-800 py-6 text-center">
                                <Clock size={18} className="mx-auto text-slate-300 dark:text-slate-600 mb-1" />
                                <p className="text-xs font-semibold text-slate-400">
                                    Sin adelantos, consumos ni pagos en este periodo.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                                {periodEntries.map((m) => {
                                    const meta = TYPE_META[m.tipo] || TYPE_META.PAGO;
                                    const Icon = meta.Icon;
                                    return (
                                        <div
                                            key={m.id}
                                            className="flex items-center justify-between gap-3 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 px-3 py-2.5"
                                        >
                                            <div className="flex items-center gap-2.5 min-w-0">
                                                <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.cls}`}>
                                                    <Icon size={15} />
                                                </span>
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-slate-800 dark:text-white truncate">
                                                        {ENTRY_TYPE_LABELS[m.tipo] || m.tipo}
                                                    </p>
                                                    <p className="text-[11px] text-slate-400 truncate">
                                                        {formatDateTime(m.timestamp)}
                                                        {m.nota ? ` · ${m.nota}` : ''}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="text-right shrink-0">
                                                <p className="font-sans tabular-nums text-xs font-black text-slate-900 dark:text-white">
                                                    {hideAmounts ? '••••' : `${meta.sign}$${formatUsd(m.montoUsd)}`}
                                                </p>
                                                {rate > 0 && !hideAmounts && (
                                                    <p className="font-sans tabular-nums text-[10px] text-slate-400">
                                                        Bs {formatBs(mulR(m.montoUsd, rate))}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>

                    {/* Nota de solo lectura */}
                    <p className="flex items-center justify-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 pt-1">
                        <ShieldCheck size={13} className="text-brand shrink-0" aria-hidden="true" />
                        <span>Vista personal de solo lectura · Solo tú puedes ver tus datos aquí</span>
                    </p>
                </div>
            )}
        </Modal>
    );
}
