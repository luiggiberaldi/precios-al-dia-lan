import { useEffect, useRef, useState } from 'react';
import localforage from 'localforage';
import {
    AlertTriangle, Check, CheckCircle2, Database, Download, FileUp,
    Loader2, Package, Settings2, Share2, ShoppingBag, Users, X,
} from 'lucide-react';
import { storageService } from '../utils/storageService';
import { isNubeAccountsEnabled, getDeviceClient } from '../nube/nubeSupabase';
import { readMemberSession } from '../nube/memberSession';
import { importBackupToCloud, importInitialBalances, importInitialStock } from '../nube/importBackup';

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

function formatCount(n) {
    return `${n} registro${n === 1 ? '' : 's'}`;
}

async function compressJsonToBlob(obj) {
    const jsonText = JSON.stringify(obj);
    if (typeof CompressionStream === 'function') {
        const stream = new Blob([jsonText], { type: 'application/json' })
            .stream()
            .pipeThrough(new CompressionStream('gzip'));
        const blob = await new Response(stream).blob();
        return { blob, ext: 'json.gz' };
    }
    return { blob: new Blob([jsonText], { type: 'application/json' }), ext: 'json' };
}

async function readSharedFileToJson(file) {
    const buf = await file.arrayBuffer();
    const bytes = new Uint8Array(buf);
    const isGzip = (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) || /\.gz$/i.test(file.name || '');
    let text = '';
    if (isGzip) {
        if (typeof DecompressionStream !== 'function') {
            throw new Error('Este navegador no soporta descomprimir archivos .gz. Usa un archivo .json.');
        }
        const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
        text = await new Response(stream).text();
    } else {
        text = new TextDecoder().decode(bytes);
    }
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('El archivo no tiene un formato válido de Precios al Día.');
    }
    // Normalizar formato 2.0 (`data.idb`) y formato legado (`idb` en raíz)
    const idb = parsed?.data?.idb && typeof parsed.data.idb === 'object'
        ? parsed.data.idb
        : (parsed?.idb && typeof parsed.idb === 'object' ? parsed.idb : null);
    const ls = parsed?.data?.ls && typeof parsed.data.ls === 'object'
        ? parsed.data.ls
        : (parsed?.ls && typeof parsed.ls === 'object' ? parsed.ls : {});
    if (!idb) {
        throw new Error('El archivo no contiene datos de inventario ni respaldos válidos.');
    }
    return {
        version: parsed.version || '2.0',
        app: parsed.app || 'PreciosAlDia-Bodega',
        timestamp: parsed.timestamp || parsed.createdAt || new Date().toISOString(),
        groups: Array.isArray(parsed.groups) ? parsed.groups : [],
        includeStock: parsed.includeStock !== false,
        data: { idb, ls },
    };
}

export default function ShareInventoryModal({ isOpen, onClose }) {
    const fileInputRef = useRef(null);
    const [tab, setTab] = useState('export');
    const [loading, setLoading] = useState(false);
    const [progressMsg, setProgressMsg] = useState('');
    const [error, setError] = useState('');
    const [exportDone, setExportDone] = useState(null);
    const [importPayload, setImportPayload] = useState(null);
    const [importFileName, setImportFileName] = useState('');
    const [includeStock, setIncludeStock] = useState(true);

    const [selected, setSelected] = useState({ inventory: true, customers: false, sales: false, config: false });
    const [counts, setCounts] = useState({});

    useEffect(() => {
        if (!isOpen) return;
        let cancelled = false;
        async function loadCounts() {
            const c = {};
            for (const g of SHARE_GROUPS) {
                if (g.countKey) {
                    const data = await storageService.getItem(g.countKey, null);
                    c[g.id] = Array.isArray(data) ? data.length : 0;
                } else {
                    c[g.id] = g.lsKeys.filter((k) => localStorage.getItem(k) !== null).length;
                }
            }
            if (!cancelled) setCounts(c);
        }
        loadCounts();
        setExportDone(null);
        setError('');
        setProgressMsg('');
        setImportPayload(null);
        setImportFileName('');
        return () => { cancelled = true; };
    }, [isOpen]);

    if (!isOpen) return null;

    const toggleGroup = (id) => setSelected((prev) => ({ ...prev, [id]: !prev[id] }));

    const totalSelected = SHARE_GROUPS
        .filter((g) => selected[g.id])
        .reduce((sum, g) => sum + (counts[g.id] || 0), 0);

    const handleExportFile = async () => {
        const activeGroups = SHARE_GROUPS.filter((g) => selected[g.id]);
        if (activeGroups.length === 0) {
            setError('Selecciona al menos un tipo de datos para exportar.');
            return;
        }
        setLoading(true);
        setError('');
        setProgressMsg('Preparando archivo comprimido…');
        try {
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
            const dateTag = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
            const payload = {
                version: '2.0',
                app: 'PreciosAlDia-Bodega',
                timestamp: now.toISOString(),
                groups: activeGroups.map((g) => g.id),
                includeStock,
                data: { idb, ls },
            };

            const { blob, ext } = await compressJsonToBlob(payload);
            const filename = `preciosaldia-datos-${dateTag}.${ext}`;

            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = filename;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 4000);

            const sizeKb = Math.max(1, Math.round(blob.size / 1024));
            setExportDone({
                filename,
                sizeLabel: sizeKb >= 1024 ? `${(sizeKb / 1024).toFixed(1)} MB` : `${sizeKb} KB`,
                totalSelected,
            });
        } catch (err) {
            setError(err?.message || 'No se pudo generar el archivo.');
        } finally {
            setLoading(false);
            setProgressMsg('');
        }
    };

    const handleFileSelected = async (e) => {
        const file = e.target.files?.[0];
        if (!file) return;
        setLoading(true);
        setError('');
        setImportPayload(null);
        setImportFileName(file.name || 'archivo');
        try {
            const parsed = await readSharedFileToJson(file);
            setImportPayload(parsed);
        } catch (err) {
            setError(err?.message || 'No se pudo leer el archivo seleccionado.');
        } finally {
            setLoading(false);
            e.target.value = '';
        }
    };

    const confirmImport = async () => {
        if (!importPayload) return;
        setLoading(true);
        setError('');
        try {
            const idb = importPayload.data?.idb || {};
            const ls = importPayload.data?.ls || {};

            if (isNubeAccountsEnabled()) {
                const device = getDeviceClient();
                const memberSession = readMemberSession();
                if (!memberSession?.token || !['dueno', 'administrador'].includes(memberSession.role)) {
                    throw new Error('Entra con tu PIN de dueño o administrador para importar datos a la Caja Principal.');
                }

                setProgressMsg('Conectando con la Caja Principal…');
                const { data: statusData, error: statusErr } = await device.rpc('device_status');
                if (statusErr) throw new Error(statusErr.message || 'No se pudo verificar la Caja Principal.');
                const accountId = statusData?.account?.id;
                if (!accountId) throw new Error('No se encontró la cuenta activa en la Caja Principal.');

                setProgressMsg('Subiendo catálogo y registros a la Caja Principal…');
                await importBackupToCloud(device, importPayload, {
                    session: memberSession.token,
                    exclude: idb.bodega_sales_v1 ? [] : ['bodega_sales_v1'],
                    onProgress: ({ collection, done, total }) => {
                        setProgressMsg(`Subiendo ${COLLECTION_LABELS[collection] || collection}: ${done} de ${total}…`);
                    },
                });

                if (Array.isArray(idb.bodega_products_v1) && idb.bodega_products_v1.length > 0 && importPayload.includeStock !== false) {
                    setProgressMsg('Cargando existencias en la Caja Principal…');
                    await importInitialStock(device, importPayload, {
                        accountId,
                        session: memberSession.token,
                    });
                }

                if (Array.isArray(idb.bodega_customers_v1) && idb.bodega_customers_v1.length > 0) {
                    setProgressMsg('Cargando saldos de clientes…');
                    await importInitialBalances(device, importPayload, {
                        accountId,
                        session: memberSession.token,
                    });
                }

                for (const [key, value] of Object.entries(ls)) {
                    localStorage.setItem(key, value);
                }

                setProgressMsg('¡Importación completada! Recargando…');
                setTimeout(() => window.location.reload(), 400);
                return;
            }

            // Modo local independiente (sin Caja Principal LAN/Nube)
            for (const [key, value] of Object.entries(idb)) {
                await localforage.setItem(key, value);
            }
            for (const [key, value] of Object.entries(ls)) {
                localStorage.setItem(key, value);
            }
            localStorage.setItem(BACKUP_IMPORTED_FLAG, 'true');
            localStorage.setItem('pda_check_dups_after_import', 'true');
            setTimeout(() => window.location.reload(), 300);
        } catch (err) {
            setError(err?.message || 'Error al importar los datos.');
            setLoading(false);
            setProgressMsg('');
        }
    };

    const handleClose = () => {
        if (loading) return;
        setExportDone(null);
        setError('');
        setProgressMsg('');
        setImportPayload(null);
        setImportFileName('');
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
            aria-label="Compartir Base de Datos"
        >
            <div
                className="bg-white dark:bg-slate-900 w-full max-w-sm rounded-t-[2rem] sm:rounded-[2rem] p-6 shadow-2xl max-h-[92vh] overflow-y-auto animate-in slide-in-from-bottom-10 duration-200"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center justify-between mb-5">
                    <h2 className="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
                        <Database size={20} className="text-brand" /> Compartir Base de Datos
                    </h2>
                    <button
                        type="button"
                        onClick={handleClose}
                        disabled={loading}
                        aria-label="Cerrar"
                        className="p-2 text-slate-400 hover:text-slate-600 rounded-xl transition-colors cursor-pointer disabled:opacity-40"
                    >
                        <X size={20} />
                    </button>
                </div>

                <div className="flex bg-slate-100 dark:bg-slate-800 rounded-xl p-1 mb-5">
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => { setTab('export'); setError(''); setExportDone(null); }}
                        className={`flex-1 py-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${tab === 'export' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-400'}`}
                    >
                        <Share2 size={14} /> Exportar
                    </button>
                    <button
                        type="button"
                        disabled={loading}
                        onClick={() => { setTab('import'); setError(''); }}
                        className={`flex-1 py-2.5 text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all cursor-pointer ${tab === 'import' ? 'bg-white dark:bg-slate-700 text-slate-800 dark:text-white shadow-sm' : 'text-slate-400'}`}
                    >
                        <Download size={14} /> Importar
                    </button>
                </div>

                {error && (
                    <div role="alert" className="flex items-start gap-2 p-3 bg-red-50 dark:bg-red-900/20 text-red-600 dark:text-red-400 rounded-xl text-xs font-medium mb-4">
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

                {tab === 'export' && (
                    <div className="space-y-3">
                        {!exportDone ? (
                            <>
                                <p className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-1">¿Qué deseas exportar?</p>

                                {SHARE_GROUPS.map(({ id, label, desc, Icon }) => {
                                    const isChecked = selected[id];
                                    const count = counts[id] ?? 0;
                                    return (
                                        <button
                                            key={id}
                                            type="button"
                                            onClick={() => toggleGroup(id)}
                                            className={`w-full flex items-center gap-3 p-3.5 rounded-2xl border-2 transition-all text-left cursor-pointer ${isChecked ? 'border-brand bg-brand-light dark:bg-surface-950/30' : 'border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900'}`}
                                        >
                                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${isChecked ? 'bg-brand-light dark:bg-surface-800/40' : 'bg-slate-100 dark:bg-slate-800'}`}>
                                                <Icon size={18} className={isChecked ? 'text-brand' : 'text-slate-400'} />
                                            </div>
                                            <div className="flex-1 min-w-0">
                                                <p className={`text-sm font-bold ${isChecked ? 'text-slate-800 dark:text-white' : 'text-slate-500 dark:text-slate-400'}`}>{label}</p>
                                                <p className="text-[11px] text-slate-400">{desc} · {formatCount(count)}</p>
                                            </div>
                                            <div className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-all ${isChecked ? 'bg-brand border-brand' : 'border-slate-300 dark:border-slate-600'}`}>
                                                {isChecked && <Check size={12} className="text-white" strokeWidth={3} />}
                                            </div>
                                        </button>
                                    );
                                })}

                                {selected.inventory && (
                                    <label className="flex items-center gap-2.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                                        <input
                                            type="checkbox"
                                            checked={includeStock}
                                            onChange={(e) => setIncludeStock(e.target.checked)}
                                        />
                                        <span>Incluir existencias actuales (desmarca para pasar solo precios en 0)</span>
                                    </label>
                                )}

                                <p className="text-[11px] text-slate-400 pt-0.5">
                                    <span className="font-bold text-slate-600 dark:text-slate-300">{formatCount(totalSelected)}</span> · Se descarga un archivo liviano que funciona sin internet y sin límite de tamaño.
                                </p>

                                <button
                                    type="button"
                                    onClick={handleExportFile}
                                    disabled={loading || Object.values(selected).every((v) => !v)}
                                    data-testid="share-export-file-btn"
                                    className="w-full py-3.5 bg-brand hover:bg-brand-dark disabled:bg-slate-200 disabled:text-slate-600 dark:disabled:bg-slate-800 dark:disabled:text-slate-400 disabled:cursor-not-allowed text-white font-black rounded-2xl flex items-center justify-center gap-2 active:scale-95 transition-all cursor-pointer"
                                >
                                    {loading ? <Loader2 size={18} className="animate-spin" /> : <Download size={18} />}
                                    <span>{loading ? 'Generando archivo…' : 'Descargar archivo'}</span>
                                </button>
                            </>
                        ) : (
                            <div className="text-center py-2 space-y-3">
                                <div className="w-14 h-14 bg-emerald-50 dark:bg-emerald-950/30 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={28} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Archivo listo!</p>
                                    <p className="text-xs text-slate-500 mt-1 break-all font-mono">{exportDone.filename}</p>
                                    <p className="text-[11px] text-slate-400 mt-1">
                                        {formatCount(exportDone.totalSelected)} · {exportDone.sizeLabel}
                                    </p>
                                </div>
                                <p className="text-xs text-slate-500 bg-slate-50 dark:bg-slate-800/70 rounded-xl p-3">
                                    Envía este archivo por WhatsApp o pendrive a la otra computadora y ábrelo en <strong>Compartir Base de Datos → Importar</strong>.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleClose}
                                    className="w-full py-3 bg-brand hover:bg-brand-dark text-white font-black rounded-xl text-sm cursor-pointer"
                                >
                                    Listo
                                </button>
                            </div>
                        )}
                    </div>
                )}

                {tab === 'import' && (
                    <div className="space-y-4">
                        {!importPayload ? (
                            <>
                                <p className="text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                                    Elige el archivo descargado (<code>.json.gz</code> o <code>.json</code>). Se cargará directo en la Caja Principal y se actualizará en todas las cajas.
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
                            </>
                        ) : (
                            <div className="text-center py-1 space-y-3">
                                <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-900/20 rounded-2xl flex items-center justify-center mx-auto">
                                    <CheckCircle2 size={24} className="text-emerald-600" />
                                </div>
                                <div>
                                    <p className="text-sm font-black text-slate-800 dark:text-white">¡Archivo leído correctamente!</p>
                                    <p className="text-[11px] text-slate-400 truncate mt-0.5">{importFileName}</p>
                                </div>

                                <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-3 text-left space-y-1.5">
                                    {importSummary?.productCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                            <Package size={13} className="text-brand shrink-0" />
                                            <span>
                                                <strong>{importSummary.productCount}</strong> productos
                                                {importSummary.includeStock ? ' (con existencias)' : ' (solo precios, stock en 0)'}
                                            </span>
                                        </div>
                                    )}
                                    {importSummary?.customerCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                            <Users size={13} className="text-brand shrink-0" />
                                            <span><strong>{importSummary.customerCount}</strong> clientes</span>
                                        </div>
                                    )}
                                    {importSummary?.supplierCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                            <Users size={13} className="text-slate-400 shrink-0" />
                                            <span><strong>{importSummary.supplierCount}</strong> proveedores</span>
                                        </div>
                                    )}
                                    {importSummary?.salesCount > 0 && (
                                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                            <ShoppingBag size={13} className="text-emerald-500 shrink-0" />
                                            <span><strong>{importSummary.salesCount}</strong> ventas</span>
                                        </div>
                                    )}
                                    {importSummary?.hasConfig && (
                                        <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                                            <Settings2 size={13} className="text-amber-500 shrink-0" />
                                            <span>Configuración y métodos de pago</span>
                                        </div>
                                    )}
                                </div>

                                <div className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-900/40 p-2.5 text-left text-[11px] font-semibold text-amber-800 dark:text-amber-200">
                                    <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-600" />
                                    <span>Los productos y clientes con el mismo código se actualizarán en la Caja Principal y se sincronizarán en todas las cajas.</span>
                                </div>

                                <div className="flex gap-2.5">
                                    <button
                                        type="button"
                                        onClick={() => setImportPayload(null)}
                                        disabled={loading}
                                        className="flex-1 py-3 text-sm font-bold text-slate-600 dark:text-slate-300 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 rounded-xl transition-colors disabled:opacity-50 cursor-pointer"
                                    >
                                        Cancelar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={confirmImport}
                                        disabled={loading}
                                        data-testid="share-import-confirm-btn"
                                        className="flex-1 py-3 text-sm font-black text-white bg-brand hover:bg-brand-dark rounded-xl active:scale-95 transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                                    >
                                        {loading && <Loader2 size={16} className="animate-spin" />}
                                        <span>{loading ? 'Importando…' : 'Confirmar'}</span>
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
