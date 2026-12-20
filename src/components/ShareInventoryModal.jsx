import { useEffect, useRef, useState } from 'react';
import localforage from 'localforage';
import {
    AlertTriangle, Check, CheckCircle2, Copy, Database, Download, FileUp,
    KeyRound, Loader2, MessageCircle, Package, Settings2, Share2, ShoppingBag, Users, X,
} from 'lucide-react';
import { storageService } from '../utils/storageService';
import { markBackupExported } from '../utils/backupReminder';
import { isNubeAccountsEnabled, getDeviceClient } from '../nube/nubeSupabase';
import { ensureDeviceSession, getDeviceStatus } from '../nube/accountService';
import { readMemberSession } from '../nube/memberSession';
import { backupHasLedger, importBackupToCloud, importInitialBalances, importInitialStock } from '../nube/importBackup';
import {
    compressJsonToBlob,
    fetchSharedPayloadByCode,
    formatBytesLabel,
    formatShareCodeInput,
    isValidShareCodeInput,
    readSharedFileToJson,
    uploadSharedPayloadByCode,
} from '../utils/shareTransfer';

// BACKUP-005: al restaurar en modo local se activa la bandera de re-sincronización.
const BACKUP_IMPORTED_FLAG = 'pda_backup_imported_flag';

const SHARE_GROUPS = [
    {
        id: 'inventory',
        label: 'Inventario',
        desc: 'Productos y categorías',
        Icon: Package,
        idbKeys: ['bodega_products_v1', 'my_categories_v1'],
        countKey: 'bodega_products_v1',
        lsKeys: [],
    },
    {
        id: 'customers',
        label: 'Clientes',
        desc: 'Clientes y proveedores',
        Icon: Users,
        idbKeys: ['bodega_customers_v1', 'bodega_suppliers_v1', 'bodega_supplier_invoices_v1'],
        countKey: 'bodega_customers_v1',
        lsKeys: [],
    },
    {
        id: 'sales',
        label: 'Historial de Ventas',
        desc: 'Todas las transacciones',
        Icon: ShoppingBag,
        idbKeys: ['bodega_sales_v1', 'bodega_accounts_v2', 'abasto_audit_log_v1'],
        countKey: 'bodega_sales_v1',
        lsKeys: [],
    },
    {
        id: 'config',
        label: 'Configuración',
        desc: 'Ajustes y métodos de pago',
        Icon: Settings2,
        idbKeys: ['bodega_payment_methods_v1'],
        countKey: null,
        lsKeys: [
            'business_name', 'business_rif', 'printer_paper_width',
            'allow_negative_stock', 'cop_enabled', 'auto_cop_enabled', 'tasa_cop',
            'bodega_use_auto_rate', 'bodega_custom_rate', 'bodega_inventory_view',
        ],
    },
];

const COLLECTION_LABELS = {
    products: 'productos',
    customers: 'clientes',
    suppliers: 'proveedores',
    payment_methods: 'métodos de pago',
    settings: 'categorías y ajustes',
    sales: 'ventas',
};

const RATE_LS_KEYS = new Set(['street_rate_bs', 'bodega_custom_rate', 'tasa_cop']);

/** Aplica ajustes de configuración del respaldo sin pisar la tasa activa con ceros ni vacíos. */
function applySafeLocalSettings(ls) {
    if (!ls || typeof ls !== 'object') return;
    for (const [key, value] of Object.entries(ls)) {
        if (value === undefined || value === null) continue;
        const str = String(value).trim();
        if (RATE_LS_KEYS.has(key)) {
            const num = Number(str);
            if (!Number.isFinite(num) || num <= 0) continue;
        }
        if (key === 'business_name' && !str) continue;
        localStorage.setItem(key, String(value));
    }
}

/** Traduce errores técnicos (SQL, JSON, red) a mensajes claros de mostrador. */
function friendlyTransferError(err, fallback = 'No se pudo completar la operación. Intenta de nuevo.') {
    const raw = String(err?.message || '').trim();
    if (!raw) return fallback;
    if (/function\s+.*does not exist|PGRST202|42883/i.test(raw)) {
        return 'No se pudo comunicar con la Caja Principal. Actualiza la Caja Principal o intenta de nuevo.';
    }
    if (/Failed to fetch|NetworkError|fetch failed|Load failed/i.test(raw)) {
        return 'No se pudo conectar con la Caja Principal. Revisa que esté encendida y en el mismo router.';
    }
    if (/Unexpected token|JSON\.parse|is not valid JSON/i.test(raw)) {
        return 'El archivo elegido no parece un respaldo válido de Precios al Día.';
    }
    return raw;
}

function formatCount(n) {
    return `${n} registro${n === 1 ? '' : 's'}`;
}

export default function ShareInventoryModal({
    isOpen,
    onClose,
    initialTab = 'export',
    deviceId = '',
    onBackupExported,
}) {
    const fileInputRef = useRef(null);
    const busyRef = useRef(false);
    const [tab, setTab] = useState(initialTab);
    const [importMethod, setImportMethod] = useState('code'); // 'code' | 'file'
    const [loading, setLoading] = useState(false);
    const [loadingAction, setLoadingAction] = useState(''); // 'file' | 'code' | 'import'
    const [progressMsg, setProgressMsg] = useState('');
    const [error, setError] = useState('');
    const [exportDone, setExportDone] = useState(null); // { mode: 'file'|'code', ... }
    const [importDone, setImportDone] = useState(null); // { products, customers, strippedPhotos, skippedOversize }
    const [copied, setCopied] = useState(false);
    const [importCode, setImportCode] = useState('');
    const [importPayload, setImportPayload] = useState(null);
    const [importSourceLabel, setImportSourceLabel] = useState('');
    const [includeStock, setIncludeStock] = useState(true);
    const [importIncludeStock, setImportIncludeStock] = useState(true);
    const [importIncludeBalances, setImportIncludeBalances] = useState(true);

    const [selected, setSelected] = useState({ inventory: true, customers: true, sales: true, config: true });
    const [counts, setCounts] = useState(null);

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        setTab(initialTab === 'import' ? 'import' : 'export');
        const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
        setImportMethod(offline ? 'file' : 'code');
        setExportDone(null);
        setImportDone(null);
        setCopied(false);
        setError('');
        setProgressMsg('');
        setImportCode('');
        setImportPayload(null);
        setImportSourceLabel('');
        setImportIncludeStock(true);
        setImportIncludeBalances(true);
        setCounts(null);
        busyRef.current = false;

        async function loadCounts() {
            const entries = await Promise.all(
                SHARE_GROUPS.map(async (g) => {
                    if (g.countKey) {
                        const data = await storageService.getItem(g.countKey, null);
                        return [g.id, Array.isArray(data) ? data.length : 0];
                    }
                    return [g.id, g.lsKeys.filter((k) => localStorage.getItem(k) !== null).length];
                })
            );
            if (!cancelled) setCounts(Object.fromEntries(entries));
        }
        loadCounts();
        return () => { cancelled = true; };
    }, [isOpen, initialTab]);

    if (!isOpen) return null;

    const nubeEnabled = isNubeAccountsEnabled();
    const memberSession = nubeEnabled ? readMemberSession() : null;
    const canImportInNube = !nubeEnabled || (Boolean(memberSession?.token) && ['dueno', 'administrador'].includes(memberSession.role));

    const toggleGroup = (id) => setSelected((prev) => ({ ...prev, [id]: !prev[id] }));

    const applyPreset = (preset) => {
        if (preset === 'all') {
            setSelected({ inventory: true, customers: true, sales: true, config: true });
            setIncludeStock(true);
        } else if (preset === 'catalog') {
            setSelected({ inventory: true, customers: false, sales: false, config: false });
        }
        setError('');
    };

    const isAllSelected = SHARE_GROUPS.every((g) => selected[g.id]);
    const isCatalogOnly = selected.inventory && !selected.customers && !selected.sales && !selected.config;

    const countsReady = counts !== null;
    const totalSelected = countsReady
        ? SHARE_GROUPS.filter((g) => selected[g.id]).reduce((sum, g) => sum + (counts[g.id] || 0), 0)
        : 0;
    const anyGroupSelected = Object.values(selected).some(Boolean);
    const hasNoDataToExport = countsReady && anyGroupSelected && totalSelected === 0;

    const buildSelectedPayload = async () => {
        const activeGroups = SHARE_GROUPS.filter((g) => selected[g.id]);
        if (activeGroups.length === 0) {
            throw new Error('Selecciona al menos un bloque de datos para exportar.');
        }
        const idb = {};
        const ls = {};
        for (const g of activeGroups) {
            for (const key of g.idbKeys) {
                const val = await storageService.getItem(key, null);
                if (val !== null) {
                    if (key === 'bodega_products_v1' && Array.isArray(val) && !includeStock) {
                        idb[key] = val.map((p) => ({ ...p, stock: 0 }));
                    } else {
                        idb[key] = val;
                    }
                }
            }
            for (const key of g.lsKeys) {
                const val = localStorage.getItem(key);
                if (val !== null) ls[key] = val;
            }
        }
        const now = new Date();
        return {
            now,
            activeGroups,
            payload: {
                version: '2.0',
                app: 'PreciosAlDia',
                timestamp: now.toISOString(),
                groups: activeGroups.map((g) => g.id),
                includeStock,
                data: { idb, ls },
            },
        };
    };

    const handleExportFile = async () => {
        if (!anyGroupSelected) {
            setError('Selecciona al menos un bloque de datos para exportar.');
            return;
        }
        if (hasNoDataToExport) {
            setError('Aún no tienes registros en los bloques elegidos.');
            return;
        }
        setLoading(true);
        setLoadingAction('file');
        setError('');
        setProgressMsg('Preparando archivo comprimido…');
        try {
            const { now, payload } = await buildSelectedPayload();
            const dateTag = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const { blob, ext } = await compressJsonToBlob(payload);
            const filename = `preciosaldia-respaldo-${dateTag}.${ext}`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 4000);

            await markBackupExported(now).catch(() => {});
            onBackupExported?.();

            setExportDone({
                mode: 'file',
                filename,
                sizeLabel: formatBytesLabel(blob.size),
                totalSelected,
            });
        } catch (err) {
            setError(err?.message || 'No se pudo generar el archivo.');
        } finally {
            setLoading(false);
            setLoadingAction('');
            setProgressMsg('');
        }
    };

    const handleExportCode = async () => {
        if (!anyGroupSelected) {
            setError('Selecciona al menos un bloque de datos para generar el código.');
            return;
        }
        if (hasNoDataToExport) {
            setError('Aún no tienes registros en los bloques elegidos.');
            return;
        }
        setLoading(true);
        setLoadingAction('code');
        setError('');
        setProgressMsg('Comprimiendo y generando código temporal…');
        try {
            const { payload } = await buildSelectedPayload();
            const result = await uploadSharedPayloadByCode(payload, {
                counts: counts || {},
                deviceId,
            });
            setExportDone({
                mode: 'code',
                code: result.code,
                expiresIn: result.expiresIn,
                sizeLabel: result.sizeLabel,
                totalSelected,
            });
        } catch (err) {
            setError(err?.message || 'No se pudo generar el código.');
        } finally {
            setLoading(false);
            setLoadingAction('');
            setProgressMsg('');
        }
    };

    const handleCopyCode = async () => {
        if (!exportDone?.code) return;
        try {
            await navigator.clipboard.writeText(exportDone.code);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
        } catch {
            setError('No se pudo copiar automáticamente. Cópialo manualmente.');
        }
    };

    const handleShareWhatsApp = () => {
        if (!exportDone?.code) return;
        const msg = `Código de Precios al Día para pasar datos: *${exportDone.code}* (válido 24 h). Abre Ajustes → Sistema → Restaurar / Recibir datos → Con código.`;
        window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
    };

    const handleLookupCode = async () => {
        if (!isValidShareCodeInput(importCode) || busyRef.current) return;
        busyRef.current = true;
        setLoading(true);
        setLoadingAction('import');
        setError('');
        setImportPayload(null);
        setImportDone(null);
        setProgressMsg('Buscando paquete con tu código…');
        try {
            const parsed = await fetchSharedPayloadByCode(importCode, { deviceId });
            setImportPayload(parsed);
            setImportIncludeStock(parsed?.includeStock !== false);
            setImportIncludeBalances(true);
            setImportSourceLabel(`Código ${importCode}`);
        } catch (err) {
            setError(friendlyTransferError(err, 'No se encontró ese código.'));
        } finally {
            busyRef.current = false;
            setLoading(false);
            setLoadingAction('');
            setProgressMsg('');
        }
    };

    const handleFileSelected = async (e) => {
        const file = e.target.files?.[0];
        if (!file || busyRef.current) return;
        busyRef.current = true;
        setLoading(true);
        setLoadingAction('import');
        setError('');
        setImportPayload(null);
        setImportDone(null);
        setImportSourceLabel(file.name || 'archivo');
        try {
            const parsed = await readSharedFileToJson(file);
            setImportPayload(parsed);
            setImportIncludeStock(parsed?.includeStock !== false);
            setImportIncludeBalances(true);
        } catch (err) {
            setError(friendlyTransferError(err, 'No se pudo leer el archivo seleccionado.'));
        } finally {
            busyRef.current = false;
            setLoading(false);
            setLoadingAction('');
            e.target.value = '';
        }
    };

    const confirmImport = async () => {
        if (!importPayload || busyRef.current) return;
        busyRef.current = true;
        setLoading(true);
        setLoadingAction('import');
        setError('');
        try {
            const rawIdb = importPayload.data?.idb || {};
            const ls = importPayload.data?.ls || {};
            const idb = { ...rawIdb };
            if (!importIncludeStock && Array.isArray(rawIdb.bodega_products_v1)) {
                idb.bodega_products_v1 = rawIdb.bodega_products_v1.map((p) => ({ ...p, stock: 0 }));
            }
            if (!importIncludeBalances && Array.isArray(rawIdb.bodega_customers_v1)) {
                idb.bodega_customers_v1 = rawIdb.bodega_customers_v1.map((c) => ({
                    ...c,
                    deuda: 0,
                    favor: 0,
                    saldo: 0,
                    balance: 0,
                    creditBalance: 0,
                    casheaDeuda: 0,
                }));
                delete idb.bodega_customer_ledger_v1;
            }
            const effectivePayload = {
                ...importPayload,
                includeStock: importIncludeStock,
                data: { idb, ls },
            };

            if (nubeEnabled) {
                const device = getDeviceClient();
                const session = readMemberSession();
                if (!session?.token || !['dueno', 'administrador'].includes(session.role)) {
                    throw new Error('Entra con tu PIN de dueño o administrador para importar datos a la Caja Principal.');
                }

                setProgressMsg('Conectando con la Caja Principal…');
                const deviceUserId = await ensureDeviceSession(device);
                const statusData = await getDeviceStatus(device, deviceUserId);
                const accountId = statusData?.account?.id || statusData?.device?.account_id;
                const sedeId = statusData?.device?.sede_id ?? null;
                if (!accountId) {
                    throw new Error('No se encontró la cuenta activa en la Caja Principal. Revisa la conexión e intenta de nuevo.');
                }

                setProgressMsg('Cargando catálogo y registros en la Caja Principal…');
                const stats = { strippedPhotos: 0, skippedOversize: 0 };
                const uploaded = await importBackupToCloud(device, effectivePayload, {
                    session: session.token,
                    // Las ventas de cada caja viajan por su propio canal de caja (no se duplican aquí).
                    exclude: ['bodega_sales_v1'],
                    stats,
                    onProgress: ({ collection, done, total }) => {
                        setProgressMsg(`Cargando ${COLLECTION_LABELS[collection] || collection}: ${done} de ${total}…`);
                    },
                });

                if (Array.isArray(idb.bodega_products_v1) && idb.bodega_products_v1.length > 0) {
                    setProgressMsg(importIncludeStock ? 'Cargando cantidades en la Caja Principal…' : 'Inicializando cantidades en 0…');
                    await importInitialStock(device, effectivePayload, {
                        accountId,
                        sedeId,
                        session: session.token,
                    });
                }

                if (importIncludeBalances && Array.isArray(idb.bodega_customers_v1) && idb.bodega_customers_v1.length > 0 && !backupHasLedger(effectivePayload)) {
                    setProgressMsg('Cargando saldos de clientes…');
                    await importInitialBalances(device, effectivePayload, {
                        accountId,
                        session: session.token,
                    });
                }

                applySafeLocalSettings(ls);

                setProgressMsg('');
                setImportDone({
                    products: uploaded.products ?? (Array.isArray(idb.bodega_products_v1) ? idb.bodega_products_v1.length : 0),
                    customers: uploaded.customers ?? (Array.isArray(idb.bodega_customers_v1) ? idb.bodega_customers_v1.length : 0),
                    strippedPhotos: stats.strippedPhotos,
                    skippedOversize: stats.skippedOversize,
                });
                busyRef.current = false;
                setLoading(false);
                setLoadingAction('');
                return;
            }

            // Modo local independiente (sin Caja Principal)
            for (const [key, value] of Object.entries(idb)) {
                await localforage.setItem(key, value);
            }
            applySafeLocalSettings(ls);
            localStorage.setItem(BACKUP_IMPORTED_FLAG, 'true');
            localStorage.setItem('pda_check_dups_after_import', 'true');
            setProgressMsg('');
            setImportDone({
                products: Array.isArray(idb.bodega_products_v1) ? idb.bodega_products_v1.length : 0,
                customers: Array.isArray(idb.bodega_customers_v1) ? idb.bodega_customers_v1.length : 0,
                strippedPhotos: 0,
                skippedOversize: 0,
            });
            busyRef.current = false;
            setLoading(false);
            setLoadingAction('');
        } catch (err) {
            setError(friendlyTransferError(err, 'No se pudieron cargar los datos. Revisa la conexión e intenta de nuevo.'));
            busyRef.current = false;
            setLoading(false);
            setLoadingAction('');
            setProgressMsg('');
        }
    };

    const handleClose = () => {
        if (loading) return;
        if (importDone) {
            window.location.reload();
            return;
        }
        setExportDone(null);
        setImportDone(null);
        setCopied(false);
        setError('');
        setProgressMsg('');
        setImportCode('');
        setImportPayload(null);
        setImportSourceLabel('');
        onClose();
    };

    const importSummary = importPayload ? (() => {
        const idb = importPayload.data?.idb || {};
        const ls = importPayload.data?.ls || {};
        return {
            productCount: Array.isArray(idb.bodega_products_v1) ? idb.bodega_products_v1.length : 0,
            customerCount: Array.isArray(idb.bodega_customers_v1) ? idb.bodega_customers_v1.length : 0,
            supplierCount: Array.isArray(idb.bodega_suppliers_v1) ? idb.bodega_suppliers_v1.length : 0,
            salesCount: Array.isArray(idb.bodega_sales_v1) ? idb.bodega_sales_v1.length : 0,
            hasConfig: Object.keys(ls).length > 0 || Array.isArray(idb.bodega_payment_methods_v1),
            includeStock: importPayload.includeStock !== false,
        };
    })() : null;

    return (
        <div
            className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-200"
            onClick={handleClose}
            role="dialog"
            aria-modal="true"
            aria-label="Respaldar o pasar datos"
        >
            <div
                className="bg-white dark:bg-slate-900 w-full max-w-md rounded-t-[2rem] sm:rounded-[2rem] p-6 shadow-2xl max-h-[92vh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                {/* Header */}
                <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Database size={20} className="text-brand" /> Respaldar o pasar datos
                    </h2>
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={loading}
                        aria-label="Cerrar"
                        className="p-2 text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 rounded-xl transition-colors cursor-pointer disabled:opacity-40"
                    >
                        <X size={20} />
                    </button>
                </div>

                {/* Tabs principales: Exportar / Importar */}
                <div className="flex bg-slate-100 dark:bg-slate-800 rounded-xl p-1 mb-4">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => { setTab('export'); setError(''); setExportDone(null); }}
                        data-testid="share-tab-export"
                        className={`flex-1 py-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${tab === 'export' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                    >
                        <Share2 size={14} /> Exportar
                    </button>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => { setTab('import'); setError(''); }}
                        data-testid="share-tab-import"
                        className={`flex-1 py-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${tab === 'import' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}
                    >
                        <Download size={14} /> Importar
                    </button>
                </div>

                {error && (
                    <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 text-red-700 dark:text-red-400 rounded-xl text-xs font-medium mb-4">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <span>{error}</span>
                    </div>
                )}

                {progressMsg && (
                    <div role="status" className="flex items-center gap-2 p-3 bg-brand-light/60 dark:bg-slate-800 text-brand rounded-xl text-xs font-bold mb-4">
                        <Loader2 size={14} className="animate-spin shrink-0" />
                        <span>{progressMsg}</span>
                    </div>
                )}

                {/* ═══ TAB: EXPORTAR ═══ */}
                {tab === 'export' && (
                    <div className="space-y-3">
                        {!exportDone ? (
                            <>
                                <div className="flex items-center justify-between gap-2">
                                    <p className="text-[11px] font-black text-slate-500 dark:text-slate-400 uppercase tracking-wider">
                                        ¿Qué deseas incluir?
                                    </p>
                                    <div className="flex items-center gap-1.5">
                                        <button
                                            type="button"
                                            onClick={() => applyPreset('all')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${isAllSelected ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'}`}
                                        >
                                            Todo
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => applyPreset('catalog')}
                                            className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${isCatalogOnly ? 'bg-brand text-white' : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'}`}
                                        >
                                            Solo catálogo
                                        </button>
                                    </div>
                                </div>

                                {SHARE_GROUPS.map(({ id, label, desc, Icon }) => {
                                    const isChecked = selected[id];
                                    const countLabel = countsReady ? formatCount(counts[id] ?? 0) : '…';
                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => toggleGroup(id)}
                                            className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border-2 transition-all text-left cursor-pointer ${isChecked ? 'border-brand bg-brand-light dark:bg-surface-950/30' : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900'}`}
                                        >
                                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isChecked ? 'bg-brand-light dark:bg-surface-800/40' : 'bg-slate-100 dark:bg-slate-800'}`}>
                                                <Icon size={18} className={isChecked ? 'text-brand' : 'text-slate-500'} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className={`text-sm font-bold ${isChecked ? 'text-slate-800 dark:text-white' : 'text-slate-600 dark:text-slate-400'}`}>{label}</p>
                                                <p className="text-[11px] text-slate-500 dark:text-slate-400">{desc} · {countLabel}</p>
                                            </div>
                                            <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${isChecked ? 'bg-brand border-brand' : 'border-slate-300 dark:border-slate-600'}`}>
                                                {isChecked && <Check size={12} className="text-white" strokeWidth={3} />}
                                            </div>
                                        </button>
                                    );
                                })}

                                {selected.inventory && (
                                    <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={includeStock}
                                        onClick={() => setIncludeStock((v) => !v)}
                                        data-testid="share-include-stock-toggle"
                                        className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-left cursor-pointer transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800"
                                    >
                                        <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${includeStock ? 'bg-brand border-brand' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'}`}>
                                            {includeStock && <Check size={12} className="text-white" strokeWidth={3} />}
                                        </span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-snug">
                                            Incluir cantidades en tienda (desmarca para pasar solo los precios, con cantidades en 0)
                                        </span>
                                    </button>
                                )}

                                <p className="text-xs text-slate-600 dark:text-slate-400 pt-0.5">
                                    {hasNoDataToExport ? (
                                        <span className="font-bold text-amber-700 dark:text-amber-400">
                                            Aún no tienes datos cargados en los bloques elegidos.
                                        </span>
                                    ) : (
                                        <>
                                            <span className="font-bold text-slate-800 dark:text-slate-200">
                                                {countsReady ? formatCount(totalSelected) : 'Calculando…'}
                                            </span>{' '}
                                            · El código dura 24 h (requiere internet); el archivo funciona sin internet y sin límite de tamaño.
                                        </>
                                    )}
                                </p>

                                <div className="sticky bottom-0 bg-white dark:bg-slate-900 pt-2.5 pb-1 -mx-6 px-6 border-t border-slate-100 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        onClick={handleExportCode}
                                        disabled={loading || !anyGroupSelected || hasNoDataToExport}
                                        data-testid="share-export-code-btn"
                                        className="w-full py-3.5 px-3 min-h-[48px] bg-brand hover:bg-brand-dark disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-500 disabled:cursor-not-allowed text-white font-black rounded-2xl flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 transition-all cursor-pointer"
                                    >
                                        {loadingAction === 'code' ? <Loader2 size={17} className="animate-spin shrink-0" /> : <KeyRound size={17} className="shrink-0" />}
                                        <span>{loadingAction === 'code' ? 'Generando…' : 'Generar código'}</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handleExportFile}
                                        disabled={loading || !anyGroupSelected || hasNoDataToExport}
                                        data-testid="share-export-file-btn"
                                        className="w-full py-3.5 px-3 min-h-[48px] bg-white dark:bg-slate-800 hover:bg-brand-light/60 dark:hover:bg-slate-700 border-2 border-brand text-brand dark:text-brand disabled:border-slate-200 disabled:text-slate-400 dark:disabled:border-slate-700 disabled:cursor-not-allowed font-black rounded-2xl flex items-center justify-center gap-2 text-xs sm:text-sm active:scale-95 transition-all cursor-pointer"
                                    >
                                        {loadingAction === 'file' ? <Loader2 size={17} className="animate-spin shrink-0" /> : <Download size={17} className="shrink-0" />}
                                        <span>{loadingAction === 'file' ? 'Preparando…' : 'Descargar archivo'}</span>
                                    </button>
                                </div>
                            </>
                        ) : exportDone.mode === 'code' ? (
                            <div className="text-center py-2 space-y-3" data-testid="share-code-result">
                                <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={28} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Código listo para pasar!</p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                                        {formatCount(exportDone.totalSelected)} · {exportDone.sizeLabel} · Válido {exportDone.expiresIn}
                                    </p>
                                </div>

                                <div className="bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl p-4">
                                    <p data-testid="share-generated-code" className="text-3xl font-black text-brand-dark dark:text-brand tracking-[0.22em] font-mono select-all">
                                        {exportDone.code}
                                    </p>
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded-xl p-3 leading-relaxed">
                                    En la otra computadora abre <strong>Ajustes → Sistema → Restaurar / Recibir datos → Con código</strong> y escríbelo.
                                </p>

                                <div className="grid grid-cols-2 gap-2.5">
                                    <button
                                        type="button"
                                        onClick={handleCopyCode}
                                        className="py-3 min-h-[44px] bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        {copied ? <Check size={15} className="text-emerald-600" /> : <Copy size={15} />}
                                        <span>{copied ? '¡Copiado!' : 'Copiar código'}</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleShareWhatsApp}
                                        className="py-3 min-h-[44px] bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        <MessageCircle size={15} />
                                        <span>WhatsApp</span>
                                    </button>
                                </div>

                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="w-full py-3 min-h-[44px] bg-brand hover:bg-brand-dark text-white font-black rounded-xl text-sm cursor-pointer"
                                >
                                    Listo
                                </button>
                            </div>
                        ) : (
                            <div className="text-center py-2 space-y-3" data-testid="share-file-result">
                                <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={28} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Archivo de respaldo listo!</p>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 break-all font-mono">{exportDone.filename}</p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                                        {formatCount(exportDone.totalSelected)} · {exportDone.sizeLabel}
                                    </p>
                                </div>
                                <p className="text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-800/70 rounded-xl p-3 leading-relaxed">
                                    Guárdalo en un pendrive o envíalo por WhatsApp. Para abrirlo en otra computadora ve a <strong>Restaurar / Recibir datos → Con archivo</strong>.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="w-full py-3 min-h-[44px] bg-brand hover:bg-brand-dark text-white font-black rounded-xl text-sm cursor-pointer"
                                >
                                    Listo
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {/* ═══ TAB: IMPORTAR ═══ */}
                {tab === 'import' && (
                    <div className="space-y-4">
                        {!canImportInNube ? (
                            <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 text-left space-y-1.5" role="alert">
                                <p className="text-xs font-black text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
                                    <AlertTriangle size={15} className="shrink-0" /> Permiso requerido
                                </p>
                                <p className="text-xs text-amber-800/90 dark:text-amber-200/90 leading-relaxed">
                                    Solo el <strong>dueño o administrador</strong> puede cargar datos en la Caja Principal. Inicia sesión con tu PIN de dueño o administrador y vuelve a abrir esta ventana.
                                </p>
                            </div>
                        ) : !importPayload ? (
                            <>
                                {/* Selector de método: Con código / Con archivo */}
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        disabled={loading}
                                        onClick={() => { setImportMethod('code'); setError(''); }}
                                        data-testid="share-import-method-code"
                                        className={`py-2.5 px-3 min-h-[44px] rounded-xl border-2 text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${importMethod === 'code' ? 'border-brand bg-brand-light text-brand-dark dark:text-brand' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                                    >
                                        <KeyRound size={15} /> Con código
                                    </button>
                                    <button
                                        type="button"
                                        disabled={loading}
                                        onClick={() => { setImportMethod('file'); setError(''); }}
                                        data-testid="share-import-method-file"
                                        className={`py-2.5 px-3 min-h-[44px] rounded-xl border-2 text-xs font-black flex items-center justify-center gap-1.5 transition-all cursor-pointer ${importMethod === 'file' ? 'border-brand bg-brand-light text-brand-dark dark:text-brand' : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                                    >
                                        <FileUp size={15} /> Con archivo
                                    </button>
                                </div>

                                {importMethod === 'code' ? (
                                    <div className="space-y-3">
                                        <p className="text-xs text-slate-600 dark:text-slate-400 text-center leading-relaxed">
                                            Escribe el código de 8 caracteres que te dieron en la otra computadora (válido por 24 horas).
                                        </p>
                                        <input
                                            type="text"
                                            value={importCode}
                                            onChange={(e) => setImportCode(formatShareCodeInput(e.target.value))}
                                            placeholder="ABCD-2345"
                                            maxLength={11}
                                            autoComplete="off"
                                            spellCheck={false}
                                            data-testid="share-import-code-input"
                                            className="w-full text-center text-2xl font-black font-mono tracking-[0.25em] uppercase p-4 rounded-2xl bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 outline-none focus:border-brand text-slate-800 dark:text-white placeholder:text-slate-300 dark:placeholder:text-slate-600 transition-colors"
                                        />
                                        <button
                                            type="button"
                                            onClick={handleLookupCode}
                                            disabled={loading || !isValidShareCodeInput(importCode)}
                                            data-testid="share-import-code-submit"
                                            className="w-full py-3.5 min-h-[48px] bg-brand hover:bg-brand-dark disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 text-white font-black rounded-2xl flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer disabled:cursor-not-allowed"
                                        >
                                            {loading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                                            <span>{loading ? 'Buscando datos…' : 'Buscar datos'}</span>
                                        </button>
                                    </div>
                                ) : (
                                    <div className="space-y-3">
                                        <p className="text-xs text-slate-600 dark:text-slate-400 text-center leading-relaxed">
                                            Elige el archivo de copia de seguridad (<code>.json.gz</code> o <code>.json</code>). Se cargará directo y se actualizará en todas las cajas.
                                        </p>
                                        <input
                                            ref={fileInputRef}
                                            type="file"
                                            accept=".gz,.json,application/gzip,application/json"
                                            onChange={handleFileSelected}
                                            className="hidden"
                                            data-testid="share-import-file-input"
                                        />
                                        <button
                                            type="button"
                                            disabled={loading}
                                            onClick={() => fileInputRef.current?.click()}
                                            data-testid="share-import-pick-btn"
                                            className="w-full py-6 px-4 rounded-2xl border-2 border-dashed border-brand/40 bg-brand-light/30 hover:bg-brand-light/60 text-brand font-black text-sm flex flex-col items-center justify-center gap-2 transition-colors cursor-pointer"
                                        >
                                            {loading ? <Loader2 size={24} className="animate-spin" /> : <FileUp size={24} />}
                                            <span>{loading ? 'Leyendo archivo…' : 'Elegir archivo (.json.gz o .json)'}</span>
                                        </button>
                                    </div>
                                )}
                            </>
                        ) : importDone ? (
                            <div className="text-center py-2 space-y-3" data-testid="share-import-done">
                                <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={28} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Datos cargados con éxito!</p>
                                    <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                                        {importDone.products > 0 && <><strong>{importDone.products}</strong> productos</>}
                                        {importDone.products > 0 && importDone.customers > 0 && ' · '}
                                        {importDone.customers > 0 && <><strong>{importDone.customers}</strong> clientes</>}
                                        {importDone.products === 0 && importDone.customers === 0 && 'Respaldo aplicado correctamente'}
                                    </p>
                                </div>
                                {importDone.strippedPhotos > 0 && (
                                    <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40 rounded-xl p-2.5">
                                        {importDone.strippedPhotos} producto{importDone.strippedPhotos === 1 ? '' : 's'} se cargaron sin foto porque su imagen era muy pesada.
                                    </p>
                                )}
                                {importDone.skippedOversize > 0 && (
                                    <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40 rounded-xl p-2.5">
                                        Se omitieron {importDone.skippedOversize} registro{importDone.skippedOversize === 1 ? '' : 's'} por superar el tamaño máximo permitido.
                                    </p>
                                )}
                                <button
                                    type="button"
                                    onClick={() => window.location.reload()}
                                    data-testid="share-import-done-reload"
                                    className="w-full py-3.5 min-h-[48px] bg-brand hover:bg-brand-dark text-white font-black rounded-2xl text-sm active:scale-95 transition-all cursor-pointer"
                                >
                                    Listo — ver datos actualizados
                                </button>
                            </div>
                        ) : (
                            <div className="text-center py-1 space-y-3" data-testid="share-import-preview">
                                <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-900/20 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={24} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Datos listos para cargar!</p>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{importSourceLabel}</p>
                                </div>

                                <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-3 text-left space-y-1.5">
                                    {importSummary?.productCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                                            <Package size={13} className="text-brand shrink-0" />
                                            <span>
                                                <strong>{importSummary.productCount}</strong> productos
                                                {importIncludeStock ? ' (con cantidades)' : ' (solo precios, cantidades en 0)'}
                                            </span>
                                        </div>
                                    )}
                                    {importSummary?.customerCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                                            <Users size={13} className="text-brand shrink-0" />
                                            <span>
                                                <strong>{importSummary.customerCount}</strong> clientes
                                                {importIncludeBalances ? ' (con deudas y saldos)' : ' (sin modificar deudas ni saldos)'}
                                            </span>
                                        </div>
                                    )}
                                    {importSummary?.supplierCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                                            <Users size={13} className="text-slate-500 shrink-0" />
                                            <span><strong>{importSummary.supplierCount}</strong> proveedores</span>
                                        </div>
                                    )}
                                    {importSummary?.salesCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                                            <ShoppingBag size={13} className="text-emerald-600 shrink-0" />
                                            <span><strong>{importSummary.salesCount}</strong> ventas</span>
                                        </div>
                                    )}
                                    {importSummary?.hasConfig && (
                                        <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                                            <Settings2 size={13} className="text-amber-600 shrink-0" />
                                            <span>Configuración y métodos de pago (sin pisar tu tasa actual)</span>
                                        </div>
                                    )}
                                </div>

                                {importSummary?.productCount > 0 && (
                                    <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={importIncludeStock}
                                        disabled={loading}
                                        onClick={() => setImportIncludeStock((v) => !v)}
                                        data-testid="share-import-include-stock-toggle"
                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-left cursor-pointer transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800 disabled:opacity-60"
                                    >
                                        <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${importIncludeStock ? 'bg-brand border-brand' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'}`}>
                                            {importIncludeStock && <Check size={12} className="text-white" strokeWidth={3} />}
                                        </span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-snug">
                                            Cargar también las cantidades del archivo
                                        </span>
                                    </button>
                                )}

                                {importSummary?.customerCount > 0 && (
                                    <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={importIncludeBalances}
                                        disabled={loading}
                                        onClick={() => setImportIncludeBalances((v) => !v)}
                                        data-testid="share-import-include-balances-toggle"
                                        className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-700/60 text-left cursor-pointer transition-colors hover:bg-slate-100/80 dark:hover:bg-slate-800 disabled:opacity-60"
                                    >
                                        <span className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${importIncludeBalances ? 'bg-brand border-brand' : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-600'}`}>
                                            {importIncludeBalances && <Check size={12} className="text-white" strokeWidth={3} />}
                                        </span>
                                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 leading-snug">
                                            Cargar también las deudas y saldos de clientes
                                        </span>
                                    </button>
                                )}

                                <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40 p-2.5 text-left text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                                    <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                                    {nubeEnabled ? (
                                        <span>
                                            <strong>Modo fusión:</strong> los productos y clientes con el mismo código se actualizarán en la Caja Principal y se verán en todas las cajas.
                                        </span>
                                    ) : (
                                        <span>
                                            <strong>Modo reemplazo:</strong> los bloques incluidos sustituirán los datos actuales de este equipo.
                                        </span>
                                    )}
                                </div>

                                <div className="sticky bottom-0 bg-white dark:bg-slate-900 pt-2.5 pb-1 -mx-6 px-6 border-t border-slate-100 dark:border-slate-800 flex gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setImportPayload(null)}
                                        disabled={loading}
                                        className="flex-1 py-3 min-h-[44px] text-sm font-bold text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={confirmImport}
                                        disabled={loading}
                                        data-testid="share-import-confirm-btn"
                                        className="flex-1 py-3 min-h-[44px] text-sm font-black text-white bg-brand hover:bg-brand-dark rounded-xl active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {loading && <Loader2 size={16} className="animate-spin" />}
                                        <span>{loading ? 'Cargando…' : 'Confirmar'}</span>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
        </div>
    );
}
