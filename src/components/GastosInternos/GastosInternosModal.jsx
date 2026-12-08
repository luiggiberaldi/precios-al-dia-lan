import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { Modal } from '../Modal';
import CustomSelect from '../CustomSelect';
import { getActivePaymentMethods, getPaymentIcon, getPaymentLabel } from '../../config/paymentMethods';
import {
    Trash2,
    AlertCircle,
    AlertTriangle,
    Calendar,
    CreditCard,
    PlusCircle,
    History,
    Package,
    Lightbulb,
    Car,
    User,
    Wrench,
    FileText,
    TrendingDown,
    Info,
    ShoppingBag,
    Search,
    X,
    Plus,
    Minus,
    DollarSign,
    Tag,
    Wallet,
    Clock,
    Lock,
} from 'lucide-react';
import { getLocalISODate } from '../../utils/dateHelpers';
import { round2, round3, mulR, divR } from '../../utils/dinero';
import { isCashMethodId } from '../../utils/gastoInterno';
import { findOpenCashShift } from '../../utils/cashShift';
import { calcularFondoEnGaveta } from '../../utils/fondoGaveta';
import { productMatchesSearch } from '../../utils/searchMatch';
import { isGranelProduct, granelStockUnitLabel } from '../../utils/granel';
import { useAuthStore } from '../../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../../hooks/usePermissions';

// Map GASTO_CATEGORIES identifiers to professional styling
const CATEGORY_META = {
    insumos: {
        label: 'Insumos',
        icon: Package,
        activeClass: 'bg-blue-50/80 border-blue-200 dark:bg-blue-950/20 dark:border-blue-900/30 text-blue-600 dark:text-blue-400',
        iconColor: 'text-blue-500',
        bgIcon: 'bg-blue-100/50 dark:bg-blue-900/40',
        hoverClass: 'hover:border-blue-300 dark:hover:border-blue-800 hover:bg-blue-50/30'
    },
    servicios: {
        label: 'Servicios',
        icon: Lightbulb,
        activeClass: 'bg-amber-50/80 border-amber-200 dark:bg-amber-950/20 dark:border-amber-900/30 text-amber-600 dark:text-amber-400',
        iconColor: 'text-amber-500',
        bgIcon: 'bg-amber-100/50 dark:bg-amber-900/40',
        hoverClass: 'hover:border-amber-300 dark:hover:border-amber-800 hover:bg-amber-50/30'
    },
    transporte: {
        label: 'Transporte',
        icon: Car,
        activeClass: 'bg-indigo-50/80 border-indigo-200 dark:bg-indigo-950/20 dark:border-indigo-900/30 text-indigo-600 dark:text-indigo-400',
        iconColor: 'text-indigo-500',
        bgIcon: 'bg-indigo-100/50 dark:bg-indigo-900/40',
        hoverClass: 'hover:border-indigo-300 dark:hover:border-indigo-800 hover:bg-indigo-50/30'
    },
    personal: {
        label: 'Personal',
        icon: User,
        activeClass: 'bg-emerald-50/80 border-emerald-200 dark:bg-emerald-950/20 dark:border-emerald-900/30 text-emerald-600 dark:text-emerald-400',
        iconColor: 'text-emerald-500',
        bgIcon: 'bg-emerald-100/50 dark:bg-emerald-900/40',
        hoverClass: 'hover:border-emerald-300 dark:hover:border-emerald-800 hover:bg-emerald-50/30'
    },
    mantenimiento: {
        label: 'Mantenimiento',
        icon: Wrench,
        activeClass: 'bg-rose-50/80 border-rose-200 dark:bg-rose-950/20 dark:border-rose-900/30 text-rose-600 dark:text-rose-400',
        iconColor: 'text-rose-500',
        bgIcon: 'bg-rose-100/50 dark:bg-rose-900/40',
        hoverClass: 'hover:border-rose-300 dark:hover:border-rose-800 hover:bg-rose-50/30'
    },
    autoconsumo: {
        label: 'Autoconsumo',
        icon: ShoppingBag,
        activeClass: 'bg-violet-50/80 border-violet-200 dark:bg-violet-950/20 dark:border-violet-900/30 text-violet-600 dark:text-violet-400',
        iconColor: 'text-violet-500',
        bgIcon: 'bg-violet-100/50 dark:bg-violet-900/40',
        hoverClass: 'hover:border-violet-300 dark:hover:border-violet-800 hover:bg-violet-50/30'
    },
    nomina: {
        label: 'Nómina',
        icon: Wallet,
        activeClass: 'bg-teal-50/80 border-teal-200 dark:bg-teal-950/20 dark:border-teal-900/30 text-teal-600 dark:text-teal-400',
        iconColor: 'text-teal-600',
        bgIcon: 'bg-teal-100/60 dark:bg-teal-900/40',
        hoverClass: 'hover:border-teal-300 dark:hover:border-teal-800 hover:bg-teal-50/30'
    },
    mercancia_personal: {
        label: 'Mercancía Personal',
        icon: User,
        activeClass: 'bg-violet-50/80 border-violet-200 dark:bg-violet-950/20 dark:border-violet-900/30 text-violet-600 dark:text-violet-400',
        iconColor: 'text-violet-500',
        bgIcon: 'bg-violet-100/50 dark:bg-violet-900/40',
        hoverClass: 'hover:border-violet-300 dark:hover:border-violet-800 hover:bg-violet-50/30'
    },
    otros: {
        label: 'Otros',
        icon: FileText,
        activeClass: 'bg-slate-100 border-slate-300 dark:bg-slate-800/80 dark:border-slate-700 text-slate-700 dark:text-slate-300',
        iconColor: 'text-slate-500',
        bgIcon: 'bg-slate-100 dark:bg-slate-800',
        hoverClass: 'hover:border-slate-300 dark:hover:border-slate-700 hover:bg-slate-50/50'
    }
};

const SELECTABLE_CATEGORIES = ['insumos', 'servicios', 'transporte', 'personal', 'mantenimiento', 'otros'];

const QUICK_EXPENSE_CHIPS = [
    { label: 'Bolsas', description: 'Compra de bolsas', category: 'insumos' },
    { label: 'Hielo', description: 'Compra de hielo', category: 'insumos' },
    { label: 'Delivery', description: 'Pago de delivery', category: 'transporte' },
    { label: 'Pasaje', description: 'Pasaje / transporte', category: 'transporte' },
    { label: 'Agua', description: 'Agua / botellón', category: 'servicios' },
];

const RETIRO_REASONS = [
    { id: 'consumo_propio', label: 'Consumo propio',   noteHint: 'Ej. Para la casa, comida del día...' },
    { id: 'uso_local',      label: 'Uso del local',    noteHint: 'Ej. Café, jabón o insumos del negocio...' },
    { id: 'danado',         label: 'Dañado / vencido', noteHint: 'Ej. Envase roto, producto vencido...' },
    { id: 'cortesia',       label: 'Cortesía',         noteHint: 'Ej. Muestra o regalo a un cliente...' },
];

export default function GastosInternosModal({
    isOpen,
    onClose,
    sales = [],
    products = [],
    bcvRate = 0,
    tasaCop = 0,
    copEnabled = false,
    registrarGasto,
    registrarAutoconsumo,
    anularGasto,
    triggerHaptic
}) {
    useAuthStore();
    const { can } = usePermissions();
    const canDeleteGasto = can(PERMISSIONS.CASH_MANAGE);

    const [activeTab, setActiveTab]           = useState('gasto'); // 'gasto' | 'autoconsumo' | 'historial'
    // ── Campos de gasto normal ──
    const [description, setDescription]       = useState('');
    const [category, setCategory]             = useState('');
    const [currency, setCurrency]             = useState('USD');
    const [amount, setAmount]                 = useState('');
    const [selectedMethodId, setSelectedMethodId] = useState('');
    const [note, setNote]                     = useState('');
    const [showNoteField, setShowNoteField]   = useState(false);
    const [keepOpen, setKeepOpen]             = useState(false);
    const [isSubmitting, setIsSubmitting]     = useState(false);
    const [paymentMethods, setPaymentMethods] = useState([]);
    const [loadingMethods, setLoadingMethods] = useState(true);
    // ── Modo autoconsumo ──
    const isAutoconsumo = activeTab === 'autoconsumo';
    const [productSearch, setProductSearch]   = useState('');
    const [selectedItems, setSelectedItems]   = useState([]); // [{ id, name, stock, costUsd, priceUsd, qty, qtyInput, isGranel, unitLabel, useSalePriceFallback }]
    const [valoracion, setValoracion]         = useState('costo'); // 'costo' | 'venta'
    const [retiroReason, setRetiroReason]     = useState('consumo_propio');
    const [showResults, setShowResults]       = useState(false);
    const [lastSeenCount, setLastSeenCount]   = useState(0);
    const [gastoToVoid, setGastoToVoid]       = useState(null);
    const productSearchRef = useRef(null);

    // Fetch active payment methods
    useEffect(() => {
        if (isOpen) {
            getActivePaymentMethods().then(methods => {
                setPaymentMethods(methods);
                setLoadingMethods(false);
            });
        }
    }, [isOpen]);

    // Filter payment methods based on selected currency
    const filteredMethods = useMemo(() => {
        return paymentMethods.filter(m => m.currency === currency);
    }, [paymentMethods, currency]);

    // Map filtered payment methods to CustomSelect options format with professional Lucide icons
    const methodOptions = useMemo(() => {
        return filteredMethods.map(m => {
            const IconComponent = getPaymentIcon(m.id);
            let iconColor = "text-slate-500 dark:text-slate-400";
            if (m.id.includes('bs')) iconColor = "text-emerald-600 dark:text-emerald-400";
            else if (m.id.includes('usd') || m.id.includes('zelle')) iconColor = "text-emerald-500 dark:text-emerald-400";
            else if (m.id.includes('cop')) iconColor = "text-amber-500 dark:text-amber-400";
            else if (m.id.includes('punto')) iconColor = "text-blue-500 dark:text-blue-400";
            else if (m.id.includes('movil')) iconColor = "text-purple-500 dark:text-purple-400";
            return {
                value: m.id,
                label: m.label,
                icon: IconComponent ? <IconComponent size={15} className={iconColor} /> : null
            };
        });
    }, [filteredMethods]);

    // Auto-select first payment method of selected currency
    useEffect(() => {
        if (filteredMethods.length > 0) {
            setSelectedMethodId(filteredMethods[0].id);
        } else {
            setSelectedMethodId('');
        }
    }, [filteredMethods]);

    // Reset form when modal opens/closes
    useEffect(() => {
        if (isOpen) {
            setDescription('');
            setCategory('');
            setCurrency('USD');
            setAmount('');
            setNote('');
            setShowNoteField(false);
            setKeepOpen(false);
            setIsSubmitting(false);
            setActiveTab('gasto');
            setSelectedItems([]);
            setProductSearch('');
            setValoracion('costo');
            setRetiroReason('consumo_propio');
            setLastSeenCount(0); // reset badge on every open
        }
    }, [isOpen]);

    // ── Product search results (tolerante a acentos y códigos alternos) ──
    const searchResults = useMemo(() => {
        const q = productSearch.trim();
        if (q.length < 2) return [];
        return products
            .filter(p => productMatchesSearch(p, q))
            .slice(0, 8);
    }, [products, productSearch]);

    const selectedReasonMeta = useMemo(
        () => RETIRO_REASONS.find(r => r.id === retiroReason) || RETIRO_REASONS[0],
        [retiroReason]
    );

    // ── Auto-generated description for autoconsumo (sin contaminar el campo de gasto normal) ──
    const autoconsumoDescription = useMemo(() => {
        if (selectedItems.length === 0) return '';
        const parts = selectedItems.map(i => `${i.qty}${i.unitLabel || 'u'} ${i.name}`);
        const prefix = retiroReason === 'consumo_propio' ? 'Retiro' : selectedReasonMeta.label;
        return `${prefix}: ${parts.join(', ')}`;
    }, [selectedItems, retiroReason, selectedReasonMeta]);

    const getItemUnitPrice = useCallback((item) => {
        if (valoracion === 'venta') return item.priceUsd || 0;
        if (item.useSalePriceFallback && (item.priceUsd || 0) > 0) return item.priceUsd || 0;
        return item.costUsd || 0;
    }, [valoracion]);

    // ── Totals for autoconsumo ──
    const autoconsumoTotalUsd = useMemo(() => {
        const sum = selectedItems.reduce((acc, i) => {
            const price = getItemUnitPrice(i);
            return acc + mulR(price, i.qty);
        }, 0);
        return round2(sum);
    }, [selectedItems, getItemUnitPrice]);

    const hasGranelSelected = useMemo(
        () => selectedItems.some(i => i.isGranel),
        [selectedItems]
    );

    const autoconsumoTotalUnits = useMemo(() => {
        return selectedItems.reduce((acc, i) => acc + (i.qty || 0), 0);
    }, [selectedItems]);

    const missingCostWithSaleCount = useMemo(() => {
        if (valoracion !== 'costo') return 0;
        return selectedItems.filter(i => (i.costUsd || 0) <= 0 && (i.priceUsd || 0) > 0 && !i.useSalePriceFallback).length;
    }, [selectedItems, valoracion]);

    const autoconsumoTotalBs = useMemo(() => {
        return mulR(autoconsumoTotalUsd, bcvRate);
    }, [autoconsumoTotalUsd, bcvRate]);

    const addProductToList = useCallback((product) => {
        triggerHaptic && triggerHaptic();
        const isGranel = isGranelProduct(product);
        const unitLabel = isGranel ? granelStockUnitLabel(product) : 'u';
        setSelectedItems(prev => {
            const existing = prev.find(i => i.id === product.id);
            if (existing) {
                const step = existing.isGranel ? 0.5 : 1;
                const nextQty = existing.isGranel ? round3(existing.qty + step) : existing.qty + 1;
                return prev.map(i => i.id === product.id ? { ...i, qty: nextQty, qtyInput: String(nextQty) } : i);
            }
            return [...prev, {
                id:       product.id,
                name:     product.name,
                stock:    product.stock ?? 0,
                costUsd:  product.costUsd  || 0,
                priceUsd: product.priceUsd || 0,
                qty:      1,
                qtyInput: '1',
                isGranel,
                unitLabel,
                useSalePriceFallback: false,
            }];
        });
        setProductSearch('');
        setShowResults(false);
    }, [triggerHaptic]);

    const handleProductSearchKeyDown = useCallback((e) => {
        if (e.key !== 'Enter') return;
        const q = productSearch.trim();
        if (!q) return;
        e.preventDefault();
        const exactBarcode = products.find((p) => {
            if (p.barcode && String(p.barcode).trim() === q) return true;
            if (Array.isArray(p.altBarcodes) && p.altBarcodes.some(c => String(c || '').trim() === q)) return true;
            return false;
        });
        if (exactBarcode) {
            addProductToList(exactBarcode);
            productSearchRef.current?.focus();
            return;
        }
        if (searchResults.length === 1) {
            addProductToList(searchResults[0]);
            productSearchRef.current?.focus();
        }
    }, [productSearch, products, searchResults, addProductToList]);

    const toggleItemSaleFallback = useCallback((id) => {
        triggerHaptic && triggerHaptic();
        setSelectedItems(prev => prev.map(i => (
            i.id === id ? { ...i, useSalePriceFallback: !i.useSalePriceFallback } : i
        )));
    }, [triggerHaptic]);

    const applySalePriceToAllMissingCost = useCallback(() => {
        triggerHaptic && triggerHaptic();
        setSelectedItems(prev => prev.map(i => (
            (i.costUsd || 0) <= 0 && (i.priceUsd || 0) > 0
                ? { ...i, useSalePriceFallback: true }
                : i
        )));
    }, [triggerHaptic]);

    const updateItemQty = useCallback((id, delta) => {
        setSelectedItems(prev =>
            prev.map(i => {
                if (i.id !== id) return i;
                if (i.isGranel) {
                    const step = delta > 0 ? 0.5 : -0.5;
                    const nextQty = Math.max(0.05, round3(i.qty + step));
                    return { ...i, qty: nextQty, qtyInput: String(nextQty) };
                }
                const nextQty = Math.max(1, Math.trunc(i.qty) + delta);
                return { ...i, qty: nextQty, qtyInput: String(nextQty) };
            })
        );
    }, []);

    const handleItemQtyInputChange = useCallback((id, raw) => {
        setSelectedItems(prev =>
            prev.map(i => {
                if (i.id !== id) return i;
                if (i.isGranel) {
                    const cleaned = raw.replace(',', '.');
                    if (!/^[0-9]*\.?[0-9]{0,3}$/.test(cleaned)) return i;
                    const parsed = Number(cleaned);
                    return {
                        ...i,
                        qtyInput: cleaned,
                        ...(Number.isFinite(parsed) && parsed > 0 ? { qty: round3(parsed) } : {}),
                    };
                }
                const cleaned = raw.replace(/[^0-9]/g, '');
                const parsed = Number(cleaned);
                return {
                    ...i,
                    qtyInput: cleaned,
                    ...(Number.isFinite(parsed) && parsed >= 1 ? { qty: Math.trunc(parsed) } : {}),
                };
            })
        );
    }, []);

    const handleItemQtyInputBlur = useCallback((id) => {
        setSelectedItems(prev =>
            prev.map(i => (i.id === id ? { ...i, qtyInput: String(i.qty) } : i))
        );
    }, []);

    const removeItem = useCallback((id) => {
        triggerHaptic && triggerHaptic();
        setSelectedItems(prev => prev.filter(i => i.id !== id));
    }, [triggerHaptic]);

    // ── Get today's expenses ──
    const today = getLocalISODate();
    const todayExpenses = useMemo(() => {
        return sales.filter(s => {
            if (s.tipo !== 'GASTO_INTERNO') return false;
            const saleDate = s.timestamp ? getLocalISODate(new Date(s.timestamp)) : today;
            return saleDate === today;
        });
    }, [sales, today]);

    const activeTodayExpensesCount = useMemo(() => {
        return todayExpenses.filter(s => s.status !== 'ANULADA').length;
    }, [todayExpenses]);

    const { todayCashExpensesUsd, todayAutoconsumoUsd } = useMemo(() => {
        let cash = 0;
        let auto = 0;
        for (const g of todayExpenses) {
            if (g.status === 'ANULADA') continue;
            const val = Math.abs(g.totalUsd || 0);
            if (g.isAutoconsumo === true) auto += val;
            else cash += val;
        }
        return {
            todayCashExpensesUsd: round2(cash),
            todayAutoconsumoUsd: round2(auto),
        };
    }, [todayExpenses]);

    const isCashOpen = useMemo(() => Boolean(findOpenCashShift(sales)), [sales]);
    const drawerBalance = useMemo(() => calcularFondoEnGaveta(sales), [sales]);

    // ── Currency conversions (for normal gasto) ──
    const parsedAmount = Number(amount) || 0;
    const equivalentBs = useMemo(() => {
        if (currency === 'BS')  return round2(parsedAmount);
        if (currency === 'USD') return mulR(parsedAmount, bcvRate);
        if (currency === 'COP' && tasaCop > 0) return mulR(divR(parsedAmount, tasaCop), bcvRate);
        return 0;
    }, [parsedAmount, currency, bcvRate, tasaCop]);

    const equivalentUsd = useMemo(() => {
        if (currency === 'USD') return round2(parsedAmount);
        if (currency === 'BS' && bcvRate > 0) return divR(parsedAmount, bcvRate);
        if (currency === 'COP' && tasaCop > 0) return divR(parsedAmount, tasaCop);
        return 0;
    }, [parsedAmount, currency, bcvRate, tasaCop]);

    const equivalentCop = useMemo(() => {
        if (currency === 'COP') return round2(parsedAmount);
        if (currency === 'USD') return mulR(parsedAmount, tasaCop);
        if (currency === 'BS' && bcvRate > 0) return mulR(divR(parsedAmount, bcvRate), tasaCop);
        return 0;
    }, [parsedAmount, currency, bcvRate, tasaCop]);

    const isCashSelected = !isAutoconsumo && Boolean(selectedMethodId) && isCashMethodId(selectedMethodId);
    const needsOpenCash = isCashSelected && !isCashOpen;
    const selectedMethodLabel = useMemo(() => {
        return filteredMethods.find(m => m.id === selectedMethodId)?.label || '';
    }, [filteredMethods, selectedMethodId]);

    const availableCashInfo = useMemo(() => {
        if (!isCashSelected || !isCashOpen) return null;
        if (currency === 'USD') {
            const avail = round2(drawerBalance.usd || 0);
            return {
                amount: avail,
                label: `$${avail.toFixed(2)} USD`,
                exceeds: parsedAmount > 0 && parsedAmount > Math.max(0, avail) + 0.05,
            };
        }
        if (currency === 'BS') {
            const avail = round2(drawerBalance.bs || 0);
            return {
                amount: avail,
                label: `Bs ${avail.toFixed(2)}`,
                exceeds: parsedAmount > 0 && parsedAmount > Math.max(0, avail) + 1,
            };
        }
        if (currency === 'COP') {
            const avail = round2(drawerBalance.cop || 0);
            return {
                amount: avail,
                label: `${avail.toLocaleString('es-CO', { maximumFractionDigits: 0 })} COP`,
                exceeds: parsedAmount > 0 && parsedAmount > Math.max(0, avail) + 100,
            };
        }
        return null;
    }, [isCashSelected, isCashOpen, currency, drawerBalance, parsedAmount]);

    const handleAmountChange = (e) => {
        let v = e.target.value.replace(',', '.');
        if (!/^[0-9.]*$/.test(v)) return;
        const dots = v.match(/\./g);
        if (dots && dots.length > 1) return;
        setAmount(v);
    };

    // ── Submit ──
    const handleSubmit = async (e) => {
        e.preventDefault();
        if (isSubmitting) return;

        if (isAutoconsumo) {
            if (selectedItems.length === 0) return;
            setIsSubmitting(true);
            try {
                const success = await registrarAutoconsumo({
                    description: autoconsumoDescription,
                    items:      selectedItems,
                    valoracion,
                    retiroReason,
                    retiroReasonLabel: selectedReasonMeta.label,
                    note,
                    totalUsd:   autoconsumoTotalUsd,
                    totalBs:    autoconsumoTotalBs,
                    keepOpen,
                });
                if (success) {
                    setSelectedItems([]);
                    setRetiroReason('consumo_propio');
                    setNote('');
                    setShowNoteField(false);
                }
            } finally {
                setIsSubmitting(false);
            }
            return;
        }

        // Normal gasto path
        if (!description.trim() || !category || parsedAmount <= 0 || !selectedMethodId || needsOpenCash) return;
        setIsSubmitting(true);
        try {
            const success = await registrarGasto({
                description,
                category,
                amountUsd: currency === 'USD' ? round2(parsedAmount) : equivalentUsd,
                // Contrato de gastoInterno.js: en COP, `amountBs` transporta el monto exacto en pesos.
                amountBs:  currency === 'BS' || currency === 'COP' ? round2(parsedAmount) : equivalentBs,
                methodId: selectedMethodId,
                currency,
                note,
                keepOpen,
            });
            if (success) {
                setDescription('');
                setCategory('');
                setAmount('');
                setNote('');
                setShowNoteField(false);
            }
        } finally {
            setIsSubmitting(false);
        }
    };

    const isSubmitDisabled = isSubmitting || (isAutoconsumo
        ? selectedItems.length === 0
        : (!description.trim() || !category || parsedAmount <= 0 || !selectedMethodId || needsOpenCash));

    const disabledReason = useMemo(() => {
        if (isSubmitting) return '';
        if (isAutoconsumo) {
            return selectedItems.length === 0 ? 'Agrega al menos un producto para registrar el retiro.' : '';
        }
        if (needsOpenCash) return 'Abre la caja para sacar efectivo, o elige un método bancario.';
        if (!selectedMethodId) return `Configura un método de pago en ${currency} desde Ajustes.`;
        if (!description.trim() && parsedAmount <= 0) return 'Escribe qué compraste y el monto para guardar.';
        if (!description.trim()) return 'Escribe una descripción o concepto del gasto.';
        if (!category) return 'Elige una categoría para guardar el gasto.';
        if (parsedAmount <= 0) return 'Ingresa un monto mayor a cero.';
        return '';
    }, [isSubmitting, isAutoconsumo, selectedItems.length, needsOpenCash, selectedMethodId, currency, description, category, parsedAmount]);

    const submitLabel = useMemo(() => {
        if (isSubmitting) return 'Guardando...';
        if (isAutoconsumo) {
            if (selectedItems.length === 0) return 'Registrar retiro de mercancía';
            const countText = hasGranelSelected
                ? `${selectedItems.length} ${selectedItems.length === 1 ? 'prod.' : 'prods.'}`
                : `${autoconsumoTotalUnits} unid.`;
            return `Registrar retiro (${countText} · $${autoconsumoTotalUsd.toFixed(2)})`;
        }
        if (isCashMethodId(selectedMethodId)) return 'Registrar salida de gaveta';
        return selectedMethodLabel ? `Registrar gasto (${selectedMethodLabel})` : 'Registrar gasto';
    }, [isSubmitting, isAutoconsumo, selectedItems.length, hasGranelSelected, autoconsumoTotalUnits, autoconsumoTotalUsd, selectedMethodId, selectedMethodLabel]);

    return (
        <Modal
            isOpen={isOpen}
            onClose={onClose}
            title="Egresos y Gastos Internos"
            size="max-w-2xl"
        >
            {/* Tabs Selector (3 pestañas claras: Gasto de dinero | Retiro de mercancía | Hoy) */}
            <div className="flex bg-slate-100 dark:bg-slate-800/80 p-1 rounded-2xl mb-4 border border-slate-200/40 dark:border-slate-700/30 gap-1">
                <button
                    type="button"
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('gasto'); }}
                    className={`flex-1 py-2.5 px-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                        activeTab === 'gasto'
                            ? 'bg-white dark:bg-slate-700 text-brand shadow-md shadow-slate-200/50 dark:shadow-none'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    <PlusCircle size={15} className="shrink-0" />
                    <span className="truncate">Gasto de dinero</span>
                </button>
                <button
                    type="button"
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('autoconsumo'); }}
                    className={`flex-1 py-2.5 px-2 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                        activeTab === 'autoconsumo'
                            ? 'bg-white dark:bg-slate-700 text-violet-600 dark:text-violet-400 shadow-md shadow-slate-200/50 dark:shadow-none'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    <ShoppingBag size={15} className="shrink-0" />
                    <span className="truncate">Retiro mercancía</span>
                </button>
                <button
                    type="button"
                    onClick={() => { triggerHaptic && triggerHaptic(); setActiveTab('historial'); setLastSeenCount(activeTodayExpensesCount); }}
                    className={`flex-none sm:flex-1 py-2.5 px-3 rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 transition-all ${
                        activeTab === 'historial'
                            ? 'bg-white dark:bg-slate-700 text-brand shadow-md shadow-slate-200/50 dark:shadow-none'
                            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                >
                    <History size={15} className="shrink-0" />
                    <span>Hoy</span>
                    {activeTodayExpensesCount > lastSeenCount && activeTab !== 'historial' && (
                        <span className="bg-red-500 text-white text-[9px] font-black px-1.5 py-0.5 rounded-full flex items-center justify-center min-w-[16px] h-4 shrink-0 animate-pulse">
                            {activeTodayExpensesCount}
                        </span>
                    )}
                </button>
            </div>

            {activeTab !== 'historial' ? (
                <form onSubmit={handleSubmit} className="space-y-3.5">

                    {/* Aviso temprano si la caja está cerrada y el método saca efectivo */}
                    {needsOpenCash && (
                        <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                            <Lock size={15} className="text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                            <p className="text-xs font-bold text-amber-800 dark:text-amber-200 leading-snug">
                                La caja está cerrada: abre la caja para sacar efectivo de la gaveta, o elige un método bancario (Pago Móvil / transferencia).
                            </p>
                        </div>
                    )}

                    {/* ════════════════════════════════════════
                        MODO AUTOCONSUMO (RETIRO DE MERCANCÍA)
                    ════════════════════════════════════════ */}
                    {isAutoconsumo ? (
                        <div className="space-y-3.5">

                            {/* Contexto breve en 1 línea */}
                            <div className="flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl bg-violet-50/70 dark:bg-violet-950/20 border border-violet-200/60 dark:border-violet-900/40">
                                <ShoppingBag size={16} className="text-violet-600 dark:text-violet-400 shrink-0" />
                                <p className="text-xs font-bold text-violet-800 dark:text-violet-200">
                                    Descuenta del inventario · No afecta el cuadre de caja
                                </p>
                            </div>

                            {/* Motivo del retiro en 1 toque */}
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 ml-1">
                                    Motivo del retiro
                                </label>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                                    {RETIRO_REASONS.map(r => {
                                        const isActive = retiroReason === r.id;
                                        return (
                                            <button
                                                key={r.id}
                                                type="button"
                                                onClick={() => { triggerHaptic && triggerHaptic(); setRetiroReason(r.id); }}
                                                className={`py-2 px-2.5 min-h-[40px] rounded-xl text-[11px] font-black border transition-all active:scale-95 ${
                                                    isActive
                                                        ? 'bg-violet-600 text-white border-violet-600 shadow-xs'
                                                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-violet-300 dark:hover:border-violet-700'
                                                }`}
                                            >
                                                {r.label}
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Valoración */}
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 ml-1">
                                    Calcular valor usando
                                </label>
                                <div className="flex bg-slate-50 dark:bg-slate-800/40 p-1 rounded-2xl border border-slate-200/40 dark:border-slate-700/30">
                                    {[
                                        { key: 'costo', label: 'Precio de Costo', Icon: DollarSign },
                                        { key: 'venta', label: 'Precio de Venta', Icon: Tag }
                                    ].map(opt => (
                                        <button
                                            key={opt.key}
                                            type="button"
                                            onClick={() => { triggerHaptic && triggerHaptic(); setValoracion(opt.key); }}
                                            className={`flex-1 py-2.5 rounded-xl font-bold text-xs transition-all flex items-center justify-center gap-1.5 ${
                                                valoracion === opt.key
                                                    ? 'bg-white dark:bg-slate-700 text-violet-600 dark:text-violet-400 shadow-sm font-black'
                                                    : 'text-slate-500 hover:text-slate-700 dark:hover:text-slate-200'
                                            }`}
                                        >
                                            <opt.Icon size={13} />
                                            {opt.label}
                                        </button>
                                    ))}
                                </div>
                                {valoracion === 'costo' && (
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-1 ml-1">
                                        Recomendado · Refleja el costo real de la mercancía retirada
                                    </p>
                                )}
                            </div>

                            {/* Buscador a todo lo ancho (1 sola columna) */}
                            <div className="relative">
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 ml-1">
                                    Buscar Producto
                                </label>
                                <div className="relative">
                                    <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                                    <input
                                        ref={productSearchRef}
                                        type="text"
                                        value={productSearch}
                                        onChange={e => { setProductSearch(e.target.value); setShowResults(true); }}
                                        onKeyDown={handleProductSearchKeyDown}
                                        onFocus={() => setShowResults(true)}
                                        placeholder="Escribe el nombre o escanea el código de barras (Enter)..."
                                        className="w-full pl-10 pr-4 py-3 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-800 dark:text-white text-sm transition-all focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                                    />
                                </div>

                                {/* Resultados dropdown */}
                                {showResults && searchResults.length > 0 && (
                                    <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 overflow-hidden max-h-56 overflow-y-auto">
                                        {searchResults.map(p => (
                                            <button
                                                key={p.id}
                                                type="button"
                                                onClick={() => addProductToList(p)}
                                                className="w-full flex items-center justify-between px-4 py-2.5 hover:bg-violet-50 dark:hover:bg-violet-950/20 transition-colors text-left"
                                            >
                                                <div className="min-w-0 pr-2">
                                                    <p className="text-xs font-black text-slate-800 dark:text-white leading-tight truncate">{p.name}</p>
                                                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                                                        Disponible: {p.stock ?? 0} ·{' '}
                                                        Costo ${(p.costUsd || 0).toFixed(2)} ·{' '}
                                                        Precio ${(p.priceUsd || 0).toFixed(2)}
                                                    </p>
                                                </div>
                                                <Plus size={16} className="text-violet-500 shrink-0 ml-2" />
                                            </button>
                                        ))}
                                    </div>
                                )}

                                {showResults && productSearch.length >= 2 && searchResults.length === 0 && (
                                    <div className="absolute top-full left-0 right-0 mt-1 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-xl z-50 px-4 py-3 text-xs font-bold text-slate-400">
                                        Sin resultados para "{productSearch}"
                                    </div>
                                )}
                            </div>

                            {/* Productos seleccionados a todo lo ancho */}
                            <div className="space-y-2">
                                <div className="flex items-center justify-between ml-1">
                                    <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider">
                                        Productos a Retirar {selectedItems.length > 0 && `(${selectedItems.length})`}
                                    </label>
                                    {selectedItems.length > 0 && !hasGranelSelected && (
                                        <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                            {autoconsumoTotalUnits} {autoconsumoTotalUnits === 1 ? 'unidad' : 'unidades'}
                                        </span>
                                    )}
                                </div>

                                {selectedItems.length === 0 ? (
                                    <div className="flex flex-col items-center justify-center py-6 rounded-2xl border-2 border-dashed border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400">
                                        <ShoppingBag size={20} className="mb-1.5 opacity-40" />
                                        <p className="text-xs font-bold">Busca y selecciona los productos que vas a retirar</p>
                                    </div>
                                ) : (
                                    <>
                                        {/* Alerta agregada si hay productos sin costo cargado */}
                                        {missingCostWithSaleCount > 0 && (
                                            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                                                <div className="flex items-center gap-2 min-w-0">
                                                    <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 shrink-0" />
                                                    <p className="text-[11px] font-bold text-amber-800 dark:text-amber-200 leading-snug">
                                                        {missingCostWithSaleCount === 1
                                                            ? '1 producto no tiene costo cargado y suma $0.00.'
                                                            : `${missingCostWithSaleCount} productos no tienen costo cargado y suman $0.00.`}
                                                    </p>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={applySalePriceToAllMissingCost}
                                                    className="px-2.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-black transition-colors active:scale-95 shrink-0"
                                                >
                                                    Usar precio venta
                                                </button>
                                            </div>
                                        )}

                                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1 custom-scrollbar">
                                            {selectedItems.map(item => {
                                                const unitPrice = getItemUnitPrice(item);
                                                const subtotal = mulR(unitPrice, item.qty);
                                                const exceedsStock = item.qty > (item.stock ?? 0);
                                                const missingCost = valoracion === 'costo' && (item.costUsd || 0) <= 0;
                                                const hasSalePrice = (item.priceUsd || 0) > 0;
                                                return (
                                                    <div key={item.id} className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-violet-50/50 dark:bg-violet-950/20 border border-violet-100 dark:border-violet-900/30">
                                                        <div className="flex-1 min-w-0">
                                                            <p className="text-xs font-black text-slate-800 dark:text-white leading-snug break-words">
                                                                {item.name}
                                                            </p>
                                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                                                                <span className="text-[11px] font-bold text-violet-700 dark:text-violet-300">
                                                                    ${unitPrice.toFixed(2)} c/u · <span className="font-black">${subtotal.toFixed(2)}</span>
                                                                </span>
                                                                {missingCost && hasSalePrice && !item.useSalePriceFallback && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleItemSaleFallback(item.id)}
                                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-200 text-[10px] font-black hover:bg-amber-200 dark:hover:bg-amber-900/60 transition-colors"
                                                                    >
                                                                        Sin costo · Usar venta (${item.priceUsd.toFixed(2)})
                                                                    </button>
                                                                )}
                                                                {missingCost && hasSalePrice && item.useSalePriceFallback && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => toggleItemSaleFallback(item.id)}
                                                                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-violet-100 dark:bg-violet-900/50 text-violet-700 dark:text-violet-300 text-[10px] font-bold hover:bg-violet-200 dark:hover:bg-violet-900/70 transition-colors"
                                                                    >
                                                                        Usando precio venta · Volver a $0
                                                                    </button>
                                                                )}
                                                                {missingCost && !hasSalePrice && (
                                                                    <span className="text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                                                        Sin costo ni precio cargado
                                                                    </span>
                                                                )}
                                                            </div>
                                                            {exceedsStock && (
                                                                <p className="text-[11px] font-bold text-amber-700 dark:text-amber-300 mt-1 flex items-center gap-1">
                                                                    <AlertTriangle size={12} className="shrink-0" />
                                                                    Supera disponible ({item.stock ?? 0})
                                                                </p>
                                                            )}
                                                        </div>

                                                        {/* Controles de cantidad editables con protección anti-toque accidental */}
                                                        <div className="flex items-center gap-1.5 shrink-0">
                                                            {(item.isGranel ? item.qty <= 0.5 : item.qty <= 1) ? (
                                                                <button
                                                                    type="button"
                                                                    aria-label="Quitar producto"
                                                                    title="Quitar producto"
                                                                    onClick={() => removeItem(item.id)}
                                                                    className="w-11 h-11 rounded-full bg-white dark:bg-slate-700 border border-red-200 dark:border-red-900/50 text-red-500 flex items-center justify-center hover:bg-red-50 dark:hover:bg-red-950/30 active:scale-95 transition-all"
                                                                >
                                                                    <Trash2 size={15} />
                                                                </button>
                                                            ) : (
                                                                <button
                                                                    type="button"
                                                                    aria-label="Restar cantidad"
                                                                    onClick={() => updateItemQty(item.id, -1)}
                                                                    className="w-11 h-11 rounded-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center hover:bg-violet-50 dark:hover:bg-violet-900/20 active:scale-95 transition-all"
                                                                >
                                                                    <Minus size={14} />
                                                                </button>
                                                            )}
                                                            <div className="relative flex items-center">
                                                                <input
                                                                    type="text"
                                                                    inputMode={item.isGranel ? 'decimal' : 'numeric'}
                                                                    aria-label={`Cantidad de ${item.name}`}
                                                                    value={item.qtyInput ?? String(item.qty)}
                                                                    onChange={(e) => handleItemQtyInputChange(item.id, e.target.value)}
                                                                    onBlur={() => handleItemQtyInputBlur(item.id)}
                                                                    onFocus={(e) => e.target.select()}
                                                                    className={`${item.isGranel ? 'w-14 pr-5' : 'w-11'} h-10 text-center text-xs font-black rounded-xl border border-violet-200/80 dark:border-violet-800/60 bg-white dark:bg-slate-800 text-slate-800 dark:text-white focus:outline-none focus:ring-2 focus:ring-violet-500`}
                                                                />
                                                                {item.isGranel && (
                                                                    <span className="pointer-events-none absolute right-1.5 text-[10px] font-bold text-slate-400">
                                                                        {item.unitLabel}
                                                                    </span>
                                                                )}
                                                            </div>
                                                            <button
                                                                type="button"
                                                                aria-label="Sumar cantidad"
                                                                onClick={() => updateItemQty(item.id, 1)}
                                                                className="w-11 h-11 rounded-full bg-white dark:bg-slate-700 border border-slate-200 dark:border-slate-600 flex items-center justify-center hover:bg-violet-50 dark:hover:bg-violet-900/20 active:scale-95 transition-all"
                                                            >
                                                                <Plus size={14} />
                                                            </button>
                                                            {(item.isGranel ? item.qty > 0.5 : item.qty > 1) && (
                                                                <button
                                                                    type="button"
                                                                    aria-label="Quitar producto"
                                                                    title="Quitar producto"
                                                                    onClick={() => removeItem(item.id)}
                                                                    className="ml-1.5 pl-1.5 border-l border-violet-200/70 dark:border-violet-800/50 w-10 h-11 flex items-center justify-center text-slate-400 hover:text-red-500 active:scale-95 transition-all"
                                                                >
                                                                    <X size={16} />
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        {/* Total del retiro */}
                                        <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-violet-500/10 border border-violet-200/60 dark:border-violet-800/40">
                                            <span className="text-xs font-black text-violet-800 dark:text-violet-200">Total a descontar</span>
                                            <div className="text-right">
                                                <span className="text-base font-black text-violet-700 dark:text-violet-300">
                                                    ${autoconsumoTotalUsd.toFixed(2)} USD
                                                </span>
                                                {bcvRate > 0 && (
                                                    <p className="text-[11px] font-bold text-violet-600 dark:text-violet-400 mt-0.5">
                                                        Bs {autoconsumoTotalBs.toFixed(2)}
                                                    </p>
                                                )}
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>

                            {/* Nota opcional */}
                            <div>
                                <label className="block text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase tracking-wider mb-1.5 ml-1">
                                    Nota (Opcional)
                                </label>
                                <input
                                    type="text"
                                    value={note}
                                    onChange={(e) => setNote(e.target.value)}
                                    placeholder={selectedReasonMeta.noteHint}
                                    className="w-full px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-800 dark:text-white text-sm transition-all focus:outline-none focus:ring-2 focus:ring-violet-500 focus:border-transparent"
                                />
                            </div>
                        </div>
                    ) : (
                        /* ════════════════════════════════════════
                            MODO GASTO NORMAL
                        ════════════════════════════════════════ */
                        <>
                            {/* Description + Atajos rápidos de 1 toque */}
                            <div>
                                <div className="flex flex-wrap items-center justify-between gap-2 mb-1 ml-1">
                                    <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                        Descripción / Concepto
                                    </label>
                                    <div className="flex flex-wrap items-center gap-1.5">
                                        {QUICK_EXPENSE_CHIPS.map((chip) => {
                                            const isChipActive = description === chip.description && category === chip.category;
                                            return (
                                                <button
                                                    key={chip.label}
                                                    type="button"
                                                    onClick={() => {
                                                        triggerHaptic && triggerHaptic();
                                                        setDescription(chip.description);
                                                        setCategory(chip.category);
                                                    }}
                                                    className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition-all active:scale-95 ${
                                                        isChipActive
                                                            ? 'bg-brand text-white border-brand shadow-xs'
                                                            : 'bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-brand/50 hover:text-brand'
                                                    }`}
                                                >
                                                    {chip.label}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                                <input
                                    type="text"
                                    value={description}
                                    onChange={(e) => setDescription(e.target.value)}
                                    placeholder="Ej. Compra de bolsas, bombillo, refresco..."
                                    className="w-full px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-800 dark:text-white text-sm transition-all focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent focus:bg-white dark:focus:bg-slate-800"
                                    required
                                />
                            </div>

                            {/* Category Selector (compacto para no empujar el botón principal fuera de vista) */}
                            <div>
                                <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 ml-1">
                                    Categoría del Gasto
                                </label>
                                <div className="grid grid-cols-3 gap-1.5">
                                    {SELECTABLE_CATEGORIES.map((key) => {
                                        const meta = CATEGORY_META[key];
                                        const IconComponent = meta.icon;
                                        const isSelected = category === key;
                                        return (
                                            <button
                                                key={key}
                                                type="button"
                                                onClick={() => { triggerHaptic && triggerHaptic(); setCategory(key); }}
                                                className={`py-2 px-2 rounded-2xl border text-center transition-all flex items-center justify-center gap-2 min-h-[44px] active:scale-95 ${
                                                    isSelected
                                                        ? `${meta.activeClass} shadow-inner`
                                                        : `border-slate-200/70 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 ${meta.hoverClass}`
                                                }`}
                                            >
                                                <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                                                    isSelected ? 'bg-white/90 dark:bg-slate-950/20' : meta.bgIcon
                                                }`}>
                                                    <IconComponent size={15} className={isSelected ? 'text-current' : meta.iconColor} />
                                                </div>
                                                <span className="text-[11px] font-black tracking-tight truncate">{meta.label}</span>
                                            </button>
                                        );
                                    })}
                                </div>
                            </div>

                            {/* Moneda + Monto agrupados de forma compacta */}
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                {/* Currency Chips */}
                                <div>
                                    <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 ml-1">
                                        Moneda de Pago
                                    </label>
                                    <div className="flex bg-slate-100/80 dark:bg-slate-800/60 p-1 rounded-2xl border border-slate-200/40 dark:border-slate-700/30 min-h-[46px]">
                                        <button type="button" onClick={() => { triggerHaptic && triggerHaptic(); setCurrency('USD'); }}
                                            className={`flex-1 py-2 rounded-xl font-bold text-xs transition-all ${currency === 'USD' ? 'bg-white dark:bg-slate-700 text-brand shadow-sm font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'}`}>
                                            $ USD
                                        </button>
                                        <button type="button" onClick={() => { triggerHaptic && triggerHaptic(); setCurrency('BS'); }}
                                            className={`flex-1 py-2 rounded-xl font-bold text-xs transition-all ${currency === 'BS' ? 'bg-white dark:bg-slate-700 text-brand shadow-sm font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'}`}>
                                            Bs Bolívares
                                        </button>
                                        {copEnabled && (
                                            <button type="button" onClick={() => { triggerHaptic && triggerHaptic(); setCurrency('COP'); }}
                                                className={`flex-1 py-2 rounded-xl font-bold text-xs transition-all ${currency === 'COP' ? 'bg-white dark:bg-slate-700 text-brand shadow-sm font-black' : 'text-slate-600 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white'}`}>
                                                $ COP
                                            </button>
                                        )}
                                    </div>
                                </div>

                                {/* Amount Input */}
                                <div>
                                    <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 ml-1">
                                        Monto del Gasto
                                    </label>
                                    <div className="relative">
                                        <input
                                            type="text"
                                            inputMode="decimal"
                                            value={amount}
                                            onChange={handleAmountChange}
                                            onFocus={(e) => {
                                                e.target.select();
                                                if (amount === '0' || amount === '0.00') setAmount('');
                                            }}
                                            placeholder="0.00"
                                            className="w-full px-4 py-2.5 pr-14 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-800 dark:text-white text-base font-black transition-all focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent focus:bg-white dark:focus:bg-slate-800"
                                            required
                                        />
                                        <span className="absolute right-4 top-1/2 -translate-y-1/2 font-black text-slate-500 dark:text-slate-400 text-xs tracking-wider">
                                            {currency}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {parsedAmount > 0 && (
                                <div className="px-3.5 py-2.5 rounded-2xl bg-amber-500/5 dark:bg-amber-400/5 border border-amber-200/50 dark:border-amber-900/30 flex flex-wrap items-center gap-x-4 gap-y-1">
                                    <div className="flex items-center gap-1 text-[11px] font-black text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                                        <Info size={12} />
                                        <span>Equivale a:</span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3 text-xs font-black text-slate-700 dark:text-slate-300">
                                        {currency !== 'USD' && <span>$ {equivalentUsd.toFixed(2)} USD</span>}
                                        {currency !== 'BS'  && <span>Bs {equivalentBs.toFixed(2)}</span>}
                                        {copEnabled && currency !== 'COP' && <span>{equivalentCop.toLocaleString('es-CO', { style: 'currency', currency: 'COP', minimumFractionDigits: 0 })} COP</span>}
                                    </div>
                                </div>
                            )}

                            {/* Payment Method Selector */}
                            <div>
                                <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 ml-1">
                                    Método de Caja / Origen
                                </label>
                                {loadingMethods ? (
                                    <div className="h-12 bg-slate-100 dark:bg-slate-800 animate-pulse rounded-2xl" />
                                ) : filteredMethods.length > 0 ? (
                                    <CustomSelect
                                        value={selectedMethodId}
                                        onChange={setSelectedMethodId}
                                        options={methodOptions}
                                        openUp={true}
                                        placeholder="Seleccionar origen de caja..."
                                        className="w-full font-black text-sm"
                                        buttonClassName="border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50"
                                    />
                                ) : (
                                    <div className="p-3 rounded-2xl bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900/30 flex items-start gap-2">
                                        <AlertCircle size={16} className="text-red-500 mt-0.5 shrink-0" />
                                        <span className="text-xs font-bold text-red-600 dark:text-red-400">
                                            No hay métodos de pago habilitados en {currency}. Por favor, configúralos en Ajustes.
                                        </span>
                                    </div>
                                )}
                                {availableCashInfo && (
                                    availableCashInfo.exceeds ? (
                                        <div className="mt-2 flex items-start gap-2 p-2.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
                                            <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                                            <p className="text-[11px] font-bold text-amber-800 dark:text-amber-200 leading-snug">
                                                Este gasto supera el efectivo en gaveta ({availableCashInfo.label}). Revisa si salió de otro método o guarda si igual deseas anotarlo.
                                            </p>
                                        </div>
                                    ) : (
                                        <p className="mt-1.5 ml-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                                            Disponible en gaveta: <span className="font-black text-slate-700 dark:text-slate-200">{availableCashInfo.label}</span>
                                        </p>
                                    )
                                )}
                            </div>

                            {/* Nota opcional colapsable para mantener el botón siempre a la vista */}
                            {!showNoteField && !note ? (
                                <button
                                    type="button"
                                    onClick={() => setShowNoteField(true)}
                                    className="inline-flex items-center gap-1.5 text-xs font-bold text-brand hover:underline px-1 py-1"
                                >
                                    <Plus size={14} />
                                    Agregar nota o número de factura (opcional)
                                </button>
                            ) : (
                                <div>
                                    <label className="block text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider mb-1 ml-1">
                                        Nota / Observación (Opcional)
                                    </label>
                                    <input
                                        type="text"
                                        value={note}
                                        onChange={(e) => setNote(e.target.value)}
                                        placeholder="Ej. Factura #4012, para mantenimiento..."
                                        className="w-full px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-800/50 text-slate-800 dark:text-white text-sm transition-all focus:outline-none focus:ring-2 focus:ring-brand focus:border-transparent focus:bg-white dark:focus:bg-slate-800"
                                    />
                                </div>
                            )}
                        </>
                    )}

                    {/* Pie fijo: guía de qué falta + opción seguir anotando + botón principal */}
                    <div className="sticky bottom-0 -mx-4 sm:-mx-6 px-4 sm:px-6 pt-2.5 pb-1 bg-white/95 dark:bg-slate-900/95 backdrop-blur-sm border-t border-slate-100 dark:border-slate-800/80 z-20 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="inline-flex items-center gap-2 cursor-pointer select-none min-h-[36px]">
                                <input
                                    type="checkbox"
                                    checked={keepOpen}
                                    onChange={(e) => setKeepOpen(e.target.checked)}
                                    className="w-4 h-4 rounded border-slate-300 text-brand focus:ring-brand"
                                />
                                <span className="text-xs font-bold text-slate-600 dark:text-slate-300">
                                    Seguir anotando otro al guardar
                                </span>
                            </label>
                            {isSubmitDisabled && disabledReason && (
                                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    {disabledReason}
                                </p>
                            )}
                        </div>
                        <button
                            type="submit"
                            disabled={isSubmitDisabled}
                            className={`w-full py-3.5 rounded-2xl font-black text-sm flex items-center justify-center gap-2 transition-all duration-200 shadow-md ${
                                isSubmitDisabled
                                    ? 'bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400 cursor-not-allowed shadow-none'
                                    : isAutoconsumo
                                        ? 'bg-gradient-to-r from-violet-500 to-purple-600 text-white shadow-violet-500/10 hover:shadow-lg hover:shadow-violet-500/20 hover:brightness-105 active:scale-95'
                                        : 'bg-gradient-to-r from-red-500 to-rose-600 text-white shadow-red-500/10 hover:shadow-lg hover:shadow-red-500/20 hover:brightness-105 active:scale-95'
                            }`}
                        >
                            {isAutoconsumo ? <ShoppingBag size={16} strokeWidth={3} /> : <TrendingDown size={16} strokeWidth={3} />}
                            {submitLabel}
                        </button>
                    </div>
                </form>
            ) : (
                /* ════════════════════════════════════════
                    TAB HISTORIAL
                ════════════════════════════════════════ */
                <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div className="flex justify-between items-center bg-slate-50/90 dark:bg-slate-800/50 px-4 py-3 rounded-2xl border border-slate-200/60 dark:border-slate-700 font-display">
                            <div>
                                <span className="text-xs font-bold text-slate-600 dark:text-slate-300 block">Salidas de dinero hoy</span>
                                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Caja y bancos</span>
                            </div>
                            <span className="text-base font-black text-red-600 dark:text-red-400">
                                $ {todayCashExpensesUsd.toFixed(2)}
                            </span>
                        </div>
                        <div className="flex justify-between items-center bg-violet-50/60 dark:bg-violet-950/20 px-4 py-3 rounded-2xl border border-violet-200/60 dark:border-violet-900/40 font-display">
                            <div>
                                <span className="text-xs font-bold text-violet-800 dark:text-violet-200 block">Retiros de mercancía</span>
                                <span className="text-[11px] font-medium text-violet-600 dark:text-violet-400">Solo inventario</span>
                            </div>
                            <span className="text-base font-black text-violet-700 dark:text-violet-300">
                                $ {todayAutoconsumoUsd.toFixed(2)}
                            </span>
                        </div>
                    </div>

                    {todayExpenses.length === 0 ? (
                        <div className="text-center py-16 text-slate-500 dark:text-slate-400">
                            <Calendar size={36} className="mx-auto mb-2.5 text-slate-300 dark:text-slate-700" />
                            <p className="text-xs font-bold">No se han registrado gastos hoy</p>
                        </div>
                    ) : (
                        <div className="space-y-2.5 max-h-[45vh] overflow-y-auto pr-1 custom-scrollbar">
                            {todayExpenses.map(g => {
                                const isAutoconsumoRecord = g.isAutoconsumo === true;
                                const isStaffGoods = g.isPayroll === true && isAutoconsumoRecord;
                                const metaKey = isStaffGoods
                                    ? 'mercancia_personal'
                                    : (g.isPayroll === true ? 'nomina' : (isAutoconsumoRecord ? 'autoconsumo' : g.category));
                                const meta = CATEGORY_META[metaKey] || CATEGORY_META.otros;
                                const IconComponent = meta.icon;
                                const isVoided = g.status === 'ANULADA';
                                const timeLabel = g.timestamp
                                    ? new Date(g.timestamp).toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit' })
                                    : '';
                                const actorLabel = g.actor && g.actor !== 'Sin sesión' ? g.actor : '';
                                const formattedAmount = () => {
                                    if (g.payments && g.payments.length > 0) {
                                        const p = g.payments[0];
                                        if (p.methodId === 'autoconsumo') return `$ ${Math.abs(g.totalUsd || 0).toFixed(2)}`;
                                        if (p.currency === 'USD') return `$ ${Math.abs(p.amountUsd).toFixed(2)}`;
                                        if (p.currency === 'BS')  return `Bs ${Math.abs(p.amountBs).toFixed(2)}`;
                                        if (p.currency === 'COP') return `$ ${Math.abs(p.amountCop).toLocaleString('es-CO')} COP`;
                                    }
                                    return `$ ${Math.abs(g.totalUsd || 0).toFixed(2)}`;
                                };

                                return (
                                    <div
                                        key={g.id}
                                        className={`p-3.5 rounded-2xl border flex items-center justify-between gap-2 transition-all ${
                                            isVoided
                                                ? 'bg-slate-50/40 dark:bg-slate-900/30 border-slate-200/60 dark:border-slate-900 opacity-60 line-through'
                                                : g.cajaCerrada
                                                    ? 'bg-slate-50 dark:bg-slate-800/50 border-slate-200/60 dark:border-slate-800/80'
                                                    : isAutoconsumoRecord
                                                        ? 'bg-violet-50/50 dark:bg-violet-950/10 border-violet-200/60 dark:border-violet-900/30 shadow-sm'
                                                        : 'bg-white dark:bg-slate-900 border-slate-200/70 dark:border-slate-800/80 shadow-sm hover:border-slate-300 dark:hover:border-slate-700'
                                        }`}
                                    >
                                        <div className="flex items-center gap-3 min-w-0">
                                            <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                                                isVoided ? 'bg-slate-100 dark:bg-slate-800 text-slate-400' : meta.bgIcon
                                            }`}>
                                                <IconComponent size={18} className={isVoided ? 'text-slate-400' : meta.iconColor} />
                                            </div>
                                            <div className="text-left min-w-0">
                                                <div className="text-xs font-black text-slate-800 dark:text-white leading-tight truncate">
                                                    {g.description}
                                                </div>
                                                <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                                    <span>{isAutoconsumoRecord && g.retiroReasonLabel ? g.retiroReasonLabel : meta.label}</span>
                                                    {isAutoconsumoRecord && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="text-violet-600 dark:text-violet-400">Sin impacto en caja</span>
                                                        </>
                                                    )}
                                                    {!isAutoconsumoRecord && (() => {
                                                        const PaymentIcon = getPaymentIcon(g.paymentMethod) || CreditCard;
                                                        return (
                                                            <>
                                                                <span>·</span>
                                                                <span className="inline-flex items-center gap-1">
                                                                    <PaymentIcon size={11} className="shrink-0" />
                                                                    {getPaymentLabel(g.paymentMethod) || g.paymentMethod}
                                                                </span>
                                                            </>
                                                        );
                                                    })()}
                                                    {timeLabel && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="inline-flex items-center gap-0.5">
                                                                <Clock size={10} className="shrink-0" />
                                                                {timeLabel}
                                                            </span>
                                                        </>
                                                    )}
                                                    {actorLabel && (
                                                        <>
                                                            <span>·</span>
                                                            <span>{actorLabel}</span>
                                                        </>
                                                    )}
                                                    {g.note && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="italic font-medium">"{g.note}"</span>
                                                        </>
                                                    )}
                                                </div>
                                                {g.isPayroll === true && !isVoided && (
                                                    <span className="inline-block mt-1 text-[10px] font-bold text-teal-700 dark:text-teal-300 bg-teal-50 dark:bg-teal-950/40 px-2 py-0.5 rounded-full">
                                                        Se anula en Gestión › Nómina
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                            <span className={`text-xs font-black font-display shrink-0 ${isVoided ? 'text-slate-400' : isAutoconsumoRecord ? 'text-violet-600 dark:text-violet-400' : 'text-red-600 dark:text-red-400'}`}>
                                                -{formattedAmount()}
                                            </span>

                                            {!isVoided && !g.cajaCerrada && !g.isPayroll && canDeleteGasto && (
                                                <button
                                                    type="button"
                                                    onClick={() => setGastoToVoid(g)}
                                                    className="w-11 h-11 text-slate-500 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-950/20 rounded-full flex items-center justify-center transition-colors active:scale-95"
                                                    title={isAutoconsumoRecord ? 'Anular y devolver mercancía' : 'Anular gasto'}
                                                    aria-label={isAutoconsumoRecord ? 'Anular y devolver mercancía' : 'Anular gasto'}
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                            {isVoided && (
                                                <span className="text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-black px-2 py-0.5 rounded-md">
                                                    ANULADA
                                                </span>
                                            )}
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Modal de Confirmación de Anulación (Reemplaza a window.confirm — Regla 15) */}
            {gastoToVoid && (
                <div className="fixed inset-0 z-[300] bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full shadow-2xl text-center animate-in zoom-in-95 duration-200">
                        <div className="w-12 h-12 rounded-2xl bg-red-100 dark:bg-red-950/30 text-red-500 flex items-center justify-center mx-auto mb-4">
                            <Trash2 size={24} />
                        </div>
                        <h3 className="text-base font-black text-slate-800 dark:text-white mb-1">
                            {gastoToVoid.isAutoconsumo ? '¿Anular este retiro?' : '¿Anular este gasto?'}
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mb-6 leading-relaxed">
                            {gastoToVoid.isAutoconsumo
                                ? 'La mercancía retirada será devuelta automáticamente al inventario.'
                                : 'Esta acción revertirá el egreso de la caja.'}
                        </p>
                        <div className="flex gap-3">
                            <button
                                onClick={() => setGastoToVoid(null)}
                                className="flex-1 py-2.5 rounded-xl font-bold text-xs bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition-colors"
                            >
                                Cancelar
                            </button>
                            <button
                                onClick={async () => {
                                    await anularGasto(gastoToVoid.id);
                                    setGastoToVoid(null);
                                }}
                                className="flex-1 py-2.5 rounded-xl font-bold text-xs bg-red-500 hover:bg-red-600 text-white shadow-md shadow-red-500/20 active:scale-95 transition-all"
                            >
                                Sí, Anular
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </Modal>
    );
}
