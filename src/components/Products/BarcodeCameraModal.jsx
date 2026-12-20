import React, { useEffect, useRef, useState } from 'react';
import { Camera, Flashlight, Loader2, RefreshCw, X } from 'lucide-react';
import { createBarcodeConsensus } from '../../utils/barcodeCameraValidation';

/**
 * Visor de cámara de alta precisión para escanear códigos de barras desde el celular.
 *
 * Mejoras de exactitud:
 *  - Activa el motor nativo de Android/Chrome (`BarcodeDetector` / ML Kit) cuando existe.
 *  - Solo habilita formatos de tienda (EAN-13, EAN-8, UPC-A, UPC-E, CODE-128, QR) evitando
 *    falsos positivos de ITF / CODE-39.
 *  - Exige validación matemática GS1 (dígito verificador) + 2 lecturas idénticas seguidas.
 *  - Pide cámara trasera en HD (1280×720) con enfoque continuo y botón de linterna.
 *  - Usa refs para `onScan`/`onClose` para que la cámara nunca se reinicie en re-renders.
 */
export default function BarcodeCameraModal({ isOpen, onScan, onClose }) {
    const [status, setStatus] = useState('starting'); // 'starting' | 'active' | 'denied' | 'error'
    const [errorMsg, setErrorMsg] = useState('');
    const [cameras, setCameras] = useState([]);
    const [cameraIndex, setCameraIndex] = useState(0);
    const [torchSupported, setTorchSupported] = useState(false);
    const [torchOn, setTorchOn] = useState(false);
    const [candidateCode, setCandidateCode] = useState('');

    const scannerRef = useRef(null);
    const containerIdRef = useRef(`barcode-cam-${Math.random().toString(36).slice(2, 8)}`);
    const handledRef = useRef(false);
    const onScanRef = useRef(onScan);
    const onCloseRef = useRef(onClose);
    useEffect(() => { onScanRef.current = onScan; }, [onScan]);
    useEffect(() => { onCloseRef.current = onClose; }, [onClose]);

    useEffect(() => {
        if (!isOpen) return undefined;
        handledRef.current = false;
        setTorchOn(false);
        setTorchSupported(false);
        setCandidateCode('');

        let cancelled = false;
        let activeScanner = null;
        const consensus = createBarcodeConsensus({ requiredMatches: 2, windowMs: 900 });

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

                const formats = Html5QrcodeSupportedFormats
                    ? [
                        Html5QrcodeSupportedFormats.EAN_13,
                        Html5QrcodeSupportedFormats.EAN_8,
                        Html5QrcodeSupportedFormats.UPC_A,
                        Html5QrcodeSupportedFormats.UPC_E,
                        Html5QrcodeSupportedFormats.CODE_128,
                        Html5QrcodeSupportedFormats.QR_CODE,
                    ].filter((f) => f !== undefined)
                    : undefined;

                activeScanner = new Html5Qrcode(
                    containerIdRef.current,
                    formats
                        ? {
                            formatsToSupport: formats,
                            experimentalFeatures: { useBarCodeDetectorIfSupported: true },
                            verbose: false,
                        }
                        : false
                );
                scannerRef.current = activeScanner;

                const scanConfig = {
                    fps: 15,
                    qrbox: (viewfinderWidth, viewfinderHeight) => ({
                        width: Math.min(300, Math.max(200, Math.floor(viewfinderWidth * 0.86))),
                        height: Math.min(150, Math.max(100, Math.floor(viewfinderHeight * 0.44))),
                    }),
                    videoConstraints: {
                        facingMode: 'environment',
                        width: { ideal: 1280 },
                        height: { ideal: 720 },
                        focusMode: 'continuous',
                    },
                };

                const onDecode = (decodedText) => {
                    if (handledRef.current || cancelled) return;
                    const res = consensus.push(decodedText);
                    if (!res.valid) return;
                    if (!res.confirmed) {
                        setCandidateCode(res.code);
                        return;
                    }
                    handledRef.current = true;
                    setCandidateCode(res.code);
                    try {
                        if (navigator?.vibrate) navigator.vibrate(25);
                    } catch { /* noop */ }
                    stopSafe(activeScanner).finally(() => {
                        if (!cancelled) {
                            onScanRef.current?.(res.code);
                            onCloseRef.current?.();
                        }
                    });
                };

                // Si el usuario eligió una cámara específica con el botón Cambiar, usar su ID;
                // por defecto usar facingMode: 'environment' en HD (evita elegir el lente gran angular).
                const useSpecificId = cameraIndex > 0 && Array.isArray(list) && list[cameraIndex]?.id;
                const primaryTarget = useSpecificId
                    ? list[cameraIndex].id
                    : { facingMode: 'environment' };

                try {
                    await activeScanner.start(primaryTarget, scanConfig, onDecode, () => {});
                } catch {
                    // Respaldo si el teléfono no acepta videoConstraints avanzados
                    const fallbackTarget = Array.isArray(list) && list.length > 0
                        ? list[Math.min(cameraIndex, list.length - 1)].id
                        : { facingMode: 'environment' };
                    await activeScanner.start(
                        fallbackTarget,
                        { fps: 12, qrbox: { width: 250, height: 130 } },
                        onDecode,
                        () => {}
                    );
                }

                if (cancelled) return;
                setStatus('active');

                // Detectar soporte de linterna (torch) en el dispositivo
                try {
                    const caps = activeScanner.getRunningTrackCameraCapabilities?.();
                    if (caps?.torchFeature?.()?.isSupported?.()) {
                        setTorchSupported(true);
                    }
                } catch { /* noop */ }
            } catch (err) {
                if (cancelled) return;
                const msg = String(err?.message || err || '');
                const denied = /Permission|NotAllowed|denied/i.test(msg);
                setStatus(denied ? 'denied' : 'error');
                setErrorMsg(
                    denied
                        ? 'No diste permiso para usar la cámara. Actívalo en los ajustes del teléfono para escanear códigos.'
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
    }, [isOpen, cameraIndex]);

    const toggleTorch = async () => {
        const inst = scannerRef.current;
        if (!inst || !torchSupported) return;
        const next = !torchOn;
        try {
            const caps = inst.getRunningTrackCameraCapabilities?.();
            await caps?.torchFeature?.()?.apply?.(next);
            setTorchOn(next);
        } catch {
            try {
                await inst.applyVideoConstraints({ advanced: [{ torch: next }] });
                setTorchOn(next);
            } catch { /* noop */ }
        }
    };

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
                        {torchSupported && status === 'active' && (
                            <button
                                type="button"
                                onClick={toggleTorch}
                                title={torchOn ? 'Apagar linterna' : 'Encender linterna'}
                                aria-label={torchOn ? 'Apagar linterna' : 'Encender linterna'}
                                aria-pressed={torchOn}
                                className={`min-h-[44px] min-w-[44px] rounded-xl flex items-center justify-center cursor-pointer transition-colors ${
                                    torchOn
                                        ? 'bg-amber-400 text-slate-950'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                            >
                                <Flashlight size={16} />
                            </button>
                        )}
                        {cameras.length > 1 && (
                            <button
                                type="button"
                                onClick={() => setCameraIndex((i) => (i + 1) % cameras.length)}
                                title="Cambiar cámara"
                                aria-label="Cambiar cámara"
                                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                            >
                                <RefreshCw size={15} />
                            </button>
                        )}
                        <button
                            type="button"
                            onClick={onClose}
                            aria-label="Cerrar escáner"
                            className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 flex items-center justify-center cursor-pointer"
                        >
                            <X size={16} />
                        </button>
                    </div>
                </div>

                <div className="p-4 space-y-3">
                    <div className="relative w-full min-h-[240px] rounded-2xl bg-slate-950 overflow-hidden flex items-center justify-center">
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
                        {candidateCode && status === 'active' && (
                            <div className="absolute bottom-2.5 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-emerald-600/95 text-white text-xs font-mono font-black shadow-lg">
                                {candidateCode}
                            </div>
                        )}
                    </div>
                    <p className="text-[11px] text-center font-medium text-slate-500 dark:text-slate-400">
                        Mantén firme el código horizontal dentro del recuadro; se verifica dos veces para evitar errores.
                    </p>
                </div>
            </div>
        </div>
    );
}
