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
      shortLabel: 'Sin red',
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
  const shortLabel = isLan ? (isMaster ? 'Principal' : 'Local') : 'En línea';
  const tooltip = isLan
    ? (isMaster ? 'Caja Principal activa' : 'Conectada a la Caja Principal del local')
    : 'Conectado en línea';

  return {
    tone: 'online',
    label,
    shortLabel,
    tooltip,
    dotCls: 'bg-emerald-500',
    textCls: 'text-emerald-700 dark:text-emerald-300',
    bgCls: 'bg-emerald-50/80 dark:bg-emerald-950/20 border-emerald-200/70 dark:border-emerald-900/40',
    Icon: Wifi,
  };
}

export default function SideNav({ tabs, activeTab, setActiveTab, triggerHaptic, collapsed, onToggle, animateTransition = false, requireLogin, usuarioActivo, logout, onLogoClick }) {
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

  // Atajos Alt+1..Alt+N para saltar entre pestañas y Ctrl+B para plegar/expandir (solo PC).
  useEffect(() => {
    const onKey = (e) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && String(e.key).toLowerCase() === 'b') {
        const tag = document.activeElement?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || window.innerWidth < 1024) return;
        e.preventDefault();
        onToggle?.();
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const idx = parseInt(e.key, 10) - 1;
      if (!(idx >= 0 && idx < tabs.length)) return;
      if (window.innerWidth < 1024) return;
      e.preventDefault();
      setActiveTab(tabs[idx].id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tabs, setActiveTab, onToggle]);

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
        <div className={collapsed ? 'flex flex-col items-center gap-1.5 px-1.5 pt-2.5 pb-1' : 'flex items-center justify-between gap-2 px-3 pt-3 pb-1.5'}>
          <div
            className="flex items-center gap-2.5 min-w-0 cursor-pointer"
            onClick={onLogoClick}
          >
            {/* Ícono vectorial SVG de Precios al Día (nitidez perfecta en cualquier escala/DPI). Ruta relativa para Electron. */}
            <SafeImg src="./brand-mark.svg" alt="Precios al Día" className="w-9 h-9 p-1 bg-white rounded-xl border border-slate-200/70 dark:border-white/10 shrink-0 object-contain" />
            {!collapsed && (
              <div className="leading-tight min-w-0">
                <p className="text-sm font-black text-slate-800 dark:text-white truncate">Precios al Día</p>
                <p
                  data-testid="sidenav-app-version"
                  className="text-[10px] font-bold tracking-wider text-brand tabular-nums"
                >
                  v{import.meta.env.VITE_APP_VERSION || '2.0.6'}
                </p>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={() => { triggerHaptic?.(); onToggle?.(); }}
            title={collapsed ? 'Expandir barra (Ctrl+B)' : 'Plegar barra (Ctrl+B)'}
            aria-label={collapsed ? 'Expandir barra lateral' : 'Plegar barra lateral'}
            aria-expanded={!collapsed}
            data-testid="sidenav-toggle"
            className={collapsed
              ? 'w-full h-7 rounded-lg border border-slate-200/80 dark:border-white/10 bg-slate-50/90 dark:bg-white/5 hover:border-brand/40 hover:text-brand text-slate-500 dark:text-slate-300 flex items-center justify-center gap-1 text-[10px] font-bold transition-colors cursor-pointer'
              : 'w-9 h-9 rounded-xl border border-slate-200/80 dark:border-white/10 bg-slate-50/90 dark:bg-white/5 hover:border-brand/40 hover:text-brand text-slate-500 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer'}
          >
            {collapsed ? (
              <>
                <ChevronsRight size={13} className="shrink-0" />
                <span>Menú</span>
              </>
            ) : (
              <ChevronsLeft size={17} className="shrink-0" />
            )}
          </button>
        </div>
        <div className="mx-3 my-1.5 border-t border-slate-200 dark:border-white/15" aria-hidden="true" />
        <nav className={`flex-1 flex flex-col pb-1.5 pt-0 overflow-y-auto scrollbar-hide ${collapsed ? 'gap-1 px-1.5' : 'gap-1 px-2.5'}`}>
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
                  className="group relative w-full flex flex-col items-center justify-center gap-0.5 py-1 px-1 rounded-[12px] transition-colors cursor-pointer"
                >
                  <span
                    className={`w-11 h-[30px] rounded-full flex items-center justify-center transition-all duration-200 ${
                      isActive
                        ? 'bg-brand text-white shadow-sm shadow-brand/25'
                        : 'text-slate-500 group-hover:bg-slate-100 group-hover:text-slate-800 dark:text-slate-400 dark:group-hover:bg-white/10 dark:group-hover:text-white'
                    }`}
                  >
                    <tab.icon size={18} strokeWidth={isActive ? 2.4 : 1.9} className="shrink-0" />
                  </span>
                  <span
                    className={`text-[10.5px] leading-tight text-center whitespace-nowrap transition-colors ${
                      isActive
                        ? 'font-bold text-brand dark:text-brand'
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
                className={`relative w-full h-10 flex items-center gap-3 px-3 rounded-[12px] text-sm font-bold transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-brand text-white shadow-sm shadow-brand/25'
                    : ITEM_IDLE
                }`}
              >
                <tab.icon size={19} strokeWidth={isActive ? 2.4 : 2} className="shrink-0" />
                <span className="truncate">{tab.label}</span>
                {badge > 0 && (
                  <span className="ml-auto min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-black flex items-center justify-center">
                    {badge > 99 ? '99+' : badge}
                  </span>
                )}
                {!badge && (
                  <kbd className={`ml-auto text-[9px] font-mono font-bold px-1.5 py-0.5 rounded border ${isActive ? 'border-white/30 text-white/90' : 'border-slate-200 text-slate-400 dark:border-white/10 dark:text-slate-500'}`}>Alt+{idx + 1}</kbd>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-1.5 flex flex-col gap-1.5 border-t border-slate-200 dark:border-white/10">
          {/* Indicador semáforo con texto claro incluso en modo plegado */}
          <div
            data-testid="sidenav-connection-status"
            title={conn.tooltip}
            className={`flex items-center border transition-colors ${conn.bgCls} ${collapsed ? 'flex-col justify-center py-1 px-1 gap-0.5 rounded-xl' : 'px-2.5 py-1.5 gap-2 rounded-[12px]'}`}
          >
            <div className="flex items-center gap-1">
              <span className={`w-2 h-2 rounded-full shrink-0 ${conn.dotCls}`} aria-hidden="true" />
              <conn.Icon size={12} className={`shrink-0 ${conn.textCls}`} aria-hidden="true" />
            </div>
            <span className={`${collapsed ? 'text-[9.5px] leading-none' : 'text-[11px] truncate'} font-bold ${conn.textCls}`}>
              {collapsed ? conn.shortLabel : conn.label}
            </span>
          </div>

          {requireLogin && usuarioActivo && (
            <div className={`flex items-center rounded-[14px] bg-slate-100/80 dark:bg-white/5 ${collapsed ? 'flex-col gap-1 p-1' : 'gap-2 p-1.5'}`}>
              {hasLinkedPayroll ? (
                <button
                  type="button"
                  data-testid="sidenav-my-payroll"
                  onClick={() => { triggerHaptic?.(); setMyPayrollOpen(true); }}
                  title={`${usuarioActivo.nombre} · Ver mi nómina`}
                  className={`flex items-center gap-2 min-w-0 text-left rounded-xl transition-colors hover:bg-white/80 dark:hover:bg-white/10 cursor-pointer ${collapsed ? 'p-0.5' : 'flex-1 p-1 -m-0.5'}`}
                >
                  <div className="relative w-8 h-8 rounded-full bg-brand-light text-brand dark:bg-brand/20 dark:text-brand border border-brand/30 font-black text-xs flex items-center justify-center shrink-0">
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
                    className="w-8 h-8 rounded-full bg-slate-200/90 text-slate-800 dark:bg-white/15 dark:text-white border border-slate-300/70 dark:border-white/15 font-black text-xs flex items-center justify-center shrink-0"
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
                className={`${collapsed ? 'w-full h-8' : 'w-10 h-10'} rounded-lg flex items-center justify-center shrink-0 text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 dark:text-slate-400 dark:hover:text-rose-400 transition-colors cursor-pointer`}
              >
                <LogOut size={16} />
              </button>
            </div>
          )}

          {/* Utilidades compactas: Sonido + Pantalla completa lado a lado (el plegar/expandir vive arriba) */}
          <div className={`grid grid-cols-2 ${collapsed ? 'gap-1' : 'gap-1.5'}`}>
            <SoundToggleButton
              showLabel={false}
              iconSize={collapsed ? 16 : 17}
              triggerHaptic={triggerHaptic}
              className={`${collapsed ? 'h-9' : 'h-10'} ${ITEM_BASE} ${ITEM_IDLE} justify-center w-full px-0 cursor-pointer border border-slate-200/70 dark:border-white/10`}
            />
            <FullscreenButton
              showLabel={false}
              iconSize={collapsed ? 16 : 17}
              className={`${collapsed ? 'h-9' : 'h-10'} ${ITEM_BASE} ${ITEM_IDLE} justify-center w-full px-0 cursor-pointer border border-slate-200/70 dark:border-white/10`}
            />
          </div>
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
