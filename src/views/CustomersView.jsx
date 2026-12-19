import { useState, useEffect, useMemo, useRef } from 'react';
// v1.2.0: useReveal hook para animaciones reveal-on-scroll (design system "Precios al Día")
import { useReveal } from '../hooks/useReveal';
import { matchesSearch as matchesSearchFields } from '../utils/searchMatch';
import { FISCAL_DOC_PREFIXES, splitFiscalDoc, joinFiscalDoc, normalizeOptionalEmail } from '../utils/fiscalDocument';
import { Users, Plus, Search, User, X, Trash2, Pencil, Phone, RefreshCw, Save, ArrowUpRight, Clock, CheckCircle2, CreditCard, ShoppingBag, Truck, Smartphone, Download, ChevronRight, Printer } from 'lucide-react';
import { printCustomerStatementThermal } from '../utils/customerStatementTicket';
import { sumR, mulR } from '../utils/dinero';
import { storageService } from '../utils/storageService';
import { withLock } from '../utils/withLock';
import { buildUnifiedCustomerHistory } from '../utils/customerHistory';
import { isNubeSyncActive } from '../nube/localWriteHook';
import { mergeScreenList } from '../nube/staleListGuard';
import { showToast } from '../components/Toast';
import { formatBs, formatUsd, formatCop } from '../utils/calculatorUtils';
import { applyCustomerMovement } from '../services/customerWalletService';
import { CUSTOMER_MOVEMENT_TYPES, CUSTOMER_LEDGER_KEY, getCustomerBalance } from '../utils/customerLedger';
import { buildCustomerCreditLens, fiadoCustomerIds } from '../utils/customerCreditLens';
import TransactionModal from '../components/Customers/TransactionModal';
import { saleWalletNotes } from '../utils/customerBalanceText';
import { processCustomerTransaction } from '../utils/customerTransactionProcessor';
import { processCasheaRemittance } from '../utils/casheaRemittanceProcessor';
import CasheaRemittanceModal from '../components/Customers/CasheaRemittanceModal';
import ConfirmModal from '../components/ConfirmModal';
import EmptyState from '../components/EmptyState';
import SwipeableItem from '../components/SwipeableItem';
import { useProductContext } from '../context/ProductContext';
import { useAudit } from '../hooks/useAudit';
import { useSounds } from '../hooks/useSounds';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../hooks/usePermissions';
import { useSupplierManagement } from '../hooks/useSupplierManagement';
import { usePagination } from '../hooks/usePagination';
import PaginationBar from '../components/PaginationBar';
import CasheaIcon from '../components/CasheaIcon';
import { formatSaleItemQuantity } from '../utils/granel';

// Importaciones de Proveedores
import SuppliersList from '../components/Suppliers/SuppliersList';
import { AddSupplierModal, AddInvoiceModal, PayInvoiceModal, SupplierDetailsSheet, EditInvoiceModal } from '../components/Suppliers/SupplierModals';
import { getActivePaymentMethods } from '../config/paymentMethods';

// Gestión › Nómina (plan 2026-11-14-plan-nomina-simple-bodega.md, F3)
import GestionTabs, { canOpenGestionTab } from '../components/Gestion/GestionTabs';
import PayrollPanel from '../components/Payroll/PayrollPanel';
import PlanLockModal from '../components/common/PlanLockModal';
import { usePlanFeatures } from '../hooks/usePlanFeatures';

export default function CustomersView({ triggerHaptic, isActive }) {
    // v1.2.0: reveal-on-scroll para header, filtros y lista de tarjetas.
    const revealRef = useReveal();
    const planCaps = usePlanFeatures();
    const [showPayrollPlanLock, setShowPayrollPlanLock] = useState(false);
    const [customers, setCustomers] = useState([]);
    const [searchTerm, setSearchTerm] = useState('');
    const [filterType, setFilterType] = useState('all'); // 'all' | 'deuda' | 'favor' | 'fiadoMes' | 'cashea'
    const [ledger, setLedger] = useState([]);
    const [isAddModalOpen, setIsAddModalOpen] = useState(false);

    const usuarioActivo = useAuthStore(state => state.usuarioActivo);
    const { requireLogin, can, isCajero } = usePermissions();
    const isAdmin = can(PERMISSIONS.CUSTOMERS_DELETE);

    // Modal de Abono / Crédito
    const [transactionModal, setTransactionModal] = useState({ isOpen: false, type: null, customer: null }); // type: 'ABONO' | 'CREDITO'
    const [casheaModalCustomer, setCasheaModalCustomer] = useState(null);
    const [transactionAmount, setTransactionAmount] = useState('');
    const [currencyMode, setCurrencyMode] = useState('BS'); // 'BS' | 'USD'
    const [paymentMethod, setPaymentMethod] = useState('efectivo_bs');
    const [activePaymentMethods, setActivePaymentMethods] = useState([]);
    const [resetBalanceCustomer, setResetBalanceCustomer] = useState(null);
    const { effectiveRate, rates, tasaCop, copEnabled, copPrimary } = useProductContext();
    // Proveedores: el BCV real (decisión de a3562ba — facturas y pagos se
    // convierten contra la cotización oficial). La cartera del cliente NO:
    // sus deudas nacen en la caja con `effectiveRate` (recibo «Tasa BCV
    // Aplicada»), así que un abono en Bs debe cancelar exactamente la deuda
    // que el recibo declaró en Bs — usar el BCV crudo aquí desajustaba la
    // conversión (Bs 120 de un fiado de $3 a 40 Bs/$ acreditaban $0,14).
    const bcvRate = rates?.bcv?.price || 0;
    const { log: auditLog } = useAudit();
    const { playSuccess, playError } = useSounds();
    const [expandedHistory, setExpandedHistory] = useState(null);
    const [historyData, setHistoryData] = useState([]);
    const [isLoadingHistory, setIsLoadingHistory] = useState(false);
    const expandedHistoryRef = useRef(null);
    expandedHistoryRef.current = expandedHistory;
    // Modales de Clientes
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [editingCustomer, setEditingCustomer] = useState(null);
    const [deleteCustomerTarget, setDeleteCustomerTarget] = useState(null);
    const [detailingTransaction, setDetailingTransaction] = useState(null);

    // Guard: evita eliminar clientes con deuda, saldo a favor o remesa Cashea pendiente
    const handleDeleteCustomerRequest = (customer) => {
        const deuda = customer.deuda || 0;
        const saldo = customer.favor || 0;
        const cashea = customer.casheaDeuda || 0;
        if (deuda > 0.005) {
            showToast(`No se puede eliminar: ${customer.name} tiene una deuda de $${deuda.toFixed(2)} pendiente.`, 'error');
            return;
        }
        if (saldo > 0.005) {
            showToast(`No se puede eliminar: ${customer.name} tiene un saldo a favor de $${saldo.toFixed(2)}.`, 'error');
            return;
        }
        if (cashea > 0.005) {
            showToast(`No se puede eliminar: ${customer.name} tiene una remesa Cashea pendiente de $${cashea.toFixed(2)}.`, 'error');
            return;
        }
        setDeleteCustomerTarget(customer);
    };

    // ── ESTADOS DE PROVEEDORES ──
    const defaultGestionTab = canOpenGestionTab('clientes', usuarioActivo, { requireLogin })
        ? 'clientes'
        : (canOpenGestionTab('proveedores', usuarioActivo, { requireLogin }) ? 'proveedores' : 'clientes');
    const [activeTab, setActiveTab] = useState(defaultGestionTab); // 'clientes' | 'proveedores' | 'nomina'
    const [mountedSubTabs, setMountedSubTabs] = useState(() => ({ [defaultGestionTab]: true }));
    const selectGestionTab = (nextTab) => {
        setMountedSubTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
        setActiveTab(nextTab);
    };

    // Forzar a una sub-pestaña permitida si el rol actual no tiene acceso
    useEffect(() => {
        if (!canOpenGestionTab(activeTab, usuarioActivo, { requireLogin })) {
            selectGestionTab(defaultGestionTab);
        }
    }, [usuarioActivo, requireLogin, activeTab, defaultGestionTab]);

    // Permitir abrir una sub-pestaña directa (ej. Inicio › Proveedores por vencer → Gestión › Proveedores)
    useEffect(() => {
        const applyTargetTab = (target) => {
            if (!target) return;
            if (canOpenGestionTab(target, usuarioActivo, { requireLogin })) {
                selectGestionTab(target);
            }
        };
        if (isActive !== false) {
            try {
                const pending = window.sessionStorage.getItem('gestion_target_tab');
                if (pending) {
                    window.sessionStorage.removeItem('gestion_target_tab');
                    applyTargetTab(pending);
                }
            } catch { /* noop */ }
        }
        const onOpenTab = (e) => applyTargetTab(e?.detail);
        window.addEventListener('gestion:open-tab', onOpenTab);
        return () => window.removeEventListener('gestion:open-tab', onOpenTab);
    }, [isActive, usuarioActivo, requireLogin]);

    const {
        suppliers, invoices, selectedSupplier,
        isAddSupplierModalOpen, editingSupplier,
        isAddInvoiceModalOpen, isPayInvoiceModalOpen,
        deleteSupplierTarget, supplierHistoryData,
        setSelectedSupplier, setIsAddSupplierModalOpen, setEditingSupplier,
        setIsAddInvoiceModalOpen, setIsPayInvoiceModalOpen, setDeleteSupplierTarget,
        handleSaveSupplier, handleSelectSupplier,
        handleAddInvoice, handlePayInvoice, handleDeleteSupplier, hydrateSuppliers,
        handleEditInvoice, handleDeleteInvoice, handleVoidSupplierPayment, editingInvoice, setEditingInvoice,
        deleteInvoiceTarget, setDeleteInvoiceTarget,
    } = useSupplierManagement({ bcvRate, tasaCop, copEnabled, triggerHaptic, auditLog });
    const [voidPaymentTarget, setVoidPaymentTarget] = useState(null);

    const loadCustomersData = async () => {
        const [savedCustomers, savedMethods, savedLedger] = await Promise.all([
            storageService.getItem('bodega_customers_v1', []),
            getActivePaymentMethods(),
            storageService.getItem(CUSTOMER_LEDGER_KEY, [])
        ]);
        setCustomers(savedCustomers);
        setActivePaymentMethods(savedMethods);
        setLedger(savedLedger);
    };

    const loadSuppliersData = async () => {
        const [savedSuppliers, savedInvoices] = await Promise.all([
            storageService.getItem('bodega_suppliers_v1', []),
            storageService.getItem('bodega_supplier_invoices_v1', []),
        ]);
        hydrateSuppliers(savedSuppliers, savedInvoices);
    };

    const loadData = async () => {
        await loadCustomersData();
        if (mountedSubTabs.proveedores || activeTab === 'proveedores') {
            await loadSuppliersData();
        }
    };

    useEffect(() => {
        loadCustomersData();
    }, []);

    // Carga bajo demanda de Proveedores: solo lee disco cuando el usuario entra a Proveedores.
    useEffect(() => {
        if (activeTab === 'proveedores') {
            loadSuppliersData();
        }
    }, [activeTab]);

    // Re-sincronizar cuando el usuario navega a esta tab para reflejar cambios
    // realizados por otras vistas (e.g. ventas fiadas, abonos desde el ticket)
    useEffect(() => {
        if (isActive) loadData();
    }, [isActive]);

    // BAJ-02: refrescar clientes, cartera, Cashea y métodos de pago en vivo cuando otra caja sincroniza cambios.
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onStorageUpdate = async (e) => {
            const key = e?.detail?.key;
            if (
                key === 'bodega_customers_v1'
                || key === CUSTOMER_LEDGER_KEY
                || key === 'bodega_cashea_ledger_v1'
                || key === 'bodega_payment_methods_v1'
            ) {
                loadData();
            }
            const activeCustId = expandedHistoryRef.current;
            if (activeCustId && (key === CUSTOMER_LEDGER_KEY || key === 'bodega_sales_v1')) {
                const [allSales, freshLedger] = await Promise.all([
                    storageService.getItem('bodega_sales_v1', []),
                    storageService.getItem(CUSTOMER_LEDGER_KEY, []),
                ]);
                if (expandedHistoryRef.current === activeCustId) {
                    setHistoryData(buildUnifiedCustomerHistory(activeCustId, allSales, freshLedger, { limit: 20 }));
                }
            }
        };
        window.addEventListener('app_storage_update', onStorageUpdate);
        return () => window.removeEventListener('app_storage_update', onStorageUpdate);
    }, []);

    const saveCustomers = async (updatedCustomers) => {
        // Precios al Día Nube: la lista en pantalla puede estar vieja (otra caja creó o
        // editó clientes); se funde bajo pos_write_lock para no borrarlos en la nube.
        if (isNubeSyncActive()) {
            const merged = await withLock('pos_write_lock', async () => {
                const fresh = await storageService.getItem('bodega_customers_v1', []);
                const next = mergeScreenList({ base: customers, next: updatedCustomers, fresh });
                await storageService.setItem('bodega_customers_v1', next);
                return next;
            }, { fallbackWarning: false });
            setCustomers(merged);
            return;
        }
        setCustomers(updatedCustomers);
        await storageService.setItem('bodega_customers_v1', updatedCustomers);
    };

    // LENTE-CREDITO (H2, opción C): solo lectura del ledger. Expone el crédito
    // extendido del mes aunque la cartera neta no muestre deuda (fiado consumido
    // por saldo a favor). Ver PLAN-LENS-CREDITO-EXTENDIDO.md.
    const creditLens = useMemo(() => buildCustomerCreditLens(ledger, customers), [ledger, customers]);
    const fiadoIdsMes = useMemo(() => fiadoCustomerIds(creditLens), [creditLens]);
    const portfolioSummary = useMemo(() => {
        const totalDeudaUsd = sumR(customers.map(c => c.deuda || 0));
        const totalFavorUsd = sumR(customers.map(c => c.favor || 0));
        const totalCasheaUsd = sumR(customers.map(c => c.casheaDeuda || 0));
        const conDeudaCount = customers.filter(c => (c.deuda || 0) > 0.005).length;
        const conCasheaCount = customers.filter(c => (c.casheaDeuda || 0) > 0.005).length;
        return { totalDeudaUsd, totalFavorUsd, totalCasheaUsd, conDeudaCount, conCasheaCount };
    }, [customers]);

    const filteredCustomers = customers.filter(c => {
        const matchesSearch = matchesSearchFields([c.name, c.phone, c.documentId, c.email], searchTerm);
        if (!matchesSearch) return false;
        if (filterType === 'deuda') return c.deuda > 0.01;
        if (filterType === 'favor') return c.favor > 0.01;
        if (filterType === 'fiadoMes') return fiadoIdsMes.includes(c.id);
        if (filterType === 'cashea') return (c.casheaDeuda || 0) > 0.005;
        return true;
    });

    const {
        currentPage,
        totalPages,
        paginatedItems: paginatedCustomers,
        goNext,
        goPrev,
        resetPage,
        hasNext,
        hasPrev,
        startIndex,
        endIndex,
        totalItems,
    } = usePagination(filteredCustomers, 10);

    useEffect(() => {
        resetPage();
    }, [searchTerm, filterType]);

    const toggleHistory = async (customerId) => {
        triggerHaptic && triggerHaptic();
        setExpandedHistory(customerId);
        setIsLoadingHistory(true);
        try {
            const [allSales, freshLedger] = await Promise.all([
                storageService.getItem('bodega_sales_v1', []),
                storageService.getItem(CUSTOMER_LEDGER_KEY, []),
            ]);
            const customerHistory = buildUnifiedCustomerHistory(customerId, allSales, freshLedger, { limit: 20 });
            setHistoryData(customerHistory);
        } finally {
            setIsLoadingHistory(false);
        }
    };

    const handleResetBalance = async (customer) => {
        triggerHaptic();
        setResetBalanceCustomer(customer);
    };

    const confirmResetBalance = async () => {
        const customer = resetBalanceCustomer;
        if (!customer) return;

        try {
            // casheaDeuda NO se toca: es una cuenta por cobrar A CASHEA, no saldo del
            // cliente. Reiniciar deuda/favor es un ajuste auditable, no una edición directa.
            const freshCustomers = await storageService.getItem('bodega_customers_v1', []);
            const freshCustomer = freshCustomers.find(c => c.id === customer.id);
            if (!freshCustomer) {
                showToast('El cliente ya no existe o fue eliminado.', 'error');
                setResetBalanceCustomer(null);
                return;
            }
            const balance = getCustomerBalance(freshCustomer);
            if (Math.abs(balance) > 0.005) {
                const result = await applyCustomerMovement({
                    customerId: customer.id,
                    user: usuarioActivo,
                    requireLogin,
                    movement: {
                        type: balance > 0 ? CUSTOMER_MOVEMENT_TYPES.DEBIT_ADJUSTMENT : CUSTOMER_MOVEMENT_TYPES.CREDIT_ADJUSTMENT,
                        direction: balance > 0 ? 'DEBIT' : 'CREDIT',
                        amountUsd: Math.abs(balance),
                        sourceType: 'ADMIN_ADJUSTMENT',
                        sourceId: `reset_balance:${customer.id}:${Date.now()}`,
                        reason: 'Reinicio administrativo de saldo a cero',
                    },
                });
                setCustomers(result.updatedCustomers);
                if (Array.isArray(result.ledger)) {
                    setLedger(result.ledger);
                }
            }
            showToast(`Saldo reiniciado a cero para ${customer.name}`, 'success');
            auditLog('CLIENTE', 'DEUDA_CONDONADA', `Saldo reiniciado a $0 para ${customer.name}`);
            setResetBalanceCustomer(null);
        } catch (error) {
            console.error('[CustomersView] Error reiniciando saldo:', error);
            playError?.();
            showToast(error?.message || 'No se pudo reiniciar el saldo del cliente.', 'error');
            throw error;
        }
    };

    // Registra la REMESA que Cashea envía a la bodega. Antes esto solo ponía
    // casheaDeuda en 0 sin registrar dinero, sin monto en auditoría y sin parciales
    // — y además nunca llegó a cablearse a ningún botón.
    const handleCasheaRemittance = async ({ transactionAmount, currencyMode, paymentMethod: metodo }) => {
        triggerHaptic();
        const target = casheaModalCustomer;
        if (!target) return;

        const res = await processCasheaRemittance({
            transactionAmount,
            currencyMode,
            customer: target,
            paymentMethod: metodo,
            bcvRate: effectiveRate,
            tasaCop,
            copEnabled,
        });

        if (res?.error) {
            playError();
            showToast(res.error, 'error');
            return;
        }

        await saveCustomers(res.newCustomers);
        playSuccess();
        showToast(`Remesa Cashea de $${res.aplicado.toFixed(2)} registrada para ${target.name}`, 'success');
        auditLog('CLIENTE', 'REMESA_CASHEA', `Remesa Cashea de $${res.aplicado.toFixed(2)} recibida por ${target.name}`);
        setCasheaModalCustomer(null);
    };

    // F5: `extra.payments` llega en el abono mixto ($ + Bs).
    const handleTransaction = async (extra = null) => {
        const mixedPayments = Array.isArray(extra?.payments) ? extra.payments : null;
        if (!mixedPayments && (!transactionAmount || isNaN(transactionAmount) || parseFloat(transactionAmount) <= 0)) return;
        triggerHaptic();

        const transactionResult = await processCustomerTransaction({
            transactionAmount,
            currencyMode,
            type: transactionModal.type,
            customer: transactionModal.customer,
            paymentMethod,
            bcvRate: effectiveRate,
            tasaCop,
            copEnabled,
            payments: mixedPayments,
        });

        if (transactionResult?.error) {
            playError();
            showToast(transactionResult.error, 'error');
            return;
        }
        await saveCustomers(transactionResult.newCustomers);
        playSuccess();
        showToast(`Operación de ${transactionModal.type} exitosa`, 'success');
        const detalle = mixedPayments
            ? mixedPayments.filter(p => Number(p.amount) > 0).map(p => `${p.amount} ${p.currency}`).join(' + ')
            : `${transactionAmount} ${currencyMode}`;
        auditLog('CLIENTE', transactionModal.type === 'ABONO' ? 'ABONO_REGISTRADO' : 'CREDITO_REGISTRADO', `${transactionModal.type} de ${detalle} para ${transactionModal.customer?.name}`);

        // Cerrar modal
        setTransactionModal({ isOpen: false, type: null, customer: null });
        setTransactionAmount('');
        setCurrencyMode('BS');
        setPaymentMethod('efectivo_bs');
    };

    const canNomina = canOpenGestionTab('nomina', usuarioActivo, { requireLogin });
    const canProveedores = canOpenGestionTab('proveedores', usuarioActivo, { requireLogin });
    const isClientesActive = activeTab === 'clientes' || (!canNomina && activeTab === 'nomina') || (!canProveedores && activeTab === 'proveedores');

    return (
        <div ref={revealRef} className="flex flex-col flex-1 min-h-0 h-full bg-surface-50 dark:bg-surface-950 overflow-hidden relative">
            {/* Sub-pestañas de Gestión (fijas arriba sin desmontar al cambiar de sub-pestaña) */}
            <GestionTabs
                activeTab={activeTab}
                onChange={(next) => {
                    if (next === 'nomina' && !planCaps.canPayroll) {
                        setShowPayrollPlanLock(true);
                        return;
                    }
                    selectGestionTab(next);
                }}
                isCajero={isCajero}
                triggerHaptic={triggerHaptic}
            />

            {/* ── SUB-PESTAÑA: NÓMINA ── */}
            {canNomina && (activeTab === 'nomina' || mountedSubTabs.nomina) && (
                <div className={`flex-1 min-h-0 overflow-y-auto scroll-pane-stable scrollbar-hide ${activeTab === 'nomina' ? '' : 'hidden'}`}>
                    <PayrollPanel rate={effectiveRate} isActive={isActive && activeTab === 'nomina'} triggerHaptic={triggerHaptic} />
                </div>
            )}

            {/* ── SUB-PESTAÑA: PROVEEDORES ── */}
            {canProveedores && (activeTab === 'proveedores' || mountedSubTabs.proveedores) && (
                <div className={`flex-1 min-h-0 flex flex-col overflow-hidden ${activeTab === 'proveedores' ? '' : 'hidden'}`}>
                    <div className="flex-1 min-h-0 overflow-y-auto scroll-pane-stable scrollbar-hide">
                        <SuppliersList
                            suppliers={suppliers}
                            invoices={invoices}
                            bcvRate={bcvRate}
                            tasaCop={tasaCop}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            triggerHaptic={triggerHaptic}
                            isAdmin={isAdmin}
                            onAddSupplier={() => setIsAddSupplierModalOpen(true)}
                            onSelectSupplier={handleSelectSupplier}
                            onDeleteSupplier={(s) => setDeleteSupplierTarget(s)}
                        />
                    </div>

                    {isAddSupplierModalOpen && (
                        <AddSupplierModal 
                            editingSupplier={editingSupplier}
                            onClose={() => { setIsAddSupplierModalOpen(false); setEditingSupplier(null); }} 
                            onSave={handleSaveSupplier} 
                        />
                    )}
                    {isAddInvoiceModalOpen && selectedSupplier && (
                        <AddInvoiceModal 
                            supplier={selectedSupplier}
                            bcvRate={bcvRate}
                            systemRate={effectiveRate}
                            copEnabled={copEnabled}
                            activePaymentMethods={activePaymentMethods}
                            onClose={() => setIsAddInvoiceModalOpen(false)}
                            onSave={handleAddInvoice}
                        />
                    )}
                    {isPayInvoiceModalOpen && selectedSupplier && (
                        <PayInvoiceModal
                            supplier={selectedSupplier}
                            bcvRate={bcvRate}
                            systemRate={effectiveRate}
                            tasaCop={tasaCop}
                            copEnabled={copEnabled}
                            copPrimary={copPrimary}
                            activePaymentMethods={activePaymentMethods}
                            invoices={invoices.filter(i => i.supplierId === selectedSupplier.id)}
                            payments={supplierHistoryData.filter(r => r.tipo === 'PAGO_PROVEEDOR')}
                            onClose={() => setIsPayInvoiceModalOpen(false)}
                            onSave={handlePayInvoice}
                        />
                    )}
                    <SupplierDetailsSheet
                        supplier={selectedSupplier}
                        isOpen={!!selectedSupplier}
                        isAdmin={isAdmin}
                        bcvRate={bcvRate}
                        tasaCop={tasaCop}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        historyData={supplierHistoryData}
                        triggerHaptic={triggerHaptic}
                        onClose={() => setSelectedSupplier(null)}
                        onAddInvoice={() => setIsAddInvoiceModalOpen(true)}
                        onPayInvoice={() => setIsPayInvoiceModalOpen(true)}
                        onEdit={() => { setEditingSupplier(selectedSupplier); setIsAddSupplierModalOpen(true); }}
                        onDelete={() => setDeleteSupplierTarget(selectedSupplier)}
                        onEditInvoice={(inv) => setEditingInvoice(inv)}
                        onDeleteInvoice={(inv) => setDeleteInvoiceTarget(inv)}
                        onVoidPayment={(pay) => setVoidPaymentTarget(pay)}
                    />
                    {editingInvoice && selectedSupplier && (
                        <EditInvoiceModal
                            invoice={editingInvoice}
                            onClose={() => setEditingInvoice(null)}
                            onSave={(patch) => handleEditInvoice(editingInvoice.id, patch)}
                        />
                    )}
                    <ConfirmModal
                        isOpen={!!voidPaymentTarget}
                        onClose={() => setVoidPaymentTarget(null)}
                        onConfirm={() => { handleVoidSupplierPayment(voidPaymentTarget.id); setVoidPaymentTarget(null); }}
                        title="Anular Pago"
                        message={voidPaymentTarget ? `¿Anular el pago de USD ${Math.abs(Number(voidPaymentTarget.totalUsd) || 0).toFixed(2)}? La deuda del proveedor volverá a aumentar.` : ''}
                        confirmText="Sí, anular"
                        variant="danger"
                    />
                    <ConfirmModal
                        isOpen={!!deleteInvoiceTarget}
                        onClose={() => setDeleteInvoiceTarget(null)}
                        onConfirm={() => handleDeleteInvoice(deleteInvoiceTarget)}
                        title="Eliminar Factura"
                        message={deleteInvoiceTarget ? `¿Eliminar la factura #${deleteInvoiceTarget.invoiceNumber} por USD ${deleteInvoiceTarget.amountUsd?.toFixed(2)}? La deuda del proveedor se reducirá y la foto se borrará.` : ''}
                        confirmText="Eliminar"
                        variant="danger"
                    />
                    <ConfirmModal
                        isOpen={!!deleteSupplierTarget}
                        onClose={() => setDeleteSupplierTarget(null)}
                        onConfirm={handleDeleteSupplier}
                        title="Eliminar Proveedor"
                        message={deleteSupplierTarget ? `¿Eliminar a ${deleteSupplierTarget.name}? Esta acción no se puede deshacer.` : ''}
                        confirmText="Sí, eliminar"
                        variant="danger"
                    />
                </div>
            )}

            {/* ── SUB-PESTAÑA: CLIENTES ── */}
            <div className={`flex-1 min-h-0 overflow-y-auto scroll-pane-stable scrollbar-hide p-3 sm:p-6 pb-20 lg:pb-6 ${isClientesActive ? '' : 'hidden'}`}>
                {/* Header Clientes */}
            <div className="reveal shrink-0 mb-4 flex justify-between items-start gap-3">
                <div>
                    <h2 className="text-lg sm:text-2xl font-black text-surface-700 dark:text-white tracking-tight flex items-center gap-2">
                        <Users size={26} className="text-brand" aria-hidden="true" /> Clientes
                    </h2>
                    <p className="text-sm text-surface-400 font-medium ml-1">
                        Fiados y saldos a favor
                    </p>
                </div>
                <button
                    onClick={() => { triggerHaptic(); setIsAddModalOpen(true); }}
                    className="px-4 py-2.5 min-h-[46px] bg-brand hover:bg-brand-dark text-white rounded-[12px] shadow-primary-tone active:scale-95 transition-all flex items-center gap-2"
                >
                    <Plus size={19} className="shrink-0" aria-hidden="true" />
                    <span className="text-sm font-bold hidden sm:inline">Nuevo Cliente</span>
                </button>
            </div>

            {/* Resumen financiero de 1 vistazo */}
            {customers.length > 0 && (
                <div className="reveal shrink-0 mb-4 grid grid-cols-3 gap-2.5">
                    <button
                        type="button"
                        onClick={() => { setFilterType(filterType === 'deuda' ? 'all' : 'deuda'); triggerHaptic && triggerHaptic(); }}
                        className={`text-left rounded-2xl p-3 border transition-all ${filterType === 'deuda' ? 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 shadow-sm' : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800 hover:border-rose-200'}`}
                    >
                        <p className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400">Por cobrar hoy</p>
                        <p className="text-base sm:text-lg font-black font-mono text-rose-600 dark:text-rose-400 leading-tight mt-0.5">
                            ${formatUsd(portfolioSummary.totalDeudaUsd)}
                        </p>
                        {effectiveRate > 0 && (
                            <p className="text-[10px] font-bold text-surface-400 truncate mt-0.5">
                                {formatBs(mulR(portfolioSummary.totalDeudaUsd, effectiveRate))} Bs
                            </p>
                        )}
                    </button>
                    <button
                        type="button"
                        onClick={() => { setFilterType(filterType === 'favor' ? 'all' : 'favor'); triggerHaptic && triggerHaptic(); }}
                        className={`text-left rounded-2xl p-3 border transition-all ${filterType === 'favor' ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 shadow-sm' : 'bg-white dark:bg-surface-900 border-surface-200 dark:border-surface-800 hover:border-emerald-200'}`}
                    >
                        <p className="text-[10px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Saldos a favor</p>
                        <p className="text-base sm:text-lg font-black font-mono text-emerald-600 dark:text-emerald-400 leading-tight mt-0.5">
                            ${formatUsd(portfolioSummary.totalFavorUsd)}
                        </p>
                        {effectiveRate > 0 && (
                            <p className="text-[10px] font-bold text-surface-400 truncate mt-0.5">
                                {formatBs(mulR(portfolioSummary.totalFavorUsd, effectiveRate))} Bs
                            </p>
                        )}
                    </button>
                    <div className="rounded-2xl p-3 bg-white dark:bg-surface-900 border border-surface-200 dark:border-surface-800">
                        <p className="text-[10px] font-black uppercase tracking-wider text-surface-500 dark:text-surface-400">Con deuda</p>
                        <p className="text-base sm:text-lg font-black font-mono text-surface-700 dark:text-white leading-tight mt-0.5">
                            {portfolioSummary.conDeudaCount}
                            <span className="text-xs font-bold text-surface-400 font-sans"> / {customers.length}</span>
                        </p>
                        <p className="text-[10px] font-bold text-surface-400 truncate mt-0.5">
                            {portfolioSummary.conDeudaCount === 1 ? '1 cliente' : `${portfolioSummary.conDeudaCount} clientes`}
                        </p>
                    </div>
                </div>
            )}

            {/* Búsqueda y Filtros */}
            <div className="reveal mb-5 shrink-0 flex flex-col gap-3">
                <div className="relative">
                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-surface-400" size={20} aria-hidden="true" />
                    <input
                        type="text"
                        placeholder="Buscar cliente..."
                        value={searchTerm}
                        onChange={(e) => setSearchTerm(e.target.value)}
                        className="input w-full bg-surface dark:bg-surface-900 border border-surface-200 dark:border-surface-800 rounded-[12px] pl-11 pr-4 text-surface-700 dark:text-white placeholder:text-surface-400 focus:ring-2 focus:ring-brand/50 shadow-tone-sm"
                    />
                </div>
                {/* LENTE-CREDITO: resumen del mes (solo si hubo fiados). */}
                {creditLens.totalFiadoMes > 0.001 && (
                    <p className="text-xs font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5 flex-wrap">
                        <Clock size={13} aria-hidden="true" />
                        <span>
                            Fiado este mes: ${formatUsd(creditLens.totalFiadoMes)}
                            {creditLens.totalConsumoFavorMes > 0.001 && ` · $${formatUsd(creditLens.totalConsumoFavorMes)} cubierto con saldo a favor`}
                        </span>
                    </p>
                )}
                {/* Filtros tipo Chips */}
                {/* v1.2.0: chips con min-h-[40px] (a11y) + surface tokens + .badge classes opcional. */}
                <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
                    <button
                        onClick={() => { setFilterType('all'); triggerHaptic && triggerHaptic(); }}
                        className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors ${filterType === 'all' ? 'bg-brand text-white shadow-primary-tone' : 'bg-surface dark:bg-surface-900 text-surface-600 dark:text-surface-400 border border-surface-200 dark:border-surface-800'}`}
                    >
                        Todos
                    </button>
                    <button
                        onClick={() => { setFilterType('deuda'); triggerHaptic && triggerHaptic(); }}
                        className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'deuda' ? 'bg-red-500 text-white shadow-tone-sm' : 'bg-surface dark:bg-surface-900 text-surface-600 dark:text-surface-400 border border-surface-200 dark:border-surface-800'}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${filterType === 'deuda' ? 'bg-white' : 'bg-red-500'}`}></div>
                        Con Deuda
                    </button>
                    <button
                        onClick={() => { setFilterType('favor'); triggerHaptic && triggerHaptic(); }}
                        className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'favor' ? 'bg-emerald-500 text-white shadow-tone-sm' : 'bg-surface dark:bg-surface-900 text-surface-600 dark:text-surface-400 border border-surface-200 dark:border-surface-800'}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${filterType === 'favor' ? 'bg-white' : 'bg-emerald-500'}`}></div>
                        Saldo a Favor
                    </button>
                    <button
                        onClick={() => { setFilterType('fiadoMes'); triggerHaptic && triggerHaptic(); }}
                        className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'fiadoMes' ? 'bg-amber-500 text-white shadow-tone-sm' : 'bg-surface dark:bg-surface-900 text-surface-600 dark:text-surface-400 border border-surface-200 dark:border-surface-800'}`}
                    >
                        <div className={`w-2 h-2 rounded-full ${filterType === 'fiadoMes' ? 'bg-white' : 'bg-amber-500'}`}></div>
                        Fiados del mes
                    </button>
                    <button
                        type="button"
                        data-testid="customers-filter-cashea"
                        onClick={() => { setFilterType(filterType === 'cashea' ? 'all' : 'cashea'); triggerHaptic && triggerHaptic(); }}
                        className={`px-4 py-2 min-h-[40px] rounded-full text-sm font-bold whitespace-nowrap transition-colors flex items-center gap-1.5 ${filterType === 'cashea' ? 'bg-purple-600 text-white shadow-tone-sm' : 'bg-surface dark:bg-surface-900 text-purple-700 dark:text-purple-300 border border-purple-200 dark:border-purple-800/70'}`}
                    >
                        <CasheaIcon size={13} />
                        <span>Por cobrar a Cashea</span>
                        {portfolioSummary.conCasheaCount > 0 && (
                            <span className={`text-[11px] font-black px-1.5 py-0.5 rounded-full tabular-nums ${filterType === 'cashea' ? 'bg-white/20 text-white' : 'bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300'}`}>
                                ${formatUsd(portfolioSummary.totalCasheaUsd)}
                            </span>
                        )}
                    </button>
                </div>
            </div>

            {/* Listado de Clientes */}
            <div className="flex-1 space-y-3 pb-20 lg:pb-6">
                {customers.length === 0 ? (
                    <EmptyState
                        icon={Users}
                        title="Sin Clientes"
                        description="Registra a tus clientes habituales para llevar un control de sus fiados y saldos a favor."
                        actionLabel="NUEVO CLIENTE"
                        onAction={() => { triggerHaptic && triggerHaptic(); setIsAddModalOpen(true); }}
                    />
                ) : filteredCustomers.length === 0 ? (
                    <EmptyState
                        icon={Search}
                        title="Sin resultados"
                        description={
                            filterType === 'cashea'
                                ? 'No hay remesas pendientes por cobrar a Cashea en este momento.'
                                : `No encontramos ningún cliente con el término "${searchTerm}".`
                        }
                        secondaryActionLabel="Limpiar Búsqueda"
                        onSecondaryAction={() => { setSearchTerm(''); triggerHaptic && triggerHaptic(); }}
                    />
                ) : (
                    <>
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {paginatedCustomers.map(customer => (
                            <SwipeableItem
                                key={customer.id}
                                onDelete={isAdmin ? () => handleDeleteCustomerRequest(customer) : undefined}
                                triggerHaptic={triggerHaptic}
                            >
                                <CustomerCard
                                    customer={customer}
                                    creditLensEntry={creditLens.byCustomer[customer.id]}
                                    bcvRate={effectiveRate}
                                    tasaCop={tasaCop}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    onClick={() => {
                                        setSelectedCustomer(customer);
                                        toggleHistory(customer.id);
                                    }}
                                    onDelete={isAdmin ? () => handleDeleteCustomerRequest(customer) : undefined}
                                />
                            </SwipeableItem>
                        ))}
                        </div>
                        <PaginationBar
                            currentPage={currentPage}
                            totalPages={totalPages}
                            totalItems={totalItems}
                            startIndex={startIndex}
                            endIndex={endIndex}
                            onNext={goNext}
                            onPrev={goPrev}
                            hasNext={hasNext}
                            hasPrev={hasPrev}
                            label="clientes"
                        />
                    </>
                )}
            </div>
        </div>

            {/* Modal para Agregar Cliente */}
            {
                isAddModalOpen && (
                    <AddCustomerModal
                        onClose={() => setIsAddModalOpen(false)}
                        onSave={async (newC) => {
                            const nextCodeNum = customers.reduce((mx, c) => {
                                const numPart = parseInt(c.code?.replace('CLI-', ''), 10);
                                return isNaN(numPart) ? mx : Math.max(mx, numPart);
                            }, 0) + 1;
                            const code = `CLI-${String(nextCodeNum).padStart(5, '0')}`;
                            const clientWithCode = { ...newC, code };
                            const updated = [...customers, clientWithCode];
                            await saveCustomers(updated);
                            auditLog('CLIENTE', 'CLIENTE_CREADO', `Cliente "${newC.name}" creado con código ${code}`);
                            setIsAddModalOpen(false);
                        }}
                    />
                )
            }

            <CasheaRemittanceModal
                isOpen={!!casheaModalCustomer}
                customer={casheaModalCustomer}
                onClose={() => setCasheaModalCustomer(null)}
                onConfirm={handleCasheaRemittance}
                activePaymentMethods={activePaymentMethods}
            />

            {/* Modal Unificado: Ajustar Cuenta */}
            <TransactionModal
                transactionModal={transactionModal}
                setTransactionModal={setTransactionModal}
                transactionAmount={transactionAmount}
                setTransactionAmount={setTransactionAmount}
                currencyMode={currencyMode}
                setCurrencyMode={setCurrencyMode}
                paymentMethod={paymentMethod}
                setPaymentMethod={setPaymentMethod}
                activePaymentMethods={activePaymentMethods}
                bcvRate={effectiveRate}
                tasaCop={tasaCop}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                handleTransaction={handleTransaction}
            />

            {/* Customer Detail Bottom Sheet */}
            <CustomerDetailSheet
                customer={selectedCustomer}
                isOpen={!!selectedCustomer}
                isAdmin={isAdmin}
                onClose={() => {
                    setSelectedCustomer(null);
                    setExpandedHistory(null);
                    setHistoryData([]);
                }}
                onAjustar={() => {
                    setTransactionModal({ isOpen: true, type: 'ABONO', customer: selectedCustomer });
                    setSelectedCustomer(null);
                }}
                onReset={() => {
                    handleResetBalance(selectedCustomer);
                    setSelectedCustomer(null);
                }}
                onSaldarCashea={(c) => {
                    setCasheaModalCustomer(c);
                    setSelectedCustomer(null);
                }}
                onEdit={() => {
                    setEditingCustomer(selectedCustomer);
                    setSelectedCustomer(null);
                }}
                onDelete={() => {
                    const deuda = selectedCustomer?.deuda || 0;
                    const saldo = selectedCustomer?.favor || 0;
                    const casheaDeuda = selectedCustomer?.casheaDeuda || 0;

                    if (deuda > 0.005) {
                        showToast(`No se puede eliminar: ${selectedCustomer.name} tiene una deuda de $${deuda.toFixed(2)} pendiente.`, 'error');
                        return;
                    }
                    if (saldo > 0.005) {
                        showToast(`No se puede eliminar: ${selectedCustomer.name} tiene un saldo a favor de $${saldo.toFixed(2)}.`, 'error');
                        return;
                    }
                    if (casheaDeuda > 0.005) {
                        showToast(`No se puede eliminar: hay $${casheaDeuda.toFixed(2)} por cobrar a Cashea vinculados a ${selectedCustomer.name}.`, 'error');
                        return;
                    }
                    setDeleteCustomerTarget(selectedCustomer);
                    setSelectedCustomer(null);
                }}
                bcvRate={effectiveRate}
                tasaCop={tasaCop}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                sales={historyData}
                loadingHistory={isLoadingHistory}
                onSelectTransaction={setDetailingTransaction}
            />

            {/* Modal Confirmación: Reiniciar Saldo */}
            <ConfirmModal
                isOpen={!!resetBalanceCustomer}
                onClose={() => setResetBalanceCustomer(null)}
                onConfirm={confirmResetBalance}
                title="Reiniciar saldo del cliente"
                message={resetBalanceCustomer ? `¿Estás seguro de reiniciar la deuda y saldo a favor a $0.00 para ${resetBalanceCustomer.name}?\n\nEsta acción es permanente y no se puede deshacer.` : ''}
                confirmText="Sí, reiniciar"
                variant="danger"
            />

            {/* Modal Confirmación: Eliminar Cliente */}
            <ConfirmModal
                isOpen={!!deleteCustomerTarget}
                onClose={() => setDeleteCustomerTarget(null)}
                onConfirm={async () => {
                    const updated = customers.filter(c => c.id !== deleteCustomerTarget.id);
                    await saveCustomers(updated);
                    showToast(`Cliente ${deleteCustomerTarget.name} eliminado`, 'success');
                    auditLog('CLIENTE', 'CLIENTE_ELIMINADO', `Cliente "${deleteCustomerTarget.name}" eliminado`);
                    setDeleteCustomerTarget(null);
                }}
                title="Eliminar cliente"
                message={deleteCustomerTarget ? `¿Eliminar a ${deleteCustomerTarget.name}? Esta acción no se puede deshacer.` : ''}
                confirmText="Sí, eliminar"
                variant="danger"
            />

            {detailingTransaction && (
                <TransactionDetailModal
                    sale={detailingTransaction}
                    bcvRate={effectiveRate}
                    tasaCop={tasaCop}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                    onClose={() => setDetailingTransaction(null)}
                />
            )}

            {/* Modal Editar Cliente */}
            {editingCustomer && (
                <EditCustomerModal
                    customer={editingCustomer}
                    onClose={() => setEditingCustomer(null)}
                    onSave={async (updated) => {
                        const newCustomers = customers.map(c => c.id === updated.id ? updated : c);
                        await saveCustomers(newCustomers);
                        setEditingCustomer(null);
                        showToast('Cliente actualizado', 'success');
                    }}
                />
            )}
            <PlanLockModal
                isOpen={showPayrollPlanLock}
                onClose={() => setShowPayrollPlanLock(false)}
                featureLabel="Nómina simple"
                requiredTier="comercial"
                currentTier={planCaps.tier}
                accountId={planCaps.license?.account_id ?? null}
            />
        </div >
    );
}

// ─── Sub-componente: Tarjeta Compacta ───────────────────────
function CustomerCard({ customer, creditLensEntry, bcvRate, tasaCop, copEnabled, copPrimary, onClick, onDelete }) {
    return (
        // v1.2.0: surface tokens + shadow-tone-sm (warm shadow) en vez de shadow-sm.
        <article className="reveal bg-white dark:bg-surface-900 rounded-2xl px-4 py-3 border border-slate-200 dark:border-slate-700 shadow-sm transition-all active:scale-[0.98] flex items-center gap-2 relative">
            <div
                onClick={onClick}
                className="flex-1 min-w-0 flex items-center gap-3 cursor-pointer"
            >
                <div className="w-11 h-11 rounded-full bg-brand-light dark:bg-slate-700 flex items-center justify-center shrink-0">
                    <span className="text-lg font-black text-brand-dark dark:text-white">
                        {customer.name.charAt(0).toUpperCase()}
                    </span>
                </div>
                <div className="flex-1 min-w-0">
                    <h3 className="font-bold text-slate-800 dark:text-white text-sm truncate capitalize">
                        {customer.name}
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1">
                        {customer.code && (
                            <span className="font-mono text-[9px] font-black uppercase tracking-wider text-slate-400 dark:text-slate-500 bg-slate-50 dark:bg-slate-800/40 border border-slate-200/55 dark:border-slate-800/50 px-1.5 py-0.5 rounded-md leading-none shrink-0">
                                {customer.code}
                            </span>
                        )}
                        {customer.documentId && (
                            <span className="font-mono text-[9px] font-black text-cyan-600 dark:text-cyan-400 bg-cyan-50 dark:bg-cyan-950/20 border border-cyan-100 dark:border-cyan-900/30 px-1.5 py-0.5 rounded-md leading-none shrink-0">
                                C.I: {customer.documentId}
                            </span>
                        )}
                        {customer.phone && (
                            <span className="text-[9px] font-bold text-slate-500 dark:text-slate-300 flex items-center gap-0.5 bg-slate-50 dark:bg-slate-800/40 border border-slate-200/55 dark:border-slate-800/50 px-1.5 py-0.5 rounded-md leading-none shrink-0">
                                <Phone size={9} aria-hidden="true" /> {customer.phone}
                            </span>
                        )}
                        {creditLensEntry && creditLensEntry.fiadoMes > 0.001 && (
                            <span className="text-[10px] font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-900/30 px-1.5 py-0.5 rounded-md leading-none">
                                Fiado este mes: ${formatUsd(creditLensEntry.fiadoMes)}
                                {creditLensEntry.consumoFavorMes > 0.001 && ` · $${formatUsd(creditLensEntry.consumoFavorMes)} de su saldo a favor`}
                            </span>
                        )}
                    </div>
                </div>
                <div className="text-right shrink-0">
                    {customer.deuda > 0 || customer.casheaDeuda > 0 ? (
                        <>
                            {customer.deuda > 0 && (
                                <>
                                    <p className={`text-sm font-black ${copEnabled && copPrimary ? 'text-amber-600 dark:text-amber-400' : 'text-red-500'} leading-tight`}>
                                        {copEnabled && copPrimary && tasaCop > 0
                                            ? `-${formatCop(customer.deuda * tasaCop)} COP`
                                            : `-$${formatUsd(customer.deuda)}`}
                                    </p>
                                    {copEnabled && copPrimary && <p className="text-[10px] font-bold text-red-600 dark:text-red-400">-${formatUsd(customer.deuda)}</p>}
                                    {bcvRate > 0 && <p className="text-[10px] font-bold text-red-600 dark:text-red-400">-{formatBs(customer.deuda * bcvRate)} Bs</p>}
                                    {copEnabled && !copPrimary && tasaCop > 0 && <p className="text-[10px] font-bold text-red-600 dark:text-red-400">-{formatCop(customer.deuda * tasaCop)} COP</p>}
                                </>
                            )}
                            {customer.casheaDeuda > 0 && (
                                <div className="text-[10px] font-black text-purple-500 dark:text-purple-400 flex items-center justify-end gap-1 mt-0.5">
                                    <CasheaIcon size={12} />
                                    <span>-${formatUsd(customer.casheaDeuda)}</span>
                                </div>
                            )}
                        </>
                    ) : customer.favor > 0 ? (
                        <>
                            <p className={`text-sm font-black ${copEnabled && copPrimary ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-500'} leading-tight`}>
                                {copEnabled && copPrimary && tasaCop > 0
                                    ? `+${formatCop(customer.favor * tasaCop)} COP`
                                    : `+$${formatUsd(customer.favor)}`}
                            </p>
                            {copEnabled && copPrimary && <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">+${formatUsd(customer.favor)}</p>}
                            {bcvRate > 0 && <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">+{formatBs(customer.favor * bcvRate)} Bs</p>}
                            {copEnabled && !copPrimary && tasaCop > 0 && <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">+{formatCop(customer.favor * tasaCop)} COP</p>}
                        </>
                    ) : (
                        // v1.2.0: badge-success class para "Al día".
                        <span className="badge badge-success !text-xs">
                            <CheckCircle2 size={12} aria-hidden="true" /> Al día
                        </span>
                    )}
                </div>
            </div>
            <ChevronRight size={16} className="text-surface-300 shrink-0" aria-hidden="true" />
        </article>
    );
}

// Genera la URL de WhatsApp con el estado de cuenta formateado y las últimas 7 transacciones
function buildCustomerStatementWhatsAppUrl(customer, sales, bcvRate) {
    const formattedName = customer.name
        ? customer.name.trim().toLowerCase().split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
        : '';
        
    let msg = `*ESTADO DE CUENTA - PRECIOS AL DÍA*\n`;
    msg += `----------------------------------\n`;
    msg += `*Cliente:* ${formattedName}\n`;
    if (customer.documentId) msg += `*C.I:* ${customer.documentId}\n`;

    const deuda = customer.deuda || 0;
    const favor = customer.favor || 0;
    const casheaDeuda = customer.casheaDeuda || 0;

    if (deuda > 0) {
        msg += `*Estado:* Deuda Pendiente de *$${formatUsd(deuda)}*`;
        if (bcvRate > 0) msg += ` (Bs ${formatBs(deuda * bcvRate)})`;
        msg += `\n`;
    } else if (favor > 0) {
        msg += `*Estado:* Saldo a Favor de *$${formatUsd(favor)}*`;
        if (bcvRate > 0) msg += ` (Bs ${formatBs(favor * bcvRate)})`;
        msg += `\n`;
    } else {
        msg += `*Estado:* Al día [Activo]\n`;
    }

    // Cashea le remesa a la bodega: el cliente NO debe este monto. Se informa
    // como referencia de su financiamiento, nunca como deuda con la bodega.
    if (casheaDeuda > 0) {
        msg += `*Financiamiento Cashea:* $${formatUsd(casheaDeuda)} (lo paga Cashea, no usted)\n`;
    }

    msg += `\n*ÚLTIMAS TRANSACCIONES:*\n`;
    const lastSales = (sales || []).slice(0, 7);
    if (lastSales.length === 0) {
        msg += `Sin movimientos registrados.\n`;
    } else {
        lastSales.forEach((sale, idx) => {
            const date = new Date(sale.timestamp);
            const dateStr = date.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit' });
            
            const isCobro = sale.tipo === 'COBRO_DEUDA';
            const isFiada = sale.tipo === 'VENTA_FIADA';
            const isCashea = sale.tipo === 'VENTA_CASHEA';
            const isAnulada = sale.status === 'ANULADA';

            let typeStr = isCobro ? 'Abono de deuda' : isFiada ? 'Venta fiada' : isCashea ? 'Venta Cashea' : 'Venta';
            if (isAnulada) typeStr += ' (ANULADA)';

            let sign = isCobro ? '+' : '';
            msg += `${idx + 1}. [${dateStr}] ${typeStr}: *${sign}$${formatUsd(sale.totalUsd || 0)}*`;
            if (bcvRate > 0 && !isAnulada) msg += ` (Bs ${formatBs((sale.totalUsd || 0) * bcvRate)})`;
            msg += `\n`;
            if (['VENTA', 'VENTA_CASHEA'].includes(sale.tipo) && sale.vueltoParaMonedero > 0) {
                msg += `   _Saldo a favor acreditado: +$${formatUsd(sale.vueltoParaMonedero)}_\n`;
            }

            if (sale.tipo === 'COBRO_DEUDA' && sale.saldoFavorGeneradoUsd > 0) {
                msg += `   _Saldo a favor generado por sobrante de abono: +$${formatUsd(sale.saldoFavorGeneradoUsd)}_\n`;
            }
            const saldoFavorUsado = (sale.payments || [])
                .filter(p => p.methodId === 'saldo_favor' || p.currency === 'INTERNAL_CREDIT' || p.isInternalCredit)
                .reduce((sum, p) => sum + (Number(p.amountUsd) || 0), 0);
            if (saldoFavorUsado > 0) {
                msg += `   _Saldo a favor utilizado: -$${formatUsd(saldoFavorUsado)}_\n`;
            }

            if (sale.items && sale.items.length > 0) {
                const itemsStr = sale.items
                    .filter((i) => i?.name)
                    .map((i) => (!isCobro && Number(i.qty) > 0
                        ? `${formatSaleItemQuantity(i, sale.granelUnitMode, { short: true })} ${i.name}`
                        : i.name))
                    .join(', ');
                msg += `   _${itemsStr.substring(0, 60)}${itemsStr.length > 60 ? '...' : ''}_\n`;
            }
        });
    }

    msg += `----------------------------------\n`;
    msg += `_Reporte generado el ${new Date().toLocaleDateString('es-VE')} a las ${new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true })}._`;

    const cleanPhone = (customer.phone || '').replace(/\D/g, '');
    const phoneWithCountry = cleanPhone.length === 10 ? `58${cleanPhone}` : cleanPhone;
    return `https://wa.me/${phoneWithCountry}?text=${encodeURIComponent(msg)}`;
}

// ─── Sub-componente: Bottom Sheet de Detalle ────────────────
function CustomerDetailSheet({ customer, isOpen, isAdmin, onClose, onAjustar, onReset, onSaldarCashea, onEdit, onDelete, bcvRate, tasaCop, copEnabled, copPrimary, sales, loadingHistory = false, onSelectTransaction }) {
    // ⚠️ Reglas de los Hooks: TODOS los hooks van antes de cualquier salida
    // temprana; si no, la cantidad de hooks cambia entre renders y React
    // emite "Expected static flag was missing" (hallazgo H1 de la auditoría E2E).
    // Mini-paginación del historial
    const [historyPage, setHistoryPage] = useState(1);
    const [printingStatement, setPrintingStatement] = useState(false);

    // Resetear página de historial cuando cambia el cliente
    useEffect(() => {
        setHistoryPage(1);
        setPrintingStatement(false);
    }, [customer?.id]);

    const handlePrintStatement = async () => {
        if (!customer || printingStatement) return;
        setPrintingStatement(true);
        try {
            const res = await printCustomerStatementThermal(customer, sales, { bcvRate, tasaCop, copEnabled });
            if (res?.mode === 'electron' || res?.mode === 'lan') {
                showToast('Estado de cuenta enviado a la impresora', 'success');
            }
        } catch (err) {
            showToast(err?.message || 'No se pudo imprimir el estado de cuenta', 'error');
        } finally {
            setPrintingStatement(false);
        }
    };

    if (!isOpen || !customer) return null;

    const createdDate = customer.createdAt
        ? new Date(customer.createdAt).toLocaleDateString('es-VE', { month: 'long', year: 'numeric' })
        : 'Julio de 2026';

    const deuda = customer.deuda || 0;
    const favor = customer.favor || 0;
    const casheaDeuda = customer.casheaDeuda || 0;

    return (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
            <div
                className="relative w-full max-w-md bg-[#FBF9F5] dark:bg-slate-950 rounded-t-[2.5rem] sm:rounded-[2.5rem] h-[82vh] max-h-[680px] overflow-hidden flex flex-col animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-250 shadow-2xl border border-stone-200/60 dark:border-slate-800/80"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden custom-scrollbar p-5">
                {/* Encabezado compacto */}
                <div className="flex items-center justify-between mb-3">
                    <div className="w-8 sm:hidden" />
                    <div className="w-10 h-1 bg-stone-300 dark:bg-slate-700 rounded-full sm:hidden mx-auto" />
                    <button 
                        onClick={onClose} 
                        aria-label="Cerrar" 
                        className="p-2 min-h-[40px] min-w-[40px] flex items-center justify-center text-stone-400 hover:text-slate-600 dark:hover:text-slate-200 hover:bg-stone-200/50 dark:hover:bg-slate-800 rounded-[10px] transition-colors ml-auto"
                    >
                        <X size={20} aria-hidden="true" />
                    </button>
                </div>

                <div className="space-y-4">
                    {/* Tarjeta de Perfil del Cliente */}
                    <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 flex items-center gap-3.5 shadow-sm border border-stone-200/50 dark:border-slate-800">
                        <div className="w-14 h-14 rounded-2xl bg-brand-light dark:bg-slate-800 flex items-center justify-center shrink-0">
                            <span className="text-xl font-black text-brand dark:text-white capitalize">
                                {customer.name.charAt(0).toUpperCase()}
                            </span>
                        </div>
                        <div className="flex-1 min-w-0">
                            <div className="flex items-start justify-between gap-2">
                                <h3 className="text-lg font-black text-slate-900 dark:text-white capitalize leading-tight truncate">
                                    {customer.name}
                                </h3>
                                {onEdit && (
                                    <button
                                        type="button"
                                        onClick={onEdit}
                                        aria-label="Editar cliente"
                                        className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] text-[11px] font-bold text-brand bg-brand-light/60 hover:bg-brand-light transition-colors"
                                    >
                                        <Pencil size={12} aria-hidden="true" />
                                        <span>Editar</span>
                                    </button>
                                )}
                            </div>
                            
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                                {customer.documentId && (
                                    <span className="inline-flex items-center gap-1 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 px-2.5 py-0.5 rounded-md text-xs font-bold font-mono">
                                        <User size={11} className="text-stone-400" />
                                        C.I: {customer.documentId}
                                    </span>
                                )}
                                {customer.phone && (
                                    <span className="inline-flex items-center gap-1 bg-stone-100 dark:bg-slate-800 text-stone-600 dark:text-slate-300 px-2.5 py-0.5 rounded-md text-xs font-bold">
                                        <Phone size={11} className="text-stone-400" />
                                        {customer.phone}
                                    </span>
                                )}
                            </div>

                            <p className="text-[11px] font-bold text-stone-400 dark:text-slate-500 uppercase tracking-wider mt-1.5">
                                Cliente desde {createdDate}
                            </p>
                        </div>
                    </div>

                    {/* Tarjeta de Estado Financiero (Deuda / Favor / Al Día) */}
                    {deuda > 0 ? (
                        <div className="bg-[#FFF5F3] dark:bg-rose-950/20 border border-rose-200/70 dark:border-rose-900/40 rounded-2xl p-4 text-center shadow-sm">
                            <p className="text-[11px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-1">DEUDA PENDIENTE</p>
                            <p className="text-3xl font-black font-mono text-rose-600 dark:text-rose-400 tracking-tight">
                                -${formatUsd(deuda)}
                            </p>
                            {bcvRate > 0 && (
                                <p className="text-xs font-bold text-stone-500 dark:text-slate-400 mt-1">
                                    -{formatBs(mulR(deuda, bcvRate))} Bs
                                </p>
                            )}
                        </div>
                    ) : favor > 0 ? (
                        <div className="bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 rounded-2xl p-4 text-center shadow-sm">
                            <p className="text-[11px] font-black uppercase tracking-wider text-emerald-700 dark:text-emerald-400 mb-1">SALDO A FAVOR</p>
                            <p className="text-3xl font-black font-mono text-emerald-600 dark:text-emerald-400 tracking-tight">
                                +${formatUsd(favor)}
                            </p>
                            {bcvRate > 0 && (
                                <p className="text-xs font-bold text-stone-500 dark:text-slate-400 mt-1">
                                    +{formatBs(mulR(favor, bcvRate))} Bs
                                </p>
                            )}
                        </div>
                    ) : (
                        <div className="bg-stone-50 dark:bg-slate-900 border border-stone-200/60 dark:border-slate-800 rounded-2xl p-4 text-center shadow-sm">
                            <p className="text-[11px] font-black uppercase tracking-wider text-stone-500 dark:text-slate-400 mb-1">ESTADO DE CUENTA</p>
                            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-2 mt-1">
                                <CheckCircle2 size={20} className="text-emerald-500" /> Al día
                            </p>
                        </div>
                    )}

                    {/* Por Cobrar a Cashea (Si Aplica) */}
                    {casheaDeuda > 0 && (
                        <div className="bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200/60 dark:border-purple-900/40 rounded-2xl p-4 shadow-sm space-y-3">
                            <div className="flex items-center justify-between px-1">
                                <div className="flex items-center gap-2">
                                    <CasheaIcon size={18} />
                                    <span className="text-xs font-black uppercase tracking-wider text-purple-600 dark:text-purple-400">Por cobrar a Cashea</span>
                                </div>
                                <span className="text-xl font-black font-mono text-purple-600 dark:text-purple-400">${formatUsd(casheaDeuda)}</span>
                            </div>
                            <button
                                onClick={() => onSaldarCashea(customer)}
                                className="w-full bg-purple-600 hover:bg-purple-700 text-white rounded-[12px] py-3 min-h-[46px] flex items-center justify-center gap-2 font-bold text-sm shadow-sm active:scale-[0.99] transition-all"
                            >
                                <CasheaIcon size={16} />
                                <span>Registrar remesa recibida</span>
                            </button>
                        </div>
                    )}

                    {/* Acciones Principales (jerarquía clara + marca Turquesa) */}
                    <div className="space-y-2.5 pt-1">
                        <button
                            onClick={onAjustar}
                            className="w-full bg-brand hover:bg-brand-dark text-white rounded-[12px] py-3.5 min-h-[50px] flex items-center justify-center gap-2 font-black text-sm shadow-md shadow-brand/20 active:scale-[0.99] transition-all"
                        >
                            <CreditCard size={18} aria-hidden="true" />
                            <span>{deuda > 0 ? 'Registrar Abono' : 'Registrar Movimiento'}</span>
                        </button>

                        {/* Botón WhatsApp: activo de alto contraste o acción directa para agregar teléfono */}
                        {customer.phone ? (
                            <button
                                onClick={() => {
                                    const url = buildCustomerStatementWhatsAppUrl(customer, sales, bcvRate);
                                    window.open(url, '_blank');
                                }}
                                className="w-full bg-[#15803D] hover:bg-[#166534] text-white rounded-[12px] py-3 min-h-[46px] flex items-center justify-center gap-2 font-bold text-sm shadow-sm transition-all active:scale-[0.99]"
                            >
                                <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                                    <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.403.002 9.803-4.392 9.806-9.8.001-2.617-1.01-5.079-2.859-6.93C16.378 2.025 13.926.994 12.01.994c-5.405 0-9.804 4.393-9.807 9.8-.001 1.77.464 3.5 1.345 5.03L2.57 20.31l4.077-1.156z"/>
                                </svg>
                                <span>Enviar estado de cuenta por WhatsApp</span>
                            </button>
                        ) : (
                            <button
                                type="button"
                                onClick={onEdit}
                                className="w-full bg-brand-light/40 hover:bg-brand-light border border-brand/25 text-brand rounded-[12px] py-3 min-h-[46px] flex items-center justify-center gap-2 font-bold text-xs transition-all active:scale-[0.99]"
                            >
                                <Phone size={15} aria-hidden="true" />
                                <span>Agregar teléfono para enviar WhatsApp</span>
                            </button>
                        )}

                        {/* Botón Imprimir Estado de Cuenta en impresora térmica (misma config que ticket de venta) */}
                        <button
                            type="button"
                            onClick={handlePrintStatement}
                            disabled={printingStatement}
                            data-testid="customer-print-statement"
                            className="w-full bg-white dark:bg-slate-900 hover:bg-stone-50 dark:hover:bg-slate-800 border border-stone-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 rounded-[12px] py-3 min-h-[46px] flex items-center justify-center gap-2 font-bold text-sm shadow-xs transition-all active:scale-[0.99] disabled:opacity-60 cursor-pointer"
                        >
                            <Printer size={16} className="text-brand shrink-0" aria-hidden="true" />
                            <span>{printingStatement ? 'Imprimiendo…' : 'Imprimir estado de cuenta'}</span>
                        </button>

                        {/* Acciones delicadas separadas (solo Admin) */}
                        {isAdmin && (deuda > 0 || favor > 0 || onDelete) && (
                            <div className="flex items-center gap-2 pt-1">
                                {(deuda > 0 || favor > 0) && (
                                    <button
                                        type="button"
                                        onClick={onReset}
                                        className="flex-1 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 rounded-[10px] py-2.5 min-h-[40px] flex items-center justify-center gap-1.5 font-bold text-xs border border-stone-200 dark:border-slate-800 hover:bg-stone-50 transition-all"
                                    >
                                        <RefreshCw size={14} aria-hidden="true" />
                                        <span>Poner saldo en 0</span>
                                    </button>
                                )}
                                {onDelete && (
                                    <button
                                        type="button"
                                        onClick={onDelete}
                                        className="flex-1 bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 rounded-[10px] py-2.5 min-h-[40px] flex items-center justify-center gap-1.5 font-bold text-xs border border-rose-200/70 dark:border-rose-900/40 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-all"
                                    >
                                        <Trash2 size={14} aria-hidden="true" />
                                        <span>Eliminar cliente</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Historial Section */}
                    <div className="pt-2 min-h-[180px]">
                        <h4 className="text-xs font-black uppercase tracking-wider text-stone-500 dark:text-slate-400 flex items-center gap-1.5 mb-3">
                            <Clock size={14} className="text-stone-400" /> HISTORIAL
                        </h4>

                        {loadingHistory ? (
                            <div data-testid="customer-history-loading" className="bg-white/60 dark:bg-slate-900/40 border border-stone-200/70 dark:border-slate-800 rounded-[2rem] p-6 space-y-2.5 animate-pulse">
                                <div className="h-4 w-1/2 mx-auto rounded bg-stone-200 dark:bg-slate-800" />
                                <div className="h-10 w-full rounded-xl bg-stone-200/80 dark:bg-slate-800/80" />
                                <div className="h-10 w-full rounded-xl bg-stone-200/60 dark:bg-slate-800/60" />
                            </div>
                        ) : (!sales || sales.length === 0) ? (
                            <div className="bg-white/60 dark:bg-slate-900/40 border border-dashed border-stone-200/80 dark:border-slate-800 rounded-[2rem] p-8 text-center flex flex-col items-center justify-center animate-in fade-in duration-200">
                                <div className="w-10 h-10 rounded-full bg-stone-100 dark:bg-slate-800 flex items-center justify-center text-stone-400 mb-2">
                                    <Clock size={18} />
                                </div>
                                <p className="font-bold text-slate-700 dark:text-slate-200 text-sm mb-1">Sin movimientos registrados</p>
                                <p className="text-xs text-stone-400 dark:text-slate-500 max-w-xs leading-relaxed">
                                    Las compras, abonos y deudas de este cliente se listarán en esta sección.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-2">
                                {sales.slice(0, historyPage * 5).map(sale => {
                                    const date = new Date(sale.timestamp);
                                    const dateStr = date.toLocaleDateString('es-VE', { day: '2-digit', month: '2-digit', year: '2-digit' });
                                    const timeStr = date.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: false });
                                    const isCobro = sale.tipo === 'COBRO_DEUDA';
                                    const isFiada = sale.tipo === 'VENTA_FIADA';
                                    const isCashea = sale.tipo === 'VENTA_CASHEA';
                                    const isAnulada = sale.status === 'ANULADA';
                                    const rawItemsNames = sale.items && sale.items.length > 0 ? sale.items.map(i => i.name).join(', ') : '';
                                    const isSaldoInicial = /saldo inicial migrado/i.test(rawItemsNames);
                                    const cleanItemsText = isSaldoInicial
                                        ? 'Saldo anterior del cliente'
                                        : isCobro
                                            ? rawItemsNames
                                            : (sale.items && sale.items.length > 0
                                                ? sale.items
                                                    .filter((i) => i?.name)
                                                    .map((i) => (Number(i.qty) > 0
                                                        ? `${formatSaleItemQuantity(i, sale.granelUnitMode, { short: true })} ${i.name}`
                                                        : i.name))
                                                    .join(', ')
                                                : '');
                                    const signPrefix = isCobro ? '+' : (isFiada || isSaldoInicial) ? '-' : '';
                                    return (
                                        <div 
                                            key={sale.id} 
                                            onClick={() => onSelectTransaction && onSelectTransaction(sale)}
                                            className={`flex items-start gap-3 p-3.5 bg-white dark:bg-slate-900 border border-stone-200/40 dark:border-slate-800 rounded-2xl cursor-pointer hover:bg-stone-50 dark:hover:bg-slate-850 transition-colors ${isAnulada ? 'opacity-50 grayscale' : ''}`}
                                        >
                                            <div className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 ${isAnulada ? 'bg-slate-200 dark:bg-slate-800' : isCobro ? 'bg-emerald-100 dark:bg-emerald-900/30' : isFiada ? 'bg-amber-100 dark:bg-amber-900/30' : isCashea ? 'bg-purple-100 dark:bg-purple-900/30' : 'bg-brand-light dark:bg-surface-800/30'}`}>
                                                {isCobro ? <ArrowUpRight size={16} className={isAnulada ? "text-slate-500" : "text-emerald-600"} /> : isFiada ? <CreditCard size={16} className={isAnulada ? "text-slate-500" : "text-amber-600"} /> : isCashea ? <Smartphone size={16} className={isAnulada ? "text-slate-500" : "text-purple-600"} /> : <ShoppingBag size={16} className={isAnulada ? "text-slate-500" : "text-brand"} />}
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <div className="flex justify-between items-start">
                                                    <div>
                                                        <p className={`text-xs font-bold ${isAnulada ? 'text-slate-500 line-through' : 'text-slate-800 dark:text-slate-200'}`}>
                                                            {isSaldoInicial ? 'Saldo inicial' : isCobro ? 'Abono de deuda' : isFiada ? 'Venta fiada' : isCashea ? 'Venta Cashea' : 'Venta'}
                                                        </p>
                                                        {isAnulada && <span className="text-[10px] font-black text-rose-500 tracking-wider">ANULADA</span>}
                                                    </div>
                                                    <div className="text-right">
                                                        <p className={`text-xs font-black font-mono ${isAnulada ? 'text-slate-400 line-through' : isCobro ? 'text-emerald-600' : isFiada ? 'text-amber-700 dark:text-amber-400' : isCashea ? 'text-purple-600 dark:text-purple-400' : 'text-slate-800 dark:text-white'}`}>
                                                            {signPrefix}${formatUsd(sale.totalUsd || 0)}
                                                        </p>
                                                        {bcvRate > 0 && !isAnulada && (
                                                            <p className={`text-[9px] font-bold ${isCobro ? 'text-emerald-600/80' : isFiada ? 'text-amber-700/80 dark:text-amber-400/80' : isCashea ? 'text-purple-500/80' : 'text-slate-400'}`}>
                                                                {signPrefix}{formatBs(mulR(sale.totalUsd || 0, bcvRate))} Bs
                                                            </p>
                                                        )}
                                                    </div>
                                                </div>
                                                {cleanItemsText && (
                                                    <p className="text-[10px] text-slate-500 truncate mt-0.5">
                                                        {cleanItemsText}
                                                    </p>
                                                )}
                                                {['VENTA', 'VENTA_CASHEA'].includes(sale.tipo) && sale.vueltoParaMonedero > 0 && (
                                                    <p className={`text-[10px] font-bold mt-1 ${isAnulada ? 'text-slate-400 line-through' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                                        {isAnulada ? 'Saldo a favor revertido' : 'Saldo a favor acreditado'}: +${formatUsd(sale.vueltoParaMonedero)}
                                                    </p>
                                                )}
                                                {sale.tipo === 'COBRO_DEUDA' && sale.saldoFavorGeneradoUsd > 0 && (
                                                    <p className={`text-[10px] font-bold mt-1 ${isAnulada ? 'text-slate-400 line-through' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                                        {isAnulada ? 'Saldo a favor revertido' : 'Saldo a favor generado por sobrante'}: +${formatUsd(sale.saldoFavorGeneradoUsd)}
                                                    </p>
                                                )}
                                                {/* F7: pago con saldo, fiado parcial y fiado cubierto con saldo. */}
                                                {saleWalletNotes(sale).map(note => (
                                                    <p key={note.key} data-testid={`historial-${note.key}`} className={`text-[10px] font-bold mt-1 ${isAnulada ? 'text-slate-400 line-through' : note.key === 'fiado_parcial' ? 'text-amber-600 dark:text-amber-400' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                                        {note.text}
                                                    </p>
                                                ))}
                                                <p className="text-[9px] text-stone-400 mt-1">{dateStr} • {timeStr}</p>
                                            </div>
                                        </div>
                                    );
                                })}

                                {sales.length > historyPage * 5 && (
                                    <button
                                        onClick={() => setHistoryPage(p => p + 1)}
                                        className="w-full mt-2.5 py-2.5 px-4 bg-white dark:bg-slate-900 border border-stone-200/50 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 rounded-2xl hover:bg-stone-50 transition-all flex items-center justify-center gap-1.5 active:scale-[0.97]"
                                    >
                                        <Clock size={12} className="opacity-70" />
                                        <span>Cargar más transacciones ({sales.length - historyPage * 5} más)</span>
                                    </button>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Footer Actions (Editar en centro, Eliminar flotante circular a la derecha) */}
                    <div className="relative pt-4 flex items-center justify-center">
                        <button
                            onClick={onEdit}
                            className="flex items-center gap-2 py-2 px-5 text-slate-700 dark:text-slate-200 font-bold text-sm rounded-2xl hover:bg-stone-100 dark:hover:bg-slate-800 transition-colors"
                        >
                            <Pencil size={16} />
                            <span>Editar</span>
                        </button>

                        {isAdmin && (
                            <button
                                onClick={onDelete}
                                aria-label="Eliminar cliente"
                                className="absolute right-0 w-12 h-12 rounded-full bg-rose-100 hover:bg-rose-200 dark:bg-rose-950/40 dark:hover:bg-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shadow-sm active:scale-95 transition-all"
                            >
                                <Trash2 size={18} />
                            </button>
                        )}
                    </div>
                </div>
                </div>
            </div>
        </div>
    );
}

// ─── Sub-componente: Editar Cliente ───────────────────────
function EditCustomerModal({ customer, onClose, onSave }) {
    const initialDoc = splitFiscalDoc(customer.documentId || '', 'V');
    const [name, setName] = useState(customer.name);
    const [docPrefix, setDocPrefix] = useState(initialDoc.prefix);
    const [documentNumber, setDocumentNumber] = useState(initialDoc.number);
    const [phone, setPhone] = useState(customer.phone || '');
    const [email, setEmail] = useState(customer.email || '');

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        onSave({
            ...customer,
            name: name.trim(),
            documentId: joinFiscalDoc(docPrefix, documentNumber),
            phone: phone.trim(),
            email: normalizeOptionalEmail(email),
        });
    };

    return (
        // v1.2.0: surface tokens + shadow-tone-lg en modal de editar.
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-surface-900/50 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-surface dark:bg-surface-900 w-full max-w-sm rounded-t-3xl sm:rounded-3xl shadow-tone-lg overflow-hidden animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-200">
                <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-100 dark:bg-surface-800/50">
                    <h3 className="text-xl font-black text-surface-700 dark:text-white flex items-center gap-2">
                        <Pencil size={20} className="text-brand" aria-hidden="true" /> Editar Cliente
                    </h3>
                    {/* v1.2.0: touch target ≥ 48px + aria-label */}
                    <button onClick={onClose} aria-label="Cerrar" className="p-2 min-h-[48px] min-w-[48px] flex items-center justify-center text-surface-400 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-full transition-colors">
                        <X size={20} aria-hidden="true" />
                    </button>
                </div>
                <form onSubmit={handleSubmit} className="p-5 space-y-4">
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Nombre *</label>
                        <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            className="input w-full bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl px-4 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 focus:ring-2 focus:ring-brand/50 transition-all font-medium"
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Cédula / RIF (Opcional)</label>
                        <div className="flex items-center bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl focus-within:ring-2 focus-within:ring-brand/50 transition-all overflow-hidden">
                            <div className="flex items-center gap-0.5 pl-1.5 pr-1.5 py-1.5 border-r border-surface-200 dark:border-surface-800 bg-surface-200/70 dark:bg-surface-800 shrink-0">
                                {FISCAL_DOC_PREFIXES.map(p => (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => setDocPrefix(p)}
                                        className={`w-7 h-8 rounded-lg text-xs font-black transition-all ${docPrefix === p ? 'bg-brand text-white shadow-xs' : 'text-surface-500 hover:bg-surface-300/60 dark:hover:bg-surface-700'}`}
                                    >
                                        {p}
                                    </button>
                                ))}
                            </div>
                            <input
                                type="text"
                                value={documentNumber}
                                onChange={(e) => setDocumentNumber(e.target.value.toUpperCase().replace(/^[VJEGP]\s*-?\s*/, ''))}
                                placeholder="12345678"
                                className="flex-1 min-w-0 bg-transparent px-3 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 outline-none font-medium uppercase"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Correo (Opcional)</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="cliente@correo.com"
                            className="input w-full bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl px-4 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 focus:ring-2 focus:ring-brand/50 transition-all font-medium"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Teléfono</label>
                        <div className="w-full flex items-center bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl focus-within:ring-2 focus-within:ring-brand/50 transition-all overflow-hidden">
                            <span className="px-3 py-3 text-sm font-black text-brand border-r border-surface-200 dark:border-surface-700 bg-surface-200 dark:bg-surface-800 shrink-0 select-none">+58</span>
                            <input
                                type="tel"
                                placeholder="0412 1234567"
                                value={phone}
                                onChange={(e) => {
                                    const clean = e.target.value.replace(/^\+?58/, '');
                                    setPhone(clean);
                                }}
                                className="flex-1 bg-transparent px-3 py-3 text-surface-700 dark:text-white outline-none text-sm font-medium placeholder:text-surface-400"
                            />
                        </div>
                        <p className="text-[9px] text-surface-400 mt-1 ml-1">Venezuela · Ej: 0412 1234567</p>
                    </div>
                    {/* v1.2.0: touch target ≥ 48px */}
                    <button
                        type="submit"
                        disabled={!name.trim()}
                        className="w-full py-3.5 min-h-[48px] bg-brand hover:bg-brand-dark disabled:bg-surface-200 disabled:text-surface-500 dark:disabled:bg-surface-800 dark:disabled:text-surface-400 disabled:cursor-not-allowed text-white font-bold rounded-xl active:scale-95 transition-all mt-4 flex justify-center items-center gap-2"
                    >
                        <Save size={18} aria-hidden="true" /> Guardar Cambios
                    </button>
                </form>
            </div>
        </div>
    );
}

function AddCustomerModal({ onClose, onSave }) {
    const [name, setName] = useState('');
    const [docPrefix, setDocPrefix] = useState('V');
    const [documentNumber, setDocumentNumber] = useState('');
    const [phone, setPhone] = useState('');
    const [email, setEmail] = useState('');

    const handleSubmit = (e) => {
        e.preventDefault();
        if (!name.trim()) return;

        onSave({
            id: crypto.randomUUID(),
            name: name.trim(),
            documentId: joinFiscalDoc(docPrefix, documentNumber),
            phone: phone.trim(),
            email: normalizeOptionalEmail(email),
            deuda: 0,
            favor: 0,
            createdAt: new Date().toISOString()
        });
    };

    return (
        // v1.2.0: surface tokens + shadow-tone-lg + aria-hidden en AddCustomerModal.
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-surface-900/50 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-surface dark:bg-surface-900 w-full max-w-sm rounded-t-3xl sm:rounded-3xl shadow-tone-lg overflow-hidden animate-in slide-in-from-bottom-10 sm:zoom-in-95 duration-200">
                <div className="p-5 border-b border-surface-100 dark:border-surface-800 flex justify-between items-center bg-surface-100 dark:bg-surface-800/50">
                    <h3 className="text-xl font-black text-surface-700 dark:text-white flex items-center gap-2">
                        <User size={22} className="text-brand" aria-hidden="true" /> Nuevo Cliente
                    </h3>
                    {/* v1.2.0: touch target ≥ 48px + aria-label */}
                    <button onClick={onClose} aria-label="Cerrar" className="p-2 min-h-[48px] min-w-[48px] flex items-center justify-center text-surface-400 hover:bg-surface-200 dark:hover:bg-surface-700 rounded-full transition-colors">
                        <X size={20} aria-hidden="true" />
                    </button>
                </div>

                <form onSubmit={handleSubmit} className="p-5 space-y-4">
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Nombre del Cliente *</label>
                        <input
                            type="text"
                            required
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder="Ej. María Pérez"
                            className="input w-full bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl px-4 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 focus:ring-2 focus:ring-brand/50 transition-all font-medium"
                            autoFocus
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Cédula / RIF (Opcional)</label>
                        <div className="flex items-center bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl focus-within:ring-2 focus-within:ring-brand/50 transition-all overflow-hidden">
                            <div className="flex items-center gap-0.5 pl-1.5 pr-1.5 py-1.5 border-r border-surface-200 dark:border-surface-800 bg-surface-200/70 dark:bg-surface-800 shrink-0">
                                {FISCAL_DOC_PREFIXES.map(p => (
                                    <button
                                        key={p}
                                        type="button"
                                        onClick={() => setDocPrefix(p)}
                                        className={`w-7 h-8 rounded-lg text-xs font-black transition-all ${docPrefix === p ? 'bg-brand text-white shadow-xs' : 'text-surface-500 hover:bg-surface-300/60 dark:hover:bg-surface-700'}`}
                                    >
                                        {p}
                                    </button>
                                ))}
                            </div>
                            <input
                                type="text"
                                value={documentNumber}
                                onChange={(e) => setDocumentNumber(e.target.value.toUpperCase().replace(/^[VJEGP]\s*-?\s*/, ''))}
                                placeholder="12345678"
                                className="flex-1 min-w-0 bg-transparent px-3 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 outline-none font-medium uppercase"
                            />
                        </div>
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Correo (opcional · facturas digitales)</label>
                        <input
                            type="email"
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="cliente@correo.com"
                            className="input w-full bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl px-4 py-3 text-surface-700 dark:text-white placeholder:text-surface-400 focus:ring-2 focus:ring-brand/50 transition-all font-medium"
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-bold text-surface-400 uppercase mb-2">Teléfono (opcional)</label>
                        <div className="w-full flex items-center bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-surface-800 rounded-xl focus-within:ring-2 focus-within:ring-brand/50 transition-all overflow-hidden">
                            <span className="px-3 py-3 text-sm font-black text-brand border-r border-surface-200 dark:border-surface-700 bg-surface-200 dark:bg-surface-800 shrink-0 select-none">+58</span>
                            <input
                                type="tel"
                                placeholder="0412 1234567"
                                value={phone}
                                onChange={(e) => {
                                    const clean = e.target.value.replace(/^\+?58/, '');
                                    setPhone(clean);
                                }}
                                className="flex-1 bg-transparent px-3 py-3 text-surface-700 dark:text-white outline-none text-sm font-medium placeholder:text-surface-400"
                            />
                        </div>
                        <p className="text-[9px] text-surface-400 mt-1 ml-1">Venezuela · Ej: 0412 1234567</p>
                    </div>

                    {/* v1.2.0: touch target ≥ 48px */}
                    <button
                        type="submit"
                        disabled={!name.trim()}
                        className="w-full py-3.5 min-h-[48px] bg-brand hover:bg-brand-dark disabled:bg-surface-200 disabled:text-surface-500 dark:disabled:bg-surface-800 dark:disabled:text-surface-400 disabled:cursor-not-allowed text-white font-bold rounded-xl active:scale-95 transition-all mt-4 flex justify-center items-center gap-2"
                    >
                        <Save size={18} aria-hidden="true" /> Guardar Cliente
                    </button>
                </form>
            </div>
        </div>
    );
}

export function TransactionDetailModal({ sale, bcvRate, tasaCop, copEnabled, copPrimary, onClose }) {
    if (!sale) return null;

    const d = new Date(sale.timestamp);
    const dateStr = d.toLocaleString('es-VE', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: true });
    
    const isCobro = sale.tipo === 'COBRO_DEUDA';
    const isFiada = sale.tipo === 'VENTA_FIADA';
    const isCashea = sale.tipo === 'VENTA_CASHEA';
    const isAnulada = sale.status === 'ANULADA';

    const handleShare = () => {
        const useCop = copEnabled && copPrimary && tasaCop > 0;
        let text = `*COMPROBANTE | PRECIOS AL DIA*\n`;
        text += `Orden: #${sale.id.substring(0, 6).toUpperCase()}\n`;
        text += `Fecha: ${d.toLocaleString('es-VE')}\n`;
        text += `================================\n`;
        if (sale.items && sale.items.length > 0) {
            sale.items.forEach(item => {
                const qty = item.isWeight ? `${item.qty.toFixed(3)}Kg` : `${item.qty} Und`;
                if (useCop) {
                    text += `- ${item.name} ${qty} x ${formatCop(item.priceCop || Math.round(item.priceUsd * tasaCop))} COP = *${formatCop((item.priceCop || Math.round(item.priceUsd * tasaCop)) * item.qty)} COP*\n`;
                } else {
                    text += `- ${item.name} ${qty} x $${item.priceUsd.toFixed(2)} = *$${(item.priceUsd * item.qty).toFixed(2)}*\n`;
                }
            });
        }
        if (useCop) {
            text += `\n*TOTAL: ${formatCop((sale.totalUsd || 0) * tasaCop)} COP*\n`;
            text += `Ref: $${(sale.totalUsd || 0).toFixed(2)}\n`;
        } else {
            text += `\n*TOTAL: $${(sale.totalUsd || 0).toFixed(2)}*\n`;
            text += `Ref: ${formatBs(sale.totalBs || 0)} Bs\n`;
        }
        const encoded = encodeURIComponent(text);
        window.open(`https://wa.me/?text=${encoded}`, '_blank');
    };

    const handlePDF = () => {
        import('../utils/dailyCloseGenerator').then(({ generateTicketPDF }) => {
            generateTicketPDF(sale, bcvRate);
        });
    };

    const getPaymentLabel = (methodId) => {
        const labels = {
            efectivo_bs:       'Efectivo Bs',
            pago_movil:        'Pago Móvil',
            punto_venta:       'Punto de Venta',
            biopago:           'Biopago',
            efectivo_usd:      'Efectivo $',
            efectivo_cop:      'Efectivo COP',
            transferencia_cop: 'Transferencia COP',
            saldo_favor:       'Saldo a Favor',
            fiado:             'Fiado (Por Cobrar)',
            cashea:            'Cashea (Por Cobrar)',
        };
        return labels[methodId] || methodId;
    };

    return (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={onClose}>
            <div className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-3xl shadow-xl overflow-hidden animate-in zoom-in-95 duration-200 text-left" onClick={e => e.stopPropagation()}>
                <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
                    <div>
                        <h3 className="text-sm font-black text-slate-800 dark:text-white flex items-center gap-1.5 uppercase tracking-wide">
                            Detalle de Movimiento
                        </h3>
                        <p className="text-[10px] text-slate-400 font-mono">ID: #{sale.id.toUpperCase()}</p>
                    </div>
                    <button onClick={onClose} className="p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors"><X size={18} /></button>
                </div>

                <div className="p-5 space-y-4 max-h-[60vh] overflow-y-auto custom-scrollbar">
                    {/* Resumen de Montos */}
                    <div className="text-center p-4 bg-slate-50 dark:bg-slate-955 rounded-2xl border border-slate-100 dark:border-slate-850">
                        <p className="text-[9px] font-bold text-slate-400 uppercase tracking-widest">
                            {isCobro ? 'Abono Recibido' : isFiada ? 'Crédito Otorgado' : isCashea ? 'Venta Cashea' : 'Total Transacción'}
                        </p>
                        <p className={`text-3xl font-black ${isAnulada ? 'text-slate-400 line-through' : isCobro ? 'text-emerald-500' : isFiada ? 'text-amber-500' : isCashea ? 'text-purple-500' : 'text-slate-800 dark:text-white'}`}>
                            {isCobro ? '+' : ''}${formatUsd(sale.totalUsd || 0)}
                        </p>
                        <div className="flex flex-col gap-0.5 mt-1 text-[10px] text-slate-400 font-bold">
                            {bcvRate > 0 && <p>{isCobro ? '+' : ''}{formatBs((sale.totalUsd || 0) * (sale.rate || bcvRate))} Bs</p>}
                            {copEnabled && tasaCop > 0 && <p>{isCobro ? '+' : ''}{formatCop((sale.totalUsd || 0) * (sale.tasaCop || tasaCop))} COP</p>}
                        </div>
                        {isAnulada && (
                            <span className="inline-block mt-2 px-2 py-0.5 text-[10px] font-black tracking-widest text-white bg-red-500 rounded-md">ANULADA</span>
                        )}
                    </div>

                    {/* Meta Info */}
                    <div className="grid grid-cols-2 gap-3 text-[11px] text-slate-500 dark:text-slate-400">
                        <div>
                            <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-bold">Tipo Operación</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">{isCobro ? 'Abono de Deuda' : isFiada ? 'Venta Fiada' : isCashea ? 'Venta Cashea' : 'Venta de Productos'}</span>
                        </div>
                        <div>
                            <span className="text-[9px] uppercase tracking-wider text-slate-400 block font-bold">Fecha / Hora</span>
                            <span className="font-bold text-slate-700 dark:text-slate-200">{dateStr}</span>
                        </div>
                    </div>

                    {/* Productos listados */}
                    {sale.items && sale.items.length > 0 ? (
                        <div className="border-t border-dashed border-slate-200 dark:border-slate-800 pt-3">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Productos ({sale.items.length})</p>
                            <div className="space-y-1.5">
                                {sale.items.map((item, idx) => (
                                    <div key={idx} className="flex justify-between items-center text-xs text-slate-600 dark:text-slate-300">
                                        <span className="truncate pr-4 flex-1">
                                            {formatSaleItemQuantity(item, sale.granelUnitMode)} {item.name}
                                            {(item.isWeight || item.qty !== 1) && (
                                                <span className="text-[10px] text-slate-400 font-normal ml-1">
                                                    (c/u ${item.priceUsd.toFixed(2)})
                                                </span>
                                            )}
                                        </span>
                                        <span className="font-bold text-slate-800 dark:text-slate-200">${(item.priceUsd * item.qty).toFixed(2)}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    ) : (
                        isCobro && (
                            <div className="border-t border-dashed border-slate-200 dark:border-slate-800 pt-3 text-xs text-slate-500 leading-normal bg-slate-50 dark:bg-slate-900/30 p-3 rounded-xl">
                                ℹ️ Esta operación es un abono para amortizar la deuda acumulada del cliente. No incluye venta directa de artículos.
                            </div>
                        )
                    )}

                    {/* Desglose de pagos */}
                    {sale.payments && sale.payments.length > 0 && (
                        <div className="border-t border-dashed border-slate-200 dark:border-slate-800 pt-3">
                            <p className="text-[10px] font-black text-slate-400 uppercase tracking-wider mb-2">Método de Cobro/Pago</p>
                            <div className="space-y-1.5">
                                {sale.payments.map((p, idx) => {
                                    const isCopCurrency = p.currency === 'COP';
                                    const isInternalCredit = p.methodId === 'saldo_favor' || p.currency === 'INTERNAL_CREDIT' || p.isInternalCredit;
                                    const isBsCurrency = !isCopCurrency && !isInternalCredit && (p.currency ? p.currency !== 'USD' : p.methodId?.includes('_bs'));
                                    const label = p.methodLabel || getPaymentLabel(p.methodId);
                                    
                                    let formattedAmt = isInternalCredit ? `Crédito interno $${(p.amountUsd || 0).toFixed(2)}` : `$${(p.amountUsd || 0).toFixed(2)}`;
                                    if (isCopCurrency) {
                                        formattedAmt = `${(p.amountCop || Math.round(p.amountUsd * (sale.tasaCop || tasaCop))).toLocaleString('es-CO')} COP`;
                                    } else if (isBsCurrency) {
                                        formattedAmt = `${formatBs(p.amountBs || (p.amountUsd * (sale.rate || bcvRate)))} Bs`;
                                    }

                                    return (
                                        <div key={idx} className="flex justify-between items-center text-xs text-slate-650 dark:text-slate-350">
                                            <span>{label}</span>
                                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                                {formattedAmt} {!isInternalCredit && p.currency !== 'USD' && <span className="text-[9px] text-slate-400 font-normal">(${p.amountUsd.toFixed(2)})</span>}
                                            </span>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    )}

                    {/* Vuelto, saldo a favor y notas */}
                    {(sale.changeUsd > 0 || sale.changeBs > 0 || (['VENTA', 'VENTA_CASHEA'].includes(sale.tipo) && sale.vueltoParaMonedero > 0) || (sale.tipo === 'COBRO_DEUDA' && sale.saldoFavorGeneradoUsd > 0) || sale.note) && (
                        <div className="border-t border-dashed border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                            {sale.changeUsd > 0 && (
                                <div className="flex justify-between text-xs text-orange-500">
                                    <span>Vuelto entregado ($)</span>
                                    <span className="font-black">-${formatUsd(sale.changeUsd)}</span>
                                </div>
                            )}
                            {sale.changeBs > 0 && (
                                <div className="flex justify-between text-xs text-orange-500">
                                    <span>Vuelto entregado (Bs)</span>
                                    <span className="font-black">-${formatBs(sale.changeBs)} Bs</span>
                                </div>
                            )}
                            {['VENTA', 'VENTA_CASHEA'].includes(sale.tipo) && sale.vueltoParaMonedero > 0 && (
                                <div className={`flex justify-between text-xs ${isAnulada ? 'text-slate-400 line-through' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                    <span>{isAnulada ? 'Saldo a favor revertido' : 'Saldo a favor acreditado'}</span>
                                    <span className="font-black">+${formatUsd(sale.vueltoParaMonedero)}</span>
                                </div>
                            )}
                            {sale.tipo === 'COBRO_DEUDA' && sale.saldoFavorGeneradoUsd > 0 && (
                                <div className={`flex justify-between text-xs ${isAnulada ? 'text-slate-400 line-through' : 'text-cyan-600 dark:text-cyan-400'}`}>
                                    <span>{isAnulada ? 'Saldo a favor revertido' : 'Saldo a favor generado por sobrante'}</span>
                                    <span className="font-black">+${formatUsd(sale.saldoFavorGeneradoUsd)}</span>
                                </div>
                            )}
                            {sale.note && (
                                <div className="text-left text-xs bg-slate-50 dark:bg-slate-900/30 p-2.5 rounded-xl text-slate-550 dark:text-slate-400">
                                    <span className="text-[9px] uppercase tracking-wider text-slate-400 font-bold block mb-0.5">Notas</span>
                                    {sale.note}
                                </div>
                            )}
                        </div>
                    )}
                </div>

                {/* Footer de Acciones */}
                <div className="p-5 border-t border-slate-100 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex gap-2">
                    <button onClick={handleShare} className="flex-1 py-3 px-4 bg-emerald-600 hover:bg-emerald-700 dark:bg-emerald-700 dark:hover:bg-emerald-600 text-white rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center justify-center gap-1.5 shadow-sm">
                        <svg className="w-4 h-4 fill-current shrink-0" viewBox="0 0 24 24">
                            <path d="M.057 24l1.687-6.163c-1.041-1.804-1.588-3.849-1.587-5.946C.06 5.348 5.397.01 12.008.01c3.202.001 6.212 1.246 8.477 3.514 2.266 2.268 3.507 5.28 3.505 8.484-.004 6.657-5.34 11.997-11.953 11.997-2.005-.001-3.973-.502-5.724-1.455L0 24zm6.59-4.846c1.6.95 3.188 1.449 4.625 1.451 5.403.002 9.803-4.392 9.806-9.8.001-2.617-1.01-5.079-2.859-6.93C16.378 2.025 13.926.994 12.01.994c-5.405 0-9.804 4.393-9.807 9.8-.001 1.77.464 3.5 1.345 5.03L2.57 20.31l4.077-1.156z"/>
                        </svg>
                        Compartir
                    </button>
                    <button onClick={handlePDF} className="flex-1 py-3 px-4 bg-brand text-slate-900 hover:brightness-110 rounded-xl text-xs font-bold transition-all active:scale-95 flex items-center justify-center gap-1.5 shadow-sm">
                        <Download size={14} /> PDF
                    </button>
                </div>
            </div>
        </div>
    );
}
