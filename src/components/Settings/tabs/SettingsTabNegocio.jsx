import React from 'react';
import { Store, Coins, Check, Tag } from 'lucide-react';
import { SectionCard, Toggle } from '../../SettingsShared';
import BrandLogoSettings from '../BrandLogoSettings';
import PayrollSettingsCard from '../../Payroll/PayrollSettingsCard';
import { notifyBusinessConfigChanged } from '../../../nube/businessConfigSync';

export default function SettingsTabNegocio({
    businessName, setBusinessName,
    businessRif, setBusinessRif,
    businessPhone, setBusinessPhone,
    businessAddress = '', setBusinessAddress,
    labelCurrencyMode, setLabelCurrencyMode,
    copEnabled, setCopEnabled,
    autoCopEnabled, setAutoCopEnabled,
    tasaCopManual, setTasaCopManual,
    copPrimary, setCopPrimary,
    calculatedTasaCop,
    handleSaveBusinessData,
    hasUnsavedBusinessData = false,
    forceHeartbeat,
    showToast,
    triggerHaptic,
}) {
    return (
        <div className="cq-grid cq-3 items-start">
            {/* Mi Negocio */}
            <div className="col-span-full">
                <SectionCard icon={Store} title="Mi Negocio" subtitle="Datos que aparecen en la entrada, tickets y reportes" iconColor="text-brand">
                    <div className="space-y-4">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                            <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">Nombre del Negocio</label>
                            <input
                                type="text"
                                placeholder="Ej: Mi Bodega C.A."
                                value={businessName}
                                onChange={e => setBusinessName(e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30 transition-all"
                            />
                        </div>
                        <div>
                            <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">RIF o Documento</label>
                            <input
                                type="text"
                                placeholder="Ej: J-12345678-9"
                                value={businessRif}
                                onChange={e => setBusinessRif(e.target.value.toUpperCase())}
                                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30 transition-all uppercase"
                            />
                        </div>
                        <div>
                            <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">Teléfono del Negocio</label>
                            <input
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                placeholder="Ej: 0412 123 4567"
                                value={businessPhone}
                                onChange={e => setBusinessPhone(e.target.value)}
                                className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30 transition-all"
                            />
                            <p className="text-[10px] text-slate-400 mt-1">Te contactaremos por WhatsApp sobre tu licencia, soporte y novedades.</p>
                        </div>
                        </div>
                        {setBusinessAddress && (
                            <div>
                                <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">
                                    Domicilio Fiscal / Dirección del Local
                                </label>
                                <input
                                    type="text"
                                    placeholder="Ej: Av. Bolívar, Local 4, Centro, Valencia, Carabobo"
                                    value={businessAddress}
                                    onChange={e => setBusinessAddress(e.target.value)}
                                    className="w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-brand/30 transition-all"
                                />
                                <p className="text-[10px] text-slate-400 mt-1">Aparece en tus recibos impresos y queda listo para facturación digital.</p>
                            </div>
                        )}
                        <BrandLogoSettings />
                        <div className="flex flex-wrap items-center gap-3">
                            <button
                                onClick={handleSaveBusinessData}
                                className="w-full md:w-auto md:min-w-[200px] md:px-6 flex items-center justify-center gap-2 py-3 min-h-[44px] bg-brand hover:bg-brand-dark text-white font-black text-xs uppercase tracking-wider rounded-xl shadow-sm shadow-brand/20 transition-all active:scale-[0.98] cursor-pointer"
                            >
                                <Check size={16} /> Guardar datos del negocio
                            </button>
                            {hasUnsavedBusinessData && (
                                <span
                                    role="status"
                                    data-testid="business-unsaved-badge"
                                    className="inline-flex items-center px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-[11px] font-bold text-amber-800 dark:text-amber-300"
                                >
                                    Tienes cambios sin guardar
                                </span>
                            )}
                        </div>
                    </div>
                </SectionCard>
            </div>


            {/* Etiquetas de Precios */}
            <SectionCard icon={Tag} title="Etiquetas de Productos" subtitle="Moneda a mostrar en la etiqueta" iconColor="text-brand">
                <div className="space-y-4">
                    <div>
                        <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">Moneda del Precio</label>
                        <div className="grid grid-cols-3 gap-1.5">
                            {[
                                { val: 'bs', label: 'Bs' },
                                { val: 'usd', label: '$' },
                                { val: 'mixto', label: 'Mixto' }
                            ].map(opt => (
                                <button
                                    key={opt.val}
                                    onClick={() => {
                                        setLabelCurrencyMode(opt.val);
                                        localStorage.setItem('label_currency_mode', opt.val);
                                        notifyBusinessConfigChanged();
                                        triggerHaptic?.();
                                        showToast(`Moneda de etiqueta cambiada a ${opt.label}`, 'success');
                                    }}
                                    className={`py-2.5 px-3 min-h-[44px] text-xs font-bold rounded-xl transition-all border text-center ${labelCurrencyMode === opt.val
                                        ? 'bg-brand-light dark:bg-brand/10 border-brand text-brand-dark dark:text-brand shadow-sm'
                                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    {opt.label}
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            </SectionCard>

            {/* Nómina: precio de la mercancía de empleados (P-012, F6) */}
            <PayrollSettingsCard triggerHaptic={triggerHaptic} />

            {/* Monedas COP */}
            <SectionCard icon={Coins} title="Peso Colombiano (COP)" subtitle="Habilitar pagos y cálculos en COP" iconColor="text-amber-500">
                <div className="flex items-center justify-between">
                    <div>
                        <p className="text-sm font-bold text-slate-700 dark:text-slate-200">Habilitar COP</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Pagos y cálculos rápidos</p>
                    </div>
                    <Toggle
                        enabled={copEnabled}
                        color="amber"
                        onChange={() => {
                            const newVal = !copEnabled;
                            setCopEnabled(newVal);
                            localStorage.setItem('cop_enabled', newVal.toString());
                            notifyBusinessConfigChanged();
                            forceHeartbeat();
                            showToast(newVal ? 'COP Habilitado' : 'COP Deshabilitado', 'success');
                            triggerHaptic?.();
                        }}
                    />
                </div>
                {copEnabled && (
                    <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-[13px] font-bold text-slate-700 dark:text-slate-200">COP como Moneda Principal</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">Los precios se muestran primero en pesos</p>
                            </div>
                            <Toggle
                                enabled={copPrimary}
                                color="amber"
                                onChange={() => {
                                    const newVal = !copPrimary;
                                    setCopPrimary(newVal);
                                    localStorage.setItem('cop_primary', newVal.toString());
                                    notifyBusinessConfigChanged();
                                    triggerHaptic?.();
                                    showToast(newVal ? 'COP es moneda principal' : 'USD es moneda principal', 'success');
                                }}
                            />
                        </div>
                        <div className="flex items-center justify-between">
                            <div>
                                <p className="text-[13px] font-bold text-slate-700 dark:text-slate-200">Calcular Automaticamente</p>
                                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">TRM Oficial + Binance USDT</p>
                            </div>
                            <Toggle
                                enabled={autoCopEnabled}
                                color="amber"
                                onChange={() => {
                                    const newVal = !autoCopEnabled;
                                    setAutoCopEnabled(newVal);
                                    localStorage.setItem('auto_cop_enabled', newVal.toString());
                                    triggerHaptic?.();
                                }}
                            />
                        </div>
                        <div>
                            <label className="text-[11px] uppercase tracking-wider font-extrabold text-slate-500 dark:text-slate-400 block mb-1.5">
                                {autoCopEnabled ? 'Tasa Actual Calculada' : 'Tasa Manual (COP por 1 USD)'}
                            </label>
                            <input
                                type="number"
                                placeholder="Ej: 4150"
                                value={autoCopEnabled ? (calculatedTasaCop > 0 ? calculatedTasaCop.toFixed(2) : '') : tasaCopManual}
                                readOnly={autoCopEnabled}
                                onChange={e => {
                                    if (!autoCopEnabled) {
                                        setTasaCopManual(e.target.value);
                                        localStorage.setItem('tasa_cop', e.target.value);
                                    }
                                }}
                                className={`w-full bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2.5 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-amber-500/30 ${autoCopEnabled ? 'text-slate-400 cursor-not-allowed bg-slate-100 dark:bg-slate-800/80' : 'text-amber-600 dark:text-amber-500'}`}
                            />
                            {autoCopEnabled && (
                                <p className="text-[10px] text-amber-700/80 dark:text-amber-400/80 mt-1.5 font-medium">Se actualiza automáticamente cada 30 segundos.</p>
                            )}
                        </div>
                    </div>
                )}
            </SectionCard>
        </div>
    );
}
