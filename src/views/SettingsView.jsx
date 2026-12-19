import React, { useState, useRef, useEffect } from 'react';
// v1.2.0: useReveal hook para animaciones reveal-on-scroll (design system "Precios al Día")
import { useReveal } from '../hooks/useReveal';
import {
    ArrowLeft, Store, Printer, Coins, Package, CreditCard, Database,
    Palette, Fingerprint, Upload, Download, Share2, Check, X,
    AlertTriangle, Copy, Sun, Moon, ChevronRight, Trash2, Users, FileText, Lock, Key
} from 'lucide-react';
import { showToast } from '../components/Toast';
import PaymentMethodsManager from '../components/Settings/PaymentMethodsManager';
import AuditLogViewer from '../components/Settings/AuditLogViewer';
import { useSecurity } from '../hooks/useSecurity';
import { useProductContext } from '../context/ProductContext';
import ShareInventoryModal from '../components/ShareInventoryModal';
import ConfirmModal from '../components/ConfirmModal';
import { useAudit } from '../hooks/useAudit';
import { normalizeVzlaPhone, isValidVzlaPhone } from '../utils/phoneValidation';
import SettingsTabNegocio from '../components/Settings/tabs/SettingsTabNegocio';
import SettingsTabVentas from '../components/Settings/tabs/SettingsTabVentas';
import SettingsTabUsuarios from '../components/Settings/tabs/SettingsTabUsuarios';
import SettingsTabSistema from '../components/Settings/tabs/SettingsTabSistema';
import SettingsTabLicencia from '../components/Settings/tabs/SettingsTabLicencia';
import { useCloudBackup } from '../hooks/useCloudBackup';
import { pushLocalSync } from '../hooks/useCloudSync';
import { notifyBusinessConfigChanged } from '../nube/businessConfigSync';
import { useDataImportExport } from '../hooks/useDataImportExport';
import { useAuthStore } from '../hooks/store/useAuthStore';
import { usePermissions, PERMISSIONS } from '../hooks/usePermissions';
import WalletView from './WalletView';
import { getCachedBackupEntitlement } from '../services/backupEntitlement';
import { NUBE_BRAND } from '../nube/brand';


// ───────────────────────────────────────────────────── Tab Config
const TABS = [
    { id: 'negocio', label: 'Negocio', icon: Store },
    { id: 'ventas', label: 'Ventas', icon: CreditCard },
    // { id: 'cuentas', label: 'Cuentas', icon: Coins }, // Ocultado por solicitud del usuario
    { id: 'usuarios', label: 'Usuarios', icon: Users },
    { id: 'licencia', label: 'Licencia', icon: Key },
    { id: 'sistema', label: 'Sistema', icon: Database },
];

export default function SettingsView({ onClose, theme, toggleTheme, triggerHaptic, isTab = false, rates }) {
    // v1.2.0: reveal-on-scroll para header y tabs.
    const revealRef = useReveal();
    const {
        products, categories, setProducts, setCategories,
        copEnabled, setCopEnabled,
        autoCopEnabled, setAutoCopEnabled,
        tasaCopManual, setTasaCopManual,
        copPrimary, setCopPrimary,
        tasaCop: calculatedTasaCop,
        effectiveRate
    } = useProductContext();

    const { requireLogin, setRequireLogin, usuarioActivo } = useAuthStore();
    const { can } = usePermissions();
    const [autoLockMinutes, setAutoLockMinutes] = useState(() => localStorage.getItem('admin_auto_lock_minutes') || '3');

    const isAdmin = can(PERMISSIONS.SETTINGS_CRITICAL);

    const { deviceId, forceHeartbeat, isPremium, isDemo } = useSecurity();
    // El respaldo remoto, manual y automático, queda reservado para licencia
    // permanente activa. Las cuentas restantes conservan exportar/importar local.
    // Nube/respaldo remoto: disponible con los planes de pago (permanent y
    // monthly), según la política compartida config/licensePolicy.js.
    const isLicensedCloud = getCachedBackupEntitlement({ isPremium, isDemo }).allowed;
    const { log: auditLog } = useAudit();
    const fileInputRef = useRef(null);
    const [activeTab, setActiveTab] = useState('negocio');
    const [mountedTabs, setMountedTabs] = useState({ negocio: true });
    const selectSettingsTab = (nextTab) => {
        setMountedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
        setActiveTab(nextTab);
    };
    const [idCopied, setIdCopied] = useState(false);
    const [shareModalTab, setShareModalTab] = useState(null);
    const [backupRefreshTick, setBackupRefreshTick] = useState(0);
    const isShareOpen = Boolean(shareModalTab);
    const setIsShareOpen = (openOrTab) => {
        if (!openOrTab) setShareModalTab(null);
        else if (openOrTab === 'import' || openOrTab === 'export') setShareModalTab(openOrTab);
        else setShareModalTab('export');
    };

    // Business Data
    const [businessName, setBusinessName] = useState(() => localStorage.getItem('business_name') || '');
    const [businessRif, setBusinessRif] = useState(() => localStorage.getItem('business_rif') || '');
    const [businessPhone, setBusinessPhone] = useState(() => localStorage.getItem('business_phone') || '');
    const [businessAddress, setBusinessAddress] = useState(() => localStorage.getItem('business_address') || '');
    const [savedBusinessData, setSavedBusinessData] = useState(() => ({
        name: localStorage.getItem('business_name') || '',
        rif: localStorage.getItem('business_rif') || '',
        phone: localStorage.getItem('business_phone') || '',
        address: localStorage.getItem('business_address') || '',
    }));
    const hasUnsavedBusinessData = (
        businessName !== savedBusinessData.name
        || businessRif !== savedBusinessData.rif
        || businessPhone !== savedBusinessData.phone
        || businessAddress !== savedBusinessData.address
    );
    const [paperWidth, setPaperWidth] = useState(() => localStorage.getItem('printer_paper_width') || '58');
    const [labelCurrencyMode, setLabelCurrencyMode] = useState(() => localStorage.getItem('label_currency_mode') || 'mixto');
    const [allowNegativeStock, setAllowNegativeStock] = useState(() => localStorage.getItem('allow_negative_stock') === 'true');

    // Refresco en vivo cuando otra caja actualiza configuración de negocio / políticas
    useEffect(() => {
        if (typeof window === 'undefined') return undefined;
        const onStorageUpdate = (e) => {
            const key = e?.detail?.key;
            if (!key || key === 'business_name') {
                const v = localStorage.getItem('business_name') || '';
                setBusinessName(v);
                setSavedBusinessData(prev => ({ ...prev, name: v }));
            }
            if (!key || key === 'business_rif') {
                const v = localStorage.getItem('business_rif') || '';
                setBusinessRif(v);
                setSavedBusinessData(prev => ({ ...prev, rif: v }));
            }
            if (!key || key === 'business_phone') {
                const v = localStorage.getItem('business_phone') || '';
                setBusinessPhone(v);
                setSavedBusinessData(prev => ({ ...prev, phone: v }));
            }
            if (!key || key === 'business_address') {
                const v = localStorage.getItem('business_address') || '';
                setBusinessAddress(v);
                setSavedBusinessData(prev => ({ ...prev, address: v }));
            }
            if (!key || key === 'label_currency_mode') setLabelCurrencyMode(localStorage.getItem('label_currency_mode') || 'mixto');
            if (!key || key === 'allow_negative_stock') setAllowNegativeStock(localStorage.getItem('allow_negative_stock') === 'true');
            if (!key || key === 'admin_auto_lock_minutes') setAutoLockMinutes(localStorage.getItem('admin_auto_lock_minutes') || '3');
        };
        window.addEventListener('app_storage_update', onStorageUpdate);
        return () => window.removeEventListener('app_storage_update', onStorageUpdate);
    }, []);

    const visibleTabs = TABS;

    // ─── Cloud backup hook ────────────────────────────────
    const {
        importStatus,
        setImportStatus,
        statusMessage,
        setStatusMessage,
        dataConflictPending,
        setDataConflictPending,
        lastError,
        setLastError,
        handleSyncCloud,
        handleDataConflictChoice,
    } = useCloudBackup({
        deviceId,
        auditLog,
        forceHeartbeat,
        isLicensedCloud,
        triggerHaptic,
    });

    // ─── Data import/export hook ──────────────────────────
    const {
        showDeleteConfirm,
        setShowDeleteConfirm,
        deleteInput,
        setDeleteInput,
        pendingImport,
        confirmImportBackup,
        cancelImportBackup,
        handleExport,
        handleFileChange,
        handleDeleteAllData,
    } = useDataImportExport({
        auditLog,
        triggerHaptic,
        setImportStatus,
        setStatusMessage,
    });

    // ─── HANDLERS ─────────────────────────────────────────
    const handleSaveBusinessData = () => {
        if (businessPhone && !isValidVzlaPhone(businessPhone)) {
            showToast('El teléfono debe ser un móvil venezolano válido (Ej: 0412 123 4567)', 'error');
            return;
        }
        const normalizedPhone = normalizeVzlaPhone(businessPhone) || '';
        const cleanAddress = businessAddress.trim();
        localStorage.setItem('business_name', businessName);
        pushLocalSync('business_name', businessName);
        localStorage.setItem('business_rif', businessRif);
        localStorage.setItem('business_phone', normalizedPhone);
        localStorage.setItem('business_address', cleanAddress);
        localStorage.setItem('printer_paper_width', paperWidth);
        setBusinessPhone(normalizedPhone);
        setBusinessAddress(cleanAddress);
        setSavedBusinessData({ name: businessName, rif: businessRif, phone: normalizedPhone, address: cleanAddress });
        notifyBusinessConfigChanged();
        forceHeartbeat();
        showToast('Datos del negocio guardados', 'success');
        auditLog('CONFIG', 'NEGOCIO_ACTUALIZADO', `Datos negocio: ${businessName || 'sin nombre'}`);
        triggerHaptic?.();
    };

    const handleImportClick = () => fileInputRef.current?.click();

    const settingsDialog = (
        <div
            ref={revealRef}
            onClick={e => e.stopPropagation()}
            className={isTab
                ? "flex-1 flex flex-col w-full h-full bg-surface-50 dark:bg-surface-950 overflow-hidden"
                : "fixed inset-0 z-[150] bg-surface-50 dark:bg-surface-950 flex flex-col h-[100dvh] max-h-[100dvh] w-full overflow-hidden animate-in slide-in-from-right duration-300 md:relative md:inset-auto md:w-[90vw] md:max-w-5xl md:h-[85vh] md:max-h-[760px] lg:max-w-6xl md:rounded-3xl md:shadow-tone-lg md:border md:border-slate-100 md:dark:border-slate-800/80 md:animate-in md:zoom-in-95"
            }
        >
            {/* Header */}
            <div className="shrink-0 px-4 pt-[env(safe-area-inset-top)] bg-surface dark:bg-surface-900 border-b border-surface-100 dark:border-surface-800 shadow-tone-sm">
                <div className="flex items-center gap-3 py-4">
                    {!isTab && (
                        <button
                            onClick={onClose}
                            aria-label="Volver"
                            className="p-2 min-h-[48px] min-w-[48px] -ml-1 flex items-center justify-center rounded-xl hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors active:scale-95"
                        >
                            <ArrowLeft size={20} className="text-surface-600 dark:text-surface-300" aria-hidden="true" />
                        </button>
                    )}
                    <h1 className="text-lg sm:text-2xl font-black text-surface-700 dark:text-white tracking-tight">Ajustes</h1>
                </div>

                {/* Pestañas: en todos los tamaños (antes en PC había un menú lateral «Opciones» que, sumado a la
                    barra lateral de la app, dejaba muy poco ancho a las tarjetas). En el teléfono las 5 caben
                    en una fila con el ícono arriba, sin tener que deslizar. */}
                <div role="tablist" aria-label="Secciones de Ajustes" className="flex gap-1 -mb-px">
                    {visibleTabs.map(tab => {
                        const Icon = tab.icon;
                        const isActive = activeTab === tab.id;
                        return (
                            <button
                                key={tab.id}
                                role="tab"
                                aria-selected={isActive}
                                data-testid={`settings-tab-${tab.id}`}
                                onClick={() => { selectSettingsTab(tab.id); triggerHaptic?.(); }}
                                className={`flex-1 md:flex-none min-w-0 flex flex-col md:flex-row items-center justify-center gap-1 md:gap-2 px-1 md:px-4 py-2 md:py-2.5 min-h-[52px] md:min-h-[48px] text-[11px] md:text-sm font-bold rounded-t-xl transition-colors duration-150 border-b-2 ${
                                    isActive
                                        ? 'text-brand-dark dark:text-brand border-strong-token bg-brand-light/50 dark:bg-surface-800/10'
                                        : 'text-surface-400 border-transparent hover:text-surface-600 dark:hover:text-surface-300'
                                }`}
                            >
                                <Icon size={16} className="shrink-0" aria-hidden="true" />
                                <span className="truncate max-w-full">{tab.label}</span>
                            </button>
                        );
                    })}
                </div>
            </div>

            {/* Main content area */}
            <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-surface-50 dark:bg-surface-950">
                {/* Scrollable Content Pane */}
                <div className="settings-pane flex-1 min-h-0 overflow-y-auto pb-[calc(3rem+env(safe-area-inset-bottom))] md:pb-6 md:p-6">
                    <div className="w-full space-y-4 md:mt-2">
                        {/* ═══ TAB: NEGOCIO ═══ */}
                        {(activeTab === 'negocio' || mountedTabs.negocio) && (
                            <div className={activeTab === 'negocio' ? '' : 'hidden'}>
                                <SettingsTabNegocio
                                    businessName={businessName} setBusinessName={setBusinessName}
                                    businessRif={businessRif} setBusinessRif={setBusinessRif}
                                    businessPhone={businessPhone} setBusinessPhone={setBusinessPhone}
                                    businessAddress={businessAddress} setBusinessAddress={setBusinessAddress}
                                    labelCurrencyMode={labelCurrencyMode} setLabelCurrencyMode={setLabelCurrencyMode}
                                    copEnabled={copEnabled} setCopEnabled={setCopEnabled}
                                    autoCopEnabled={autoCopEnabled} setAutoCopEnabled={setAutoCopEnabled}
                                    tasaCopManual={tasaCopManual} setTasaCopManual={setTasaCopManual}
                                    copPrimary={copPrimary} setCopPrimary={setCopPrimary}
                                    calculatedTasaCop={calculatedTasaCop}
                                    handleSaveBusinessData={handleSaveBusinessData}
                                    hasUnsavedBusinessData={hasUnsavedBusinessData}
                                    forceHeartbeat={forceHeartbeat}
                                    showToast={showToast}
                                    triggerHaptic={triggerHaptic}
                                />
                            </div>
                        )}

                        {/* ═══ TAB: VENTAS ═══ */}
                        {(activeTab === 'ventas' || mountedTabs.ventas) && (
                            <div className={activeTab === 'ventas' ? '' : 'hidden'}>
                                <SettingsTabVentas
                                    allowNegativeStock={allowNegativeStock} setAllowNegativeStock={setAllowNegativeStock}
                                    forceHeartbeat={forceHeartbeat}
                                    showToast={showToast}
                                    triggerHaptic={triggerHaptic}
                                    paperWidth={paperWidth}
                                    setPaperWidth={setPaperWidth}
                                />
                            </div>
                        )}

                        {/* ═══ TAB: USUARIOS ═══ */}
                        {(activeTab === 'usuarios' || mountedTabs.usuarios) && (
                            <div className={activeTab === 'usuarios' ? '' : 'hidden'}>
                                <SettingsTabUsuarios
                                    requireLogin={requireLogin}
                                    setRequireLogin={setRequireLogin}
                                    autoLockMinutes={autoLockMinutes}
                                    setAutoLockMinutes={setAutoLockMinutes}
                                    showToast={showToast}
                                    triggerHaptic={triggerHaptic}
                                />
                            </div>
                        )}

                        {/* ═══ TAB: SISTEMA ═══ */}
                        {(activeTab === 'sistema' || mountedTabs.sistema) && (
                            <div className={activeTab === 'sistema' ? '' : 'hidden'}>
                                <SettingsTabSistema
                                    deviceId={deviceId} idCopied={idCopied} setIdCopied={setIdCopied}
                                    isAdmin={isAdmin}
                                    importStatus={importStatus} statusMessage={statusMessage}
                                    handleExport={handleExport}
                                    handleImportClick={handleImportClick}
                                    handleSyncCloud={handleSyncCloud}
                                    dataConflictPending={dataConflictPending}
                                    handleDataConflictChoice={handleDataConflictChoice}
                                    lastError={lastError}
                                    onDismissError={() => setLastError(null)}
                                    setIsShareOpen={setIsShareOpen}
                                    backupRefreshTick={backupRefreshTick}
                                    setShowDeleteConfirm={setShowDeleteConfirm}
                                    isLicensedCloud={isLicensedCloud}
                                    theme={theme}
                                    toggleTheme={toggleTheme}
                                    triggerHaptic={triggerHaptic}
                                />
                            </div>
                        )}

                        {/* ═══ TAB: LICENCIA ═══ */}
                        {(activeTab === 'licencia' || mountedTabs.licencia) && (
                            <div className={activeTab === 'licencia' ? '' : 'hidden'}>
                                <SettingsTabLicencia
                                    deviceId={deviceId}
                                    isAdmin={isAdmin}
                                    triggerHaptic={triggerHaptic}
                                />
                            </div>
                        )}

                        {/* ═══ TAB: CUENTAS ═══ */}
                        {(activeTab === 'cuentas' || mountedTabs.cuentas) && (
                            <div className={activeTab === 'cuentas' ? '' : 'hidden'}>
                                <WalletView rates={rates} />
                            </div>
                        )}

                        {/* Version footer */}
                        <div className="text-center py-4">
                            <p className="text-[10px] text-slate-400 dark:text-slate-600 font-bold">{NUBE_BRAND.wordmark} v{import.meta.env.VITE_APP_VERSION}</p>
                        </div>
                    </div>
                </div>
            </div>

            {/* Delete Confirmation Modal */}
            {showDeleteConfirm && (
                <div className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200" onClick={() => setShowDeleteConfirm(false)}>
                    <div className="bg-surface dark:bg-surface-900 rounded-3xl p-6 w-full max-w-sm shadow-tone-lg animate-in zoom-in-95 duration-200 text-center" onClick={e => e.stopPropagation()}>
                        <div className="w-16 h-16 mx-auto bg-red-100 dark:bg-red-900/30 text-red-500 rounded-full flex items-center justify-center mb-4">
                            <AlertTriangle size={32} aria-hidden="true" />
                        </div>
                        <h3 className="text-xl font-black text-surface-700 dark:text-white mb-2">¿Estás seguro?</h3>
                        <p className="text-sm text-surface-500 dark:text-surface-400 mb-6">
                            Esta acción eliminará <strong>todo el historial de ventas</strong> y dejará las estadísticas en cero.
                            <br/><br/>
                            Para confirmar, escribe <span className="font-mono font-bold text-red-500 bg-red-50 dark:bg-red-900/40 px-1 rounded">ELIMINAR</span> abajo:
                        </p>
                        <input
                            type="text"
                            value={deleteInput}
                            onChange={e => setDeleteInput(e.target.value.toUpperCase())}
                            placeholder="Escribe ELIMINAR"
                            className="input w-full bg-surface-100 dark:bg-surface-950 border border-surface-200 dark:border-slate-800 rounded-xl px-4 py-3 min-h-[48px] text-center font-mono font-bold text-surface-700 dark:text-white mb-4 focus:ring-2 focus:ring-red-500/50 uppercase transition-colors"
                            autoFocus
                        />
                        <div className="flex gap-3">
                            <button
                                onClick={() => { setShowDeleteConfirm(false); setDeleteInput(''); }}
                                className="flex-1 py-3 min-h-[48px] text-sm font-bold text-surface-500 bg-surface-100 dark:bg-surface-800 rounded-xl hover:bg-surface-200 dark:hover:bg-surface-700 active:scale-95 transition-all"
                            >
                                Cancelar
                            </button>
                            <button
                                disabled={deleteInput !== 'ELIMINAR'}
                                onClick={handleDeleteAllData}
                                className="flex-1 py-3 min-h-[48px] text-sm font-bold text-white bg-red-500 rounded-xl hover:bg-red-600 active:scale-95 transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                                Sí, borrar todo
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* INPUT OCULTO — requerido para que handleImportClick funcione */}
            <input
                ref={fileInputRef}
                type="file"
                accept=".json,.gz,application/gzip,application/json"
                onChange={handleFileChange}
                className="hidden"
            />

            <ConfirmModal
                isOpen={Boolean(pendingImport)}
                onClose={cancelImportBackup}
                onConfirm={confirmImportBackup}
                variant="danger"
                title="¿Reemplazar todos los datos?"
                message={`Vas a restaurar el respaldo «${pendingImport?.fileName || 'archivo'}».\n\nEsta acción sobrescribirá por completo tus ventas, inventario, clientes y ajustes actuales en este equipo.`}
                confirmText="Sí, reemplazar datos"
                cancelText="Cancelar"
            />

            <ShareInventoryModal
                isOpen={isShareOpen}
                initialTab={shareModalTab || 'export'}
                deviceId={deviceId}
                onBackupExported={() => setBackupRefreshTick((t) => t + 1)}
                onClose={() => setShareModalTab(null)}
            />
        </div>
    );

    if (isTab) return settingsDialog;

    return (
        <div className="fixed inset-0 z-[150] md:flex md:items-center md:justify-center md:bg-black/50 md:backdrop-blur-xs animate-in fade-in duration-300" onClick={onClose}>
            {settingsDialog}
        </div>
    );
}
