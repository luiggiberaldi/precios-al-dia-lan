import { useState, useRef, useEffect } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { showToast } from '../components/Toast';

const NativeVoiceSearch = registerPlugin('VoiceSearch');
const isNativeAndroid = () => Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';

export function useVoiceSearch({ onResult, triggerHaptic }) {
    const [isRecording, setIsRecording] = useState(false);
    const [isProcessingAudio, setIsProcessingAudio] = useState(false);
    const recognitionRef = useRef(null);
    const nativeHoldingRef = useRef(false);
    const nativeListeningRef = useRef(false);
    const pendingTranscriptRef = useRef('');

    // HOOK-019: Refs estables para que cleanup funcione aunque cambien los callbacks.
    const onResultRef = useRef(onResult);
    const triggerHapticRef = useRef(triggerHaptic);
    useEffect(() => { onResultRef.current = onResult; }, [onResult]);
    useEffect(() => { triggerHapticRef.current = triggerHaptic; }, [triggerHaptic]);

    // Listeners nativos de Android SpeechRecognizer (Push-to-Talk sin popup)
    useEffect(() => {
        if (!isNativeAndroid()) return undefined;
        let active = true;
        const handles = [];

        const setup = async () => {
            try {
                const h1 = await NativeVoiceSearch.addListener('voiceResult', ({ text }) => {
                    if (!active) return;
                    nativeListeningRef.current = false;
                    nativeHoldingRef.current = false;
                    setIsRecording(false);
                    setIsProcessingAudio(false);
                    const cleanText = String(text || '').replace(/[.,!?]$/, '').trim();
                    if (cleanText) {
                        onResultRef.current?.(cleanText);
                    } else {
                        showToast('No se detectó voz. Intenta de nuevo.', 'warning');
                    }
                });
                const h2 = await NativeVoiceSearch.addListener('voiceError', ({ reason, code }) => {
                    if (!active) return;
                    nativeListeningRef.current = false;
                    nativeHoldingRef.current = false;
                    setIsRecording(false);
                    setIsProcessingAudio(false);
                    if (reason === 'no-speech') {
                        showToast('No se detectó voz. Mantén pulsado y habla claro.', 'warning');
                    } else if (reason === 'not-allowed') {
                        showToast('Permiso de micrófono denegado. Actívalo en Ajustes del teléfono.', 'warning');
                    } else if (reason === 'network') {
                        showToast('El dictado por voz necesita conexión o idioma sin conexión en Google.', 'warning');
                    } else if (reason === 'busy') {
                        showToast('El micrófono está ocupado. Espera un segundo e intenta de nuevo.', 'warning');
                    } else if (reason === 'language') {
                        showToast('Activa el idioma español en el dictado por voz de Google en tu teléfono.', 'warning');
                    } else {
                        showToast(`No se pudo procesar el audio${code ? ` (código ${code})` : ''}. Inténtalo de nuevo.`, 'error');
                    }
                });
                const h3 = await NativeVoiceSearch.addListener('voiceEnd', () => {
                    if (!active) return;
                    nativeListeningRef.current = false;
                    setIsRecording(false);
                    setIsProcessingAudio(false);
                });
                handles.push(h1, h2, h3);
            } catch { /* noop */ }
        };
        setup();

        return () => {
            active = false;
            handles.forEach((h) => { try { h?.remove?.(); } catch { /* noop */ } });
            try { NativeVoiceSearch.cancelListening?.(); } catch { /* noop */ }
        };
    }, []);

    // HOOK-019: Cleanup global al desmontar el componente en Web/PC
    useEffect(() => {
        return () => {
            if (recognitionRef.current) {
                try { recognitionRef.current.abort(); } catch (_) { /* noop */ }
                recognitionRef.current = null;
            }
        };
    }, []);

    const startRecording = async () => {
        if (isRecording || isProcessingAudio) return;

        // Modo Android nativo: mantener pulsado para hablar, soltar para escribir
        if (isNativeAndroid()) {
            nativeHoldingRef.current = true;
            setIsRecording(true);
            setIsProcessingAudio(false);
            triggerHapticRef.current && triggerHapticRef.current();
            try {
                const res = await NativeVoiceSearch.startListening({ language: 'es-419' });
                if (res?.permissionJustGranted) {
                    nativeHoldingRef.current = false;
                    nativeListeningRef.current = false;
                    setIsRecording(false);
                    showToast('Permiso concedido. Mantén pulsado el micrófono para hablar.', 'success');
                    return;
                }
                if (res?.started) {
                    nativeListeningRef.current = true;
                    // Si el usuario ya soltó mientras arrancaba, detener de inmediato para entregar resultado
                    if (!nativeHoldingRef.current) {
                        setIsRecording(false);
                        setIsProcessingAudio(true);
                        await NativeVoiceSearch.stopListening();
                    }
                }
            } catch (err) {
                nativeHoldingRef.current = false;
                nativeListeningRef.current = false;
                setIsRecording(false);
                setIsProcessingAudio(false);
                const msg = String(err?.message || '').toUpperCase();
                if (msg.includes('PERMISSION_DENIED')) {
                    showToast('Permiso de micrófono denegado. Actívalo en Ajustes del teléfono.', 'warning');
                } else if (msg.includes('NO_SPEECH_SERVICE')) {
                    showToast('Activa o instala Google Voz en tu teléfono para buscar por micrófono.', 'warning');
                } else {
                    showToast('No se pudo iniciar el micrófono.', 'error');
                }
            }
            return;
        }

        // Web Speech API (PC / navegador): escucha mientras se mantiene pulsado y escribe al soltar
        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            showToast('Tu navegador no soporta búsqueda por voz.', 'warning');
            return;
        }

        try {
            const recognition = new SpeechRecognition();
            recognition.lang = 'es-VE';
            recognition.continuous = false;
            recognition.interimResults = true;
            recognition.maxAlternatives = 1;

            pendingTranscriptRef.current = '';

            recognition.onstart = () => {
                setIsRecording(true);
                setIsProcessingAudio(false);
                triggerHapticRef.current && triggerHapticRef.current();
            };

            recognition.onresult = (event) => {
                let finalTranscript = '';
                let interimTranscript = '';
                for (let i = event.resultIndex; i < event.results.length; ++i) {
                    if (event.results[i].isFinal) {
                        finalTranscript += event.results[i][0].transcript;
                    } else {
                        interimTranscript += event.results[i][0].transcript;
                    }
                }
                const currentText = (finalTranscript || interimTranscript).replace(/[.,!?]$/, '').trim();
                if (currentText) {
                    pendingTranscriptRef.current = currentText;
                }
            };

            recognition.onerror = (event) => {
                if (event.error === 'no-speech') {
                    showToast('No se detectó voz. Mantén pulsado y habla claro.', 'warning');
                } else if (event.error === 'not-allowed') {
                    showToast('Permiso de micrófono denegado. Actívalo en configuración.', 'warning');
                } else {
                    showToast('Error al procesar el audio. Inténtalo de nuevo.', 'error');
                }
                pendingTranscriptRef.current = '';
                setIsRecording(false);
                setIsProcessingAudio(false);
            };

            recognition.onend = () => {
                const spoken = pendingTranscriptRef.current;
                pendingTranscriptRef.current = '';
                if (spoken) {
                    onResultRef.current?.(spoken);
                }
                setIsRecording(false);
                setIsProcessingAudio(false);
            };

            recognitionRef.current = recognition;
            setIsRecording(true);
            recognition.start();
        } catch {
            showToast('No se pudo iniciar el reconocimiento de voz.', 'error');
            setIsRecording(false);
            setIsProcessingAudio(false);
        }
    };

    const stopRecording = () => {
        if (isNativeAndroid()) {
            nativeHoldingRef.current = false;
            if (isRecording) {
                setIsRecording(false);
                setIsProcessingAudio(true);
                if (nativeListeningRef.current) {
                    NativeVoiceSearch.stopListening().catch(() => {
                        setIsProcessingAudio(false);
                    });
                }
            }
            return;
        }

        if (recognitionRef.current && isRecording) {
            setIsRecording(false);
            setIsProcessingAudio(true);
            try {
                recognitionRef.current.stop();
            } catch {
                setIsProcessingAudio(false);
            }
        }
    };

    return { isRecording, isProcessingAudio, startRecording, stopRecording };
}
