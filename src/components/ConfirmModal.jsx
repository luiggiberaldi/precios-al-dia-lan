import React, { useRef, useState } from 'react';
import { AlertTriangle, Trash2, ShoppingCart, X, Loader2 } from 'lucide-react';

const ICONS = {
    danger: <Trash2 size={28} className="text-red-500" />,
    warning: <AlertTriangle size={28} className="text-amber-500" />,
    cart: <ShoppingCart size={28} className="text-slate-500" />,
};

const COLORS = {
    danger: {
        iconBg: 'bg-red-50 dark:bg-red-900/20',
        btn: 'bg-red-500 hover:bg-red-600 shadow-red-500/20',
    },
    warning: {
        iconBg: 'bg-amber-50 dark:bg-amber-900/20',
        btn: 'bg-amber-500 hover:bg-amber-600 shadow-amber-500/20',
    },
    cart: {
        iconBg: 'bg-slate-100 dark:bg-slate-800',
        btn: 'bg-slate-700 hover:bg-slate-800 shadow-slate-700/20',
    },
};

export default function ConfirmModal({
    isOpen,
    onClose,
    onConfirm,
    title = '¿Estás seguro?',
    message = '',
    confirmText = 'Confirmar',
    cancelText = 'Cancelar',
    variant = 'danger', // 'danger' | 'warning' | 'cart'
    // Líneas extra destacadas (p. ej. cómo queda la cuenta del cliente al anular).
    // Las que empiezan con «⚠» salen en ámbar.
    details = null,
    // Contenido extra antes de los botones (p. ej. el motivo de una anulación).
    children = null,
    // Deshabilita «Confirmar» (p. ej. falta el motivo).
    confirmDisabled = false,
}) {
    const [submitting, setSubmitting] = useState(false);
    const submittingRef = useRef(false);
    if (!isOpen) return null;

    const colors = COLORS[variant] || COLORS.danger;
    const icon = ICONS[variant] || ICONS.danger;

    const handleConfirmClick = async () => {
        if (submittingRef.current || submitting) return;
        submittingRef.current = true;
        setSubmitting(true);
        try {
            await onConfirm?.();
            onClose();
        } catch (err) {
            console.error('[ConfirmModal] Error ejecutando confirmación:', err);
        } finally {
            submittingRef.current = false;
            setSubmitting(false);
        }
    };

    return (
        <div className="fixed inset-0 z-[200] pointer-events-auto bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200" onClick={() => { if (!submitting) onClose(); }}>
            {/* relative: la X (absolute) se ancla a la tarjeta, no a la pantalla */}
            <div className="relative bg-white dark:bg-slate-900 rounded-[1.5rem] p-6 max-w-sm w-full shadow-2xl border border-slate-100 dark:border-slate-800 animate-in zoom-in-95 duration-200"
                onClick={e => e.stopPropagation()}>

                {/* Close button */}
                <button disabled={submitting} onClick={onClose} className="absolute top-4 right-4 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-300 disabled:opacity-50 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
                    <X size={16} />
                </button>

                {/* Icon */}
                <div className={`w-14 h-14 ${colors.iconBg} rounded-2xl flex items-center justify-center mx-auto mb-4`}>
                    {icon}
                </div>

                {/* Title */}
                <h3 className="text-lg font-black text-slate-800 dark:text-white text-center mb-2">{title}</h3>

                {/* Message */}
                {message && (
                    <p className="text-sm text-slate-500 dark:text-slate-400 text-center leading-relaxed mb-6 whitespace-pre-line">{message}</p>
                )}

                {Array.isArray(details) && details.length > 0 && (
                    <div data-testid="confirm-details" className="-mt-3 mb-6 space-y-2">
                        {details.map((line, i) => (
                            <p key={i} className={`text-sm leading-snug rounded-xl px-3 py-2 text-left ${String(line).startsWith('⚠')
                                ? 'bg-amber-50 text-amber-900 border border-amber-300 font-bold dark:bg-amber-950/40 dark:text-amber-200 dark:border-amber-800'
                                : 'bg-slate-50 text-slate-700 border border-slate-200 font-semibold dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700'}`}>
                                {line}
                            </p>
                        ))}
                    </div>
                )}

                {children}

                {/* Actions */}
                <div className="flex gap-3 w-full">
                    <button disabled={submitting} onClick={onClose}
                        className="flex-1 py-3.5 text-sm font-bold text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 rounded-xl transition-colors">
                        {cancelText}
                    </button>
                    <button disabled={submitting || confirmDisabled} onClick={handleConfirmClick}
                        className={`flex-1 py-3.5 text-sm font-bold text-white ${colors.btn} disabled:opacity-60 rounded-xl shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2`}>
                        {submitting && <Loader2 size={16} className="animate-spin" />}
                        {confirmText}
                    </button>
                </div>
            </div>
        </div>
    );
}
