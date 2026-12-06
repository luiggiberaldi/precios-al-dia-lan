import { useState } from 'react';
import { Eye, EyeOff, CheckCircle2 } from 'lucide-react';

/**
 * Campo inteligente de PIN del Administrador (usado en todas las operaciones de nómina).
 * Acepta solo números, limita a 6 dígitos exactos, muestra progreso (0/6 → 6/6) y ofrece ojito.
 */
export default function PinField({ value = '', onChange, autoFocus = false, maxLength = 6, label = 'PIN del Administrador' }) {
    const [show, setShow] = useState(false);
    const digits = String(value ?? '').replace(/\D/g, '').slice(0, maxLength);
    const isComplete = digits.length === maxLength;

    return (
        <label className="block">
            <span className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400 mb-1">
                <span>{label}</span>
                <span className={`inline-flex items-center gap-1 text-[11px] font-bold tabular-nums ${isComplete ? 'text-brand' : 'text-slate-400 dark:text-slate-500'}`}>
                    {isComplete && <CheckCircle2 size={12} aria-hidden="true" />}
                    {digits.length}/{maxLength}
                </span>
            </span>
            <div className="relative">
                <input
                    type={show ? 'text' : 'password'}
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    maxLength={maxLength}
                    autoFocus={autoFocus}
                    data-testid="payroll-pin"
                    value={digits}
                    onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, maxLength))}
                    className={`w-full pl-10 pr-10 py-2.5 rounded-xl border bg-white dark:bg-slate-800 text-slate-800 dark:text-white font-black tracking-[0.4em] text-center outline-none transition-colors ${
                        isComplete
                            ? 'border-brand ring-2 ring-brand/20'
                            : 'border-slate-200 dark:border-slate-700 focus:border-brand focus:ring-2 focus:ring-brand/25'
                    }`}
                    placeholder={'•'.repeat(maxLength)}
                />
                <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShow((s) => !s)}
                    aria-label={show ? 'Ocultar PIN' : 'Ver PIN'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors cursor-pointer"
                >
                    {show ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
            </div>
        </label>
    );
}
