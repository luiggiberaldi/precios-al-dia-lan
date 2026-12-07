// Barra lateral plegable — solo PC (lg+). En teléfono y tablet se usa BottomNav.
// Traída de Precios al Día Farmacia (src/app/shared.jsx) con los colores de Bodega.
import { useEffect, useState } from 'react';
import { ChevronsLeft, ChevronsRight, LogOut, Wallet, Wifi, WifiOff } from 'lucide-react';
import { useCart } from '../context/CartContext';
import { useRateContext } from '../context/RateContext';
import FullscreenButton from '../components/FullscreenButton';
import SoundToggleButton from '../components/SoundToggleButton';
import ConfirmModal from '../components/ConfirmModal';
import MyPayrollModal from '../components/Payroll/MyPayrollModal';
import SafeImg from '../components/SafeImg';
import { NUBE_BRAND } from '../nube/brand';
import { getRoleLabel } from '../security/permissions';
import { isLanModeEnabled, getSavedLanRole, isLocalMasterUrl } from '../lan/lanConfig';
import { storageService } from '../utils/storageService';
import { EMPLOYEES_KEY } from '../utils/payrollModel';

const ITEM_BASE = 'flex items-center rounded-[12px] text-sm font-bold transition-colors';
const ITEM_IDLE = 'text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-white/5';

const SHORT_TAB_LABELS = {
  inicio: 'Inicio',
  ventas: 'Vender',
  catalogo: 'Inventario',
  productos: 'Inventario',
  inventario: 'Inventario',
  gestion: 'Gestión',
  clientes: 'Gestión',
  reportes: 'Reportes',
  ajustes: 'Ajustes',
};

function useConnectionBadge() {
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine !== false : true));

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  if (!isOnline) {
    return {
      tone: 'offline',
      label: 'Sin internet',
      tooltip: 'Modo sin conexión: las ventas se guardan en este equipo',
      dotCls: 'bg-amber-500 animate-pulse',
      textCls: 'text-amber-700 dark:text-amber-300',
      bgCls: 'bg-amber-50 dark:bg-amber-950/30 border-amber-200/80 dark:border-amber-800/50',
      Icon: WifiOff,
    };
  }

  const isLan = isLanModeEnabled();
  const role = getSavedLanRole();
  const isMaster = role === 'master' || isLocalMasterUrl();
  const label = isLan ? (isMaster ? 'Caja Principal' : 'Caja conectada') : 'En línea';
  const tooltip = isLan
    ? (isMaster ? 'Caja Principal activa' : 'Conectada a la Caja Principal del local')
    : 'Conectado en línea';

  return {
    tone: 'online',
    label,
    tooltip,
    dotCls: 'bg-emerald-500',
    textCls: 'text-emerald-700 dark:text-emerald-300',
    bgCls: 'bg-emerald-50/80 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40',
    Icon: Wifi,
  };
}

export default function SideNav({ tabs, activeTab, setActiveTab, triggerHaptic, collapsed, onToggle, animateTransition = false, requireLogin, usuarioActivo, logout }) {
  const { cart } = useCart();
  const { effectiveRate } = useRateContext();
  // Cuenta artículos distintos de la cesta, no cantidades (igual que la barra inferior).
  const totalCartItems = Array.isArray(cart) ? cart.length : 0;
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [hasLinkedPayroll, setHasLinkedPayroll] = useState(false);
  const [myPayrollOpen, setMyPayrollOpen] = useState(false);
  const conn = useConnectionBadge();

  // Detecta si el usuario conectado tiene una ficha de nómina vinculada para ofrecer «Mi nómina».
  useEffect(() => {
    const uid = usuarioActivo?.id ? String(usuarioActivo.id) : '';
    if (!uid) {
      setHasLinkedPayroll(false);
      return;
    }
    let cancelled = false;
    const check = () => {
      storageService.getItem(EMPLOYEES_KEY, [])
        .then((list) => {
          if (cancelled) return;
          const found = Array.isArray(list) && list.some(
            (e) => e.activo !== false && e.linkedUserId && String(e.linkedUserId) === uid
          );
          setHasLinkedPayroll(found);
        })
        .catch(() => {
          if (!cancelled) setHasLinkedPayroll(false);
        });
    };
    check();
    const onStorage = (ev) => {
      if (!ev?.detail?.key || ev.detail.key === EMPLOYEES_KEY) check();
    };
    window.addEventListener('app_storage_update', onStorage);
    return () => {
      cancelled = true;
      window.removeEventListener('app_storage_update', onStorage);
    };
  }, [usuarioActivo?.id]);

  // Atajos Alt+1..Alt+N para saltar entre pestañas (solo PC; Alt+número no choca con las F-teclas de Vender).
  useEffect(() => {
    const onKey = (e) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const idx = parseInt(e.key, 10) - 1;
      if (!(idx >= 0 && idx < tabs.length)) return;
      if (window.innerWidth < 1024) return;
      e.preventDefault();
      setActiveTab(tabs[idx].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabs, setActiveTab]);

  const handleLogoutClick = () => {
    triggerHaptic?.();
    if (totalCartItems > 0) {
      setConfirmLogout(true);
      return;
    }
    logout?.();
  };

  return (
    <>
      <aside
        className={`hidden lg:flex fixed left-0 top-0 bottom-0 z-30 flex-col bg-white dark:bg-surface-900 border-r border-slate-200 dark:border-white/10 ${animateTransition ? 'transition-[width] duration-200' : ''} ${collapsed ? 'w-20' : 'w-56'}`}
        aria-label="Navegación principal"
      >
        <div className={`flex items-center gap-3 px-3 pt-4 pb-2 ${collapsed ? 'justify-center px-0' : ''}`}>
          {/* El pwa-splash de Bodega viene en blanco: se usa el ícono «D» de la app. Ruta relativa para Electron. */}
          <SafeImg src="./apple-touch-icon.png" alt="Precios Al Día" className="w-10 h-10 rounded-xl shrink-0 object-contain" />
          {!collapsed && (
            <div className="leading-tight min-w-0">
              <p className="text-sm font-black text-slate-800 dark:text-white truncate">Precios Al Día</p>
              <p className="text-[10px] font-bold tracking-widest text-brand uppercase">{NUBE_BRAND.edition}</p>
            </div>
          )}
        </div>
        <div className="mx-3 my-2 border-t border-slate-200 dark:border-white/15" aria-hidden="true" />
        <nav className={`flex-1 flex flex-col pb-2 pt-0 overflow-y-auto ${collapsed ? 'gap-1.5 px-1.5' : 'gap-1 px-2.5'}`}>
          {tabs.map((tab, idx) => {
            const isActive = activeTab === tab.id;
            const badge = tab.id === 'ventas' ? totalCartItems : (tab.badge || 0);
            const shortLabel = SHORT_TAB_LABELS[tab.id] || tab.label;

            if (collapsed) {
              return (
                <button
                  key={tab.id}
                  data-tour={`tab-${tab.id}`}
                  data-testid={`sidenav-${tab.id}`}
                  title={`${tab.label} (Alt+${idx + 1})`}
                  aria-current={isActive ? 'page' : undefined}
                  onClick={() => { triggerHaptic?.(); setActiveTab(tab.id); }}
                  className="group relative w-full flex flex-col items-center justify-center gap-1 py-1.5 px-1 rounded-[12px] transition-colors"
                >
                  <span
                    className={`w-12 h-8 rounded-full flex items-center justify-center transition-all duration-200 ${
                      isActive
                        ? 'bg-slate-800 text-white shadow-sm dark:bg-white dark:text-slate-900'
                        : 'text-slate-500 group-hover:bg-slate-100 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:bg-white/10 dark:group-hover:text-white'
                    }`}
                  >
                    <tab.icon size={19} strokeWidth={isActive ? 2.4 : 1.9} className="shrink-0" />
                  </span>
                  <span
                    className={`text-[10.5px] leading-tight text-center whitespace-nowrap transition-colors ${
                      isActive
                        ? 'font-bold text-slate-900 dark:text-white'
                        : 'font-medium text-slate-500 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:text-white'
                    }`}
                  >
                    {shortLabel}
                  </span>
                  {badge > 0 && (
                    <span className="absolute top-0.5 right-2 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                      {badge > 99 ? '99+' : badge}
                    </span>
                  )}
                </button>
              );
            }

            return (
              <button
                key={tab.id}
                data-tour={`tab-${tab.id}`}
                data-testid={`sidenav-${tab.id}`}
                aria-current={isActive ? 'page' : undefined}
                onClick={() => { triggerHaptic?.(); setActiveTab(tab.id); }}
                className={`relative w-full h-11 flex items-center gap-3 px-3 rounded-[12px] text-sm font-bold transition-colors ${
                  isActive
                    ? 'bg-slate-800 text-white shadow-sm dark:bg-white dark:text-slate-900'
                    : ITEM_IDLE
                }`}
              >
                <tab.icon size={20} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
                <span className="truncate">{tab.label}</span>
                {badge > 0 && (
                  <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
                {!badge && (
                  <kbd className={`ml-auto text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${isActive ? 'border-white/25 text-white/80 dark:border-slate-900/20 dark:text-slate-700' : 'border-slate-200 text-slate-400 dark:border-white/10 dark:text-slate-500'}`}>Alt+{idx + 1}</kbd>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-2 flex flex-col gap-1.5 border-t border-slate-200 dark:border-white/10">
          {/* Indicador semáforo discreto de conexión (LAN / En línea / Sin internet) */}
          <div
            data-testid="sidenav-connection-status"
            title={conn.tooltip}
            className={`flex items-center border transition-colors ${conn.bgCls} ${collapsed ? 'justify-center py-1.5 px-1 gap-1 rounded-full' : 'px-2.5 py-1.5 gap-2 rounded-[12px]'}`}
          >
            <span className={`w-2 h-2 rounded-full shrink-0 ${conn.dotCls}`} aria-hidden="true" />
            <conn.Icon size={13} className={`shrink-0 ${conn.textCls}`} aria-hidden="true" />
            {!collapsed && (
              <span className={`text-[11px] font-bold truncate ${conn.textCls}`}>{conn.label}</span>
            )}
          </div>

          {requireLogin && usuarioActivo && (
            <div className={`flex items-center gap-2 rounded-[14px] bg-slate-100/80 dark:bg-white/5 ${collapsed ? 'flex-col p-1.5' : 'p-2'}`}>
              {hasLinkedPayroll ? (
                <button
                  type="button"
                  data-testid="sidenav-my-payroll"
                  onClick={() => { triggerHaptic?.(); setMyPayrollOpen(true); }}
                  title={`${usuarioActivo.nombre} · Ver mi nómina`}
                  className={`flex items-center gap-2 min-w-0 text-left rounded-xl transition-colors hover:bg-white/80 dark:hover:bg-white/10 cursor-pointer ${collapsed ? 'p-0.5' : 'flex-1 p-1 -m-1'}`}
                >
                  <div className="relative w-9 h-9 rounded-full bg-brand-light text-brand dark:bg-brand/20 dark:text-brand border border-brand/30 font-black text-xs flex items-center justify-center shrink-0">
                    {(usuarioActivo.nombre || 'U').substring(0, 2).toUpperCase()}
                  </div>
                  {!collapsed && (
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{usuarioActivo.nombre}</p>
                      <p className="text-[10px] font-bold text-brand flex items-center gap-1 mt-0.5">
                        <Wallet size={10} className="shrink-0" aria-hidden="true" />
                        <span>Mi nómina</span>
                      </p>
                    </div>
                  )}
                </button>
              ) : (
                <>
                  <div
                    className="w-9 h-9 rounded-full bg-slate-200/90 text-slate-800 dark:bg-white/15 dark:text-white border border-slate-300/70 dark:border-white/15 font-black text-xs flex items-center justify-center shrink-0"
                    title={`${usuarioActivo.nombre} (${getRoleLabel(usuarioActivo)})`}
                  >
                    {(usuarioActivo.nombre || 'U').substring(0, 2).toUpperCase()}
                  </div>
                  {!collapsed && (
                    <div className="min-w-0 flex-1 leading-tight">
                      <p className="text-xs font-bold text-slate-800 dark:text-white truncate">{usuarioActivo.nombre}</p>
                      <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 dark:text-slate-500">{getRoleLabel(usuarioActivo)}</p>
                    </div>
                  )}
                </>
              )}
              <button
                type="button"
                onClick={handleLogoutClick}
                title="Cerrar sesión"
                aria-label="Cerrar sesión"
                className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 dark:text-slate-400 dark:hover:text-rose-400 transition-colors"
              >
                <LogOut size={17} />
              </button>
            </div>
          )}

          {/* Utilidades compactas: en modo plegado Sonido + Pantalla completa van lado a lado para ahorrar altura */}
          {collapsed ? (
            <div className="flex flex-col gap-1">
              <div className="grid grid-cols-2 gap-1">
                <SoundToggleButton
                  showLabel={false}
                  iconSize={16}
                  triggerHaptic={triggerHaptic}
                  className={`h-9 ${ITEM_BASE} ${ITEM_IDLE} justify-center w-full px-0 cursor-pointer border border-slate-200/70 dark:border-white/10`}
                />
                <FullscreenButton
                  showLabel={false}
                  iconSize={16}
                  className={`h-9 ${ITEM_BASE} ${ITEM_IDLE} justify-center w-full px-0 border border-slate-200/70 dark:border-white/10`}
                />
              </div>
              <button
                type="button"
                onClick={onToggle}
                title="Expandir barra"
                aria-label="Expandir barra lateral"
                data-testid="sidenav-toggle"
                className={`h-9 ${ITEM_BASE} ${ITEM_IDLE} w-full justify-center px-0`}
              >
                <ChevronsRight size={18} className="shrink-0" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1">
              <SoundToggleButton
                showLabel={false}
                iconSize={18}
                triggerHaptic={triggerHaptic}
                className={`h-10 ${ITEM_BASE} ${ITEM_IDLE} justify-center cursor-pointer w-10 shrink-0 px-0 border border-slate-200/70 dark:border-white/10`}
              />
              <FullscreenButton
                showLabel={false}
                iconSize={18}
                className={`h-10 ${ITEM_BASE} ${ITEM_IDLE} justify-center w-10 shrink-0 px-0 border border-slate-200/70 dark:border-white/10`}
              />
              <button
                type="button"
                onClick={onToggle}
                title="Plegar barra"
                aria-label="Plegar barra lateral"
                data-testid="sidenav-toggle"
                className={`h-10 ${ITEM_BASE} ${ITEM_IDLE} flex-1 justify-center gap-2 px-3 border border-slate-200/70 dark:border-white/10`}
              >
                <ChevronsLeft size={18} className="shrink-0" />
                <span className="text-xs">Plegar</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      <ConfirmModal
        isOpen={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        onConfirm={() => {
          setConfirmLogout(false);
          logout?.();
        }}
        title="Tienes productos en la cesta"
        message={`Hay ${totalCartItems} ${totalCartItems === 1 ? 'producto' : 'productos'} sin cobrar en la cesta. ¿Seguro que quieres cerrar sesión?`}
        confirmText="Cerrar sesión"
        cancelText="Seguir vendiendo"
        variant="warning"
      />

      <MyPayrollModal
        isOpen={myPayrollOpen}
        onClose={() => setMyPayrollOpen(false)}
        usuarioActivo={usuarioActivo}
        rate={effectiveRate}
      />
    </>
  );
}
