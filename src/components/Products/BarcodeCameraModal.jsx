import React, { useEffect, useRef, useState } from 'react';
import { Camera, Loader2, RefreshCw, X } from 'lucide-react';

/**
 * Visor liviano de cámara para escanear códigos de barras desde el celular al
 * crear o editar un producto. Carga `html5-qrcode` bajo demanda para no sumar
 * peso al arranque de la app.
 */
export default function BarcodeCameraModal({ isOpen, onScan, onClose }) {
    const [status, setStatus] = useState('starting'); // 'starting' | 'active' | 'denied' | 'error'
    const [errorMsg, setErrorMsg] = useState('');
    const [cameras, setCameras] = useState([]);
    const [cameraIndex, setCameraIndex] = useState(0);
    const scannerRef = useRef(null);
    const containerIdRef = useRef(`barcode-cam-${Math.random().toString(36).slice(2, 8)}`);
    const handledRef = useRef(false);

    useEffect(() => {
        if (!isOpen) return undefined;
        handledRef.current = false;
        let cancelled = false;
        let activeScanner = null;

        const stopSafe = async (instance) => {
            if (!instance) return;
            try {
                if (instance.isScanning) await instance.stop();
            } catch { /* noop */ }
            try {
                instance.clear();
            } catch { /* noop */ }
        };

        const start = async () => {
            setStatus('starting');
            setErrorMsg('');
            try {
                const mod = await import('html5-qrcode');
                if (cancelled) return;
                const { Html5Qrcode, Html5QrcodeSupportedFormats } = mod;

                let list = [];
                try {
                    list = await Html5Qrcode.getCameras();
                } catch {
                    list = [];
                }
                if (cancelled) return;
                setCameras(list || []);

                let targetCamera = { facingMode: 'environment' };
                if (Array.isArray(list) && list.length > 0) {
                    const preferredIdx = list.findIndex((d) => {
                        const l = String(d.label || '').toLowerCase();
                        return l.includes('back') || l.includes('rear') || l.includes('trasera') || l.includes('environment');
                    });
                    const chosenIdx = cameraIndex > 0 && cameraIndex < list.length
                        ? cameraIndex
                        : (preferredIdx >= 0 ? preferredIdx : list.length - 1);
                    targetCamera = list[chosenIdx].id;
                }

                const formats = Html5QrcodeSupportedFormats
                    ? [
                        Html5QrcodeSupportedFormats.EAN_13,
                        Html5QrcodeSupportedFormats.EAN_8,
                        Html5QrcodeSupportedFormats.UPC_A,
                        Html5QrcodeSupportedFormats.UPC_E,
                        Html5QrcodeSupportedFormats.CODE_128,
                        Html5QrcodeSupportedFormats.CODE_39,
                        Html5QrcodeSupportedFormats.ITF,
                        Html5QrcodeSupportedFormats.QR_CODE,
                    ].filter((f) => f !== undefined)
                    : undefined;

                activeScanner = new Html5Qrcode(containerIdRef.current, formats ? { formatsToSupport: formats, verbose: false } : false);
                scannerRef.current = activeScanner;

                await activeScanner.start(
                    targetCamera,
                    { fps: 12, qrbox: { width: 250, height: 130 } },
                    (decodedText) => {
                        if (handledRef.current || cancelled) return;
                        const code = String(decodedText || '').trim();
                        if (!code) return;
                        handledRef.current = true;
                        try {
                            if (navigator?.vibrate) navigator.vibrate(25);
                        } catch { /* noop */ }
                        stopSafe(activeScanner).finally(() => {
                            if (!cancelled) {
                                onScan?.(code);
                                onClose?.();
                            }
                        });
                    },
                    () => {},
                );

                if (!cancelled) setStatus('active');
            } catch (err) {
                if (cancelled) return;
                const msg = String(err?.message || err || '');
                const denied = /Permission|NotAllowed|denied/i.test(msg);
                setStatus(denied ? 'denied' : 'error');
                setErrorMsg(
                    denied
                        ? 'No diste permiso para usar la cámara. Actívalo en los ajustes del navegador para escanear códigos.'
                        : 'No pudimos abrir la cámara en este equipo. Puedes escribir el código manualmente.',
                );
            }
        };

        start();

        return () => {
            cancelled = true;
            const inst = activeScanner || scannerRef.current;
            scannerRef.current = null;
            stopSafe(inst);
        };
    }, [isOpen, cameraIndex, onScan, onClose]);

    if (!isOpen) return null;

    return (
        <div
            className="fixed inset-0 z-[140] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={onClose}
            role="dialog"
            aria-modal="true"
            aria-label="Escanear código de barras con cámara"
        >
            <div
                className="w-full max-w-sm bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
            >
                <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        <Camera size={18} className="text-brand shrink-0" />
                        <h3 className="text-sm font-black text-slate-800 dark:text-white truncate">
                            Escanear código de barras
                        </h3>
                    </div>
                    <div className="flex items-center gap-1">
                        {cameras.length > 1 && (
                            <button
                                type="button"
                                onClick={() => setCameraIndex((i) => (i + 1) % cameras.length)}
                                title="Cambiar cámara"
                                aria-label="Cambiar cámara"
                                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                            >
                                <RefreshCw size={15} />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Cerrar escáner"
                            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>

                <div className="p-4 space-y-3">
                    <div className="relative w-full min-h-[220px] rounded-2xl bg-slate-950 overflow-hidden flex items-center justify-center">
                        <div id={containerIdRef.current} className="w-full h-full" />
                        {status === 'starting' && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white text-xs font-bold bg-slate-950/80">
                                <Loader2 size={24} className="animate-spin text-brand" />
                                <span>Abriendo cámara…</span>
                            </div>
                        )}
                        {(status === 'denied' || status === 'error') && (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center bg-slate-900 text-slate-200">
                                <Camera size={28} className="text-amber-400" />
                                <p className="text-xs font-semibold leading-relaxed">{errorMsg}</p>
                            </div>
                        )}
                    </div>
                    <p className="text-[11px] text-center font-medium text-slate-500 dark:text-slate-400">
                        Apunta la cámara al código de barras del empaque; se capturará automáticamente.
                    </p>
                </div>
            </div>
        </div>
    );
}
