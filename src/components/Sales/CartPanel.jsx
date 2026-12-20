import React from 'react';
import { ShoppingCart, Plus, Minus, X, CheckCircle, Package, Trash2, DollarSign, Percent, Search, Pause, Wallet, UserPlus, UserCheck, Receipt, RotateCcw, List, LayoutList, Lock } from 'lucide-react';
import { formatBs, formatCop, getCop, formatUsd } from '../../utils/calculatorUtils';
import { mulR, round3 } from '../../utils/dinero';
import SmartImage from '../SmartImage';
import { FinancialEngine } from '../../core/FinancialEngine';
import { getCartIvaOpts } from '../../config/taxConfig';
import { showToast } from '../Toast';
import { useCartCompact, setCartCompactMode } from '../../config/salesFeatures';
import { isGranelProduct, granelUnitLabel, parseCartQuantity, formatStockDisplay, useGranelUnitMode, formatGranelDisplay, parseWeightToCanonical, formatSaleItemQuantity, formatPresentationLabel } from '../../utils/granel'; // GRANEL-001

export default function CartPanel({
    cart,
    effectiveRate,
    cartSubtotalUsd,
    cartSubtotalBs,
    cartBaseUsd,
    cartIvaUsd,
    cartTotalUsd,
    cartTotalBs,
    cartTotalCop,
    cartItemCount,
    discountData,
    onOpenDiscount,
    discountRequiresAuth = false,
    updateQty,
    removeFromCart,
    canRemoveItems = true,
    removeRequiresAuth = false,
    onRestoreItem = null,
    onCheckout,
    onClearCart,
    triggerHaptic,
    cartSelectedIndex,
    copEnabled,
    copPrimary,
    tasaCop,
    canRegistrarAporte,
    onOpenAporte,
    // Supervisor › Vender: sin atajos de teclado y con cobro bloqueable
    // (sin conexión o venta en curso). Sin onOpenDiscount no hay descuento.
    showShortcuts = true,
    checkoutDisabled = false,
    checkoutDisabledReason = '',
    // Cesta vacía: productos frecuentes para agregar con un toque (solo la caja principal).
    frequentProducts = [],
    onAddFrequent,
    // Fase 2/3 POS Pro: último ticket y selector rápido de cliente (0 px extra en cabecera).
    lastSale = null,
    onOpenLastReceipt = null,
    customers = [],
    selectedCustomerId = '',
    setSelectedCustomerId = null,
    onCreateCustomer = null,
}) {
    const [editingQtyId, setEditingQtyId] = React.useState(null);
    const [tempQty, setTempQty] = React.useState('');
    const inputRef = React.useRef(null);
    const [customerPopoverOpen, setCustomerPopoverOpen] = React.useState(false);
    const [customerQuery, setCustomerQuery] = React.useState('');
    const [creatingCustomer, setCreatingCustomer] = React.useState(false);
    const [newCustName, setNewCustName] = React.useState('');
    const [newCustPhone, setNewCustPhone] = React.useState('');
    const [newCustDoc, setNewCustDoc] = React.useState('');
    const [savingCustomer, setSavingCustomer] = React.useState(false);
    const customerPopoverRef = React.useRef(null);
    const mobileCustomerPopoverRef = React.useRef(null);
    const [lastRemoved, setLastRemoved] = React.useState(null);
    const undoTimerRef = React.useRef(null);
    const [granelUnitMode] = useGranelUnitMode();
    // Ajustes → Ventas → «Cesta»: una sola línea por artículo (automática en pantallas bajas).
    const { compact } = useCartCompact();

    React.useEffect(() => {
        return () => {
            if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        };
    }, []);

    const handleRemoveItem = (item, index) => {
        const removed = removeFromCart(item.id);
        if (removed === false || !onRestoreItem) return;
        if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
        setLastRemoved({ item, index });
        undoTimerRef.current = setTimeout(() => {
            setLastRemoved(null);
            undoTimerRef.current = null;
        }, 5000);
    };

    const handleUndoRemove = () => {
        if (!lastRemoved || !onRestoreItem) return;
        if (undoTimerRef.current) {
            clearTimeout(undoTimerRef.current);
            undoTimerRef.current = null;
        }
        triggerHaptic && triggerHaptic();
        onRestoreItem(lastRemoved.item, lastRemoved.index);
        setLastRemoved(null);
    };

    const selectedCustomer = React.useMemo(
        () => (selectedCustomerId ? customers.find((c) => String(c.id) === String(selectedCustomerId)) || null : null),
        [customers, selectedCustomerId]
    );

    const filteredCustomers = React.useMemo(() => {
        if (!customerPopoverOpen) return [];
        const q = customerQuery.trim().toLowerCase();
        const list = q
            ? customers.filter((c) =>
                (c.name || '').toLowerCase().includes(q)
                || (c.phone || '').toLowerCase().includes(q)
                || (c.document || '').toLowerCase().includes(q)
                || (c.documentId || '').toLowerCase().includes(q)
            )
            : customers;
        return list.slice(0, 8);
    }, [customers, customerQuery, customerPopoverOpen]);

    React.useEffect(() => {
        if (!customerPopoverOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setCustomerPopoverOpen(false);
                setCreatingCustomer(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [customerPopoverOpen]);

    const openCreateCustomerForm = () => {
        triggerHaptic && triggerHaptic();
        setNewCustName(customerQuery.trim());
        setNewCustPhone('');
        setNewCustDoc('');
        setCreatingCustomer(true);
    };

    const handleQuickCreateCustomer = async (e) => {
        e.preventDefault();
        const trimmedName = newCustName.trim();
        if (!trimmedName || !onCreateCustomer || savingCustomer) return;
        setSavingCustomer(true);
        try {
            const created = await onCreateCustomer(trimmedName, newCustDoc.trim(), newCustPhone.trim());
            if (created?.id) {
                setSelectedCustomerId?.(created.id);
                setCustomerQuery('');
                setCreatingCustomer(false);
                setCustomerPopoverOpen(false);
                showToast(`Cliente «${created.name}» seleccionado`, 'success');
            }
        } finally {
            setSavingCustomer(false);
        }
    };

    // Calcular el total en Bolívares para mostrar en la cesta usando la tasa de referencia si hay Doble Precio
    const displayCartTotalBs = React.useMemo(() => {
        if (!cart || cart.length === 0) return 0;
        const hasDualItem = cart.some(i => i.pricingMode === 'dual_usd' && parseFloat(i.priceBsUsdRef) > 0);
        if (hasDualItem) {
            const bsTotals = FinancialEngine.buildCartTotals(cart, discountData, effectiveRate, tasaCop, true, getCartIvaOpts());
            return bsTotals.totalBs;
        }
        return cartTotalBs;
    }, [cart, discountData, effectiveRate, tasaCop, cartTotalBs]);

    const handleQtyClick = (item) => {
        triggerHaptic && triggerHaptic();
        setEditingQtyId(item.id);
        setTempQty(''); // Limpia la cifra al pulsar para edición directa
        setTimeout(() => {
            if (inputRef.current) {
                inputRef.current.focus();
                inputRef.current.select();
            }
        }, 50);
    };

    const submitCustomQty = (item) => {
        setEditingQtyId(null);
        if (!tempQty || tempQty.trim() === '') return; // Si no ingresó nada, conserva la cantidad previa

        const itemIsGranel = isGranelProduct(item);
        if (itemIsGranel) {
            // Parse adaptativo con guardarraíles anti-error (0.5 -> 500g en modo gr, etc.)
            const canonicalParsed = parseWeightToCanonical(tempQty, granelUnitMode);
            if (canonicalParsed === null || canonicalParsed <= 0) {
                showToast('Cantidad inválida', 'warning');
                setTempQty('');
                return;
            }
            const diff = round3(canonicalParsed - (Number(item.qty) || 0));
            if (diff !== 0) {
                updateQty(item.id, diff);
            }
            setTempQty('');
            return;
        }

        const normalizedRaw = String(tempQty).trim().replace(/\s/g, '').replace(/,/g, '.');
        const rawNumber = Number(normalizedRaw);

        if (!Number.isFinite(rawNumber) || rawNumber <= 0) {
            setTempQty('');
            return;
        }

        // GRANEL-001: el editor de cesta NO permite fracciones para unidad/bulto/lote.
        // No redondeamos silenciosamente 0.5 a 1: rechazamos la entrada y conservamos
        // la cantidad previa para que el cajero no cobre una cantidad inesperada.
        if (!Number.isInteger(rawNumber)) {
            showToast('Este producto solo acepta cantidades enteras', 'warning');
            setTempQty('');
            return;
        }

        const parsed = parseCartQuantity(tempQty, false);
        if (parsed === null || parsed <= 0) {
            setTempQty('');
            return;
        }

        const diff = parsed - (Number(item.qty) || 0);
        if (diff !== 0) {
            updateQty(item.id, diff);
        }
        setTempQty('');
    };

    const renderCustomerPopoverBody = () => (
        creatingCustomer ? (
            <form onSubmit={handleQuickCreateCustomer} className="space-y-2">
                <div className="flex items-center justify-between pb-1 border-b border-slate-100 dark:border-slate-800">
                    <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                        Nuevo cliente
                    </span>
                    <button
                        type="button"
                        onClick={() => setCreatingCustomer(false)}
                        className="text-[11px] font-bold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                    >
                        Volver
                    </button>
                </div>
                <div>
                    <label htmlFor="cart-customer-new-name" className="block text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1">
                        Nombre y apellido <span className="text-red-500">*</span>
                    </label>
                    <input
                        id="cart-customer-new-name"
                        type="text"
                        data-testid="cart-customer-new-name"
                        value={newCustName}
                        onChange={(e) => setNewCustName(e.target.value)}
                        placeholder="Ej: María Pérez"
                        className="w-full px-2.5 py-2 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30"
                        autoFocus
                        required
                    />
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                    <div>
                        <label htmlFor="cart-customer-new-phone" className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 mb-0.5">
                            Teléfono (opc.)
                        </label>
                        <input
                            id="cart-customer-new-phone"
                            type="text"
                            data-testid="cart-customer-new-phone"
                            value={newCustPhone}
                            onChange={(e) => setNewCustPhone(e.target.value)}
                            placeholder="0414-0000000"
                            className="w-full px-2.5 py-1.5 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30"
                        />
                    </div>
                    <div>
                        <label htmlFor="cart-customer-new-doc" className="block text-[10px] font-bold text-slate-400 dark:text-slate-500 mb-0.5">
                            Cédula / RIF (opc.)
                        </label>
                        <input
                            id="cart-customer-new-doc"
                            type="text"
                            data-testid="cart-customer-new-doc"
                            value={newCustDoc}
                            onChange={(e) => setNewCustDoc(e.target.value)}
                            placeholder="V-12345678"
                            className="w-full px-2.5 py-1.5 text-xs font-medium rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30"
                        />
                    </div>
                </div>
                <button
                    type="submit"
                    data-testid="cart-customer-create-submit"
                    disabled={!newCustName.trim() || savingCustomer}
                    className="w-full py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-black transition-all active:scale-[0.98]"
                >
                    {savingCustomer ? 'Guardando...' : 'Guardar y seleccionar'}
                </button>
            </form>
        ) : (
            <>
                <div className="relative mb-2">
                    <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                        type="text"
                        value={customerQuery}
                        onChange={(e) => setCustomerQuery(e.target.value)}
                        placeholder="Buscar cliente por nombre o teléfono..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs font-semibold rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30"
                        autoFocus
                    />
                </div>
                <div className="max-h-52 overflow-y-auto space-y-1">
                    {filteredCustomers.length === 0 ? (
                        <p className="text-[11px] text-slate-400 text-center py-2.5 font-medium">
                            {customers.length === 0 ? 'Sin clientes registrados' : 'Sin coincidencias'}
                        </p>
                    ) : (
                        filteredCustomers.map((c) => {
                            const isPicked = String(c.id) === String(selectedCustomerId);
                            const deuda = Number(c.deuda) || 0;
                            const favor = Number(c.favor) || 0;
                            return (
                                <button
                                    key={c.id}
                                    type="button"
                                    onClick={() => {
                                        triggerHaptic && triggerHaptic();
                                        setSelectedCustomerId(c.id);
                                        setCustomerQuery('');
                                        setCustomerPopoverOpen(false);
                                    }}
                                    className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                                        isPicked
                                            ? 'bg-brand/10 text-brand-dark dark:text-brand font-black'
                                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold'
                                    }`}
                                >
                                    <span className="truncate">{c.name}</span>
                                    {deuda > 0.009 ? (
                                        <span className="text-[10px] font-black text-rose-600 dark:text-rose-400 shrink-0">
                                            Debe ${formatUsd(deuda)}
                                        </span>
                                    ) : favor > 0.009 ? (
                                        <span className="text-[10px] font-black text-emerald-600 dark:text-emerald-400 shrink-0">
                                            +${formatUsd(favor)}
                                        </span>
                                    ) : null}
                                </button>
                            );
                        })
                    )}
                </div>
                {onCreateCustomer && (
                    <button
                        type="button"
                        data-testid="cart-customer-create-open"
                        onClick={openCreateCustomerForm}
                        className="mt-2 w-full flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-700 dark:text-emerald-300 text-xs font-black transition-all active:scale-[0.98]"
                    >
                        <UserPlus size={13} className="shrink-0" />
                        <span className="truncate">
                            {customerQuery.trim()
                                ? `Crear «${customerQuery.trim()}»`
                                : 'Nuevo cliente'}
                        </span>
                    </button>
                )}
            </>
        )
    );

    const handleToggleDensity = () => {
        triggerHaptic && triggerHaptic();
        setCartCompactMode(compact ? 'never' : 'always');
    };

    return (
        <div className="flex-1 min-h-0 flex flex-col lg:bg-white lg:dark:bg-slate-900 lg:rounded-2xl lg:sm:rounded-3xl lg:border lg:border-slate-100 lg:dark:border-slate-800 lg:shadow-sm bg-transparent border-0 shadow-none">

            {/* Header */}
            <div className="relative shrink-0 hidden lg:block px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 bg-brand dark:bg-brand rounded-t-2xl sm:rounded-t-3xl">
                <div className="flex items-center justify-between gap-2">
                    <span
                        className="text-sm font-black text-white flex items-center gap-2 shrink-0"
                        title={`${cartItemCount} ${cartItemCount === 1 ? 'línea' : 'líneas'} en cesta`}
                    >
                        <ShoppingCart size={16} className="opacity-80" />
                        <span>Cesta</span>
                        <span className="text-[11px] font-bold bg-white/15 px-1.5 py-0.5 rounded-lg">
                            {cartItemCount} {cartItemCount === 1 ? 'línea' : 'líneas'}
                        </span>
                    </span>
                    <div className="flex items-center gap-1.5 min-w-0">
                    {/* Selector rápido de cliente: vive en la misma barra azul (0 px extra de altura) */}
                    {setSelectedCustomerId && (
                        <div ref={customerPopoverRef} className="relative flex items-center">
                            {selectedCustomer ? (
                                <div
                                    data-testid="cart-customer-chip"
                                    className="flex items-center gap-1 pl-2 pr-1 py-1 rounded-xl bg-white/20 text-white text-xs font-bold max-w-[140px]"
                                    title={`Cliente: ${selectedCustomer.name}`}
                                >
                                    <button
                                        type="button"
                                        onClick={() => { triggerHaptic && triggerHaptic(); setCustomerPopoverOpen((v) => !v); }}
                                        className="flex items-center gap-1 min-w-0"
                                    >
                                        <UserCheck size={13} className="shrink-0 text-emerald-200" />
                                        <span className="truncate">{selectedCustomer.name}</span>
                                    </button>
                                    <button
                                        type="button"
                                        data-testid="cart-customer-clear"
                                        onClick={() => { triggerHaptic && triggerHaptic(); setSelectedCustomerId(''); setCustomerPopoverOpen(false); }}
                                        className="p-0.5 rounded-lg hover:bg-white/25 transition-colors shrink-0"
                                        title="Quitar cliente"
                                        aria-label="Quitar cliente"
                                    >
                                        <X size={12} />
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    data-testid="cart-customer-btn"
                                    onClick={() => { triggerHaptic && triggerHaptic(); setCustomerPopoverOpen((v) => !v); }}
                                    className="flex items-center gap-1 px-2 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold active:scale-95 transition-all"
                                    title="Asignar cliente a la cesta"
                                >
                                    <UserPlus size={14} />
                                    <span className="hidden xl:inline">Cliente</span>
                                </button>
                            )}

                            {customerPopoverOpen && (
                                <>
                                    <div
                                        className="fixed inset-0 z-40"
                                        aria-hidden="true"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setCustomerPopoverOpen(false);
                                            setCreatingCustomer(false);
                                        }}
                                    />
                                    <div
                                        data-testid="cart-customer-popover"
                                        className="absolute right-0 top-full mt-2 w-72 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-2.5 z-50 animate-in fade-in slide-in-from-top-1 duration-150"
                                    >
                                        {renderCustomerPopoverBody()}
                                    </div>
                                </>
                            )}
                        </div>
                    )}

                    {/* Conmutador rápido de vista Compacta ↔ Amplia (1 clic en PC) */}
                    <button
                        type="button"
                        data-testid="cart-density-toggle"
                        onClick={handleToggleDensity}
                        className="flex items-center justify-center p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white active:scale-95 transition-all"
                        title={compact ? 'Cambiar a cesta amplia (con fotos)' : 'Cambiar a cesta compacta (más artículos)'}
                        aria-label={compact ? 'Cambiar a cesta amplia' : 'Cambiar a cesta compacta'}
                    >
                        {compact ? <LayoutList size={14} /> : <List size={14} />}
                    </button>

                    {/* Último ticket del turno (reimprimir / ver vuelto en 1 clic) */}
                    {lastSale && onOpenLastReceipt && (
                        <button
                            type="button"
                            data-testid="cart-last-receipt-btn"
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenLastReceipt(); }}
                            className="flex items-center justify-center p-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white active:scale-95 transition-all"
                            title="Ver / reimprimir último ticket"
                            aria-label="Ver o reimprimir último ticket"
                        >
                            <Receipt size={14} />
                        </button>
                    )}

                    {/* Vaciar cesta en el encabezado (igual que Farmacia); en teléfono/tablet sigue en la barra de arriba */}
                    {canRemoveItems && onClearCart && cart.length > 0 && (
                        <button
                            type="button"
                            onClick={onClearCart}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-rose-500/80 text-white text-xs font-bold active:scale-95 transition-all"
                            title={removeRequiresAuth ? 'Vaciar toda la cesta (requiere Carnet/PIN)' : 'Vaciar toda la cesta (F4)'}
                        >
                            {removeRequiresAuth ? <Lock size={13} /> : <Trash2 size={14} />}
                            Vaciar
                        </button>
                    )}
                    {canRegistrarAporte && onOpenAporte && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenAporte(); }}
                            className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold active:scale-95 transition-all"
                        >
                            <Wallet size={14} />
                            Aporte
                        </button>
                    )}
                    </div>
                </div>
            </div>

            {/* Barra rápida móvil: selector de cliente y último ticket (visible solo < lg) */}
            {(setSelectedCustomerId || (lastSale && onOpenLastReceipt)) && (
                <div className="lg:hidden shrink-0 px-3 py-2 border-b border-slate-200/70 dark:border-slate-800 bg-white/80 dark:bg-slate-900/80 flex items-center justify-between gap-2">
                    {setSelectedCustomerId ? (
                        <div ref={mobileCustomerPopoverRef} className="relative flex-1 min-w-0">
                            {selectedCustomer ? (
                                <div
                                    data-testid="cart-mobile-customer-chip"
                                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1 py-1.5 rounded-xl bg-brand/10 text-brand-dark dark:text-brand text-xs font-bold max-w-full border border-brand/20"
                                >
                                    <button
                                        type="button"
                                        onClick={() => { triggerHaptic && triggerHaptic(); setCustomerPopoverOpen((v) => !v); }}
                                        className="flex items-center gap-1.5 min-w-0"
                                    >
                                        <UserCheck size={14} className="shrink-0 text-emerald-600 dark:text-emerald-400" />
                                        <span className="truncate">{selectedCustomer.name}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => { triggerHaptic && triggerHaptic(); setSelectedCustomerId(''); setCustomerPopoverOpen(false); }}
                                        className="p-1 rounded-lg hover:bg-brand/15 transition-colors shrink-0"
                                        aria-label="Quitar cliente"
                                    >
                                        <X size={13} />
                                    </button>
                                </div>
                            ) : (
                                <button
                                    type="button"
                                    data-testid="cart-mobile-customer-btn"
                                    onClick={() => { triggerHaptic && triggerHaptic(); setCustomerPopoverOpen((v) => !v); }}
                                    className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200/80 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold active:scale-95 transition-all"
                                >
                                    <UserPlus size={14} className="text-brand" />
                                    <span>Asignar cliente</span>
                                </button>
                            )}
                            {customerPopoverOpen && (
                                <>
                                    <div
                                        className="fixed inset-0 z-40"
                                        aria-hidden="true"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setCustomerPopoverOpen(false);
                                            setCreatingCustomer(false);
                                        }}
                                    />
                                    <div
                                        data-testid="cart-mobile-customer-popover"
                                        className="absolute left-0 top-full mt-2 w-72 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-2.5 z-50 animate-in fade-in slide-in-from-top-1 duration-150"
                                    >
                                        {renderCustomerPopoverBody()}
                                    </div>
                                </>
                            )}
                        </div>
                    ) : <div />}

                    {lastSale && onOpenLastReceipt && (
                        <button
                            type="button"
                            onClick={() => { triggerHaptic && triggerHaptic(); onOpenLastReceipt(); }}
                            className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-2 min-h-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold active:scale-95 transition-all"
                            title="Ver o reimprimir último ticket"
                        >
                            <Receipt size={14} className="text-brand" />
                            <span>Último</span>
                        </button>
                    )}
                </div>
            )}

            {/* Cart Items — scrollable area with touch support */}
            <div
                className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2 sm:p-3"
                style={{ WebkitOverflowScrolling: 'touch' }}
            >
                {cart.length === 0 ? (
                    <div className="flex flex-col items-center justify-center text-slate-300 dark:text-slate-700 p-8 text-center h-full gap-2">
                        <ShoppingCart size={44} strokeWidth={1} className="opacity-30" />
                        <p className="text-sm font-bold text-slate-400">Tu cesta está vacía</p>
                        {onAddFrequent && frequentProducts.length > 0 && (
                            <div className="mt-3 w-full text-left">
                                <p className="mb-1.5 text-[10px] font-black uppercase tracking-wide text-slate-400">Productos frecuentes</p>
                                <div className="flex flex-col gap-1.5">
                                    {frequentProducts.map(fp => (
                                        <button key={fp.id} type="button"
                                            onClick={() => { triggerHaptic && triggerHaptic(); onAddFrequent(fp); }}
                                            className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 px-3 py-2 min-h-[40px] text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-brand/40 active:scale-[0.98] transition-all">
                                            <span className="break-words">{fp.name}</span>
                                            <Plus size={14} className="shrink-0 text-brand" />
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className={compact ? 'space-y-1.5' : 'space-y-2'}>
                        {cart.map((item, idx) => {
                            if (!item) return null;
                            const itemIsGranel = isGranelProduct(item);
                            const qtyDisplay = itemIsGranel
                                ? formatGranelDisplay(item.qty || 0, item, granelUnitMode)
                                : String(item.qty ?? 1);
                            const isCustomProduct = (item?.id?.toString() || '').startsWith('custom_') || item?.name === 'Venta Libre';
                            const isCashAdvance = item.isCashAdvance === true;
                            const isEditing = editingQtyId === item.id;
                            const isSelected = cartSelectedIndex === idx;

                            if (compact && !isCashAdvance) {
                                const isDual = item.pricingMode === 'dual_usd' && parseFloat(item.priceBsUsdRef) > 0;
                                const unitBs = isDual
                                    ? mulR(item.priceBsUsdRef, effectiveRate)
                                    : (item.exactBs != null ? item.exactBs : mulR(item.priceUsd, effectiveRate));
                                const lineBs = isDual
                                    ? mulR(mulR(item.priceBsUsdRef, item.qty), effectiveRate)
                                    : (item.exactBs != null ? mulR(item.exactBs, item.qty) : mulR(mulR(item.priceUsd, item.qty), effectiveRate));
                                const showLine = itemIsGranel || item.qty > 1;
                                const presentation = formatPresentationLabel(item);
                                return (
                                    <div
                                        key={item.id || `cart_item_${idx}`}
                                        data-testid="cart-row-compact"
                                        className={`flex items-center gap-2 rounded-[10px] border px-2 py-1.5 transition-colors ${
                                            isSelected
                                                ? 'bg-white dark:bg-slate-900 border-emerald-500 ring-2 ring-emerald-500/20 dark:border-emerald-400'
                                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700/80 hover:border-emerald-200 dark:hover:border-emerald-800'
                                        }`}
                                    >
                                        <div className="min-w-0 flex-1">
                                            <p className="break-words text-xs font-bold leading-tight text-slate-800 dark:text-slate-100" title={item.name}>{item.name}</p>
                                            <p
                                                className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] font-bold leading-tight text-slate-500 dark:text-slate-400"
                                                title={showLine ? `$${formatUsd(item.priceUsd)} c/u` : undefined}
                                            >
                                                {item._productMissing && <span className="rounded bg-red-50 px-1 font-black text-red-600 dark:bg-red-900/30 dark:text-red-400">Ya no existe</span>}
                                                {isDual && <span title={`Si el cliente paga en Bs, este artículo se cobra a $${formatUsd(item.priceBsUsdRef)}`} className="rounded bg-purple-50 px-1 font-black text-purple-600 dark:bg-purple-900/30 dark:text-purple-400">Precio Bs aparte</span>}
                                                {presentation && <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[11px] font-black text-brand">{presentation}</span>}
                                                {/* Con 2 o más (o granel): precio por unidad en gris y luego el total de la línea */}
                                                {showLine && (
                                                    <span className="font-semibold text-slate-400 dark:text-slate-500" data-testid="cart-row-unit-price">
                                                        ${formatUsd(item.priceUsd)} {itemIsGranel ? `/${granelUnitLabel(item)}` : 'c/u'} ·
                                                    </span>
                                                )}
                                                <span className="font-black text-emerald-600">${formatUsd(showLine ? mulR(item.priceUsd, item.qty) : item.priceUsd)}</span>
                                                <span className="text-brand">Bs {formatBs(showLine ? lineBs : unitBs)}</span>
                                                {copEnabled && tasaCop > 0 && (
                                                    <span className="text-amber-600 dark:text-amber-400" data-testid="cart-row-cop">
                                                        {formatCop(showLine ? mulR(getCop(item, tasaCop), item.qty) : getCop(item, tasaCop))} COP
                                                    </span>
                                                )}
                                            </p>
                                        </div>
                                        <div className="flex shrink-0 items-center rounded-[10px] border border-slate-200/70 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                                            <button type="button" aria-label="Quitar uno"
                                                disabled={!canRemoveItems && (itemIsGranel ? item.qty <= 0.1 : item.qty <= 1)}
                                                onClick={() => updateQty(item.id, itemIsGranel ? -0.1 : -1)}
                                                className="flex h-10 w-10 lg:h-9 lg:w-9 items-center justify-center rounded-md text-slate-600 dark:text-slate-300 transition-colors hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 active:bg-slate-200 dark:active:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed">
                                                <Minus size={15} strokeWidth={2.5} />
                                            </button>
                                            {isEditing ? (
                                                <input
                                                    ref={inputRef} type="text" value={tempQty}
                                                    onChange={e => setTempQty(e.target.value)} onFocus={e => e.target.select()}
                                                    onBlur={() => submitCustomQty(item)} onKeyDown={e => { if (e.key === 'Enter') submitCustomQty(item); }}
                                                    placeholder={itemIsGranel && granelUnitMode === 'gr_ml' ? String(Math.round((item.qty || 0) * 1000)) : String(item.qty ?? 1)}
                                                    className="h-9 w-14 rounded-md border border-emerald-500 bg-white px-1 text-center text-xs font-black text-slate-700 outline-none dark:bg-slate-900 dark:text-white"
                                                    inputMode={itemIsGranel ? 'decimal' : 'numeric'}
                                                />
                                            ) : (
                                                <span aria-label={`Cantidad de ${item.name}`} onClick={() => handleQtyClick(item)}
                                                    className="min-w-[2.25rem] cursor-pointer whitespace-nowrap px-1.5 text-center text-xs font-black text-slate-800 transition-colors hover:text-emerald-500 dark:text-white">
                                                    {qtyDisplay}
                                                </span>
                                            )}
                                            <button type="button" aria-label="Agregar uno" onClick={() => updateQty(item.id, itemIsGranel ? 0.1 : 1)}
                                                className="flex h-10 w-10 lg:h-9 lg:w-9 items-center justify-center rounded-md text-slate-600 dark:text-slate-300 transition-colors hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 active:bg-slate-200 dark:active:bg-slate-700">
                                                <Plus size={15} strokeWidth={2.5} />
                                            </button>
                                        </div>
                                        {canRemoveItems && (
                                            <button type="button" aria-label="Eliminar del carrito"
                                                title={removeRequiresAuth ? 'Eliminar artículo (requiere Carnet/PIN)' : 'Eliminar del carrito'}
                                                onClick={() => handleRemoveItem(item, idx)}
                                                className={`ml-2 flex h-10 w-10 lg:h-9 lg:w-9 shrink-0 items-center justify-center rounded-[10px] transition-colors ${
                                                    removeRequiresAuth
                                                        ? 'bg-amber-50 text-amber-600 hover:bg-amber-100 dark:bg-amber-950/30 dark:text-amber-400 dark:hover:bg-amber-900/50'
                                                        : 'bg-rose-50 text-rose-500 hover:bg-rose-100 dark:bg-rose-950/30 dark:hover:bg-rose-900/50'
                                                }`}>
                                                {removeRequiresAuth ? <Lock size={14} /> : <X size={15} />}
                                            </button>
                                        )}
                                    </div>
                                );
                            }

                            return (
                                <div key={item.id || `cart_item_${idx}`} data-testid="cart-row-wide" className={`group rounded-2xl p-2 border flex flex-col gap-1.5 transition-colors relative ${
                                    isCashAdvance
                                        ? (isSelected
                                            ? 'bg-amber-50/50 dark:bg-amber-950/20 border-amber-500 ring-2 ring-amber-500/20 dark:border-amber-400 dark:ring-amber-400/20'
                                            : 'bg-amber-50/30 dark:bg-amber-950/10 border-amber-200/50 dark:border-amber-900/40 hover:border-amber-400')
                                        : (isSelected 
                                            ? 'bg-white dark:bg-slate-900 border-emerald-500 ring-2 ring-emerald-500/20 dark:border-emerald-400 dark:ring-emerald-400/20' 
                                            : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800/80 hover:border-emerald-200 dark:hover:border-emerald-800')
                                }`}>
                                    {/* Fila principal: Imagen + Nombre/Precio + Controles integrados (más productos visibles sin scroll) */}
                                    <div className="flex items-center gap-2 w-full min-w-0">
                                        <div className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 overflow-hidden ${
                                            isCashAdvance 
                                                ? 'bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-400'
                                                : isCustomProduct 
                                                ? 'bg-emerald-50 dark:bg-emerald-900/40 text-emerald-600' 
                                                : 'bg-slate-50 dark:bg-slate-950'
                                        }`}>
                                            {isCashAdvance ? (
                                                <DollarSign size={18} />
                                            ) : (
                                                <SmartImage
                                                    src={item.image}
                                                    product={item}
                                                    alt={item.name}
                                                    className="w-full h-full object-contain mix-blend-multiply dark:mix-blend-normal"
                                                    fallbackIcon={
                                                        isCustomProduct ? (
                                                            <DollarSign size={18} />
                                                        ) : (
                                                            <Package size={15} className="text-slate-300" />
                                                        )
                                                    }
                                                />
                                            )}
                                        </div>
                                        <div className="flex-1 min-w-0">
                                            <p className="text-xs font-bold text-slate-800 dark:text-slate-100 leading-tight mb-0.5 break-words">{item.name}</p>
                                            {/* BULTOS-001: badge de presentación — distingue bulto de unidad suelta */}
                                            {!isCashAdvance && formatPresentationLabel(item) && (
                                                <p className="inline-flex items-center gap-1 text-[11px] font-black text-brand dark:text-brand bg-brand/10 px-1.5 py-0.5 rounded leading-none mb-1">
                                                    <Package size={10} /> {formatPresentationLabel(item)}
                                                </p>
                                            )}
                                            <div className="flex items-center flex-wrap gap-1">
                                                {/* SYNC-CESTA-001: el producto salió del catálogo con la línea ya cargada. */}
                                                {!isCashAdvance && item._productMissing && (
                                                    <p
                                                        title="El producto ya no existe en el inventario. La línea conserva los datos con los que se agregó."
                                                        className="text-[10px] font-black text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-900/30 px-1 py-0.2 rounded"
                                                    >
                                                        Producto ya no existe
                                                    </p>
                                                )}
                                                {/* AVISO-REPRECIO: si el cliente paga en Bs, este ítem se cobra a su Ref. */}
                                                {!isCashAdvance && item.pricingMode === 'dual_usd' && parseFloat(item.priceBsUsdRef) > 0 && (
                                                    <p
                                                        title={`Si el cliente paga en Bs, este artículo se cobra a $${formatUsd(item.priceBsUsdRef)}`}
                                                        className="text-[10px] font-black text-purple-600 dark:text-purple-400 bg-purple-50 dark:bg-purple-900/30 px-1 py-0.2 rounded cursor-help"
                                                    >
                                                        Precio Bs aparte
                                                    </p>
                                                )}
                                                {isCashAdvance ? (
                                                    <>
                                                        <p className="text-[10px] font-black text-amber-700 dark:text-amber-400 bg-amber-100 dark:bg-amber-900/30 px-1 py-0.2 rounded">
                                                            {item.currency === 'BS' ? `Bs ${formatBs(item.exactBs)}` : `$${formatUsd(item.priceUsd)}`}
                                                        </p>
                                                        <p className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                                                            {`Comisión: ${item.comisionPct}% (+${item.currency === 'BS' ? formatBs(item.montoComision) + ' Bs' : '$' + formatUsd(item.montoComision)})`}
                                                        </p>
                                                    </>
                                                ) : (
                                                    copEnabled && tasaCop > 0 ? (
                                                        copPrimary ? (
                                                            <>
                                                                <p className="text-[10px] font-black text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-900/30 px-1 py-0.2 rounded">{formatCop(getCop(item, tasaCop))} COP</p>
                                                                <p className="text-[10px] font-bold text-emerald-600">${formatUsd(item.priceUsd)}</p>
                                                                <p className="text-[10px] font-bold text-brand dark:text-brand">Bs {item.exactBs != null ? formatBs(item.exactBs) : formatBs(mulR(item.priceUsd, effectiveRate))}</p>
                                                            </>
                                                        ) : (
                                                            <>
                                                                <p className="text-[10px] font-black text-emerald-600 bg-emerald-50 dark:bg-emerald-900/30 px-1 py-0.2 rounded">${formatUsd(item.priceUsd)}</p>
                                                                <p className="text-[10px] font-bold text-amber-600 dark:text-amber-400">{formatCop(getCop(item, tasaCop))} COP</p>
                                                                <p className="text-[10px] font-bold text-brand dark:text-brand">Bs {item.exactBs != null ? formatBs(item.exactBs) : formatBs(mulR(item.priceUsd, effectiveRate))}</p>
                                                            </>
                                                        )
                                                    ) : (
                                                        <>
                                                            <p className="text-[11px] font-black text-emerald-700 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-900/30 px-1.5 py-0.5 rounded">${formatUsd(item.priceUsd)}</p>
                                                            <p className="text-[11px] font-bold text-brand dark:text-brand">
                                                                {item.pricingMode === 'dual_usd' && parseFloat(item.priceBsUsdRef) > 0
                                                                    ? `Bs ${formatBs(mulR(item.priceBsUsdRef, effectiveRate))}`
                                                                    : `Bs ${item.exactBs != null ? formatBs(item.exactBs) : formatBs(mulR(item.priceUsd, effectiveRate))}`
                                                                }
                                                            </p>
                                                        </>
                                                    )
                                                )}
                                            </div>
                                        </div>

                                        {/* Controles alineados a la derecha */}
                                        <div className="flex items-center gap-1 shrink-0">
                                            {isCashAdvance ? (
                                                <div className="px-2 py-0.5 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400 rounded-lg text-[10px] font-black select-none border border-amber-200/40">
                                                    Único
                                                </div>
                                            ) : (
                                                <div className="flex items-center bg-slate-50 dark:bg-slate-800 rounded-lg p-0.5 border border-slate-200/60 dark:border-slate-700">
                                                    <button 
                                                        type="button"
                                                        aria-label="Quitar uno" 
                                                        disabled={!canRemoveItems && (itemIsGranel ? item.qty <= 0.1 : item.qty <= 1)}
                                                        onClick={() => updateQty(item.id, itemIsGranel ? -0.1 : -1)} 
                                                        className="w-9 h-9 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors rounded-md active:bg-slate-200 dark:active:bg-slate-700 disabled:opacity-30 disabled:cursor-not-allowed"
                                                    >
                                                        <Minus size={15} strokeWidth={2.5} />
                                                    </button>
                                                    
                                                    {isEditing ? (
                                                        <input
                                                            ref={inputRef}
                                                            type="text"
                                                            value={tempQty}
                                                            onChange={e => setTempQty(e.target.value)}
                                                            onFocus={e => e.target.select()}
                                                            onBlur={() => submitCustomQty(item)}
                                                            onKeyDown={e => { if (e.key === 'Enter') submitCustomQty(item) }}
                                                            placeholder={itemIsGranel && granelUnitMode === 'gr_ml' ? String(Math.round((item.qty || 0) * 1000)) : String(item.qty ?? 1)}
                                                            className="min-w-[3rem] w-14 h-9 px-1 text-center font-black text-slate-700 bg-white dark:bg-slate-900 dark:text-white border border-emerald-500 rounded-md text-xs outline-none"
                                                            inputMode={itemIsGranel ? "decimal" : "numeric"}
                                                        />
                                                    ) : (
                                                        <span
                                                            aria-label={`Cantidad de ${item.name}`}
                                                            onClick={() => handleQtyClick(item)}
                                                            className="min-w-[2.25rem] px-1.5 text-center font-black text-slate-800 dark:text-white text-xs cursor-pointer hover:text-emerald-500 transition-colors whitespace-nowrap"
                                                        >
                                                            {qtyDisplay}
                                                        </span>
                                                    )}

                                                    <button 
                                                        type="button"
                                                        aria-label="Agregar uno" 
                                                        onClick={() => updateQty(item.id, itemIsGranel ? 0.1 : 1)} 
                                                        className="w-9 h-9 min-h-[36px] min-w-[36px] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors rounded-md active:bg-slate-200 dark:active:bg-slate-700"
                                                    >
                                                        <Plus size={15} strokeWidth={2.5} />
                                                    </button>
                                                </div>
                                            )}

                                            {canRemoveItems && (
                                                <button 
                                                    type="button"
                                                    aria-label="Eliminar del carrito" 
                                                    title={removeRequiresAuth ? 'Eliminar artículo (requiere Carnet/PIN)' : 'Eliminar del carrito'}
                                                    onClick={() => handleRemoveItem(item, idx)} 
                                                    className={`ml-1.5 w-9 h-9 min-w-[36px] min-h-[36px] flex items-center justify-center transition-colors rounded-lg shrink-0 ${
                                                        removeRequiresAuth
                                                            ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-600 dark:text-amber-400 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                                                            : 'bg-rose-50 dark:bg-rose-950/30 text-rose-500 hover:bg-rose-100 dark:hover:bg-rose-900/50'
                                                    }`}
                                                >
                                                    {removeRequiresAuth ? <Lock size={13} /> : <X size={14} />}
                                                </button>
                                            )}
                                        </div>
                                    </div>

                                    {/* Fila 2: Subtotal Dual ($ + Bs) — solo cuando hay 2+ unidades o granel */}
                                    {(itemIsGranel || item.qty > 1) && (
                                        <div className="flex items-center justify-between gap-1.5 w-full pt-1 border-t border-slate-100 dark:border-slate-800/60">
                                            <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">Subtotal</span>
                                            <div className="flex items-center gap-1.5 min-w-0">
                                                <span className="text-xs font-black text-slate-800 dark:text-white shrink-0">${formatUsd(mulR(item.priceUsd, item.qty))}</span>
                                                <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 truncate">
                                                    (Bs {formatBs(
                                                        item.pricingMode === 'dual_usd' && parseFloat(item.priceBsUsdRef) > 0
                                                            ? mulR(mulR(item.priceBsUsdRef, item.qty), effectiveRate)
                                                            : (item.exactBs != null ? mulR(item.exactBs, item.qty) : mulR(mulR(item.priceUsd, item.qty), effectiveRate))
                                                    )})
                                                </span>
                                            </div>
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>

            {/* Aviso temporal para deshacer el último producto eliminado */}
            {lastRemoved && onRestoreItem && (
                <div
                    role="status"
                    data-testid="cart-undo-bar"
                    className="shrink-0 mx-2 sm:mx-3 mb-2 flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-800 dark:bg-slate-950 px-3 py-2 text-white shadow-md animate-in fade-in slide-in-from-bottom-1 duration-150"
                >
                    <span className="text-xs font-semibold truncate">
                        Quitado: <strong className="font-black">{lastRemoved.item.name}</strong>
                    </span>
                    <button
                        type="button"
                        data-testid="cart-undo-btn"
                        onClick={handleUndoRemove}
                        className="shrink-0 flex items-center gap-1 rounded-lg bg-emerald-500 hover:bg-emerald-600 px-2.5 py-1.5 text-xs font-black text-white active:scale-95 transition-all"
                    >
                        <RotateCcw size={13} />
                        Deshacer
                    </button>
                </div>
            )}

            {/* Footer — shrink-0, always visible at bottom of flex container */}
            <div className="shrink-0 p-3 sm:p-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:pb-[calc(1rem+env(safe-area-inset-bottom))] lg:pb-4 bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 rounded-b-none lg:rounded-b-2xl lg:sm:rounded-b-3xl space-y-2">
                
                {/* Botón de Descuento */}
                {onOpenDiscount && (
                <button
                    onClick={() => { triggerHaptic && triggerHaptic(); onOpenDiscount(); }}
                    disabled={cart.length === 0}
                    title={discountRequiresAuth ? 'Requiere PIN o carnet de encargado para aplicar descuento' : undefined}
                    className={`w-full rounded-xl flex items-center justify-between transition-all outline-none focus:ring-2 focus:ring-brand/50 ${discountData?.active ? 'py-2 sm:py-2.5 px-3 sm:px-4 bg-amber-100/80 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 border border-amber-200 dark:border-amber-800/60' : 'py-1.5 px-3 bg-slate-50 dark:bg-slate-800/50 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 border border-slate-200 dark:border-slate-700 disabled:opacity-50 disabled:cursor-not-allowed'}`}
                >
                    <div className="flex items-center gap-2">
                        <Percent size={14} className={discountData?.active ? 'text-amber-600 dark:text-amber-500' : ''} />
                        <span className="text-xs font-bold">
                            {discountData?.active ? 'Descuento Aplicado' : 'Añadir Descuento'}
                        </span>
                    </div>
                    {!discountData?.active && discountRequiresAuth && (
                        <span
                            data-testid="discount-requires-auth-badge"
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100/90 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 text-[10px] font-black"
                        >
                            <Lock size={11} />
                            Carnet/PIN
                        </span>
                    )}
                    {discountData?.active && (
                        <div className="flex items-center gap-2">
                            <span className="text-[10px] sm:text-xs font-bold bg-amber-200 dark:bg-amber-800/80 px-2 py-0.5 rounded-md">
                                {discountData.type === 'percentage' ? `${discountData.value}%` : 'Fijo'}
                            </span>
                            {copEnabled && tasaCop > 0 && copPrimary ? (
                                <>
                                    <span className="font-black text-amber-600 dark:text-amber-400">{`-${formatCop(discountData.amountUsd * tasaCop)} COP`}</span>
                                    <span className="text-[9px] font-medium text-amber-600/70 dark:text-amber-400/70 ml-1">-${discountData.amountUsd.toFixed(2)}</span>
                                </>
                            ) : (
                                <>
                                    <span className="font-black text-xs">{`-$${discountData.amountUsd.toFixed(2)}`}</span>
                                    {copEnabled && tasaCop > 0 && (
                                        <span className="text-[9px] font-medium text-amber-600/70 dark:text-amber-400/70 ml-1">-{formatCop(discountData.amountUsd * tasaCop)} COP</span>
                                    )}
                                </>
                            )}
                        </div>
                    )}
                </button>
                )}

                {/* Subtotal: solo se muestra cuando aporta información nueva (descuento activo o diferencia con total) */}
                {(Boolean(discountData?.active) || Math.abs((cartSubtotalUsd || 0) - (cartTotalUsd || 0)) > 0.004) && (
                <div className="flex justify-between items-center text-xs font-bold text-slate-500 px-1 pt-0.5">
                    <span>Subtotal</span>
                    <span>
                        {copEnabled && tasaCop > 0
                            ? (copPrimary
                                ? `${formatCop(cartSubtotalUsd * tasaCop)} COP · $${cartSubtotalUsd.toFixed(2)}`
                                : `$${cartSubtotalUsd.toFixed(2)} · ${formatCop(cartSubtotalUsd * tasaCop)} COP`)
                            : `$${cartSubtotalUsd.toFixed(2)}`}
                    </span>
                </div>
                )}

                {/* Desglose IVA: solo si la venta tiene IVA. Sin IVA, la cesta no cambia. */}
                {cartIvaUsd > 0 && (
                    <div className="flex flex-col gap-0.5 text-xs font-bold text-slate-500 px-1">
                        <div className="flex justify-between items-center">
                            <span>Base (sin IVA)</span>
                            <span>${formatUsd(cartBaseUsd)}</span>
                        </div>
                        <div className="flex justify-between items-center">
                            <span>IVA</span>
                            <span>${formatUsd(cartIvaUsd)}{effectiveRate > 0 ? ` · Bs ${formatBs(mulR(cartIvaUsd, effectiveRate))}` : ''}</span>
                        </div>
                    </div>
                )}

                {/* Caja de totales doble columna */}
                <div className="flex rounded-2xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-slate-50/50 dark:bg-slate-950/20">
                    <div className="flex-1 p-3 flex flex-col items-start">
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">TOTAL $</span>
                        <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white leading-none">
                            ${cartTotalUsd.toFixed(2)}
                        </span>
                    </div>
                    <div className="w-px bg-slate-200 dark:bg-slate-850" />
                    <div className="flex-1 p-3 flex flex-col items-end">
                        <span className="text-[9px] font-black uppercase tracking-wider text-slate-400 mb-0.5">BOLÍVARES</span>
                        <span className="text-xl sm:text-2xl font-black text-brand dark:text-brand leading-none">
                            {formatBs(displayCartTotalBs)}
                        </span>
                    </div>
                </div>

                {/* Botones de acción */}
                <div className="flex gap-2">
                    <button
                        disabled={cart.length === 0 || checkoutDisabled}
                        onClick={onCheckout}
                        className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-black text-sm rounded-xl flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 active:scale-[0.98] transition-all"
                    >
                        {cart.length > 0 && checkoutDisabled && checkoutDisabledReason ? (
                            <span className="truncate px-2">{checkoutDisabledReason}</span>
                        ) : (
                            <>
                                <CheckCircle size={18} className="opacity-80" />
                                COBRAR
                                {showShortcuts && <kbd className="hidden lg:inline bg-white/20 px-1.5 py-0.5 rounded text-[9px] font-mono leading-none">F9</kbd>}
                            </>
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}
