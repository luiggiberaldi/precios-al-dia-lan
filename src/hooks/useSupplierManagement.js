import { useEffect, useRef, useState } from 'react';
import { storageService } from '../utils/storageService';
import { withLock } from '../utils/withLock';
import { isNubeSyncActive } from '../nube/localWriteHook';
import { mergeScreenList } from '../nube/staleListGuard';
import { SUPPLIER_LEDGER_KEY, buildSupplierMovement } from '../nube/supplierLedgerSync';
import { showToast } from '../components/Toast';
import { saveInvoicePhoto, deleteInvoicePhoto } from '../utils/invoicePhotos';
import { allocatePaymentsToInvoices, paidAmountForInvoice } from '../utils/supplierAllocation';
import { round2 } from '../utils/dinero';
import { buildSupplierPaymentRecord } from '../utils/supplierPayment';
import { mergeSupplierPayments } from '../utils/supplierLedger';
import { findOpenCashShift } from '../utils/cashShift';
import { isCashMethodId, CAJA_CERRADA_MSG } from '../utils/gastoInterno';

export function useSupplierManagement({ bcvRate, tasaCop, copEnabled, triggerHaptic, auditLog }) {
    const [suppliers, setSuppliers] = useState([]);
    const [invoices, setInvoices] = useState([]);
    const invoicesRef = useRef([]);
    invoicesRef.current = invoices;
    const [selectedSupplier, setSelectedSupplier] = useState(null);
    const selectedSupplierIdRef = useRef(null);
    selectedSupplierIdRef.current = selectedSupplier?.id || null;

    // Modales de Proveedores
    const [isAddSupplierModalOpen, setIsAddSupplierModalOpen] = useState(false);
    const [editingSupplier, setEditingSupplier] = useState(null);
    const [isAddInvoiceModalOpen, setIsAddInvoiceModalOpen] = useState(false);
    const [isPayInvoiceModalOpen, setIsPayInvoiceModalOpen] = useState(false);
    const [deleteSupplierTarget, setDeleteSupplierTarget] = useState(null);
    const [supplierHistoryData, setSupplierHistoryData] = useState([]);
    const [editingInvoice, setEditingInvoice] = useState(null);
    const [deleteInvoiceTarget, setDeleteInvoiceTarget] = useState(null);

    // T20: refresco en vivo al llegar proveedores, facturas, libro de pagos o ventas desde otra caja.
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onUpdate = async (e) => {
            const key = e?.detail?.key;
            if (!key || key === 'bodega_suppliers_v1') {
                const fresh = await storageService.getItem('bodega_suppliers_v1', []);
                if (Array.isArray(fresh)) {
                    setSuppliers(fresh);
                    setSelectedSupplier((prev) => (prev ? (fresh.find((s) => s.id === prev.id) || prev) : null));
                }
            }
            let latestInvoices = null;
            if (!key || key === 'bodega_supplier_invoices_v1') {
                const freshInv = await storageService.getItem('bodega_supplier_invoices_v1', []);
                if (Array.isArray(freshInv)) {
                    setInvoices(freshInv);
                    latestInvoices = freshInv;
                }
            }
            const activeSupplierId = selectedSupplierIdRef.current;
            if (activeSupplierId && (!key || key === 'bodega_supplier_invoices_v1' || key === 'bodega_sales_v1' || key === SUPPLIER_LEDGER_KEY)) {
                const invList = latestInvoices || invoicesRef.current || await storageService.getItem('bodega_supplier_invoices_v1', []);
                const [allSales, supplierLedger] = await Promise.all([
                    storageService.getItem('bodega_sales_v1', []),
                    storageService.getItem(SUPPLIER_LEDGER_KEY, []),
                ]);
                const supplierInvoices = (Array.isArray(invList) ? invList : []).filter(i => i.supplierId === activeSupplierId);
                const supplierPayments = mergeSupplierPayments(allSales, supplierLedger, activeSupplierId);
                const combined = [...supplierInvoices, ...supplierPayments]
                    .sort((a, b) => new Date(b.date || b.timestamp) - new Date(a.date || a.timestamp));
                setSupplierHistoryData(combined);
            }
        };
        window.addEventListener('app_storage_update', onUpdate);
        return () => window.removeEventListener('app_storage_update', onUpdate);
    }, []);

    const recordSupplierMovement = async (movSpec) => {
        if (!movSpec?.supplierId || !(Number(movSpec?.amountUsd) > 0)) return;
        await withLock('pos_write_lock', async () => {
            const cur = await storageService.getItem(SUPPLIER_LEDGER_KEY, []);
            const list = Array.isArray(cur) ? cur : [];
            const mov = buildSupplierMovement(movSpec);
            await storageService.setItem(SUPPLIER_LEDGER_KEY, [...list, mov]);
        });
    };

    const saveSuppliers = async (updatedSuppliers) => {
        await withLock('pos_write_lock', async () => {
            if (isNubeSyncActive()) {
                const merged = mergeScreenList({ base: suppliers, next: updatedSuppliers, fresh: await storageService.getItem('bodega_suppliers_v1', []) });
                setSuppliers(merged);
                await storageService.setItem('bodega_suppliers_v1', merged);
                return;
            }
            setSuppliers(updatedSuppliers);
            await storageService.setItem('bodega_suppliers_v1', updatedSuppliers);
        });
    };

    const saveInvoices = async (updatedInvoices) => {
        await withLock('pos_write_lock', async () => {
            if (isNubeSyncActive()) {
                const merged = mergeScreenList({ base: invoices, next: updatedInvoices, fresh: await storageService.getItem('bodega_supplier_invoices_v1', []) });
                setInvoices(merged);
                await storageService.setItem('bodega_supplier_invoices_v1', merged);
                return;
            }
            setInvoices(updatedInvoices);
            await storageService.setItem('bodega_supplier_invoices_v1', updatedInvoices);
        });
    };

    const handleSaveSupplier = async (supplierData) => {
        triggerHaptic && triggerHaptic();
        let updated;
        if (editingSupplier) {
            updated = suppliers.map(s => s.id === supplierData.id ? supplierData : s);
            showToast('Proveedor actualizado', 'success');
            auditLog('PROVEEDOR', 'PROVEEDOR_EDITADO', `Proveedor "${supplierData.name}" actualizado`);
        } else {
            updated = [...suppliers, supplierData];
            showToast('Proveedor agregado', 'success');
            auditLog('PROVEEDOR', 'PROVEEDOR_CREADO', `Proveedor "${supplierData.name}" creado`);
        }
        await saveSuppliers(updated);
        setIsAddSupplierModalOpen(false);
        setEditingSupplier(null);
        if (selectedSupplier && selectedSupplier.id === supplierData.id) setSelectedSupplier(supplierData);
    };

    // `invoicesList` debe ser la lista YA actualizada: el estado `invoices` del cierre
    // todavía tiene la versión anterior justo después de guardar.
    const refreshSupplierHistory = async (supplierId, invoicesList = invoices) => {
        const [allSales, supplierLedger] = await Promise.all([
            storageService.getItem('bodega_sales_v1', []),
            storageService.getItem(SUPPLIER_LEDGER_KEY, []),
        ]);
        const supplierInvoices = invoicesList.filter(i => i.supplierId === supplierId);
        const supplierPayments = mergeSupplierPayments(allSales, supplierLedger, supplierId);

        const combined = [...supplierInvoices, ...supplierPayments]
            .sort((a, b) => new Date(b.date || b.timestamp) - new Date(a.date || a.timestamp));

        setSupplierHistoryData(combined);
    };

    const handleSelectSupplier = (supplier) => {
        triggerHaptic && triggerHaptic();
        setSelectedSupplier(supplier);
        refreshSupplierHistory(supplier.id);
    };

    /**
     * Registra una factura. Con `paid` ({ paymentMethod, currencyMode, retiraCaja })
     * la factura nace ya pagada: se guarda con su pago completo y la deuda del
     * proveedor no cambia (sumar y restar el mismo monto es neto cero). El pago
     * lleva la fecha de la factura para que el gasto caiga en el mes correcto.
     */
    const handleAddInvoice = async (rawInvoiceData, paid = null) => {
        triggerHaptic && triggerHaptic();
        if (paid?.retiraCaja && isCashMethodId(paid.paymentMethod)) {
            const currentSales = await storageService.getItem('bodega_sales_v1', []);
            if (!findOpenCashShift(Array.isArray(currentSales) ? currentSales : [])) {
                showToast(CAJA_CERRADA_MSG, 'warning');
                return;
            }
        }
        // La foto va a IndexedDB (solo local) y nunca al registro de la factura.
        const { _photoBlob, ...invoiceData } = rawInvoiceData;
        if (_photoBlob) {
            try {
                await saveInvoicePhoto(invoiceData.id, _photoBlob);
            } catch {
                // Si IndexedDB falla, la factura se guarda igual sin foto.
                showToast('No se pudo guardar la foto; la factura sí se registró', 'warning');
                invoiceData.hasPhoto = false;
            }
        }
        const supplier = suppliers.find(s => s.id === invoiceData.supplierId);
        const savedInvoice = paid
            ? { ...invoiceData, status: 'PAGADA', amountPaidUsd: invoiceData.amountUsd }
            : invoiceData;
        const updatedInvoices = [...invoices, savedInvoice];
        await saveInvoices(updatedInvoices);

        if (paid && supplier) {
            await withLock('pos_write_lock', async () => {
                const allSales = await storageService.getItem('bodega_sales_v1', []);
                const openShift = findOpenCashShift(allSales);
                const paymentRecord = buildSupplierPaymentRecord({
                    supplier,
                    amountUsd: invoiceData.amountUsd,
                    amountBs: invoiceData.amountBs,
                    amountCop: round2(invoiceData.amountUsd * tasaCop),
                    exchangeRate: invoiceData.exchangeRate,
                    rateType: invoiceData.rateType,
                    paymentMethod: paid.retiraCaja ? paid.paymentMethod : 'pago_externo',
                    currencyMode: paid.currencyMode,
                    retiraCaja: !!paid.retiraCaja,
                    invoiceId: invoiceData.id,
                    description: `Pago de factura #${invoiceData.invoiceNumber} (al registrarla)`,
                    tasaCop,
                    copEnabled,
                    timestamp: new Date().toISOString(),
                });
                const stampedPayment = (paid.retiraCaja && openShift?.shiftId)
                    ? { ...paymentRecord, shiftId: openShift.shiftId, invoiceDate: invoiceData.date }
                    : { ...paymentRecord, invoiceDate: invoiceData.date };
                allSales.push(stampedPayment);
                await storageService.setItem('bodega_sales_v1', allSales);
            });
        } else if (supplier) {
            // Actualizar deuda del proveedor + registrar movimiento append-only (T20)
            const updatedSupplier = { ...supplier, deuda: round2((supplier.deuda || 0) + invoiceData.amountUsd) };
            const updatedSuppliers = suppliers.map(s => s.id === supplier.id ? updatedSupplier : s);
            await saveSuppliers(updatedSuppliers);
            await recordSupplierMovement({
                supplierId: supplier.id,
                type: 'FACTURA',
                direction: 'DEBIT',
                amountUsd: invoiceData.amountUsd,
                invoiceId: invoiceData.id,
                reason: `Factura #${invoiceData.invoiceNumber || ''}`.trim(),
            });
            setSelectedSupplier(updatedSupplier);
        }
        setIsAddInvoiceModalOpen(false);
        showToast(paid ? 'Factura pagada registrada' : 'Factura registrada', 'success');
        auditLog('PROVEEDOR', paid ? 'FACTURA_PAGADA_REGISTRADA' : 'FACTURA_REGISTRADA', `Factura $${invoiceData.amountUsd?.toFixed(2)} - ${supplier?.name || '?'}${paid ? (paid.retiraCaja ? ' (pagada, Caja)' : ' (pagada, Externo)') : ''}`);
        refreshSupplierHistory(invoiceData.supplierId, updatedInvoices);
    };

    const handlePayInvoice = async ({ amountUsd, amountBs, amountCop, exchangeRate, rateType, paymentMethod, currencyMode, retiraCaja, invoiceId = null }) => {
        const supplier = selectedSupplier;
        if (!supplier) return;

        const safeAmountUsd = round2(Number(amountUsd));
        if (!Number.isFinite(safeAmountUsd) || safeAmountUsd <= 0) {
            showToast('El monto del pago debe ser mayor que cero', 'error');
            return;
        }
        const [allSales, supplierLedger] = await Promise.all([
            storageService.getItem('bodega_sales_v1', []),
            storageService.getItem(SUPPLIER_LEDGER_KEY, []),
        ]);
        if (retiraCaja && isCashMethodId(paymentMethod) && !findOpenCashShift(Array.isArray(allSales) ? allSales : [])) {
            showToast(CAJA_CERRADA_MSG, 'warning');
            return;
        }
        const supplierInvoices = invoices.filter(invoice => invoice.supplierId === supplier.id);
        const supplierPayments = mergeSupplierPayments(allSales, supplierLedger, supplier.id);
        const { byInvoice } = allocatePaymentsToInvoices(supplierInvoices, supplierPayments);
        const selectedInvoice = invoiceId ? supplierInvoices.find(invoice => invoice.id === invoiceId) : null;
        const selectedBalance = invoiceId ? byInvoice.get(invoiceId)?.remainingUsd : null;
        if (invoiceId && (!selectedInvoice || selectedBalance === undefined || selectedBalance <= 0)) {
            showToast('La factura seleccionada ya no está disponible', 'error');
            return;
        }
        const maximumUsd = Math.max(0, Math.min(
            Number(supplier.deuda) || 0,
            invoiceId ? selectedBalance : (Number(supplier.deuda) || 0),
        ));
        if (safeAmountUsd > maximumUsd + 0.005) {
            showToast(`El pago supera el máximo permitido de USD ${maximumUsd.toFixed(2)}`, 'error');
            return;
        }
        triggerHaptic && triggerHaptic();

        // 1. Descontar deuda sin permitir saldo negativo + movimiento append-only (T20).
        const pagoId = crypto.randomUUID();
        const updatedSupplier = { ...supplier, deuda: round2(Math.max(0, (supplier.deuda || 0) - safeAmountUsd)) };
        const updatedSuppliers = suppliers.map(s => s.id === supplier.id ? updatedSupplier : s);
        await saveSuppliers(updatedSuppliers);
        await recordSupplierMovement({
            supplierId: supplier.id,
            type: 'PAGO',
            direction: 'CREDIT',
            amountUsd: safeAmountUsd,
            invoiceId,
            sourceId: pagoId,
            reason: retiraCaja ? 'Pago desde caja' : 'Pago externo',
        });
        setSelectedSupplier(updatedSupplier);

        // 2. Registrar en Caja/Sistema bajo pos_write_lock
        await withLock('pos_write_lock', async () => {
            const freshSales = await storageService.getItem('bodega_sales_v1', []);
            const list = Array.isArray(freshSales) ? freshSales : [];
            const openShift = findOpenCashShift(list);
            const pagoRecord = buildSupplierPaymentRecord({
                id: pagoId,
                supplier,
                amountUsd: safeAmountUsd,
                amountBs,
                amountCop,
                exchangeRate: exchangeRate || bcvRate,
                rateType,
                paymentMethod,
                currencyMode,
                retiraCaja,
                invoiceId,
                tasaCop,
                copEnabled,
            });
            const stamped = openShift?.shiftId ? { ...pagoRecord, shiftId: openShift.shiftId } : pagoRecord;
            await storageService.setItem('bodega_sales_v1', [...list, stamped]);
        });

        setIsPayInvoiceModalOpen(false);
        showToast(retiraCaja ? 'Pago registrado y descontado de caja' : 'Pago registrado (externo)', 'success');
        auditLog('PROVEEDOR', 'PAGO_PROVEEDOR', `Pago $${safeAmountUsd.toFixed(2)} a ${supplier.name} (${retiraCaja ? 'Caja' : 'Externo'})`);
        refreshSupplierHistory(supplier.id);
    };

    /**
     * Edita una factura. La deuda del proveedor se ajusta por la diferencia de monto.
     * `patch` admite: invoiceNumber, amountUsd, date, dueDate, newPhotoBlob (Blob|null para quitar).
     */
    const handleEditInvoice = async (invoiceId, patch) => {
        triggerHaptic && triggerHaptic();
        const original = invoices.find(i => i.id === invoiceId);
        if (!original) return;
        const { newPhotoBlob, ...fields } = patch;
        const nextAmount = fields.amountUsd !== undefined ? Number(fields.amountUsd) : original.amountUsd;
        const updatedInvoice = { ...original, ...fields, amountUsd: nextAmount };

        const diff = nextAmount - (original.amountUsd || 0);
        if (diff < 0) {
            // Validar contra lo ya pagado a ESTA factura (asignación FIFO de pagos).
            const [allSales, supplierLedger] = await Promise.all([
                storageService.getItem('bodega_sales_v1', []),
                storageService.getItem(SUPPLIER_LEDGER_KEY, []),
            ]);
            const supplierInvoices = invoices.filter(i => i.supplierId === original.supplierId);
            const supplierPayments = mergeSupplierPayments(allSales, supplierLedger, original.supplierId);
            const paidUsd = paidAmountForInvoice(supplierInvoices, supplierPayments, invoiceId);
            if (nextAmount < paidUsd) {
                showToast(`No puedes bajar el monto por debajo de lo ya pagado a esta factura (USD ${paidUsd.toFixed(2)})`, 'error');
                return;
            }
        }

        if (newPhotoBlob !== undefined) {
            try {
                if (newPhotoBlob) {
                    await saveInvoicePhoto(invoiceId, newPhotoBlob);
                } else {
                    await deleteInvoicePhoto(invoiceId);
                }
                updatedInvoice.hasPhoto = !!newPhotoBlob;
            } catch {
                showToast('No se pudo actualizar la foto; los demás cambios sí se guardaron', 'warning');
            }
        }

        await saveInvoices(invoices.map(i => i.id === invoiceId ? updatedInvoice : i));

        const supplier = suppliers.find(s => s.id === original.supplierId);
        if (supplier && diff !== 0) {
            const updatedSupplier = { ...supplier, deuda: round2(Math.max(0, (supplier.deuda || 0) + diff)) };
            await saveSuppliers(suppliers.map(s => s.id === supplier.id ? updatedSupplier : s));
            await recordSupplierMovement({
                supplierId: supplier.id,
                type: diff > 0 ? 'AJUSTE_DEBITO' : 'AJUSTE_CREDITO',
                direction: diff > 0 ? 'DEBIT' : 'CREDIT',
                amountUsd: Math.abs(diff),
                invoiceId,
                reason: `Edición factura #${updatedInvoice.invoiceNumber || ''}`.trim(),
            });
            setSelectedSupplier(updatedSupplier);
        }
        setEditingInvoice(null);
        showToast('Factura actualizada', 'success');
        auditLog('PROVEEDOR', 'FACTURA_EDITADA', `Factura #${updatedInvoice.invoiceNumber} editada (${supplier?.name || '?'})`);
        refreshSupplierHistory(original.supplierId, invoices.map(i => i.id === invoiceId ? updatedInvoice : i));
    };

    /** Borra una factura: resta su monto de la deuda y elimina su foto local. */
    const handleDeleteInvoice = async (invoice) => {
        triggerHaptic && triggerHaptic();
        if (!invoice) return;
        const [allSalesForDelete, supplierLedgerForDelete] = await Promise.all([
            storageService.getItem('bodega_sales_v1', []),
            storageService.getItem(SUPPLIER_LEDGER_KEY, []),
        ]);
        const invoicesOfSupplier = invoices.filter(i => i.supplierId === invoice.supplierId);
        const paymentsOfSupplier = mergeSupplierPayments(allSalesForDelete, supplierLedgerForDelete, invoice.supplierId);
        if (paidAmountForInvoice(invoicesOfSupplier, paymentsOfSupplier, invoice.id) > 0) {
            showToast('Esta factura ya tiene pagos aplicados; no se puede eliminar', 'error');
            setDeleteInvoiceTarget(null);
            return;
        }
        if (invoice.hasPhoto) {
            try { await deleteInvoicePhoto(invoice.id); } catch { /* la foto queda huérfana; no bloquea el borrado */ }
        }
        await saveInvoices(invoices.filter(i => i.id !== invoice.id));

        const supplier = suppliers.find(s => s.id === invoice.supplierId);
        if (supplier) {
            const updatedSupplier = { ...supplier, deuda: round2(Math.max(0, (supplier.deuda || 0) - (invoice.amountUsd || 0))) };
            await saveSuppliers(suppliers.map(s => s.id === supplier.id ? updatedSupplier : s));
            await recordSupplierMovement({
                supplierId: supplier.id,
                type: 'AJUSTE_CREDITO',
                direction: 'CREDIT',
                amountUsd: invoice.amountUsd || 0,
                invoiceId: invoice.id,
                reason: `Factura #${invoice.invoiceNumber || ''} eliminada`.trim(),
            });
            setSelectedSupplier(updatedSupplier);
        }
        setDeleteInvoiceTarget(null);
        showToast('Factura eliminada', 'success');
        auditLog('PROVEEDOR', 'FACTURA_ELIMINADA', `Factura #${invoice.invoiceNumber} eliminada (${supplier?.name || '?'})`);
        refreshSupplierHistory(invoice.supplierId, invoices.filter(i => i.id !== invoice.id));
    };

    /**
     * Anula un pago/abono a proveedor: marca el pago como ANULADA (los reportes de caja
     * ya lo excluyen) y devuelve al proveedor la deuda que ese pago había descontado.
     */
    const handleVoidSupplierPayment = async (paymentId) => {
        triggerHaptic && triggerHaptic();
        const allSales = await storageService.getItem('bodega_sales_v1', []);
        const target = allSales.find(s => s.id === paymentId && s.tipo === 'PAGO_PROVEEDOR');
        if (!target) return;
        if (target.status === 'ANULADA') {
            showToast('Este pago ya fue anulado', 'warning');
            return;
        }

        const restored = Math.abs(Number(target.totalUsd) || 0);
        const supplier = suppliers.find(s => s.id === target.supplierId);
        const updatedSales = allSales.map(s => (
            s.id === paymentId ? { ...s, status: 'ANULADA', voidedAt: new Date().toISOString() } : s
        ));
        await storageService.setItem('bodega_sales_v1', updatedSales);

        if (supplier) {
            const updatedSupplier = { ...supplier, deuda: round2((supplier.deuda || 0) + restored) };
            await saveSuppliers(suppliers.map(s => (s.id === supplier.id ? updatedSupplier : s)));
            await recordSupplierMovement({
                supplierId: supplier.id,
                type: 'ANULACION_PAGO',
                direction: 'DEBIT',
                amountUsd: restored,
                sourceId: paymentId,
                reason: 'Anulación de pago a proveedor',
            });
            setSelectedSupplier(updatedSupplier);
        }

        showToast('Pago anulado', 'success');
        auditLog('PROVEEDOR', 'PAGO_ANULADO', `Pago $${restored.toFixed(2)} anulado (${supplier?.name || target.supplierName || '?'})`);
        refreshSupplierHistory(target.supplierId);
    };

    const handleDeleteSupplier = async () => {
        const updated = suppliers.filter(s => s.id !== deleteSupplierTarget.id);
        await saveSuppliers(updated);
        showToast(`Proveedor ${deleteSupplierTarget.name} eliminado`, 'success');
        setSelectedSupplier(null);
        setDeleteSupplierTarget(null);
    };

    // Called from parent's loadData to hydrate supplier state
    const hydrateSuppliers = (savedSuppliers, savedInvoices) => {
        setSuppliers(savedSuppliers);
        setInvoices(savedInvoices);
    };

    return {
        // State
        suppliers,
        invoices,
        selectedSupplier,
        isAddSupplierModalOpen,
        editingSupplier,
        isAddInvoiceModalOpen,
        isPayInvoiceModalOpen,
        deleteSupplierTarget,
        supplierHistoryData,

        // State setters (needed by JSX callbacks)
        setSelectedSupplier,
        setIsAddSupplierModalOpen,
        setEditingSupplier,
        setIsAddInvoiceModalOpen,
        setIsPayInvoiceModalOpen,
        setDeleteSupplierTarget,

        // Functions
        saveSuppliers,
        saveInvoices,
        handleSaveSupplier,
        refreshSupplierHistory,
        handleSelectSupplier,
        handleAddInvoice,
        handlePayInvoice,
        handleDeleteSupplier,
        handleEditInvoice,
        handleDeleteInvoice,
        handleVoidSupplierPayment,
        editingInvoice,
        setEditingInvoice,
        deleteInvoiceTarget,
        setDeleteInvoiceTarget,
        hydrateSuppliers,
    };
}
