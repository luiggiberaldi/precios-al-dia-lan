import React, { useState, useRef, useEffect } from 'react';
import { matchesSearch as matchesSearchFields } from '../../utils/searchMatch';
import { ChevronDown, UserPlus, Check, Search, X, User } from 'lucide-react';
import { formatBs } from '../../utils/calculatorUtils';
import { customerBalanceChip } from '../../utils/customerBalanceText';
import { FISCAL_DOC_PREFIXES, joinFiscalDoc, normalizeOptionalEmail } from '../../utils/fiscalDocument';

const AVATAR_COLORS = [
    'bg-brand-light text-brand-dark dark:bg-surface-800/40 dark:text-brand',
    'bg-brand-dark text-white dark:bg-brand-dark/40 dark:text-brand',
    'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    'bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300',
    'bg-cyan-100 text-cyan-700 dark:bg-cyan-900/40 dark:text-cyan-300',
    'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300',
];

function CustomerAvatar({ name, size = 'md' }) {
    const initial = name ? name.trim()[0].toUpperCase() : '?';
    const colorClass = AVATAR_COLORS[name.charCodeAt(0) % AVATAR_COLORS.length];
    const sizeClass = size === 'sm' ? 'w-7 h-7 text-[11px]' : 'w-8 h-8 text-xs';
    return (
        <div className={`${sizeClass} ${colorClass} rounded-full flex items-center justify-center font-black shrink-0`}>
            {initial}
        </div>
    );
}

// F7: «Debe $5.00 · Bs 200,00» (rojo) / «Favor $3.00 · Bs 120,00» (verde). Los Bs son
// referencia a la tasa del día: la cuenta se lleva en dólares (decisión D3).
function BalanceChip({ customer, rate, testId }) {
    const chip = customerBalanceChip(customer, rate);
    if (!chip) return null;
    return (
        <span data-testid={testId} className={`text-[11px] font-extrabold px-2 py-0.5 rounded-md leading-tight border shrink-0 ${
            chip.tone === 'debt'
                ? 'text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50'
                : 'text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50'
        }`}>
            {chip.text}
        </span>
    );
}

export default function CheckoutCustomerPicker({
    customers,
    selectedCustomerId,
    setSelectedCustomerId,
    effectiveRate,
    onCreateCustomer,
    embedded = false,
}) {
    const [showCustomerPicker, setShowCustomerPicker] = useState(false);
    const [showNewCustomerForm, setShowNewCustomerForm] = useState(false);
    const [search, setSearch] = useState('');
    const [newClientName, setNewClientName] = useState('');
    const [newClientDocPrefix, setNewClientDocPrefix] = useState('V');
    const [newClientDocument, setNewClientDocument] = useState('');
    const [newClientPhone, setNewClientPhone] = useState('');
    const [newClientEmail, setNewClientEmail] = useState('');
    const [savingClient, setSavingClient] = useState(false);
    const searchRef = useRef(null);
    const nameRef = useRef(null);

    const selectedCustomer = customers.find(c => c.id === selectedCustomerId);
    const hasDebt = Number(selectedCustomer?.deuda) > 0.01;

    const filteredCustomers = customers.filter(c =>
        matchesSearchFields([c.name, c.documentId, c.code, c.phone, c.email], search)
    );

    useEffect(() => {
        if (showCustomerPicker && !showNewCustomerForm) {
            setTimeout(() => searchRef.current?.focus(), 60);
        }
    }, [showCustomerPicker, showNewCustomerForm]);

    const handleTogglePicker = () => {
        if (showCustomerPicker) {
            setShowCustomerPicker(false);
            setSearch('');
            setShowNewCustomerForm(false);
            setNewClientName(''); setNewClientDocPrefix('V'); setNewClientDocument(''); setNewClientPhone(''); setNewClientEmail('');
        } else {
            setShowCustomerPicker(true);
        }
    };

    const selectCustomer = (id) => {
        setSelectedCustomerId(id);
        setShowCustomerPicker(false);
        setSearch('');
        setShowNewCustomerForm(false);
    };

    const openNewForm = (prefill = '') => {
        setNewClientName(prefill);
        setShowNewCustomerForm(true);
        setTimeout(() => nameRef.current?.focus(), 60);
    };

    const cancelNewForm = () => {
        setShowNewCustomerForm(false);
        setNewClientName(''); setNewClientDocPrefix('V'); setNewClientDocument(''); setNewClientPhone(''); setNewClientEmail('');
        setTimeout(() => searchRef.current?.focus(), 60);
    };

    const handleCreateClient = async () => {
        if (!newClientName.trim() || !onCreateCustomer) return;
        setSavingClient(true);
        try {
            const fullDoc = joinFiscalDoc(newClientDocPrefix, newClientDocument);
            const cleanEmail = normalizeOptionalEmail(newClientEmail);
            const newCustomer = await onCreateCustomer(newClientName.trim(), fullDoc, newClientPhone.trim(), cleanEmail);
            if (newCustomer) setSelectedCustomerId(newCustomer.id);
            setNewClientName(''); setNewClientDocPrefix('V'); setNewClientDocument(''); setNewClientPhone(''); setNewClientEmail('');
            setShowNewCustomerForm(false);
            setShowCustomerPicker(false);
            setSearch('');
        } finally {
            setSavingClient(false);
        }
    };

    return (
        <div className={embedded ? '' : 'px-3 py-2'}>

            {/* ── Trigger button + limpiar rápido ── */}
            <div
                className={`w-full flex items-stretch rounded-xl border-2 transition-all overflow-hidden ${
                    showCustomerPicker
                        ? 'border-brand dark:border-brand bg-white dark:bg-slate-900 shadow-sm shadow-brand/10'
                        : selectedCustomer
                            ? hasDebt
                                ? 'border-red-300 dark:border-red-800/70 bg-white dark:bg-slate-900'
                                : 'border-brand/40 dark:border-brand/60 bg-white dark:bg-slate-900'
                            : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
            >
                <button
                    type="button"
                    onClick={handleTogglePicker}
                    data-testid="customer-picker-toggle"
                    aria-expanded={showCustomerPicker}
                    className="flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 text-left"
                >
                    <div className="flex items-center gap-2.5 min-w-0">
                        {selectedCustomer ? (
                            <CustomerAvatar name={selectedCustomer.name} size="sm" />
                        ) : (
                            <div className="w-7 h-7 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center shrink-0">
                                <User size={14} className="text-slate-400" />
                            </div>
                        )}
                        <div className="min-w-0 text-left">
                            <div className="flex items-center gap-1.5 min-w-0">
                                <p className={`text-sm font-bold truncate leading-tight capitalize ${selectedCustomer ? 'text-slate-800 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>
                                    {selectedCustomer ? selectedCustomer.name : 'Consumidor Final'}
                                </p>
                                {selectedCustomer?.casheaLevel && (
                                    <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 shrink-0 leading-none">
                                        Cashea N{selectedCustomer.casheaLevel}
                                    </span>
                                )}
                            </div>
                            {selectedCustomer && (
                                <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                    {selectedCustomer.code && (
                                        <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 px-1.5 py-0.5 rounded-md leading-tight shrink-0">
                                            {selectedCustomer.code}
                                        </span>
                                    )}
                                    {selectedCustomer.documentId && (
                                        <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200/70 dark:border-slate-700/70 px-1.5 py-0.5 rounded-md leading-tight shrink-0">
                                            C.I: {selectedCustomer.documentId}
                                        </span>
                                    )}
                                    <BalanceChip customer={selectedCustomer} rate={effectiveRate} testId="customer-balance-chip" />
                                </div>
                            )}
                        </div>
                    </div>
                    <ChevronDown size={16} className={`text-slate-400 transition-transform shrink-0 ${showCustomerPicker ? 'rotate-180' : ''}`} />
                </button>
                {selectedCustomer && (
                    <button
                        type="button"
                        onClick={() => selectCustomer('')}
                        aria-label="Quitar cliente y volver a Consumidor Final"
                        title="Volver a Consumidor Final"
                        className="min-w-[42px] px-2 flex items-center justify-center border-l border-slate-100 dark:border-slate-800 text-slate-400 hover:text-red-500 hover:bg-red-50/70 dark:hover:bg-red-950/20 transition-colors active:scale-95 shrink-0"
                    >
                        <X size={15} strokeWidth={2.5} />
                    </button>
                )}
            </div>

            {/* ── Expanded panel ── */}
            {showCustomerPicker && (
                <div className="mt-1.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden shadow-xl">

                    {/* ── New customer form ── */}
                    {showNewCustomerForm ? (
                        <div className="p-4 space-y-3">
                            {/* Form header */}
                            <div className="flex items-center gap-2.5">
                                <div className="w-9 h-9 bg-brand/10 dark:bg-brand/20 rounded-full flex items-center justify-center shrink-0">
                                    <UserPlus size={16} className="text-brand dark:text-brand" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white leading-tight">Nuevo Cliente</p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">Solo el nombre es obligatorio</p>
                                </div>
                            </div>

                            {/* Nombre */}
                            <div>
                                <label className="block text-[11px] font-black text-brand-dark dark:text-brand uppercase tracking-wider mb-1">
                                    Nombre *
                                </label>
                                <input
                                    ref={nameRef}
                                    type="text"
                                    placeholder="Ej: Juan Pérez"
                                    value={newClientName}
                                    onChange={e => setNewClientName(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleCreateClient()}
                                    className="w-full text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 font-bold text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand transition-all"
                                />
                            </div>

                            {/* Cédula + Teléfono en grid */}
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                                        Cédula / RIF
                                    </label>
                                    <div className="flex items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus-within:ring-2 focus-within:ring-brand/40 focus-within:border-brand transition-all overflow-hidden">
                                        <div className="flex items-center gap-0.5 pl-1 pr-1 py-1 border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 shrink-0">
                                            {FISCAL_DOC_PREFIXES.slice(0, 4).map(p => (
                                                <button
                                                    key={p}
                                                    type="button"
                                                    onClick={() => setNewClientDocPrefix(p)}
                                                    className={`w-6 h-7 rounded-lg text-[10px] font-black transition-all ${newClientDocPrefix === p ? 'bg-brand text-white shadow-xs' : 'text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-800'}`}
                                                >
                                                    {p}
                                                </button>
                                            ))}
                                        </div>
                                        <input
                                            type="text"
                                            placeholder="12345678"
                                            value={newClientDocument}
                                            onChange={e => setNewClientDocument(e.target.value.toUpperCase().replace(/^[VJEGP]\s*-?\s*/, ''))}
                                            onKeyDown={e => e.key === 'Enter' && handleCreateClient()}
                                            className="flex-1 min-w-0 bg-transparent px-2 py-2.5 text-sm text-slate-700 dark:text-white outline-none uppercase"
                                        />
                                    </div>
                                </div>
                                <div>
                                    <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                                        Teléfono
                                    </label>
                                    <div className="w-full flex items-center bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl focus-within:ring-2 focus-within:ring-brand/40 focus-within:border-brand transition-all overflow-hidden">
                                        <span className="px-2 py-2.5 text-[11px] font-black text-brand border-r border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 shrink-0 select-none">+58</span>
                                        <input
                                            type="tel"
                                            placeholder="0412…"
                                            value={newClientPhone}
                                            onChange={e => setNewClientPhone(e.target.value.replace(/^\+?58/, ''))}
                                            onKeyDown={e => e.key === 'Enter' && handleCreateClient()}
                                            className="flex-1 bg-transparent px-2 py-2.5 text-sm text-slate-700 dark:text-white outline-none placeholder:text-slate-400 min-w-0"
                                        />
                                    </div>
                                </div>
                            </div>

                            <div>
                                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1">
                                    Correo (opcional · para facturas digitales)
                                </label>
                                <input
                                    type="email"
                                    placeholder="cliente@correo.com"
                                    value={newClientEmail}
                                    onChange={e => setNewClientEmail(e.target.value)}
                                    onKeyDown={e => e.key === 'Enter' && handleCreateClient()}
                                    className="w-full text-sm bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand transition-all"
                                />
                            </div>

                            {/* Actions */}
                            <div className="flex gap-2 pt-0.5">
                                <button
                                    type="button"
                                    onClick={cancelNewForm}
                                    className="flex-1 min-h-[44px] py-2.5 text-sm font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 rounded-xl hover:bg-slate-200 dark:hover:bg-slate-700 active:scale-95 transition-all"
                                >
                                    Cancelar
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCreateClient}
                                    disabled={!newClientName.trim() || savingClient}
                                    className="flex-1 min-h-[44px] py-2.5 text-sm font-bold text-white bg-brand hover:bg-brand-dark rounded-xl disabled:bg-slate-200 disabled:text-slate-600 dark:disabled:bg-slate-800 dark:disabled:text-slate-400 disabled:cursor-not-allowed active:scale-95 transition-all flex items-center justify-center gap-2 shadow-sm"
                                >
                                    <Check size={15} />
                                    {savingClient ? 'Guardando…' : 'Crear y Usar'}
                                </button>
                            </div>
                        </div>
                    ) : (
                        <>
                            {/* ── Search bar ── */}
                            <div className="p-2 border-b border-slate-100 dark:border-slate-800">
                                <div className="flex items-center gap-2 bg-slate-50 dark:bg-slate-800 rounded-xl px-3 py-2">
                                    <Search size={14} className="text-slate-400 shrink-0" />
                                    <input
                                        ref={searchRef}
                                        type="text"
                                        placeholder="Buscar nombre, cédula o teléfono..."
                                        value={search}
                                        onChange={e => setSearch(e.target.value)}
                                        className="flex-1 bg-transparent text-sm text-slate-700 dark:text-white outline-none placeholder:text-slate-400"
                                    />
                                    {search && (
                                        <button type="button" onClick={() => setSearch('')} aria-label="Limpiar búsqueda" className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 transition-colors">
                                            <X size={14} />
                                        </button>
                                    )}
                                </div>
                            </div>

                            <div className="max-h-60 overflow-y-auto overscroll-contain">

                                {/* Consumidor Final */}
                                {!search && (
                                    <button
                                        type="button"
                                        onClick={() => selectCustomer('')}
                                        className={`w-full flex items-center gap-3 px-4 py-3 transition-colors ${!selectedCustomerId ? 'bg-brand/10 dark:bg-brand/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
                                    >
                                        <div className="w-8 h-8 bg-slate-100 dark:bg-slate-800 rounded-full flex items-center justify-center shrink-0">
                                            <User size={14} className="text-slate-400" />
                                        </div>
                                        <span className={`flex-1 text-sm font-bold text-left ${!selectedCustomerId ? 'text-brand-dark dark:text-brand' : 'text-slate-600 dark:text-slate-300'}`}>
                                            Consumidor Final
                                        </span>
                                        {!selectedCustomerId && <Check size={15} className="text-brand shrink-0" />}
                                    </button>
                                )}

                                {/* Nuevo cliente */}
                                {!search && (
                                    <button
                                        type="button"
                                        onClick={() => openNewForm()}
                                        className="w-full flex items-center gap-3 px-4 py-3 border-t border-slate-100 dark:border-slate-800 text-brand-dark dark:text-brand hover:bg-brand/10 dark:hover:bg-brand/20 transition-colors"
                                    >
                                        <div className="w-8 h-8 bg-brand/10 dark:bg-brand/20 rounded-full flex items-center justify-center shrink-0">
                                            <UserPlus size={14} className="text-brand dark:text-brand" />
                                        </div>
                                        <span className="text-sm font-bold">Nuevo cliente...</span>
                                    </button>
                                )}

                                {/* Customer list */}
                                {filteredCustomers.length > 0 && (
                                    <div className={!search ? 'border-t border-slate-100 dark:border-slate-800' : ''}>
                                        {filteredCustomers.map(c => (
                                            <button
                                                type="button"
                                                key={c.id}
                                                onClick={() => selectCustomer(c.id)}
                                                className={`w-full flex items-center gap-3 px-4 py-3 border-t border-slate-100/50 dark:border-slate-800/50 first:border-t-0 transition-colors ${selectedCustomerId === c.id ? 'bg-brand/10 dark:bg-brand/20' : 'hover:bg-slate-50 dark:hover:bg-slate-800/60'}`}
                                            >
                                                <CustomerAvatar name={c.name} />
                                                <div className="flex-1 min-w-0 text-left">
                                                    <div className="flex items-center gap-1.5 min-w-0">
                                                        <p className={`text-sm font-bold truncate leading-tight capitalize ${selectedCustomerId === c.id ? 'text-brand-dark dark:text-brand' : 'text-slate-700 dark:text-slate-200'}`}>
                                                            {c.name}
                                                        </p>
                                                        {c.casheaLevel && (
                                                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-md bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 shrink-0 leading-none">
                                                                N{c.casheaLevel}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                                                        {c.code && (
                                                            <span className="font-mono text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 px-1.5 py-0.5 rounded-md leading-tight shrink-0">
                                                                {c.code}
                                                            </span>
                                                        )}
                                                        {c.documentId && (
                                                            <span className="font-mono text-[11px] font-bold text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 border border-slate-200/60 dark:border-slate-700/60 px-1.5 py-0.5 rounded-md leading-tight shrink-0">
                                                                C.I: {c.documentId}
                                                            </span>
                                                        )}
                                                        <BalanceChip customer={c} rate={effectiveRate} />
                                                    </div>
                                                </div>
                                                {selectedCustomerId === c.id && <Check size={15} className="text-brand shrink-0" />}
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {/* Empty search state */}
                                {search && filteredCustomers.length === 0 && (
                                    <div className="px-4 py-5 text-center">
                                        <p className="text-sm text-slate-500 dark:text-slate-400 font-medium">
                                            Sin resultados para <span className="font-bold text-slate-700 dark:text-slate-200">"{search}"</span>
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => openNewForm(search)}
                                            className="mt-2 inline-flex items-center gap-1.5 text-xs font-bold text-brand-dark dark:text-brand hover:underline"
                                        >
                                            <UserPlus size={13} />
                                            Crear "{search}" como nuevo cliente
                                        </button>
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            )}
        </div>
    );
}
