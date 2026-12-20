// v1.2.0: Rebrand al design system "Precios al Día" — colores warm cream + brand cian en elementos inline.
// Nota: SalesHeader.jsx y CartPanel.jsx son subcomponentes fuera de scope; se migran en P2-P4.
import { useState, useEffect, useCallback, useRef, useMemo, useDeferredValue } from 'react';
import { FinancialEngine } from '../core/FinancialEngine';
import { getCartIvaOpts } from '../config/taxConfig';
import { storageService } from '../utils/storageService';
import { useSounds } from '../hooks/useSounds';
import { useVoiceSearch } from '../hooks/useVoiceSearch';
import { useNotifications } from '../hooks/useNotifications';
import { useBarcodeScanner } from '../hooks/useBarcodeScanner';
import { normalizeBarcode, isLikelyBarcode } from '../utils/barcodeNormalizer';
import { findProductAndPresentationByCode } from '../utils/barcodeAssign';
import { getSellablePresentations, resolveProductPresentations } from '../utils/presentations';
import { showToast } from '../components/Toast';
import { ShoppingCart, X, DollarSign, CheckCircle2, Trash2, ShoppingBag, MoreHorizontal, Wallet, PackagePlus, TrendingDown, Lock } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useProductContext } from '../context/ProductContext';
import { isGranelProduct, parseCartQuantity, adjustStockValue, parseEan13ScaleBarcode, calculateItemStockDeduction } from '../utils/granel'; // GRANEL-001
import { deriveCartFields, resyncCartItems, cartLineName, isSyntheticCartLine } from '../utils/cartSync'; // SYNC-CESTA-001
import { buildCashAdvanceProduct } from '../utils/cashAdvance';

// Components
import SalesHeader from '../components/Sales/SalesHeader';
import SearchBar from '../components/Sales/SearchBar';
import CategoryBar from '../components/Sales/CategoryBar';
import { productMatchesSearch } from '../utils/searchMatch';
import CartPanel from '../components/Sales/CartPanel';
import ReceiptModal from '../components/Sales/ReceiptModal';
import SaleSuccessOverlay from '../components/Sales/SaleSuccessOverlay';
import CheckoutModal from '../components/Sales/CheckoutModal';
import CheckoutModalPOS from '../components/Sales/CheckoutModalPOS';
import CustomAmountModal from '../components/Sales/CustomAmountModal';
import QuickStockRescueModal from '../components/Sales/QuickStockRescueModal';
import QuickCreateProductModal from '../components/Sales/QuickCreateProductModal';
import { useAudit } from '../hooks/useAudit';
import { flushNubeStockNow, isNubeSyncActive, submitNubeStockMovement } from '../nube/localWriteHook';
import KeyboardHelpModal from '../components/Sales/KeyboardHelpModal';
import DiscountModal from '../components/Sales/DiscountModal';
import CashAdvanceModal from '../components/Sales/CashAdvanceModal';
import CajaCerradaOverlay from '../components/Sales/CajaCerradaOverlay';
import { calcularFondoEnGaveta } from '../utils/fondoGaveta';
import AperturaCajaModal from '../components/Dashboard/AperturaCajaModal';
import AporteCajaModal from '../components/Sales/AporteCajaModal';
import GastosInternosModal from '../components/GastosInternos/GastosInternosModal';
import { useGastosInternos } from '../hooks/useGastosInternos';
import PayrollGoodsModal from '../components/Payroll/PayrollGoodsModal';
import { registerGoods } from '../services/payrollService';
import { verifyNubeAdminPin } from '../nube/nubeAdminPin';
import { buildPayrollReceiptData, printPayrollReceipt, downloadPayrollReceiptPdf } from '../utils/payrollReceipt';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../hooks/usePermissions';
import { readRbacConfig } from '../security/rbacConfig';
import PermissionPinPrompt from '../components/security/PermissionPinPrompt';
import HoldsModal from '../components/Sales/HoldsModal';
import BarcodeCameraModal from '../components/Products/BarcodeCameraModal';

import ConfirmModal from '../components/ConfirmModal';
import Confetti from '../components/Confetti';
import { useSalesKeyboard } from '../hooks/useSalesKeyboard';
import { buildReceiptWhatsAppUrl } from '../components/Sales/ReceiptShareHelper';

// Extracted hooks
import { useSalesData } from '../hooks/useSalesData';
import { useCheckoutFlow } from '../hooks/useCheckoutFlow';
import { formatRateStamp } from '../utils/rateStamp';
import FormattedRate from '../components/FormattedRate';
import { sortProductsBySalesAndName, topSellingProducts } from '../utils/hotProducts';
import { matchVoiceToProducts } from '../utils/voiceCommandMatcher';
import { useInventoryVelocity } from '../hooks/useInventoryVelocity';
import { withLock } from '../utils/withLock';

export default function SalesView({ triggerHaptic, isActive }) {
    const { playScan, playAdd, playRemove, playCheckout, playError, playSuccess, playHold } = useSounds();
    const { notifyLowStock, notifySaleComplete } = useNotifications();

    // ── Global Context ──────────────────────────────────────
    const { products, setProducts, adjustStock, isLoadingProducts, rateMode, setRateMode, useAutoRate, setUseAutoRate, customRate, setCustomRate, effectiveRate, rates, rateDiscrepancyWarning, copEnabled, copPrimary, tasaCop, autoCopEnabled, setAutoCopEnabled, tasaCopManual, setTasaCopManual, categories, checkoutMode, effectiveCheckoutMode, setCheckoutMode, granelUnitMode } = useProductContext();

    // ── State ──────────────────────────────────────
    const [showConfetti, setShowConfetti] = useState(false);
    const [showClearCartConfirm, setShowClearCartConfirm] = useState(false);
    const [showCustomAmountModal, setShowCustomAmountModal] = useState(false);
    const [showCameraScanner, setShowCameraScanner] = useState(false);
    const [stockRescueProduct, setStockRescueProduct] = useState(null);
    const [isRescuingStock, setIsRescuingStock] = useState(false);
    const [quickCreateQuery, setQuickCreateQuery] = useState(null); // string | null
    const { log: auditLog } = useAudit();
    const [showKeyboardHelp, setShowKeyboardHelp] = useState(false); // Keyboard shortcuts modal state
    const [showCashAdvanceModal, setShowCashAdvanceModal] = useState(false);

    // Re-renderizar en vivo si otra caja cambia políticas de ventas (IVA, avances, Cashea, stock negativo).
    const [, setSalesConfigTick] = useState(0);
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const WATCHED = new Set([
            'tax_config_v1', 'allow_negative_stock', 'allow_cash_advance',
            'cash_advance_default_pct', 'cashea_enabled', 'cashea_min_amount',
        ]);
        const onCfg = (e) => {
            if (WATCHED.has(e?.detail?.key)) setSalesConfigTick((n) => n + 1);
        };
        window.addEventListener('app_storage_update', onCfg);
        return () => window.removeEventListener('app_storage_update', onCfg);
    }, []);

    // Opciones de Avance de Efectivo
    const allowCashAdvance = localStorage.getItem('allow_cash_advance') === 'true';
    const cashAdvanceDefaultPct = parseFloat(localStorage.getItem('cash_advance_default_pct')) || 10;

    // Apertura Caja
    const [isAperturaOpen, setIsAperturaOpen] = useState(false);

    // Aporte de efectivo: solo con caja abierta y, si hay login, solo ADMIN.
    // La validación definitiva también vive en useCheckoutFlow.handleSaveAporte.
    const [isAporteOpen, setIsAporteOpen] = useState(false);
    const [showEmployeeGoodsModal, setShowEmployeeGoodsModal] = useState(false);
    const { requireLogin, usuarioActivo } = useAuthStore();

    // Cart (from global context)
    const { cart, setCart, cartRef, pendingNavigate, setPendingNavigate, discount, setDiscount } = useCart();
    const [showDiscountModal, setShowDiscountModal] = useState(false);
    const [pendingActionAuth, setPendingActionAuth] = useState(null);

    // Search
    const searchInputRef = useRef(null);
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    // Modos de vista del buscador: hybrid = «Teclado y escáner» (desplegable + fichas) |
    // grid = «Pantalla táctil» (solo fichas). Persistido por caja. El antiguo modo «lista»
    // se quitó a pedido del dueño: si estaba guardado, se abre en «Teclado y escáner».
    const [posSearchViewMode, setPosSearchViewModeState] = useState(() => {
        try {
            const stored = localStorage.getItem('pos_search_view_mode');
            return ['hybrid', 'grid'].includes(stored) ? stored : 'hybrid';
        } catch {
            return 'hybrid';
        }
    });

    const handleSetPosSearchViewMode = (mode) => {
        if (!['hybrid', 'grid'].includes(mode)) return;
        setPosSearchViewModeState(mode);
        try {
            localStorage.setItem('pos_search_view_mode', mode);
        } catch (e) {
            console.error('Error al guardar pos_search_view_mode:', e);
        }
    };
    const [selectedCategory, setSelectedCategory] = useState('todos');

    // Modals
    const [showCheckout, setShowCheckout] = useState(false);
    const [showReceipt, setShowReceipt] = useState(null);
    const [saleSuccess, setSaleSuccess] = useState(null);
    const [hierarchyPending, setHierarchyPending] = useState(null);
    const [weightPending, setWeightPending] = useState(null);
    const [selectedCustomerId, setSelectedCustomerId] = useState('');

    // Rate config
    const [showRateConfig, setShowRateConfig] = useState(false);

    const [isCartSheetOpen, setIsCartSheetOpen] = useState(false);

    // Ventas en Espera (Listo POS: "ESPERA")
    const [pendingCarts, setPendingCarts] = useState([]);
    const [showHoldsModal, setShowHoldsModal] = useState(false);
    const [holdAlertData, setHoldAlertData] = useState(null); // { title, message, onConfirm } for price/rate discrepancy alerts

    // Cart Navigation State
    const [cartSelectedIndex, setCartSelectedIndex] = useState(-1);

    // ── Sales Data Hook ─────────────────────────────
    const {
        customers, setCustomers,
        paymentMethods,
        isLoadingLocal,
        salesData, setSalesData,
        todayAperturaData, setTodayAperturaData,
    } = useSalesData({ setCart, cartRef, isActive });

    const isLoading = isLoadingProducts || isLoadingLocal;
    const { salesVelocityMap } = useInventoryVelocity(`${products.length}:${salesData?.length || 0}`);
    const orderedProducts = useMemo(
        () => sortProductsBySalesAndName(products, { velocityMap: salesVelocityMap }),
        [products, salesVelocityMap],
    );
    const [actionsMenuOpen, setActionsMenuOpen] = useState(false);
    const actionsMenuRef = useRef(null);

    useEffect(() => {
        if (!actionsMenuOpen) return undefined;
        const onKeyDown = (e) => {
            if (e.key === 'Escape') {
                e.preventDefault();
                setActionsMenuOpen(false);
            }
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [actionsMenuOpen]);

    const lastClosedShift = useMemo(() => {
        if (!Array.isArray(salesData) || salesData.length === 0) return null;
        return salesData.find((s) => s?.tipo === 'APERTURA_CAJA' && s.cajaCerrada)
            || salesData.find((s) => s?.tipo === 'APERTURA_CAJA')
            || null;
    }, [salesData]);

    const lastShiftSale = useMemo(() => {
        if (!Array.isArray(salesData) || salesData.length === 0) return null;
        const shiftStart = todayAperturaData?.timestamp ? Date.parse(todayAperturaData.timestamp) : 0;
        return salesData.find((s) => {
            if (!s || s.status === 'ANULADA') return false;
            if (s.tipo && s.tipo !== 'VENTA') return false;
            if (shiftStart > 0 && s.timestamp) {
                const ts = Date.parse(s.timestamp);
                if (Number.isFinite(ts) && ts < shiftStart) return false;
            }
            return true;
        }) || null;
    }, [salesData, todayAperturaData]);
    const { can, canWithApproval, needsApproval, canViewStock } = usePermissions();
    const canRegistrarAporte = !!todayAperturaData && can(PERMISSIONS.CASH_MANAGE);
    const canRegisterExpenses = canWithApproval(PERMISSIONS.CASH_EXPENSES);
    const needsExpensesApproval = needsApproval(PERMISSIONS.CASH_EXPENSES);
    const canEditRate = canWithApproval(PERMISSIONS.RATES_ADJUST);
    const needsRateApproval = needsApproval(PERMISSIONS.RATES_ADJUST);

    const {
        isAddGastoOpen,
        setIsAddGastoOpen,
        registrarGasto,
        registrarAutoconsumo,
        anularGasto,
    } = useGastosInternos({
        bcvRate: effectiveRate,
        tasaCop,
        copEnabled,
        triggerHaptic,
        auditLog,
        setSales: setSalesData,
    });
    const canStaffGoods = canWithApproval(PERMISSIONS.SALES_STAFF_GOODS);
    const needsStaffGoodsApproval = needsApproval(PERMISSIONS.SALES_STAFF_GOODS);
    const canFreeAmount = canWithApproval(PERMISSIONS.SALES_FREE_AMOUNT);
    const needsFreeAmountApproval = needsApproval(PERMISSIONS.SALES_FREE_AMOUNT);
    const canCashAdvance = allowCashAdvance && canWithApproval(PERMISSIONS.SALES_CASH_ADVANCE);
    const needsCashAdvanceApproval = allowCashAdvance && needsApproval(PERMISSIONS.SALES_CASH_ADVANCE);
    const canDiscount = can(PERMISSIONS.SALES_DISCOUNT);
    const canRequestDiscount = canWithApproval(PERMISSIONS.SALES_DISCOUNT);
    const needsDiscountApproval = needsApproval(PERMISSIONS.SALES_DISCOUNT);
    const canCredit = canWithApproval(PERMISSIONS.CUSTOMERS_CREDIT);
    const needsCreditApproval = needsApproval(PERMISSIONS.CUSTOMERS_CREDIT);
    const canSell = can(PERMISSIONS.SALES_CREATE);
    const canRemoveCartItem = canWithApproval(PERMISSIONS.SALES_REMOVE_CART_ITEM);
    const needsRemoveCartItemApproval = needsApproval(PERMISSIONS.SALES_REMOVE_CART_ITEM);
    const canAdjustInventory = can(PERMISSIONS.INVENTORY_ADJUST);
    const canEditProducts = can(PERMISSIONS.PRODUCTS_EDIT);

    // Pide autorización con carnet/PIN al confirmar, mostrando el resumen exacto de la operación.
    const requestActionApproval = useCallback(({ permission, actionLabel, summary, onConfirm }) => {
        setPendingActionAuth({ permission, actionLabel, summary, onConfirm });
    }, []);

    const handleRequestDiscount = () => {
        if (!canRequestDiscount) {
            showToast('No tienes permiso para aplicar descuentos.', 'warning');
            return;
        }
        setShowDiscountModal(true);
    };

    const handleToggleRateConfig = (next) => {
        const wantOpen = typeof next === 'function' ? next(showRateConfig) : Boolean(next);
        if (wantOpen && needsRateApproval) {
            requestActionApproval({
                permission: PERMISSIONS.RATES_ADJUST,
                actionLabel: 'ajustar tasa manual',
                summary: 'Cambiar la tasa de cambio manual en caja',
                onConfirm: () => setShowRateConfig(true),
            });
            return;
        }
        setShowRateConfig(wantOpen);
    };

    const registrarGastoConAprobacion = useCallback((params) => {
        if (!needsExpensesApproval) return registrarGasto(params);
        return new Promise((resolve) => {
            const desc = String(params?.description || 'Gasto de caja').trim();
            const usd = Math.abs(Number(params?.amountUsd) || 0).toFixed(2);
            requestActionApproval({
                permission: PERMISSIONS.CASH_EXPENSES,
                actionLabel: 'registrar gasto',
                summary: `Gasto: «${desc}» · $${usd}`,
                onConfirm: async (authorizer) => {
                    const ok = await registrarGasto({ ...params, approvedBy: authorizer || { nombre: 'Encargado' } });
                    resolve(ok);
                },
            });
        });
    }, [needsExpensesApproval, registrarGasto, requestActionApproval]);

    const registrarAutoconsumoConAprobacion = useCallback((params) => {
        if (!needsExpensesApproval) return registrarAutoconsumo(params);
        return new Promise((resolve) => {
            const desc = String(params?.description || 'Retiro de mercancía').trim();
            const usd = Math.abs(Number(params?.totalUsd) || 0).toFixed(2);
            requestActionApproval({
                permission: PERMISSIONS.CASH_EXPENSES,
                actionLabel: 'registrar retiro',
                summary: `Retiro / Autoconsumo: «${desc}» · $${usd}`,
                onConfirm: async (authorizer) => {
                    const ok = await registrarAutoconsumo({ ...params, approvedBy: authorizer || { nombre: 'Encargado' } });
                    resolve(ok);
                },
            });
        });
    }, [needsExpensesApproval, registrarAutoconsumo, requestActionApproval]);

    // Auto-select last item when cart length changes (if user was already interacting with the cart)
    useEffect(() => {
        if (cart.length > 0) {
            setCartSelectedIndex(prev => prev === -1 ? prev : Math.min(prev, cart.length - 1));
        } else if (cart.length === 0) {
            setCartSelectedIndex(-1);
        }
    }, [cart.length]);

    // Cargar ventas en espera desde IndexedDB y escuchar cambios en vivo desde otras cajas
    useEffect(() => {
        let mounted = true;
        const reloadHolds = () => {
            storageService.getItem('bodega_pending_holds_v1', []).then(data => {
                if (mounted && Array.isArray(data)) setPendingCarts(data);
            });
        };
        reloadHolds();
        const onUpdate = (e) => {
            if (!e?.detail?.key || e.detail.key === 'bodega_pending_holds_v1') reloadHolds();
        };
        window.addEventListener('app_storage_update', onUpdate);
        return () => {
            mounted = false;
            window.removeEventListener('app_storage_update', onUpdate);
        };
    }, []);

    // Función para guardar el carrito activo como "en espera" (Listo POS: ESPERA)
    const handleHoldCart = async (nota = '') => {
        if (cart.length === 0) return;
        triggerHaptic && triggerHaptic();

        const clienteActual = selectedCustomerId ? customers.find(c => c.id === selectedCustomerId) : null;
        const newHold = {
            id: globalThis.crypto?.randomUUID?.() ?? `hold-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
            createdAt: new Date().toISOString(),
            items: cart,
            discount,
            nota: nota.trim(),
            tasaSnapshot: effectiveRate,
            cliente: clienteActual ? { id: clienteActual.id, nombre: clienteActual.name || clienteActual.nombre || '' } : null
        };
        const newHolds = await withLock('pos_write_lock', async () => {
            const current = await storageService.getItem('bodega_pending_holds_v1', []);
            const next = [...(Array.isArray(current) ? current : []), newHold];
            await storageService.setItem('bodega_pending_holds_v1', next);
            return next;
        });
        setPendingCarts(newHolds);
        setCart([]);
        setDiscount({ type: 'percentage', value: 0 });
        setSelectedCustomerId('');
        setCartSelectedIndex(-1);
        playHold();
        showToast(nota.trim() ? `Venta "${nota.trim()}" guardada en espera` : `Venta guardada en espera`, 'success');
    };

    // Función para eliminar permanentemente una venta en espera
    const handleDeleteHold = async (holdId) => {
        triggerHaptic && triggerHaptic();
        const newHolds = await withLock('pos_write_lock', async () => {
            const current = await storageService.getItem('bodega_pending_holds_v1', []);
            const next = (Array.isArray(current) ? current : []).filter(h => h.id !== holdId);
            await storageService.setItem('bodega_pending_holds_v1', next);
            return next;
        });
        setPendingCarts(newHolds);
        showToast('Venta en espera eliminada', 'info');
    };

    // Función para restaurar una venta en espera
    const handleRestoreHold = async (holdId) => {
        const hold = pendingCarts.find(h => h.id === holdId);
        if (!hold) return;
        if (cart.length > 0) {
            showToast('Vacía la cesta actual antes de restaurar una venta en espera.', 'warning');
            return;
        }

        const itemsActualizados = [];
        const reportesCambio = [];
        const productsById = new Map(products.map(p => [String(p?.id), p]));

        for (const item of (hold.items || [])) {
            // Líneas sintéticas (Venta Libre / Avance de efectivo): no viven en catálogo, se preservan tal cual.
            if (isSyntheticCartLine(item)) {
                itemsActualizados.push({ ...item });
                continue;
            }

            // Buscamos el producto base en el catálogo (soporta presentaciones con _originalId)
            const baseId = String(item._originalId || item.id);
            const prodActual = productsById.get(baseId);
            if (!prodActual) {
                reportesCambio.push(`❌ ${item.name} ya no existe en el catálogo.`);
                continue;
            }

            // Derivar precio y campos vigentes respetando la presentación exacta (unidad / paquete / bulto)
            const targetModeOrLevel = item._presentationId || item._mode;
            const fresh = deriveCartFields(prodActual, targetModeOrLevel, item._unitsPerPackage, { tasaCop, effectiveRate });
            const precioSnapshot = Number(item.priceUsd) || 0;
            const precioActual = Number(fresh.priceUsd) || 0;
            if (Math.abs(precioSnapshot - precioActual) > 0.01) {
                reportesCambio.push(`💰 ${item.name}: $${precioSnapshot.toFixed(2)} -> $${precioActual.toFixed(2)}`);
            }

            const matchedPres = item._presentationId && Array.isArray(prodActual.presentations)
                ? prodActual.presentations.find(l => l.id === item._presentationId)
                : null;
            const nextName = cartLineName(prodActual.name, matchedPres || item._mode);

            const restoredItem = {
                ...item,
                ...fresh,
                name: nextName || item.name,
            };
            if (restoredItem._productMissing) delete restoredItem._productMissing;
            itemsActualizados.push(restoredItem);
        }

        // Nunca borrar una espera ni contaminar la cesta vacía si no quedó ninguna línea válida
        if (itemsActualizados.length === 0) {
            playError();
            showToast('No se pudo recuperar ningún artículo de esta espera. Se conservó en la lista.', 'warning');
            return;
        }

        // Validar cambio de tasa
        const tasaSnapshot = hold.tasaSnapshot || 0;
        if (tasaSnapshot > 0 && Math.abs(tasaSnapshot - effectiveRate) > 0.01) {
            reportesCambio.push(`📉 Tasa de cambio: Bs ${tasaSnapshot.toFixed(2)} -> Bs ${effectiveRate.toFixed(2)}`);
        }

        const finalizeRestore = async () => {
            if (itemsActualizados.length === 0) return;
            setCart(itemsActualizados);
            setDiscount(hold.discount && hold.discount.value > 0 ? hold.discount : { type: 'percentage', value: 0 });
            setSelectedCustomerId(hold.cliente?.id || '');

            // Eliminar de espera bajo lock para no pisar esperas de otras cajas
            const newHolds = await withLock('pos_write_lock', async () => {
                const current = await storageService.getItem('bodega_pending_holds_v1', []);
                const next = (Array.isArray(current) ? current : []).filter(h => h.id !== holdId);
                await storageService.setItem('bodega_pending_holds_v1', next);
                return next;
            });
            setPendingCarts(newHolds);
            setShowHoldsModal(false);
            setHoldAlertData(null);
            playHold();
            showToast('Venta cargada en cesta', 'success');
        };

        if (reportesCambio.length > 0) {
            // Mostrar modal de discrepancias reutilizando ConfirmModal de la app
            setHoldAlertData({
                title: 'Actualización de Precios/Tasas',
                message: `Se detectaron cambios desde que estacionaste la venta:\n\n${reportesCambio.join('\n')}\n\n¿Deseas cargar la cesta con los valores actuales?`,
                onConfirm: finalizeRestore
            });
        } else {
            finalizeRestore();
        }
    };

    // Voice (Modo A: interpreta cantidades, muletillas y fonética venezolana)
    const handleSetSearchTerm = (text) => { setSearchTerm(text); setSelectedIndex(0); };
    const { isRecording, isProcessingAudio, startRecording, stopRecording } = useVoiceSearch({
        onResult: (text) => {
            if (!text) return;
            const match = matchVoiceToProducts(text, products);

            if (match.action === 'add' && match.product) {
                const qtyToAdd = match.qty > 0 ? match.qty : 1;
                addToCart(match.product, qtyToAdd);
                handleSetSearchTerm('');
                const qtyLabel = Number.isInteger(qtyToAdd) ? qtyToAdd : qtyToAdd.toFixed(2).replace(/\.?0+$/, '');
                showToast(`Agregado: ${qtyLabel} × ${match.product.name}`, 'success');
            } else if (match.action === 'search') {
                handleSetSearchTerm(match.query);
                showToast(`Varias opciones para "${match.query}" — elige una`, 'info');
                searchInputRef.current?.focus();
            } else {
                playError();
                showToast(`No encontré nada parecido a "${match.query || text}"`, 'warning');
                handleSetSearchTerm(match.query || text);
                searchInputRef.current?.focus();
            }
        },
        triggerHaptic,
    });

    // Barcode Scanner Global
    useBarcodeScanner({
        onScan: (barcode) => {
            if (showCheckout || showReceipt || showClearCartConfirm) return;
            if (saleSuccess) setSaleSuccess(null);
            const normalized = normalizeBarcode(barcode, products);

            // Pesa electrónica con PLU
            const scaleScan = parseEan13ScaleBarcode(normalized);
            if (scaleScan) {
                const { pluCode, weightKg } = scaleScan;
                const p = products.find(p => String(p.id) === pluCode || p.barcode?.includes(pluCode) || p.barcode?.includes(normalized.substring(0, 7)));
                if (p) { addToCart({ ...p, isWeight: true }, weightKg, null, true); return; }
            }

            // Producto regular o presentación por código propio
            const hit = findProductAndPresentationByCode(products, normalized);
            if (hit) {
                addToCart(hit.product, null, hit.presentation?.id ?? null, true);
            } else {
                playError();
                showToast(`Producto no encontrado (${normalized})`, 'warning');
            }
        },
        enabled: !isLoading && isActive && !!todayAperturaData
    });

    // Paste Barcode Handler (Para cuando el usuario hace Ctrl+V en la barra de búsqueda)
    const handlePasteBarcode = (pastedText) => {
        // Ignoramos si hay popups activos
        if (showCheckout || showReceipt || showClearCartConfirm) return;
        const normalized = normalizeBarcode(pastedText, products);

        // Intentar Pesa Electrónica
        const scalePaste = parseEan13ScaleBarcode(normalized);
        if (scalePaste) {
            const { pluCode, weightKg } = scalePaste;
            const p = products.find(p => String(p.id) === pluCode || p.barcode?.includes(pluCode) || p.barcode?.includes(normalized.substring(0, 7)));
            if (p) {
                addToCart({ ...p, isWeight: true }, weightKg, null, true);
                // Limpiamos el texto que se acaba de pegar
                setTimeout(() => setSearchTerm(''), 10);
                return;
            }
        }

        // Buscar producto o presentación por código de barras o ID exactamente
        const hit = findProductAndPresentationByCode(products, normalized);
        if (hit) {
            addToCart(hit.product, null, hit.presentation?.id ?? null, true);
            // Limpiamos la barra tras pegarse
            setTimeout(() => setSearchTerm(''), 10);
        }
        // Si no es un código exacto, no hacemos nada extra, el navegador lo pegará como texto normal para buscar.
    };

    // ── Derived (memos) ───────────────────────────
    const deferredSearchTerm = useDeferredValue(searchTerm);

    // Filtro unificado grid/desplegable: mismo motor (matchesSearch) que usa
    // CategoryBar para el grid — ignora tildes/mayúsculas y busca en
    // nombre, código de barras e id.
    const POS_SEARCH_MAX_RESULTS = 50;
    const searchResults = useMemo(() => {
        if (searchTerm.trim().length < 1 || deferredSearchTerm.length < 1) return [];
        return orderedProducts
            .filter(p => productMatchesSearch(p, deferredSearchTerm))
            .slice(0, POS_SEARCH_MAX_RESULTS);
    }, [searchTerm, deferredSearchTerm, orderedProducts]);

    // `searchResults` va un render detrás de lo que se escribe (useDeferredValue).
    // Con un lector de códigos o un tecleo rápido, Enter llega antes de que la
    // lista se ponga al día y no agregaba nada. Para Enter se usa la lista exacta
    // del texto actual: si la diferida ya coincide se reutiliza, si no se calcula.
    const getResultsForEnter = () => {
        if (deferredSearchTerm === searchTerm) return searchResults;
        if (searchTerm.length < 1) return [];
        return orderedProducts
            .filter(p => productMatchesSearch(p, searchTerm))
            .slice(0, POS_SEARCH_MAX_RESULTS);
    };

    const filteredByCategory = useMemo(() => selectedCategory === 'todos'
        ? orderedProducts
        : orderedProducts.filter(p => p.category === selectedCategory), [selectedCategory, orderedProducts]);

    const {
        subtotalUsd: cartSubtotalUsd,
        subtotalBs: cartSubtotalBs,
        discountAmountUsd,
        discountAmountBs,
        totalUsd: cartTotalUsd,
        totalBs: cartTotalBs,
        totalCop: cartTotalCop,
        baseUsd: cartBaseUsd,
        ivaUsd: cartIvaUsd,
    } = useMemo(() => {
        // IVA fase 3: lee la configuración fiscal y la tasa de cada línea.
        const ivaOpts = getCartIvaOpts();
        return FinancialEngine.buildCartTotals(cart, discount, effectiveRate, copEnabled ? tasaCop : 0, false, ivaOpts);
    }, [cart, discount, effectiveRate, copEnabled, tasaCop]);

    // Variables estáticas para pasar a los componentes hijos
    const discountData = {
        active: discount?.value > 0,
        amountUsd: discountAmountUsd,
        amountBs: discountAmountBs,
        type: discount?.type,
        value: discount?.value
    };

    // ── Efectivo en gaveta ahora (avisos de vuelto en el cobro) ──
    // CAJA-FONDO-001: misma cuenta que el "Efectivo esperado" del Inicio: sigue el
    // turno abierto (no la fecha) y resta los vueltos ya entregados.
    const currentFloat = useMemo(() => calcularFondoEnGaveta(salesData), [salesData]);

    // GRANEL-001-UI: cuenta ARTÍCULOS distintos de la cesta, nunca suma cantidades
    // (sumar item.qty mostraba decimales "1.355" para productos a granel).
    const cartItemCount = cart.length;

    // Total en Bs mostrado en el botón flotante móvil (idéntico al interior de CartPanel si hay Doble Precio)
    const displayCartTotalBs = useMemo(() => {
        if (!cart || cart.length === 0) return 0;
        const hasDualItem = cart.some(i => i.pricingMode === 'dual_usd' && parseFloat(i.priceBsUsdRef) > 0);
        if (hasDualItem) {
            return FinancialEngine.buildCartTotals(cart, discountData, effectiveRate, tasaCop, true, getCartIvaOpts()).totalBs;
        }
        return cartTotalBs;
    }, [cart, discountData, effectiveRate, tasaCop, cartTotalBs]);

    const formatBs = (n) => new Intl.NumberFormat('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);

    // Persist cart (With Debounce to avoid blocking UI on rapid scans)
    const isCartInitialized = useRef(false);
    useEffect(() => {
        if (!isCartInitialized.current) { isCartInitialized.current = true; return; }
        const timer = setTimeout(() => {
            if (cart.length > 0) storageService.setItem('bodega_pending_cart_v1', cart);
            else storageService.removeItem('bodega_pending_cart_v1');
        }, 1000);
        return () => clearTimeout(timer);
    }, [cart]);

    // Handle pending navigation from recycled cart (replaces old localStorage approach)
    useEffect(() => {
        if (pendingNavigate && cart.length > 0 && isActive) {
            setPendingNavigate(null);
        }
    }, [pendingNavigate, cart, isActive, setPendingNavigate]);

    // Auto-focus search
    useEffect(() => { if (!isLoading && searchInputRef.current) searchInputRef.current.focus(); }, [isLoading]);

    // Con el cobro abierto la pantalla (Móvil/PC) no cambia aunque se redimensione la ventana:
    // cambiar de componente borraría los montos ya escritos. Solo se recalcula al abrir el cobro
    // o si el cajero cambia el modo a mano (onSwitchMode → checkoutMode).
    const checkoutOpenKey = showCheckout ? (checkoutMode || 'auto') : null;
    const [checkoutOpenMode, setCheckoutOpenMode] = useState({ key: null, mode: null });
    if (checkoutOpenMode.key !== checkoutOpenKey) {
        setCheckoutOpenMode({ key: checkoutOpenKey, mode: checkoutOpenKey ? effectiveCheckoutMode : null });
    }

    // Return focus after closing modals
    useEffect(() => { if (!showCheckout && !showReceipt && !saleSuccess && searchInputRef.current) searchInputRef.current.focus(); }, [showCheckout, showReceipt, saleSuccess]);

    // Cesta vacía: atajos a los productos que más se venden (velocidad real + uso reciente en caja).
    const frequentProducts = useMemo(() => (
        cart.length === 0
            ? topSellingProducts(
                orderedProducts.filter((p) => Number(p.priceUsdt ?? p.priceUsd) > 0 || Number(p.priceCop) > 0),
                6,
                { velocityMap: salesVelocityMap },
            )
            : []
    ), [cart.length, orderedProducts, salesVelocityMap]);

    const handleHoldCartRef = useRef(handleHoldCart);
    handleHoldCartRef.current = handleHoldCart;

    // Escape cierra modales de caja (F2-F10 viven centralizados en useSalesKeyboard).
    // Se registra en fase de burbujeo para respetar inputs internos que consumen Esc
    // (ej. PaymentInputs borra el monto antes de cerrar Procesar Pago, COBRO-002).
    useEffect(() => {
        if (isActive === false) return undefined;
        const handler = (e) => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
                if (hierarchyPending) { e.preventDefault(); setHierarchyPending(null); }
                else if (showCheckout) { e.preventDefault(); setShowCheckout(false); }
                else if (showReceipt) { e.preventDefault(); setShowReceipt(null); setSelectedCustomerId(''); }
                else if (showHoldsModal) { e.preventDefault(); setShowHoldsModal(false); }
                else if (showCustomAmountModal) { e.preventDefault(); setShowCustomAmountModal(false); }
                else if (showDiscountModal) { e.preventDefault(); setShowDiscountModal(false); }
            }
        };
        window.addEventListener('keydown', handler);
        return () => window.removeEventListener('keydown', handler);
    }, [isActive, hierarchyPending, showCheckout, showReceipt, showHoldsModal, showCustomAmountModal, showDiscountModal]);

    // ── Checkout Flow Hook ──────────────────────────
    const { handleCheckout, handleCreateCustomer, handleSaveApertura, handleSaveAporte, isProcessing } = useCheckoutFlow({
        cart, cartTotalUsd, cartTotalBs, cartSubtotalUsd, cartBaseUsd, cartIvaUsd,
        selectedCustomerId, customers, setCustomers, products, setProducts,
        effectiveRate, tasaCop, copEnabled, discountData, useAutoRate, granelUnitMode,
        setSalesData, setShowReceipt, setSaleSuccess, setShowCheckout, setSelectedCustomerId,
        setCart, setCartSelectedIndex, setShowConfetti, setTodayAperturaData, setIsAperturaOpen,
        playCheckout, playError, playSuccess, notifyLowStock, notifySaleComplete, triggerHaptic
    });

    // ── Callbacks ─────────────────────────────────
    const addToCart = useCallback((product, qtyOverride = null, forceMode = null, isBarcodeSource = false) => {
        triggerHaptic && triggerHaptic();
        const isAdvance = !!product.isCashAdvance;

        const productIsGranel = isGranelProduct(product);
        const sellables = !isAdvance && !productIsGranel ? getSellablePresentations(product) : [];
        const hasAnySellablePrice = sellables.some(l => (Number(l.priceUsd) > 0 || Number(l.priceCop) > 0));

        // Validación temprana: rechazar productos sin precio válido
        if (!isAdvance && !hasAnySellablePrice && (!product.priceUsdt || isNaN(product.priceUsdt) || product.priceUsdt <= 0)) {
            playError();
            showToast('Este producto no tiene precio válido. Edítalo primero.', 'warning');
            return;
        }

        // Validación temprana de stock (si la configuración lo exige)
        const allowNegativeStock = localStorage.getItem('allow_negative_stock') === 'true';
        const currentStock = parseFloat(product.stock) || 0;
        if (!isAdvance && !allowNegativeStock && currentStock <= 0) {
            playError();
            if (canAdjustInventory) {
                setStockRescueProduct(product);
            } else {
                showToast(`${product.name}: sin mercancía`, 'warning');
            }
            return;
        }

        if (isBarcodeSource) {
            playScan();
        } else {
            playAdd();
        }

        if (!isAdvance && !productIsGranel && sellables.length > 1 && !forceMode && !qtyOverride) { setHierarchyPending(product); return; }
        if (productIsGranel && !qtyOverride) { setWeightPending(product); return; }

        const hasExplicitPres = Array.isArray(product.presentations) && product.presentations.length > 0;
        const targetMode = forceMode || (hasExplicitPres && !productIsGranel && sellables.length === 1 ? sellables[0].id : 'package');

        // SYNC-CESTA-001: los campos derivados de la línea salen de la MISMA
        // función que usa la re-sincronización viva (utils/cartSync.js), para que
        // el ítem cargado y el catálogo vigente nunca diverjan.
        const derived = deriveCartFields(product, targetMode, product.unitsPerPackage, { tasaCop, effectiveRate });
        // When priceCop is the source of truth, derive USD from COP at current rate
        let priceToUse = derived.priceUsd;
        let cartId = product.id;
        let cartName = product.name;
        const qtyToAdd = parseCartQuantity(qtyOverride ?? 1, productIsGranel);

        // GRANEL-001: una cantidad fraccionaria nunca puede entrar al carrito de
        // un producto por unidad/bulto/lote. El flujo de peso sí admite hasta 3.
        if (qtyToAdd === null || qtyToAdd <= 0) {
            playError();
            showToast(`${product.name}: la cantidad debe ser un número entero`, 'warning');
            return;
        }

        if (hasExplicitPres || targetMode === 'mid' || targetMode === 'pack') {
            const matchedPres = resolveProductPresentations(product).find(l => l.id === derived._presentationId);
            cartId = derived._presentationId === 'pack' || sellables.length <= 1
                ? product.id
                : `${product.id}__${derived._presentationId}`;
            cartName = sellables.length <= 1
                ? product.name
                : cartLineName(product.name, matchedPres || targetMode);
        } else if (targetMode === 'unit') {
            // El precio unitario ya viene derivado por deriveCartFields.
            cartId = product.id + '_unit';
            cartName = product.name + ' (Ud.)';
        }

        const presSnapshot = derived._presentationId
            ? {
                _presentationId: derived._presentationId,
                _presentationName: derived._presentationName,
                _factorToBase: derived._factorToBase,
            }
            : {};

        // Pre-calculate stock check BEFORE setCart to avoid React StrictMode double-firing
        if (!isAdvance && !allowNegativeStock) {
            const currentCart = cartRef.current;
            const existingInCart = currentCart.find(i => i.id === cartId && i.priceUsd === priceToUse);
            const addingQty = existingInCart ? (qtyOverride || 1) : qtyToAdd;
            const existingQtyForThis = existingInCart ? existingInCart.qty : 0;
            const newQty = existingQtyForThis + addingQty;
            // BULTOS-001: unidades canónicas de stock que consumirá esta línea
            const stockNeeded = calculateItemStockDeduction({
                ...product,
                qty: newQty,
                _mode: derived._presentationId || targetMode,
                _unitsPerPackage: derived._unitsPerPackage ?? (product.unitsPerPackage || 1),
                ...presSnapshot,
            });

            const otherCartItems = currentCart.filter(i => (i._originalId || i.id) === product.id && i.id !== cartId);
            const otherStockUsed = otherCartItems.reduce(
                (sum, item) => sum + calculateItemStockDeduction(item),
                0
            );

            if (stockNeeded + otherStockUsed > currentStock) {
                playError();
                showToast(`${product.name}: no alcanza para esa cantidad`, 'warning');
                return;
            }
        }

        // Soft warning when allowNegativeStock is ON but stock just ran out
        if (!isAdvance && allowNegativeStock && currentStock > 0) {
            const currentCart = cartRef.current;
            const existingInCart = currentCart.find(i => i.id === cartId && i.priceUsd === priceToUse);
            const existingQtyForThis = existingInCart ? existingInCart.qty : 0;
            const newQty = existingQtyForThis + (qtyOverride || 1);
            const stockNeeded = calculateItemStockDeduction({
                ...product,
                qty: newQty,
                _mode: derived._presentationId || targetMode,
                _unitsPerPackage: derived._unitsPerPackage ?? (product.unitsPerPackage || 1),
                ...presSnapshot,
            });

            const otherCartItems = currentCart.filter(i => (i._originalId || i.id) === product.id && i.id !== cartId);
            const otherStockUsed = otherCartItems.reduce(
                (sum, item) => sum + calculateItemStockDeduction(item),
                0
            );

            if (stockNeeded + otherStockUsed > currentStock) {
                showToast(`${product.name}: sin existencia registrada, vendiendo igual`, 'info');
            }
        }

        setCart(prev => {
            const existing = prev.find(i => i.id === cartId && i.priceUsd === priceToUse);
            if (existing) {
                return prev.map(i => i.id === cartId
                    ? { ...i, qty: adjustStockValue(i.qty, qtyToAdd, isGranelProduct(i)) }
                    : i
                );
            }

            return [{
                ...product, id: cartId, name: cartName,
                priceUsd: derived.priceUsd,
                priceCop: derived.priceCop,
                exactBs: derived.exactBs,
                costBs: derived.costBs,
                costUsd: derived.costUsd,
                qty: qtyToAdd, isWeight: productIsGranel,
                unit: product.unit ?? null,
                granelUnit: productIsGranel ? (product.granelUnit ?? product.unit ?? null) : null,
                packagingType: product.packagingType ?? null,
                _originalId: product.id,
                _mode: derived._presentationId || targetMode,
                _unitsPerPackage: derived._unitsPerPackage ?? (product.unitsPerPackage || 1),
                ...presSnapshot,
            }, ...prev];
        });
        handleSetSearchTerm('');
        setHierarchyPending(null);

        // --- LISTO POS Flow: blur/focus search dynamic based on source ---
        setTimeout(() => {
            if (isBarcodeSource) {
                searchInputRef.current?.focus();
                searchInputRef.current?.select();
                setCartSelectedIndex(-1); // Resetea navegación en la cesta
            } else {
                searchInputRef.current?.blur();
                setCartSelectedIndex(0); // Enfoca el ítem para +/- rápido
            }
        }, 50);
    }, [triggerHaptic, effectiveRate, tasaCop, canAdjustInventory]);

    // ── SYNC-CESTA-001: la cesta refleja el catálogo vigente ────────────────
    // El ítem de cesta es un snapshot del producto al agregarlo: sin esto, editar
    // el producto (precio, doble precio, costos) no llegaba a las líneas ya
    // cargadas y el cajero debía eliminar/re-agregar el ítem. Absorbe además el
    // antiguo efecto de `tasaCop` (mismo recálculo de items con priceCop, ahora
    // con un único escritor del carrito). Flag de escape: `cart_live_resync`.
    useEffect(() => {
        if (localStorage.getItem('cart_live_resync') === 'false') return;
        const result = resyncCartItems(cart, products, { tasaCop, effectiveRate });
        if (!result) return;
        setCart(result.cart);
        if (result.priceChanges.length === 1) {
            const { name, from, to } = result.priceChanges[0];
            showToast(`Precio de ${name} actualizado: $${from.toFixed(2)} → $${to.toFixed(2)}`, 'info');
        } else if (result.priceChanges.length > 1) {
            showToast(`${result.priceChanges.length} precios actualizados en la cesta`, 'info');
        }
    }, [cart, products, tasaCop, effectiveRate, setCart]);

    const updateQty = useCallback((id, delta) => {
        triggerHaptic && triggerHaptic();

        const currentCart = cartRef.current;
        const targetCartItem = currentCart.find(i => i.id === id);
        if (delta < 0 && targetCartItem) {
            const nextQty = adjustStockValue(targetCartItem.qty, delta, isGranelProduct(targetCartItem));
            if (nextQty <= 0) {
                if (!canRemoveCartItem) {
                    playError();
                    showToast('No tienes permiso para eliminar artículos de la cesta.', 'warning');
                    return;
                }
                if (needsRemoveCartItemApproval) {
                    requestActionApproval({
                        permission: PERMISSIONS.SALES_REMOVE_CART_ITEM,
                        actionLabel: 'eliminar artículo de la cesta',
                        summary: `Quitar «${targetCartItem.name || 'Artículo'}» de la cesta`,
                        onConfirm: () => {
                            triggerHaptic && triggerHaptic();
                            playRemove();
                            setCart(prev => prev.filter(i => i.id !== id));
                        },
                    });
                    return;
                }
            }
        }

        if (delta < 0) playRemove();

        const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';

        // Pre-check stock BEFORE setCart to avoid React StrictMode double toast
        if (!allowNeg && delta > 0) {
            const cartItem = targetCartItem;
            if (cartItem) {
                const originalId = cartItem._originalId || cartItem.id;
                const productData = products.find(p => p.id === originalId);
                if (productData) {
                    const availableStock = parseFloat(productData.stock) || 0;
                    const cartItemIsGranel = isGranelProduct(cartItem);
                    const newQty = adjustStockValue(cartItem.qty, delta, cartItemIsGranel);
                    const totalUsed = currentCart.reduce((sum, item) => {
                        if ((item._originalId || item.id) !== originalId) return sum;
                        if (item.id === id) return sum;
                        return sum + calculateItemStockDeduction({
                            ...item,
                            qty: adjustStockValue(item.qty, 0, isGranelProduct(item)),
                        });
                    }, 0);
                    const thisItemStock = calculateItemStockDeduction({ ...cartItem, qty: newQty });
                    if (totalUsed + thisItemStock > availableStock) {
                        playError();
                        showToast(`${cartItem.name}: stock maximo alcanzado`, 'warning');
                        return;
                    }
                }
            }
        }

        setCart(prev => prev.map(i => {
            if (i.id !== id) return i;
            // CASO-015: los avances de efectivo siempre tienen cantidad 1 (evita cobrar 2x y descontar 1x de gaveta).
            if (i.isCashAdvance && delta > 0) return i;
            const newQty = adjustStockValue(i.qty, delta, isGranelProduct(i));
            return newQty <= 0 ? null : { ...i, qty: newQty };
        }).filter(Boolean));
    }, [triggerHaptic, playRemove, playError, products, canRemoveCartItem, needsRemoveCartItemApproval, requestActionApproval]);

    const removeFromCart = useCallback((id) => {
        if (!canRemoveCartItem) {
            playError();
            showToast('No tienes permiso para eliminar artículos de la cesta.', 'warning');
            return false;
        }
        const targetItem = cartRef.current.find(i => i.id === id);
        if (needsRemoveCartItemApproval) {
            requestActionApproval({
                permission: PERMISSIONS.SALES_REMOVE_CART_ITEM,
                actionLabel: 'eliminar artículo de la cesta',
                summary: `Quitar «${targetItem?.name || 'Artículo'}» de la cesta`,
                onConfirm: () => {
                    triggerHaptic && triggerHaptic();
                    playRemove();
                    setCart(prev => prev.filter(i => i.id !== id));
                },
            });
            return false;
        }
        triggerHaptic && triggerHaptic();
        playRemove();
        setCart(prev => prev.filter(i => i.id !== id));
        return true;
    }, [triggerHaptic, playRemove, playError, canRemoveCartItem, needsRemoveCartItemApproval, requestActionApproval]);

    const handleRequestClearCart = useCallback(() => {
        if (!canRemoveCartItem) {
            playError();
            showToast('No tienes permiso para vaciar la cesta.', 'warning');
            return;
        }
        triggerHaptic && triggerHaptic();
        if (needsRemoveCartItemApproval) {
            const count = cartRef.current.length;
            requestActionApproval({
                permission: PERMISSIONS.SALES_REMOVE_CART_ITEM,
                actionLabel: 'vaciar la cesta',
                summary: `Vaciar toda la cesta (${count} artículo${count === 1 ? '' : 's'})`,
                onConfirm: () => {
                    playRemove();
                    setCart([]);
                    setDiscount({ type: 'percentage', value: 0 });
                    setSelectedCustomerId('');
                    setShowClearCartConfirm(false);
                    setCartSelectedIndex(-1);
                },
            });
            return;
        }
        setShowClearCartConfirm(true);
    }, [canRemoveCartItem, needsRemoveCartItemApproval, playError, playRemove, triggerHaptic, requestActionApproval, setCart, setDiscount]);

    const restoreCartItem = useCallback((item, index = 0) => {
        if (!item) return;
        playAdd();
        setCart(prev => {
            if (prev.some(i => i.id === item.id)) return prev;
            const next = [...prev];
            const safeIdx = Math.max(0, Math.min(Number(index) || 0, next.length));
            next.splice(safeIdx, 0, item);
            return next;
        });
    }, [playAdd]);

    const handleSearchKeyDown = (e) => {
        if (e.key === 'ArrowDown') { e.preventDefault(); setSelectedIndex(prev => Math.min(prev + 1, searchResults.length - 1)); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); setSelectedIndex(prev => Math.max(prev - 1, 0)); }
        else if (e.key === 'ArrowRight') {
            // Jump to cart navigation if items exist
            if (cart.length > 0) {
                e.preventDefault();
                searchInputRef.current?.blur();
            }
        }
        else if (e.key === 'Enter') {
            e.preventDefault();
            const rawTerm = searchTerm.trim();
            if (!rawTerm) return;

            const normalized = normalizeBarcode(rawTerm, products);

            // 1. Barcode de balanza/pesa electrónica (prefijo 21)
            const scaleTerm = parseEan13ScaleBarcode(normalized);
            if (scaleTerm) {
                const { pluCode, weightKg } = scaleTerm;
                const p = products.find(p => String(p.id) === pluCode || p.barcode?.includes(pluCode) || p.barcode?.includes(normalized.substring(0, 7)));
                if (p) { addToCart({ ...p, isWeight: true }, weightKg, null, true); handleSetSearchTerm(''); return; }
            }

            // 2. Coincidencia exacta de código de barras (general o por presentación) o ID
            const exactHit = findProductAndPresentationByCode(products, normalized, rawTerm);
            if (exactHit) {
                addToCart(exactHit.product, null, exactHit.presentation?.id ?? null, true);
                handleSetSearchTerm('');
                return;
            }

            // 3. Si parece un código de barras (numérico o símbolos escaneados) pero no existe en el catálogo:
            // Alertar y no agregar un producto aleatorio por fallback de búsqueda difusa
            if (isLikelyBarcode(rawTerm)) {
                playError();
                showToast(`Producto no encontrado (${normalized})`, 'warning');
                searchInputRef.current?.select();
                return;
            }

            // 4. Fallbacks de selección manual de texto
            // En modo galería no hay desplegable: Enter agrega el primer resultado.
            const enterResults = getResultsForEnter();
            if (posSearchViewMode === 'grid') {
                if (enterResults.length > 0) {
                    addToCart(enterResults[0]);
                    handleSetSearchTerm('');
                }
            } else if (enterResults[selectedIndex]) {
                addToCart(enterResults[selectedIndex]);
                handleSetSearchTerm('');
            } else if (enterResults.length === 1) {
                addToCart(enterResults[0]);
                handleSetSearchTerm('');
            }
        }
    };

    const handleAddCustomAmount = (amount, currency, concept = '') => {
        let amountUsd = 0;
        let exactBsToStore = null;

        if (currency === 'USD') {
            amountUsd = parseFloat(amount.toFixed(2));
            // exactBsToStore remains null to float with effectiveRate
        } else if (currency === 'COP') {
            const tasaCopVal = typeof tasaCop !== 'undefined' ? tasaCop : (parseFloat(localStorage.getItem('tasa_cop')) || 4150);
            amountUsd = parseFloat((amount / tasaCopVal).toFixed(2));
            // exactBsToStore remains null to float with effectiveRate
        } else {
            // Default BS
            amountUsd = parseFloat((amount / effectiveRate).toFixed(2));
            exactBsToStore = parseFloat(amount);
        }

        if (amountUsd <= 0) return;

        const cleanConcept = String(concept || '').trim();
        const customProduct = {
            id: `custom_${Date.now()}`,
            name: cleanConcept ? `Venta Libre: ${cleanConcept}` : 'Venta Libre',
            priceUsdt: amountUsd, // Usamos priceUsdt para que la validación temprana lo acepte
            exactBs: exactBsToStore, // Monto exacto original en Bs, o null si debe flotar
            costBs: 0,
            costUsd: 0,
            unit: 'unidad',
            category: 'otros',
            stock: 9999,
        };

        addToCart(customProduct);
        setShowCustomAmountModal(false);
    };

    const handleConfirmCashAdvance = (advanceData) => {
        try {
            // utils/cashAdvance: misma fórmula que las ventas remotas. Un avance
            // en USD cobra su total en USD (antes se dividía por la tasa).
            const advanceProduct = buildCashAdvanceProduct(advanceData, effectiveRate, `advance_${Date.now()}`);
            addToCart(advanceProduct);
            setShowCashAdvanceModal(false);
            showToast('Avance de efectivo agregado al carrito', 'success');
        } catch (error) {
            console.error('Error al agregar avance:', error);
            showToast('Error al agregar el avance al carrito', 'error');
            if (playError) playError();
        }
    };

    // ==========================================
    // KEYBOARD SHORTCUTS (LISTO POS Port)
    // ==========================================
    useSalesKeyboard({
        isActive,
        todayAperturaData, showCheckout, showReceipt, hierarchyPending, weightPending,
        showClearCartConfirm, showCustomAmountModal, showRateConfig, showKeyboardHelp,
        showDiscountModal, showHoldsModal, showCashAdvanceModal, showEmployeeGoodsModal,
        showQuickCreateModal: quickCreateQuery !== null,
        hasBlockingModal: Boolean(pendingActionAuth) || isAddGastoOpen || isAporteOpen || Boolean(holdAlertData) || showCameraScanner,
        searchInputRef, setCartSelectedIndex,
        setShowClearCartConfirm: (open) => { if (open) handleRequestClearCart(); else setShowClearCartConfirm(false); },
        cartRef, setShowCheckout: canSell ? setShowCheckout : () => {}, cartSelectedIndex, updateQty, removeFromCart,
        onOpenCustomAmount: canFreeAmount ? () => setShowCustomAmountModal(true) : null,
        onOpenDiscount: canRequestDiscount ? handleRequestDiscount : null,
        onHoldCart: () => handleHoldCartRef.current(''),
        onOpenHolds: () => setShowHoldsModal(true),
        onOpenLastReceipt: lastShiftSale ? () => setShowReceipt(lastShiftSale) : null,
        onToggleKeyboardHelp: (next) => setShowKeyboardHelp((prev) => (typeof next === 'boolean' ? next : !prev)),
    });

    // ── Loading ───────────────────────────────────
    if (isLoading) {
        return (
            <div className="flex-1 flex flex-col items-center justify-center">
                <div className="w-8 h-8 rounded-full border-4 border-slate-200 dark:border-slate-800 border-t-emerald-500 animate-spin" />
            </div>
        );
    }

    // ── Render ─────────────────────────────────────
    return (
        <div className="flex-1 min-h-0 flex flex-col dark:bg-slate-950 p-1 sm:p-2 sm:pb-1 lg:p-2 lg:pb-1 overflow-hidden relative">

            {/* Header + Rate Config */}
            <SalesHeader
                canRegistrarAporte={canRegistrarAporte}
                onOpenAporte={() => setIsAporteOpen(true)}
                onOpenGasto={canRegisterExpenses ? () => setIsAddGastoOpen(true) : null}
                onOpenEmployeeConsumption={todayAperturaData && canStaffGoods ? () => setShowEmployeeGoodsModal(true) : null}
                effectiveRate={effectiveRate}
                rateMode={rateMode} setRateMode={setRateMode}
                useAutoRate={useAutoRate} setUseAutoRate={setUseAutoRate}
                customRate={customRate} setCustomRate={setCustomRate}
                rates={rates}
                showRateConfig={showRateConfig} setShowRateConfig={handleToggleRateConfig}
                setShowKeyboardHelp={setShowKeyboardHelp}
                triggerHaptic={triggerHaptic}
                copEnabled={copEnabled} copPrimary={copPrimary} tasaCop={tasaCop}
                autoCopEnabled={autoCopEnabled} setAutoCopEnabled={setAutoCopEnabled}
                tasaCopManual={tasaCopManual} setTasaCopManual={setTasaCopManual}
            />

            {/* Banner de Advertencia de Discrepancia de Tasas */}
            {rateDiscrepancyWarning && (
                <div className="mx-4 lg:mx-0 mb-3 bg-amber-500/10 dark:bg-amber-500/5 backdrop-blur-sm border border-amber-500/20 text-amber-800 dark:text-amber-300 px-4 py-3 rounded-2xl flex items-center justify-between gap-3 animate-in slide-in-from-top-4 duration-300">
                    <div className="flex items-center gap-2.5">
                        <span className="text-lg">⚠️</span>
                        <div className="text-left">
                            <p className="text-xs font-black uppercase tracking-wider">Tasas en Conflicto Detectadas</p>
                            <p className="text-[10px] text-amber-700/80 dark:text-amber-400/70 font-semibold leading-tight">
                                Google Script: <span className="font-bold text-amber-900 dark:text-amber-200">{rateDiscrepancyWarning.lowest.toFixed(2)} Bs</span> vs. 
                                DolarApi: <span className="font-bold text-amber-900 dark:text-amber-200">{rateDiscrepancyWarning.highest.toFixed(2)} Bs</span>. 
                                Se seleccionó automáticamente la más alta para proteger tus ventas.
                            </p>
                        </div>
                    </div>
                    <span className="text-[9px] bg-amber-500/20 text-amber-800 dark:text-amber-300 px-1.5 py-0.5 rounded font-black tracking-widest uppercase shrink-0">
                        {rateDiscrepancyWarning.diff}% DIF
                    </span>
                </div>
            )}

            {!todayAperturaData ? (
                <CajaCerradaOverlay
                    cartCount={cart.length}
                    onOpenApertura={() => setIsAperturaOpen(true)}
                    usuarioActivo={usuarioActivo}
                    effectiveRate={effectiveRate}
                    rateMode={rateMode}
                    lastShift={lastClosedShift}
                />
            ) : (
                <>


                    {/* ── Split Layout: Products (left) + Cart Sidebar (right) on desktop ── */}
                    <div className="flex-1 min-h-0 flex flex-col lg:flex-row lg:gap-4">

                        {/* ── Left Column: Search + Categories ── */}
                        <div className="flex-1 min-h-0 flex flex-col lg:min-w-0 overflow-y-auto lg:overflow-hidden" style={{ WebkitOverflowScrolling: 'touch' }}>
                            {/* ── ZONA SUPERIOR: Buscador + Tasa (fila horizontal en desktop) ── */}
                            <div className="shrink-0 mb-3 flex items-stretch gap-3 relative z-30">
                                {/* Buscador: ocupa todo el espacio */}
                                <div className="flex-1 bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl p-3 sm:p-4 shadow-sm border border-slate-100 dark:border-slate-800 relative z-30">
                                    <SearchBar
                                        ref={searchInputRef}
                                        searchTerm={searchTerm}
                                        onSearchChange={handleSetSearchTerm}
                                        onKeyDown={handleSearchKeyDown}
                                        onPasteBarcode={handlePasteBarcode}
                                        searchResults={searchResults}
                                        isSearchPending={searchTerm !== deferredSearchTerm}
                                        selectedIndex={selectedIndex} setSelectedIndex={setSelectedIndex}
                                        posSearchViewMode={posSearchViewMode}
                                        canViewStock={canViewStock}
                                        onViewModeChange={handleSetPosSearchViewMode}
                                        effectiveRate={effectiveRate}
                                        addToCart={addToCart}
                                        isRecording={isRecording} isProcessingAudio={isProcessingAudio} startRecording={startRecording} stopRecording={stopRecording}
                                        hierarchyPending={hierarchyPending} setHierarchyPending={setHierarchyPending}
                                        weightPending={weightPending} setWeightPending={setWeightPending}
                                        copEnabled={copEnabled} copPrimary={copPrimary} tasaCop={tasaCop}
                                        onQuickCreateProduct={canEditProducts ? (q) => setQuickCreateQuery(q || '') : null}
                                        onOpenCameraScan={() => { triggerHaptic?.(); setShowCameraScanner(true); }}
                                    />
                                </div>

                                {/* Menú compacto de acciones secundarias de caja (Producto rápido, Gasto, Personal, Avance, Aporte) */}
                                {(canEditProducts || canRegisterExpenses || canStaffGoods || canCashAdvance || canRegistrarAporte) && (
                                    <div ref={actionsMenuRef} className="hidden lg:flex relative shrink-0">
                                        <button
                                            type="button"
                                            data-testid="pos-actions-menu-btn"
                                            onClick={() => {
                                                triggerHaptic?.();
                                                setActionsMenuOpen((v) => !v);
                                            }}
                                            title="Acciones de caja (Gasto, Personal, Avance, Aporte)"
                                            className={`flex flex-col items-center justify-center rounded-2xl sm:rounded-3xl px-3.5 border shadow-xs transition-all min-w-[82px] gap-0.5 cursor-pointer active:scale-95 ${
                                                actionsMenuOpen
                                                    ? 'border-brand bg-brand/5 text-brand-dark dark:text-brand'
                                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 hover:border-slate-300'
                                            }`}
                                        >
                                            <MoreHorizontal size={16} />
                                            <span className="text-[10px] font-black">Acciones</span>
                                        </button>

                                        {actionsMenuOpen && (
                                            <>
                                                <div
                                                    className="fixed inset-0 z-40"
                                                    aria-hidden="true"
                                                    onClick={(e) => {
                                                        e.stopPropagation();
                                                        setActionsMenuOpen(false);
                                                    }}
                                                />
                                                <div
                                                    data-testid="pos-actions-menu"
                                                    className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl p-1.5 z-50 animate-in fade-in slide-in-from-top-1 duration-150 space-y-1"
                                                >
                                                {canEditProducts && (
                                                    <button
                                                        type="button"
                                                        data-testid="pos-action-quick-create"
                                                        onClick={() => {
                                                            triggerHaptic?.();
                                                            setActionsMenuOpen(false);
                                                            setQuickCreateQuery(searchTerm.trim());
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-brand/10 hover:text-brand transition-colors cursor-pointer"
                                                    >
                                                        <PackagePlus size={15} className="text-brand shrink-0" />
                                                        <div>
                                                            <div>Nuevo producto rápido</div>
                                                            <div className="text-[10px] font-medium text-slate-400">Crear y agregar al carrito</div>
                                                        </div>
                                                    </button>
                                                )}
                                                {canRegisterExpenses && (
                                                    <button
                                                        type="button"
                                                        data-testid="pos-action-gasto"
                                                        onClick={() => {
                                                            triggerHaptic?.();
                                                            setActionsMenuOpen(false);
                                                            setIsAddGastoOpen(true);
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-rose-50 dark:hover:bg-rose-950/30 hover:text-rose-700 dark:hover:text-rose-300 transition-colors cursor-pointer"
                                                    >
                                                        <TrendingDown size={15} className="text-rose-600 shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <span>Registrar Gasto</span>
                                                                {needsExpensesApproval && <Lock size={11} className="text-amber-500 shrink-0" />}
                                                            </div>
                                                            <div className="text-[10px] font-medium text-slate-400">Salida de gaveta o autoconsumo</div>
                                                        </div>
                                                    </button>
                                                )}
                                                {canRegistrarAporte && (
                                                    <button
                                                        type="button"
                                                        data-testid="pos-action-aporte"
                                                        onClick={() => {
                                                            triggerHaptic?.();
                                                            setActionsMenuOpen(false);
                                                            setIsAporteOpen(true);
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
                                                    >
                                                        <Wallet size={15} className="text-emerald-600 shrink-0" />
                                                        <div>
                                                            <div>Aporte a Caja</div>
                                                            <div className="text-[10px] font-medium text-slate-400">Ingresar sencillo a gaveta</div>
                                                        </div>
                                                    </button>
                                                )}
                                                {canCashAdvance && (
                                                    <button
                                                        type="button"
                                                        data-testid="pos-action-advance"
                                                        onClick={() => {
                                                            triggerHaptic?.();
                                                            setActionsMenuOpen(false);
                                                            setShowCashAdvanceModal(true);
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                                                    >
                                                        <DollarSign size={15} className="text-amber-600 shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <span>Avance de Efectivo</span>
                                                                {needsCashAdvanceApproval && <Lock size={11} className="text-amber-500 shrink-0" />}
                                                            </div>
                                                            <div className="text-[10px] font-medium text-slate-400">Registrar entrega con comisión</div>
                                                        </div>
                                                    </button>
                                                )}
                                                {canStaffGoods && (
                                                    <button
                                                        type="button"
                                                        data-testid="pos-employee-consumption"
                                                        onClick={() => {
                                                            triggerHaptic?.();
                                                            setActionsMenuOpen(false);
                                                            setShowEmployeeGoodsModal(true);
                                                        }}
                                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-left text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-amber-50 dark:hover:bg-amber-950/30 hover:text-amber-700 dark:hover:text-amber-300 transition-colors"
                                                    >
                                                        <ShoppingBag size={15} className="text-amber-600 shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-1.5">
                                                                <span>Personal (Con sueldo)</span>
                                                                {needsStaffGoodsApproval && <Lock size={11} className="text-amber-500 shrink-0" />}
                                                            </div>
                                                            <div className="text-[10px] font-medium text-slate-400">Mercancía a descontar</div>
                                                        </div>
                                                    </button>
                                                )}
                                            </div>
                                            </>
                                        )}
                                    </div>
                                )}

                                {/* Tasa de Referencia Flotante (estilo Listo POS 2026) — solo visible en desktop (lg:flex) */}
                                {canEditRate && (
                                <button
                                    type="button"
                                    data-testid="pos-rate-chip"
                                    onClick={() => handleToggleRateConfig(v => !v)}
                                    title={needsRateApproval ? 'Ajustar tasa (requiere Carnet o PIN de encargado)' : undefined}
                                    className="hidden lg:flex shrink-0 flex-col items-center justify-center bg-white dark:bg-slate-900 rounded-2xl sm:rounded-3xl px-5 border border-slate-100 dark:border-slate-800 shadow-sm hover:border-brand/40 transition-all min-w-[100px] gap-0.5"
                                >
                                    {copEnabled && copPrimary ? (
                                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                                            TASA COP
                                        </span>
                                    ) : (rateMode === 'bcv' || rateMode === 'euro') ? (
                                        <span className="text-[9px] font-black uppercase tracking-widest text-slate-400">
                                            TASA BCV
                                        </span>
                                    ) : null}
                                    <span className="text-base font-black text-brand leading-none tabular-nums">
                                        {copEnabled && copPrimary
                                            ? Math.round(tasaCop).toLocaleString('es-CO')
                                            : <FormattedRate value={effectiveRate} />}
                                    </span>
                                    {!useAutoRate && <span className="text-[8px] bg-brand-light dark:bg-surface-800/30 text-brand-dark dark:text-brand px-1 rounded font-bold">MAN</span>}
                                    {useAutoRate && formatRateStamp(rates?.lastUpdate) && (
                                        <span className="text-[8px] font-bold text-slate-400 leading-none" title="Última actualización de la tasa">{formatRateStamp(rates?.lastUpdate)}</span>
                                    )}
                                </button>
                                )}
                            </div>

                            {/* Category Chips + Product Grid */}
                            {!showCheckout && !showReceipt && (
                                <CategoryBar
                                    selectedCategory={selectedCategory} setSelectedCategory={setSelectedCategory}
                                    filteredByCategory={filteredByCategory}
                                    addToCart={addToCart}
                                    triggerHaptic={triggerHaptic}
                                    searchTerm={searchTerm}
                                    deferredSearchTerm={deferredSearchTerm}
                                    posSearchViewMode={posSearchViewMode}
                                    canViewStock={canViewStock}
                                    onOpenCustomAmount={canFreeAmount ? () => setShowCustomAmountModal(true) : null}
                                    copEnabled={copEnabled}
                                    copPrimary={copPrimary}
                                    tasaCop={tasaCop}
                                    effectiveRate={effectiveRate}
                                    products={products}
                                    categories={categories}
                                    salesVelocityMap={salesVelocityMap}
                                    onClearCart={canRemoveCartItem ? handleRequestClearCart : null}
                                    onHoldCart={handleHoldCart}
                                    pendingCartsCount={pendingCarts.length}
                                    onRestoreHold={handleRestoreHold}
                                    pendingCarts={pendingCarts}
                                    onOpenHelp={() => setShowKeyboardHelp(true)}
                                    onOpenHolds={() => setShowHoldsModal(true)}
                                    cart={cart}
                                    allowCashAdvance={canCashAdvance}
                                    onOpenCashAdvance={() => setShowCashAdvanceModal(true)}
                                />
                    )}
                </div>

                {/* ── Right Column: Cart Sidebar — desktop only ── */}
                <div className="hidden lg:flex lg:w-[360px] xl:w-[400px] 2xl:w-[450px] lg:shrink-0 lg:flex-col">
                    <CartPanel
                        cart={cart} effectiveRate={effectiveRate}
                        canRegistrarAporte={false} onOpenAporte={() => setIsAporteOpen(true)}
                        cartSubtotalUsd={cartSubtotalUsd} cartSubtotalBs={cartSubtotalBs}
                        cartBaseUsd={cartBaseUsd} cartIvaUsd={cartIvaUsd}
                        cartTotalUsd={cartTotalUsd} cartTotalBs={cartTotalBs} cartTotalCop={cartTotalCop} cartItemCount={cartItemCount}
                        discountData={discountData} onOpenDiscount={canRequestDiscount ? handleRequestDiscount : null}
                        discountRequiresAuth={!canDiscount && canRequestDiscount}
                        checkoutDisabled={!canSell}
                        checkoutDisabledReason={!canSell ? 'Sin permiso para cobrar' : ''}
                        updateQty={updateQty} removeFromCart={removeFromCart} onRestoreItem={restoreCartItem}
                        canRemoveItems={canRemoveCartItem} removeRequiresAuth={needsRemoveCartItemApproval}
                        onCheckout={() => { triggerHaptic && triggerHaptic(); setShowCheckout(true); }}
                        onClearCart={canRemoveCartItem ? handleRequestClearCart : null}
                        triggerHaptic={triggerHaptic}
                        cartSelectedIndex={cartSelectedIndex}
                        copEnabled={copEnabled}
                        copPrimary={copPrimary}
                        tasaCop={tasaCop}
                        frequentProducts={frequentProducts}
                        onAddFrequent={addToCart}
                        lastSale={lastShiftSale}
                        onOpenLastReceipt={lastShiftSale ? () => setShowReceipt(lastShiftSale) : null}
                        customers={customers}
                        selectedCustomerId={selectedCustomerId}
                        setSelectedCustomerId={setSelectedCustomerId}
                        onCreateCustomer={handleCreateCustomer}
                    />
                </div>

            </div>

            {/* ── Mobile Cart FAB & Bottom Sheet (lg:hidden) ── */}
            <div className="lg:hidden">
                {/* Floating Action Button — v1.2.0: bg-brand con elevación elegante y espacio respecto al BottomNav */}
                {cart.length > 0 && !isCartSheetOpen && !showCheckout && !showReceipt && (
                    <button
                        onClick={() => { triggerHaptic && triggerHaptic(); setIsCartSheetOpen(true); }}
                        className="fixed bottom-[calc(max(0.75rem,env(safe-area-inset-bottom))+5.5rem)] left-4 right-4 max-w-lg sm:mx-auto bg-[#006A71] dark:bg-[#006A71] hover:bg-[#005B61] text-white p-3.5 px-4 rounded-2xl shadow-xl shadow-[#006A71]/25 border border-white/20 flex items-center justify-between z-40 active:scale-95 transition-all animate-in slide-in-from-bottom"
                    >
                        <div className="flex items-center gap-3">
                            <div className="bg-white/20 p-2 rounded-xl shrink-0">
                                <ShoppingCart size={20} />
                            </div>
                            <div className="text-left">
                                <div className="text-[10px] font-bold text-white/80 uppercase tracking-wider">Ver Cesta</div>
                                <div className="font-black text-sm leading-none">{cartItemCount} artículo{cartItemCount !== 1 && 's'}</div>
                            </div>
                        </div>
                        <div className="text-right">
                            <div className="text-xl font-black leading-none">
                                {copEnabled && copPrimary && tasaCop > 0
                                    ? `${new Intl.NumberFormat('es-CO').format(Math.round(cartTotalCop))} COP`
                                    : `$${cartTotalUsd.toFixed(2)}`}
                            </div>
                            <div className="text-[10px] font-bold text-white/80 mt-1">Bs {formatBs(displayCartTotalBs)}</div>
                        </div>
                    </button>
                )}

                {/* Bottom Sheet Overlay — v1.2.0: cart panel con bg-surface-2 */}
                {isCartSheetOpen && !showCheckout && !showReceipt && (
                    <div className="fixed inset-0 z-50 flex flex-col justify-end bg-surface-950/60 backdrop-blur-sm animate-in fade-in duration-200"
                         onClick={() => setIsCartSheetOpen(false)}>
                        <div className="bg-surface-200 dark:bg-surface-950 w-full rounded-t-3xl shadow-tone-lg flex flex-col max-h-[85vh] animate-in slide-in-from-bottom-full duration-300"
                             onClick={e => e.stopPropagation()}>
                            <div className="shrink-0 flex justify-center pt-3 pb-2" onClick={() => setIsCartSheetOpen(false)}>
                                <div className="w-12 h-1.5 bg-surface-300 dark:bg-surface-700 rounded-full cursor-pointer" />
                            </div>
                            <div className="shrink-0 px-4 pb-3 flex items-center justify-between border-b border-surface-200 dark:border-surface-700">
                                <h3 className="font-black text-surface-700 dark:text-surface-100 text-lg flex items-center gap-2">
                                    <ShoppingCart size={20} className="text-brand" /> Cesta Actual
                                </h3>
                                <div className="flex items-center gap-1.5">
                                    {canRemoveCartItem && cart.length > 0 && (
                                        <button
                                            type="button"
                                            onClick={handleRequestClearCart}
                                            className="flex items-center gap-1 py-1.5 px-3 bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 dark:hover:bg-rose-900/60 rounded-xl text-xs font-bold transition-all active:scale-95 border border-rose-200/50 dark:border-rose-900/40"
                                            title={needsRemoveCartItemApproval ? 'Vaciar toda la cesta (requiere Carnet/PIN)' : 'Vaciar toda la cesta'}
                                        >
                                            {needsRemoveCartItemApproval ? <Lock size={13} /> : <Trash2 size={14} />}
                                            <span>Vaciar</span>
                                        </button>
                                    )}
                                    <button 
                                        type="button"
                                        onClick={() => setIsCartSheetOpen(false)} 
                                        aria-label="Cerrar cesta"
                                        className="p-2 -mr-2 text-surface-400 hover:text-surface-600 dark:hover:text-surface-200 rounded-full transition-colors min-h-[44px] min-w-[44px] flex items-center justify-center"
                                    >
                                        <X size={20} />
                                    </button>
                                </div>
                            </div>
                            <CartPanel
                                cart={cart} effectiveRate={effectiveRate}
                        canRegistrarAporte={canRegistrarAporte} onOpenAporte={() => setIsAporteOpen(true)}
                                cartSubtotalUsd={cartSubtotalUsd} cartSubtotalBs={cartSubtotalBs}
                                cartBaseUsd={cartBaseUsd} cartIvaUsd={cartIvaUsd}
                                cartTotalUsd={cartTotalUsd} cartTotalBs={cartTotalBs} cartTotalCop={cartTotalCop} cartItemCount={cartItemCount}
                                discountData={discountData} onOpenDiscount={canRequestDiscount ? handleRequestDiscount : null}
                                discountRequiresAuth={!canDiscount && canRequestDiscount}
                                checkoutDisabled={!canSell}
                                checkoutDisabledReason={!canSell ? 'Sin permiso para cobrar' : ''}
                                updateQty={updateQty} removeFromCart={removeFromCart} onRestoreItem={restoreCartItem}
                                canRemoveItems={canRemoveCartItem} removeRequiresAuth={needsRemoveCartItemApproval}
                                onCheckout={() => { triggerHaptic && triggerHaptic(); setShowCheckout(true); setIsCartSheetOpen(false); }}
                                onClearCart={canRemoveCartItem ? handleRequestClearCart : null}
                                triggerHaptic={triggerHaptic}
                                cartSelectedIndex={cartSelectedIndex}
                                copEnabled={copEnabled}
                                copPrimary={copPrimary}
                                tasaCop={tasaCop}
                                frequentProducts={frequentProducts}
                                onAddFrequent={addToCart}
                                lastSale={lastShiftSale}
                                onOpenLastReceipt={lastShiftSale ? () => setShowReceipt(lastShiftSale) : null}
                                customers={customers}
                                selectedCustomerId={selectedCustomerId}
                                setSelectedCustomerId={setSelectedCustomerId}
                                onCreateCustomer={handleCreateCustomer}
                            />
                        </div>
                    </div>
                )}
            </div>
            </>
            )}

            {/* Checkout Modal — modo dinámico según preferencia del usuario */}
            {showCheckout && (() => {
                const sharedProps = {
                    onClose: () => { setShowCheckout(false); },
                    cart,
                    cartSubtotalUsd, cartSubtotalBs: cartSubtotalUsd * effectiveRate,
                    cartTotalUsd, cartTotalBs, cartTotalCop,
                    cartBaseUsd, cartIvaUsd,
                    discountData, effectiveRate,
                    customers, selectedCustomerId, setSelectedCustomerId,
                    paymentMethods,
                    onConfirmSale: (payments, changeBreakdown, imprimir) => {
                        const hasCreditPayment = Boolean(changeBreakdown?.isCredit)
                            || (Array.isArray(payments) && payments.some((p) => (
                                p?.isCredit
                                || p?.methodId === 'fiado'
                                || p?.methodId === 'credito'
                                || String(p?.methodLabel || '').toLowerCase().includes('fiado')
                            )));
                        if (hasCreditPayment && needsCreditApproval) {
                            requestActionApproval({
                                permission: PERMISSIONS.CUSTOMERS_CREDIT,
                                actionLabel: 'vender fiado',
                                summary: `Venta fiada por $${Number(cartTotalUsd || 0).toFixed(2)}`,
                                onConfirm: () => handleCheckout(payments, changeBreakdown, imprimir),
                            });
                            return;
                        }
                        return handleCheckout(payments, changeBreakdown, imprimir);
                    }, onCreateCustomer: handleCreateCustomer,
                    triggerHaptic,
                    copEnabled, copPrimary, tasaCop,
                    currentFloatUsd: currentFloat.usd,
                    currentFloatBs: currentFloat.bs,
                    // CAJA-FONDO-002: registrar un aporte desde el aviso de efectivo insuficiente.
                    onOpenAporte: canRegistrarAporte ? () => setIsAporteOpen(true) : null,
                    onSwitchMode: setCheckoutMode,
                    isProcessing,
                    allowCredit: canCredit,
                };
                const activeMode = checkoutOpenMode.mode || effectiveCheckoutMode || 'basic';
                return activeMode === 'pos'
                    ? <CheckoutModalPOS {...sharedProps} />
                    : <CheckoutModal {...sharedProps} />;
            })()}

            {/* Receipt Modal */}
            <ReceiptModal
                receipt={showReceipt}
                onClose={() => { setShowReceipt(null); setSelectedCustomerId(''); }}
                onShareWhatsApp={(r) => { window.open(buildReceiptWhatsAppUrl(r, effectiveRate), '_blank'); }}
                currentRate={effectiveRate}
                copPrimary={copPrimary}
            />

            {/* Confirmación rápida de venta exitosa (solo PC) */}
            <SaleSuccessOverlay
                saleSuccess={saleSuccess}
                onClose={() => setSaleSuccess(null)}
            />

            {/* Custom Amount Modal */}
            {showCustomAmountModal && (
                <CustomAmountModal
                    onClose={() => setShowCustomAmountModal(false)}
                    onConfirm={(amount, currency, concept) => {
                        if (needsFreeAmountApproval) {
                            const formatted = currency === 'USD'
                                ? `$${Number(amount || 0).toFixed(2)}`
                                : `${Number(amount || 0).toLocaleString('es-VE')} ${currency || 'Bs'}`;
                            const conceptLabel = String(concept || '').trim();
                            requestActionApproval({
                                permission: PERMISSIONS.SALES_FREE_AMOUNT,
                                actionLabel: 'agregar venta libre',
                                summary: conceptLabel ? `Venta libre (${conceptLabel}) por ${formatted}` : `Venta libre por ${formatted}`,
                                onConfirm: () => handleAddCustomAmount(amount, currency, concept),
                            });
                            return;
                        }
                        handleAddCustomAmount(amount, currency, concept);
                    }}
                    effectiveRate={effectiveRate}
                    triggerHaptic={triggerHaptic}
                />
            )}

            {/* Crear producto rápido desde Caja (solo roles con PRODUCTS_EDIT) */}
            <QuickCreateProductModal
                isOpen={quickCreateQuery !== null}
                initialQuery={quickCreateQuery || ''}
                products={products}
                setProducts={setProducts}
                effectiveRate={effectiveRate}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                tasaCop={tasaCop}
                auditLog={auditLog}
                onClose={() => setQuickCreateQuery(null)}
                onCreated={(newProduct) => {
                    setQuickCreateQuery(null);
                    handleSetSearchTerm('');
                    showToast(`«${newProduct.name}» creado y agregado al carrito`, 'success');
                    addToCart(newProduct);
                }}
            />

            {/* Rescate rápido de stock 0 desde Caja (solo roles con INVENTORY_ADJUST) */}
            <QuickStockRescueModal
                product={stockRescueProduct}
                isSaving={isRescuingStock}
                onClose={() => setStockRescueProduct(null)}
                onConfirm={async (prod, qty) => {
                    if (isRescuingStock) return;
                    setIsRescuingStock(true);
                    try {
                        if (isNubeSyncActive()) {
                            await submitNubeStockMovement(prod.id, qty, 'AJUSTE', 'Carga rápida desde Caja');
                        }
                        await adjustStock(prod.id, qty);
                        if (isNubeSyncActive()) {
                            const nube = await flushNubeStockNow();
                            if (nube && !nube.ok) {
                                showToast(nube.message, nube.queued ? 'warning' : 'error');
                                if (!nube.queued) return;
                            }
                        }
                        const updatedProd = {
                            ...prod,
                            stock: adjustStockValue(parseFloat(prod.stock) || 0, qty, isGranelProduct(prod)),
                        };
                        setStockRescueProduct(null);
                        showToast(`+${qty} cargado a «${prod.name}»`, 'success');
                        addToCart(updatedProd);
                    } finally {
                        setIsRescuingStock(false);
                    }
                }}
            />

            {/* Cash Advance Modal */}
            {showCashAdvanceModal && (
                <CashAdvanceModal
                    onClose={() => setShowCashAdvanceModal(false)}
                    onConfirm={(advanceData) => {
                        if (needsCashAdvanceApproval) {
                            const curr = advanceData?.currency || 'Bs';
                            const amt = Number(advanceData?.amount ?? advanceData?.monto ?? 0);
                            const formatted = curr === 'USD' ? `$${amt.toFixed(2)}` : `${amt.toLocaleString('es-VE')} ${curr}`;
                            requestActionApproval({
                                permission: PERMISSIONS.SALES_CASH_ADVANCE,
                                actionLabel: 'registrar avance de efectivo',
                                summary: `Avance de efectivo por ${formatted}`,
                                onConfirm: () => handleConfirmCashAdvance(advanceData),
                            });
                            return;
                        }
                        handleConfirmCashAdvance(advanceData);
                    }}
                    effectiveRate={effectiveRate}
                    paymentMethods={paymentMethods}
                    defaultCommissionPct={cashAdvanceDefaultPct}
                    copEnabled={copEnabled}
                    tasaCop={tasaCop}
                    triggerHaptic={triggerHaptic}
                />
            )}

            {/* Clear Cart Confirm */}
            <ConfirmModal
                isOpen={showClearCartConfirm}
                onClose={() => setShowClearCartConfirm(false)}
                onConfirm={() => { playRemove(); setCart([]); setDiscount({ type: 'percentage', value: 0 }); setSelectedCustomerId(''); setShowClearCartConfirm(false); setCartSelectedIndex(-1); }}
                title="¿Vaciar toda la cesta?"
                message="Todos los productos serán eliminados de la cesta actual. Esta acción no se puede deshacer."
                confirmText="Sí, vaciar"
                variant="cart"
            />

            {/* Autorización puntual de acciones de caja (PIN o Carnet al confirmar) */}
            <PermissionPinPrompt
                isOpen={Boolean(pendingActionAuth)}
                onClose={() => setPendingActionAuth(null)}
                requiredPermission={pendingActionAuth?.permission || PERMISSIONS.SALES_DISCOUNT}
                actionLabel={pendingActionAuth?.actionLabel || 'esta acción'}
                summary={pendingActionAuth?.summary || ''}
                onAuthorized={({ authorizer }) => {
                    const action = pendingActionAuth;
                    setPendingActionAuth(null);
                    showToast(`Autorizado por ${authorizer?.nombre || 'Encargado'}`, 'success');
                    action?.onConfirm?.(authorizer);
                }}
            />

            {/* Discount Modal */}
            {showDiscountModal && (
                <DiscountModal
                    currentDiscount={discount}
                    onApply={(newDiscount) => {
                        const val = Number(newDiscount?.value) || 0;
                        if (needsDiscountApproval && val > 0) {
                            const label = newDiscount.type === 'percentage'
                                ? `${val}%`
                                : `$${val.toFixed(2)}`;
                            requestActionApproval({
                                permission: PERMISSIONS.SALES_DISCOUNT,
                                actionLabel: 'aplicar descuento',
                                summary: `Aplicar descuento de ${label} sobre cesta de $${Number(cartSubtotalUsd || 0).toFixed(2)}`,
                                onConfirm: () => {
                                    setDiscount(newDiscount);
                                    setShowDiscountModal(false);
                                },
                            });
                            return;
                        }
                        setDiscount(newDiscount);
                        setShowDiscountModal(false);
                    }}
                    onClose={() => setShowDiscountModal(false)}
                    cartSubtotalUsd={cartSubtotalUsd}
                    cartSubtotalBs={cartSubtotalBs}
                    effectiveRate={effectiveRate}
                    tasaCop={tasaCop}
                    copEnabled={copEnabled}
                    copPrimary={copPrimary}
                />
            )}

            {/* Confetti */}
            {showConfetti && <Confetti onDone={() => setShowConfetti(false)} />}

            {/* Keyboard Shortcuts Help Modal (Desktop Only) */}
            <KeyboardHelpModal
                isOpen={showKeyboardHelp}
                onClose={() => setShowKeyboardHelp(false)}
            />

            {/* Apertura Caja Modal */}
            <AperturaCajaModal
                isOpen={isAperturaOpen}
                onClose={() => setIsAperturaOpen(false)}
                onConfirm={handleSaveApertura}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                effectiveRate={effectiveRate}
                lastOpening={lastClosedShift}
            />

            {/* Gastos Internos y Autoconsumo Modal */}
            <GastosInternosModal
                isOpen={isAddGastoOpen}
                onClose={() => setIsAddGastoOpen(false)}
                sales={salesData}
                products={products}
                bcvRate={effectiveRate}
                tasaCop={tasaCop}
                copEnabled={copEnabled}
                registrarGasto={registrarGastoConAprobacion}
                registrarAutoconsumo={registrarAutoconsumoConAprobacion}
                anularGasto={anularGasto}
                triggerHaptic={triggerHaptic}
            />

            {/* Aporte de Efectivo Modal */}
            <AporteCajaModal
                isOpen={isAporteOpen}
                onClose={() => setIsAporteOpen(false)}
                onConfirm={async (data) => {
                    const ok = await handleSaveAporte(data);
                    if (ok) setIsAporteOpen(false);
                    return ok;
                }}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
            />

            {/* Consumo de empleado con cargo a sueldo (desde Caja) */}
            <PayrollGoodsModal
                isOpen={showEmployeeGoodsModal && canStaffGoods}
                onClose={() => setShowEmployeeGoodsModal(false)}
                rate={effectiveRate}
                allowCashierWithinBalance
                onSubmit={async (input, pin) => {
                    const runGoods = async () => {
                        const legacyAuth = useAuthStore.getState().verifyAdminPin;
                        const res = await registerGoods(input, {
                            allowCashierWithinBalance: true,
                            actor: usuarioActivo || { nombre: 'Cajero', rol: 'CAJERO' },
                            authorize: (p) => verifyNubeAdminPin(p, { fallbackAuthorize: legacyAuth }),
                            pin,
                            getRate: () => effectiveRate,
                        });
                        if (Array.isArray(res?.updatedProducts)) {
                            setProducts(res.updatedProducts);
                        }
                        if (Array.isArray(res?.sales)) {
                            setSalesData(res.sales);
                        }
                        return res;
                    };
                    if (needsStaffGoodsApproval) {
                        return new Promise((resolve, reject) => {
                            const total = Number(input?.totalUsd ?? 0).toFixed(2);
                            requestActionApproval({
                                permission: PERMISSIONS.SALES_STAFF_GOODS,
                                actionLabel: 'registrar mercancía al personal',
                                summary: `Mercancía al personal (cargo a sueldo) · $${total}`,
                                onConfirm: () => {
                                    runGoods().then(resolve).catch(reject);
                                },
                            });
                        });
                    }
                    return runGoods();
                }}
                onReceipt={(entry, kind, emp) => {
                    if (!emp) return;
                    const data = buildPayrollReceiptData({
                        employee: emp,
                        entry,
                        saldoDespuesUsd: Math.max(0, (entry.saldoAntesUsd || 0) - (entry.montoUsd || 0)),
                        methodLabel: null,
                    });
                    if (kind === 'print') printPayrollReceipt(data);
                    else downloadPayrollReceiptPdf(data);
                }}
            />

            {/* Camera Barcode Scanner Modal */}
            {showCameraScanner && (
                <BarcodeCameraModal
                    isOpen={showCameraScanner}
                    onScan={(code) => {
                        setShowCameraScanner(false);
                        if (code) handlePasteBarcode(code);
                    }}
                    onClose={() => setShowCameraScanner(false)}
                />
            )}

            {/* Holds Modal */}
            {showHoldsModal && (
                <HoldsModal
                    tickets={pendingCarts}
                    onRecuperar={handleRestoreHold}
                    onEliminar={handleDeleteHold}
                    onClose={() => setShowHoldsModal(false)}
                    effectiveRate={effectiveRate}
                />
            )}

            {/* Price/Rate Discrepancy Alert Modal */}
            <ConfirmModal
                isOpen={!!holdAlertData}
                onClose={() => setHoldAlertData(null)}
                onConfirm={() => {
                    if (holdAlertData && holdAlertData.onConfirm) {
                        holdAlertData.onConfirm();
                    }
                }}
                title={holdAlertData?.title || 'Actualización de Datos'}
                message={holdAlertData?.message || ''}
                confirmText="Cargar de todas formas"
                cancelText="Cancelar"
                variant="warning"
            />
        </div>
    );
}
