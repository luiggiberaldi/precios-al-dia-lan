import React, { useState, useMemo } from 'react';
import { UserPlus, Phone, Send, Trash2, Recycle, Search, Users } from 'lucide-react';
import { formatSaleItemQuantity } from '../../utils/granel';
import { normalizeSearchText } from '../../utils/searchMatch';

export function TicketClientModal({
    ticketPendingSale,
    customers = [],
    ticketClientName,
    ticketClientPhone,
    ticketClientDocument,
    setTicketClientName,
    setTicketClientPhone,
    setTicketClientDocument,
    onClose,
    onRegister,
    onQuickWhatsApp,
    onSelectExistingCustomer,
}) {
    const [mode, setMode] = useState('rapido'); // 'rapido' | 'nuevo'
    const [quickPhone, setQuickPhone] = useState('');
    const [customerQuery, setCustomerQuery] = useState('');

    const matchingCustomers = useMemo(() => {
        if (!Array.isArray(customers) || customers.length === 0) return [];
        const q = normalizeSearchText(customerQuery.trim());
        const list = q
            ? customers.filter((c) => {
                const name = normalizeSearchText(c?.name || '');
                const phone = normalizeSearchText(c?.phone || '');
                const doc = normalizeSearchText(c?.documentId || '');
                return name.includes(q) || phone.includes(q) || doc.includes(q);
            })
            : customers;
        return list.slice(0, 5);
    }, [customers, customerQuery]);

    if (!ticketPendingSale) return null;

    const handleClose = () => {
        setMode('rapido');
        setQuickPhone('');
        setCustomerQuery('');
        onClose();
    };

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={handleClose}
        >
            <div
                className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200 max-h-[90vh] flex flex-col"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-5 overflow-y-auto">
                    <div className="flex justify-center mb-3">
                        <div className="w-12 h-12 bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-400 rounded-full flex items-center justify-center">
                            {mode === 'rapido' ? <Send size={22} /> : <UserPlus size={22} />}
                        </div>
                    </div>
                    <h3 className="text-lg font-black text-center text-slate-900 dark:text-white mb-1">
                        Enviar Ticket por WhatsApp
                    </h3>
                    <p className="text-xs text-center text-slate-400 mb-4">
                        {mode === 'rapido'
                            ? 'Envíalo directo sin crear cliente, o elige uno ya guardado.'
                            : 'Guarda el cliente en tu cartera y envía el ticket.'}
                    </p>

                    {/* Pestañas: Envío rápido vs Guardar cliente */}
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-xl mb-4">
                        <button
                            type="button"
                            data-testid="ticket-mode-rapido"
                            onClick={() => setMode('rapido')}
                            className={`flex-1 min-h-[44px] py-2 px-3 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                                mode === 'rapido'
                                    ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                            }`}
                        >
                            <Send size={13} /> Envío rápido
                        </button>
                        <button
                            type="button"
                            data-testid="ticket-mode-nuevo"
                            onClick={() => setMode('nuevo')}
                            className={`flex-1 min-h-[44px] py-2 px-3 rounded-lg text-xs font-extrabold transition-all flex items-center justify-center gap-1.5 ${
                                mode === 'nuevo'
                                    ? 'bg-brand text-white shadow-sm dark:bg-[#1ce2ee] dark:text-slate-950'
                                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-white'
                            }`}
                        >
                            <UserPlus size={13} /> Guardar cliente
                        </button>
                    </div>

                    {mode === 'rapido' ? (
                        <div className="space-y-4">
                            <div>
                                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5 flex items-center gap-1">
                                    <Phone size={10} /> Teléfono / WhatsApp (Opcional)
                                </label>
                                <input
                                    type="tel"
                                    data-testid="ticket-quick-phone"
                                    value={quickPhone}
                                    onChange={(e) => setQuickPhone(e.target.value)}
                                    placeholder="Ej: 0414-1234567 (o déjalo vacío)"
                                    autoFocus
                                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/50 focus:border-brand transition-all"
                                />
                                <p className="text-[11px] text-slate-400 mt-1">
                                    Si lo dejas vacío, se abrirá WhatsApp para que elijas el contacto.
                                </p>
                            </div>

                            {customers.length > 0 && onSelectExistingCustomer && (
                                <div className="pt-3 border-t border-slate-100 dark:border-slate-800">
                                    <p className="text-[10px] font-bold text-slate-400 uppercase mb-2 flex items-center gap-1">
                                        <Users size={11} /> O elige un cliente guardado
                                    </p>
                                    <div className="relative mb-2">
                                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                        <input
                                            type="text"
                                            value={customerQuery}
                                            onChange={(e) => setCustomerQuery(e.target.value)}
                                            placeholder="Buscar cliente por nombre o teléfono..."
                                            className="w-full min-h-[40px] pl-8 pr-3 py-2 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl text-xs text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/40"
                                        />
                                    </div>
                                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                        {matchingCustomers.length > 0 ? matchingCustomers.map((c) => (
                                            <button
                                                key={c.id}
                                                type="button"
                                                onClick={() => {
                                                    onSelectExistingCustomer(c);
                                                    setMode('rapido');
                                                    setQuickPhone('');
                                                    setCustomerQuery('');
                                                }}
                                                className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-brand/10 dark:hover:bg-brand/20 border border-slate-200/60 dark:border-slate-700/60 flex items-center justify-between gap-2 text-left transition-colors"
                                            >
                                                <div className="min-w-0">
                                                    <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{c.name}</p>
                                                    <p className="text-[11px] text-slate-400 truncate">{c.phone || 'Sin teléfono guardado'}</p>
                                                </div>
                                                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 shrink-0 inline-flex items-center gap-1">
                                                    <Send size={12} /> Enviar
                                                </span>
                                            </button>
                                        )) : (
                                            <p className="text-[11px] text-slate-400 text-center py-2">No se encontraron clientes con ese nombre.</p>
                                        )}
                                    </div>
                                </div>
                            )}
                        </div>
                    ) : (
                        <div className="space-y-3">
                            <div>
                                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5">Nombre del Cliente *</label>
                                <input
                                    type="text"
                                    value={ticketClientName}
                                    onChange={(e) => setTicketClientName(e.target.value)}
                                    placeholder="Ej: María García"
                                    autoFocus
                                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/50 focus:border-brand transition-all"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5 flex items-center gap-1">
                                    Cédula / RIF (Opcional)
                                </label>
                                <input
                                    type="text"
                                    value={ticketClientDocument}
                                    onChange={(e) => setTicketClientDocument(e.target.value.toUpperCase())}
                                    placeholder="Ej: V-12345678"
                                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/50 focus:border-brand transition-all uppercase"
                                />
                            </div>
                            <div>
                                <label className="block text-[10px] font-bold text-slate-400 uppercase mb-1.5 flex items-center gap-1">
                                    <Phone size={10} /> Teléfono / WhatsApp
                                </label>
                                <input
                                    type="tel"
                                    value={ticketClientPhone}
                                    onChange={(e) => setTicketClientPhone(e.target.value)}
                                    placeholder="Ej: 0414-1234567"
                                    className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-4 py-2.5 text-sm font-medium text-slate-800 dark:text-white outline-none focus:ring-2 focus:ring-brand/50 focus:border-brand transition-all"
                                />
                            </div>
                        </div>
                    )}
                </div>
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex gap-3 shrink-0">
                    <button
                        type="button"
                        onClick={handleClose}
                        className="flex-1 min-h-[44px] py-2.5 bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white font-bold rounded-xl active:scale-[0.98] transition-all text-xs"
                    >
                        Cancelar
                    </button>
                    {mode === 'rapido' ? (
                        <button
                            type="button"
                            data-testid="ticket-quick-send-btn"
                            onClick={() => {
                                if (onQuickWhatsApp) onQuickWhatsApp(quickPhone.trim());
                                setQuickPhone('');
                                setCustomerQuery('');
                            }}
                            className="flex-1 min-h-[44px] py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl active:scale-[0.98] transition-all flex justify-center items-center gap-2 shadow-md shadow-emerald-600/20 text-xs"
                        >
                            <Send size={15} /> Enviar WhatsApp
                        </button>
                    ) : (
                        <button
                            type="button"
                            onClick={() => {
                                onRegister();
                                setMode('rapido');
                                setQuickPhone('');
                                setCustomerQuery('');
                            }}
                            disabled={!ticketClientName.trim()}
                            className="flex-1 min-h-[44px] py-2.5 bg-brand disabled:bg-slate-300 dark:disabled:bg-slate-700 hover:bg-brand-dark text-white font-bold rounded-xl active:scale-[0.98] transition-all flex justify-center items-center gap-2 shadow-md shadow-brand/20 text-xs"
                        >
                            <Send size={15} /> Guardar y Enviar
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

export function DeleteHistoryModal({
    isOpen,
    deleteConfirmText,
    setDeleteConfirmText,
    onClose,
    onConfirm,
}) {
    if (!isOpen) return null;

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200">
                <div className="p-4 flex flex-col items-center text-center">
                    <div className="w-16 h-16 bg-red-100 dark:bg-red-900/40 text-red-500 rounded-full flex items-center justify-center mb-4">
                        <Trash2 size={32} />
                    </div>
                    <h3 className="text-xl font-black text-slate-800 dark:text-white mb-2">¿Estás absolutamente seguro?</h3>
                    <p className="text-sm text-slate-500 dark:text-slate-400 mb-4 px-2">
                        Esta acción borrará permanentemente <strong className="text-red-500">TODO el historial de ventas</strong>. (No afectará tu inventario de productos).
                    </p>
                    <div className="w-full bg-slate-50 dark:bg-slate-800 p-4 rounded-xl border border-slate-200 dark:border-slate-700 mb-6">
                        <p className="text-xs font-bold text-slate-700 dark:text-slate-300 mb-2 uppercase tracking-wide">Escribe "BORRAR" para confirmar:</p>
                        <input
                            type="text"
                            value={deleteConfirmText}
                            onChange={(e) => setDeleteConfirmText(e.target.value)}
                            placeholder="BORRAR"
                            className="w-full form-input bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-600 rounded-xl px-4 py-3 text-center font-black text-red-500 uppercase tracking-widest focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all"
                        />
                    </div>
                </div>
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex gap-3">
                    <button
                        onClick={onClose}
                        className="flex-1 py-3.5 bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white font-bold rounded-xl active:scale-[0.98] transition-all"
                    >
                        Cancelar
                    </button>
                    <button
                        onClick={onConfirm}
                        disabled={deleteConfirmText.trim().toUpperCase() !== 'BORRAR'}
                        className="flex-1 py-3.5 bg-red-500 disabled:bg-slate-300 dark:disabled:bg-slate-700 text-white font-bold rounded-xl active:scale-[0.98] transition-all flex justify-center items-center gap-2"
                    >
                        <Trash2 size={18} /> Borrar Historial
                    </button>
                </div>
            </div>
        </div>
    );
}

export function RecycleOfferModal({
    recycleOffer,
    onClose,
    onRecycle,
}) {
    if (!recycleOffer) return null;

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-sm animate-in fade-in duration-200"
            onClick={onClose}
        >
            <div
                className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-2xl shadow-xl border border-slate-100 dark:border-slate-800 overflow-hidden animate-in zoom-in-95 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="p-5 text-center">
                    <div className="flex justify-center mb-4">
                        <div className="w-14 h-14 bg-brand-light dark:bg-surface-800/30 text-brand rounded-full flex items-center justify-center">
                            <Recycle size={28} />
                        </div>
                    </div>
                    <h3 className="text-lg font-black text-slate-900 dark:text-white mb-1">
                        Venta Anulada
                    </h3>
                    <p className="text-xs text-slate-400 mb-2">
                        ¿Quieres reciclar los productos de esta venta y enviarlos a la caja?
                    </p>
                    <div className="text-left bg-slate-50 dark:bg-slate-800 rounded-xl p-3 mt-3 space-y-1">
                        {recycleOffer.items?.slice(0, 5).map((item, i) => (
                            <div key={i} className="flex justify-between text-xs">
                                <span className="text-slate-600 dark:text-slate-300 font-medium">{formatSaleItemQuantity(item, recycleOffer.granelUnitMode)} {item.name.length > 20 ? item.name.substring(0, 20) + '…' : item.name}</span>
                                <span className="text-slate-400 font-bold">${(item.priceUsd * item.qty).toFixed(2)}</span>
                            </div>
                        ))}
                        {recycleOffer.items?.length > 5 && (
                            <p className="text-[10px] text-slate-400 text-center">+{recycleOffer.items.length - 5} más...</p>
                        )}
                    </div>
                </div>
                <div className="p-4 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 flex gap-3">
                    <button
                        onClick={onClose}
                        className="flex-1 py-3 bg-white dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-white font-bold rounded-xl active:scale-[0.98] transition-all"
                    >
                        No, gracias
                    </button>
                    <button
                        onClick={onRecycle}
                        className="flex-1 py-3 bg-brand hover:bg-brand-dark text-white font-bold rounded-xl active:scale-[0.98] transition-all flex justify-center items-center gap-2 shadow-md shadow-primary/20"
                    >
                        <Recycle size={16} /> Reciclar
                    </button>
                </div>
            </div>
        </div>
    );
}
