/**
 * Sección de configuración de impresora térmica para el panel de Ajustes.
 *
 * Props:
 *  - paperWidth   {'58'|'80'}  Ancho actual del papel (controlado por SettingsView).
 *  - setPaperWidth (width: string) => void  Setter que actualiza localStorage y re-renderiza SettingsView.
 *  - showToast    (msg: string, type: string) => void
 *  - triggerHaptic () => void
 */
import React, { useState, useEffect, useCallback } from 'react';
import { Printer, Download, HelpCircle, Check, RefreshCw, Zap, Wifi } from 'lucide-react';
import { imprimirTicketPrueba } from '../../utils/printerTestUtils';
import {
    isSilentPrintEnabled,
    setSilentPrintEnabled,
    getSavedPrinterName,
    setSavedPrinterName,
    isLanPrintEnabled,
    setLanPrintEnabled,
    getSavedLanPrinterName,
    setSavedLanPrinterName,
} from '../../utils/printerUtils';
import { getElectronPrinterApi, isLanModeEnabled } from '../../lan/lanConfig';
import { getDeviceClient } from '../../nube/nubeSupabase';
import CustomSelect from '../CustomSelect';

export default function PrinterHardwareManager({ paperWidth, setPaperWidth, showToast, triggerHaptic }) {
    const electronPrinter = getElectronPrinterApi();
    const hasElectronPrinter = Boolean(electronPrinter?.printSilent);
    const lanEnabled = isLanModeEnabled();

    const [silentEnabled, setSilentEnabledState] = useState(() => isSilentPrintEnabled());
    const [selectedPrinter, setSelectedPrinterState] = useState(() => getSavedPrinterName());
    const [localPrinters, setLocalPrinters] = useState([]);
    const [loadingLocal, setLoadingLocal] = useState(false);

    const [lanPrintOn, setLanPrintOnState] = useState(() => isLanPrintEnabled());
    const [selectedLanPrinter, setSelectedLanPrinterState] = useState(() => getSavedLanPrinterName());
    const [lanPrinters, setLanPrinters] = useState([]);
    const [lanPrinterSupported, setLanPrinterSupported] = useState(false);
    const [loadingLan, setLoadingLan] = useState(false);

    const loadLocalPrinters = useCallback(async () => {
        if (!electronPrinter?.list) return;
        setLoadingLocal(true);
        try {
            const list = await electronPrinter.list();
            setLocalPrinters(Array.isArray(list) ? list : []);
        } catch {
            setLocalPrinters([]);
        } finally {
            setLoadingLocal(false);
        }
    }, [electronPrinter]);

    const loadLanPrinters = useCallback(async () => {
        if (!lanEnabled) return;
        const client = getDeviceClient();
        if (!client?.lan?.listPrinters) return;
        setLoadingLan(true);
        try {
            const res = await client.lan.listPrinters();
            setLanPrinterSupported(Boolean(res?.supported));
            setLanPrinters(Array.isArray(res?.printers) ? res.printers : []);
        } catch {
            setLanPrinterSupported(false);
            setLanPrinters([]);
        } finally {
            setLoadingLan(false);
        }
    }, [lanEnabled]);

    useEffect(() => {
        if (hasElectronPrinter) loadLocalPrinters();
    }, [hasElectronPrinter, loadLocalPrinters]);

    useEffect(() => {
        if (lanEnabled && lanPrintOn) loadLanPrinters();
    }, [lanEnabled, lanPrintOn, loadLanPrinters]);

    const handlePaperWidthChange = (width) => {
        setPaperWidth(width);
        localStorage.setItem('printer_paper_width', width);
        triggerHaptic?.();
        showToast?.(`Formato de ticket configurado en ${width} mm`, 'success');
    };

    const handleToggleSilent = () => {
        const next = !silentEnabled;
        setSilentEnabledState(next);
        setSilentPrintEnabled(next);
        triggerHaptic?.();
        showToast?.(next ? 'Impresión directa sin diálogo activada' : 'Se mostrará el diálogo de Windows al imprimir', 'info');
    };

    const handleSelectLocalPrinter = (valOrEvent) => {
        const val = typeof valOrEvent === 'string' ? valOrEvent : valOrEvent.target.value;
        setSelectedPrinterState(val);
        setSavedPrinterName(val);
        triggerHaptic?.();
        showToast?.(val ? `Ticketera seleccionada: ${val}` : 'Usando impresora predeterminada de Windows', 'success');
    };

    const handleToggleLanPrint = () => {
        const next = !lanPrintOn;
        setLanPrintOnState(next);
        setLanPrintEnabled(next);
        triggerHaptic?.();
        if (next) loadLanPrinters();
        showToast?.(
            next ? 'Los recibos se enviarán a la impresora de la Caja Principal' : 'Impresión compartida desactivada',
            'info',
        );
    };

    const handleSelectLanPrinter = (valOrEvent) => {
        const val = typeof valOrEvent === 'string' ? valOrEvent : valOrEvent.target.value;
        setSelectedLanPrinterState(val);
        setSavedLanPrinterName(val);
        triggerHaptic?.();
        showToast?.(val ? `Ticketera LAN seleccionada: ${val}` : 'Usando predeterminada de la Caja Principal', 'success');
    };

    const handlePrintTest = async () => {
        triggerHaptic?.();
        const res = await imprimirTicketPrueba(paperWidth);
        if (res?.mode === 'lan') {
            showToast?.('Ticket de prueba enviado a la Caja Principal (LAN)', 'success');
        } else if (res?.mode === 'electron') {
            showToast?.('Ticket de prueba enviado directo a la impresora', 'success');
        } else {
            showToast?.('Enviando ticket de prueba a la impresora…', 'info');
        }
    };

    const activePrinterSummary = lanEnabled && lanPrintOn
        ? (selectedLanPrinter || 'Predeterminada de Caja Principal (LAN)')
        : hasElectronPrinter && silentEnabled
            ? (selectedPrinter || 'Predeterminada de Windows (Directa)')
            : 'Diálogo de impresión de Windows';

    return (
        <div className="space-y-4">
            {/* ── Resumen visible de impresora elegida ── */}
            <div data-testid="printer-active-summary" className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-brand/5 dark:bg-brand/10 border border-brand/20 text-xs">
                <span className="inline-flex items-center gap-2 font-bold text-slate-700 dark:text-slate-200">
                    <Printer size={15} className="text-brand shrink-0" />
                    <span>Impresora activa: <strong className="text-slate-900 dark:text-white">{activePrinterSummary}</strong></span>
                </span>
                <span className="px-2 py-0.5 rounded-full bg-white dark:bg-slate-900 border border-brand/20 text-[11px] font-black text-brand">
                    Papel {paperWidth} mm
                </span>
            </div>

            {/* ── Selector de ancho de papel ── */}
            <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                    Ancho de papel de tu ticketera
                </label>
                <div className="grid grid-cols-2 gap-2">
                    {[
                        { value: '58', label: '58 mm (Angosto)', sub: 'Impresoras portátiles o compactas' },
                        { value: '80', label: '80 mm (Estándar)', sub: 'Impresoras de caja con guillotina' },
                    ].map(({ value, label, sub }) => (
                        <button
                            key={value}
                            type="button"
                            onClick={() => handlePaperWidthChange(value)}
                            className={`p-3 rounded-xl border text-left transition-all flex items-start gap-2.5 active:scale-[0.98] ${
                                paperWidth === value
                                    ? 'border-brand bg-brand/5 dark:bg-brand/10 ring-2 ring-brand/20'
                                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                        >
                            <div className={`w-4 h-4 rounded-full mt-0.5 border flex items-center justify-center shrink-0 ${
                                paperWidth === value
                                    ? 'border-brand bg-brand text-white'
                                    : 'border-slate-300 dark:border-slate-600'
                            }`}>
                                {paperWidth === value && <Check size={10} />}
                            </div>
                            <div>
                                <div className="text-xs font-black text-slate-800 dark:text-white">{label}</div>
                                <div className="text-[10px] text-slate-400 dark:text-slate-500">{sub}</div>
                            </div>
                        </button>
                    ))}
                </div>
            </div>

            {/* ── Impresión directa silenciosa (Electron PC) ── */}
            {hasElectronPrinter && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2">
                            <Zap size={16} className="text-emerald-500 shrink-0 mt-0.5" />
                            <div>
                                <div className="text-xs font-black text-slate-800 dark:text-white">
                                    Impresión directa (sin pantalla de Windows)
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Envía el ticket al instante al pulsar Imprimir o F10.
                                </div>
                            </div>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={silentEnabled}
                            onClick={handleToggleSilent}
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                                silentEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                        >
                            <span
                                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                    silentEnabled ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                            />
                        </button>
                    </div>

                    {silentEnabled && (
                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <CustomSelect
                                ariaLabel="Ticketera local"
                                value={selectedPrinter}
                                onChange={handleSelectLocalPrinter}
                                className="flex-1 min-w-0"
                                buttonClassName="!text-xs !font-semibold !rounded-xl !border-slate-200 dark:!border-slate-700 !bg-slate-50 dark:!bg-slate-950 !text-slate-800 dark:!text-slate-100 !px-2.5 !py-2 !shadow-none"
                                options={[
                                    { value: '', label: 'Impresora predeterminada de Windows' },
                                    ...localPrinters.map((p) => ({
                                        value: p.name,
                                        label: `${p.displayName || p.name}${p.isDefault ? ' (Predeterminada)' : ''}`,
                                    })),
                                ]}
                            />
                            <button
                                type="button"
                                onClick={loadLocalPrinters}
                                disabled={loadingLocal}
                                title="Actualizar lista de impresoras"
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                                <RefreshCw size={14} className={loadingLocal ? 'animate-spin' : ''} />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* ── Impresión remota hacia Caja Principal (LAN) ── */}
            {lanEnabled && (
                <div className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3">
                    <div className="flex items-center justify-between gap-3">
                        <div className="flex items-start gap-2">
                            <Wifi size={16} className="text-blue-500 shrink-0 mt-0.5" />
                            <div>
                                <div className="text-xs font-black text-slate-800 dark:text-white">
                                    Imprimir en la impresora de la Caja Principal (por el router)
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                    Útil en cajas secundarias o celulares en red sin impresora propia.
                                </div>
                            </div>
                        </div>
                        <button
                            type="button"
                            role="switch"
                            aria-checked={lanPrintOn}
                            onClick={handleToggleLanPrint}
                            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                                lanPrintOn ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                            }`}
                        >
                            <span
                                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                                    lanPrintOn ? 'translate-x-5' : 'translate-x-0.5'
                                }`}
                            />
                        </button>
                    </div>

                    {lanPrintOn && (
                        <div className="flex items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                            <CustomSelect
                                ariaLabel="Ticketera de Caja Principal"
                                value={selectedLanPrinter}
                                onChange={handleSelectLanPrinter}
                                className="flex-1 min-w-0"
                                buttonClassName="!text-xs !font-semibold !rounded-xl !border-slate-200 dark:!border-slate-700 !bg-slate-50 dark:!bg-slate-950 !text-slate-800 dark:!text-slate-100 !px-2.5 !py-2 !shadow-none"
                                options={[
                                    {
                                        value: '',
                                        label: lanPrinterSupported ? 'Predeterminada de la Caja Principal' : 'Caja Principal (predeterminada)',
                                    },
                                    ...lanPrinters.map((p) => ({
                                        value: p.name,
                                        label: `${p.displayName || p.name}${p.isDefault ? ' (Predeterminada)' : ''}`,
                                    })),
                                ]}
                            />
                            <button
                                type="button"
                                onClick={loadLanPrinters}
                                disabled={loadingLan}
                                title="Consultar impresoras de la Caja Principal"
                                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                            >
                                <RefreshCw size={14} className={loadingLan ? 'animate-spin' : ''} />
                            </button>
                        </div>
                    )}
                </div>
            )}

            {/* ── Acciones: descarga e impresión de prueba ── */}
            <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <a
                    href="/drivers/Instalador_Impresora_POS.exe"
                    download="Instalador_Impresora_POS.exe"
                    className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                >
                    <Download size={14} /> Descargar instalador de impresora (.exe)
                </a>

                <button
                    type="button"
                    onClick={handlePrintTest}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs flex items-center justify-center gap-2 shadow-sm transition-all active:scale-[0.98]"
                >
                    <Printer size={14} /> Imprimir Ticket de Prueba
                </button>
            </div>

            {/* ── Instrucción contextual ── */}
            <div className="p-3 rounded-xl bg-blue-50/70 dark:bg-blue-950/20 border border-blue-200/80 dark:border-blue-800/40 text-xs text-slate-700 dark:text-slate-200 flex items-start gap-2.5 leading-relaxed">
                <HelpCircle size={16} className="text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
                <span>
                    <strong className="text-slate-900 dark:text-white">¿Primera vez instalando?</strong> Conecta la impresora de recibos por USB, descarga y ejecuta el instalador seleccionando <em>POS-{paperWidth}</em> · puerto USB001. Luego pulsa <em>Imprimir Ticket de Prueba</em> para verificar márgenes.
                </span>
            </div>
        </div>
    );
}
