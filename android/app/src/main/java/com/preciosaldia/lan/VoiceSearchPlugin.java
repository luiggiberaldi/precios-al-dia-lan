package com.preciosaldia.lan;

import android.Manifest;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Plugin nativo de búsqueda por voz "Mantener Pulsado" (Push-to-Talk) en Android.
 * Usa android.speech.SpeechRecognizer sin ventana emergente:
 *  - Incluye EXTRA_CALLING_PACKAGE (obligatorio en Android 11+ / Xiaomi HyperOS).
 *  - Usa idioma español estándar ("es-419") con reintento automático en idioma del sistema
 *    si el motor devuelve ERROR_LANGUAGE_NOT_SUPPORTED (12) o UNAVAILABLE (13).
 *  - Espera onReadyForSpeech antes de ejecutar stopListening() para evitar ERROR_CLIENT (5).
 */
@CapacitorPlugin(
    name = "VoiceSearch",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class VoiceSearchPlugin extends Plugin {
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private SpeechRecognizer recognizer;
    private String lastPartial = "";
    private boolean deliveredResult = false;
    private boolean readyForSpeech = false;
    private boolean pendingStop = false;
    private boolean retriedDefaultLang = false;

    @PluginMethod
    public void startListening(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        String lang = call.getString("language", "es-419");
        beginListeningOnMainThread(call, lang, false);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            JSObject out = new JSObject();
            out.put("started", false);
            out.put("permissionJustGranted", true);
            call.resolve(out);
        } else {
            call.reject("PERMISSION_DENIED");
        }
    }

    private void beginListeningOnMainThread(PluginCall call, String lang, boolean isRetry) {
        if (getActivity() == null) {
            if (call != null) call.reject("NO_ACTIVITY");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                if (!SpeechRecognizer.isRecognitionAvailable(getContext())) {
                    if (call != null) call.reject("NO_SPEECH_SERVICE");
                    return;
                }
                destroyRecognizerLocked();
                lastPartial = "";
                deliveredResult = false;
                readyForSpeech = false;
                pendingStop = false;
                retriedDefaultLang = isRetry;

                recognizer = SpeechRecognizer.createSpeechRecognizer(getContext());
                recognizer.setRecognitionListener(new RecognitionListener() {
                    @Override
                    public void onReadyForSpeech(Bundle params) {
                        readyForSpeech = true;
                        if (pendingStop && recognizer != null) {
                            // Dar un breve margen (350 ms) para capturar el final de la palabra
                            mainHandler.postDelayed(() -> {
                                try {
                                    if (recognizer != null && !deliveredResult) {
                                        recognizer.stopListening();
                                    }
                                } catch (Exception ignored) {}
                            }, 350);
                        }
                    }

                    @Override
                    public void onBeginningOfSpeech() {}

                    @Override
                    public void onRmsChanged(float rmsdB) {}

                    @Override
                    public void onBufferReceived(byte[] buffer) {}

                    @Override
                    public void onEndOfSpeech() {}

                    @Override
                    public void onPartialResults(Bundle partialResults) {
                        ArrayList<String> list = partialResults != null
                            ? partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        if (list != null && !list.isEmpty() && list.get(0) != null) {
                            String txt = list.get(0).trim();
                            if (!txt.isEmpty()) {
                                lastPartial = txt;
                            }
                        }
                    }

                    @Override
                    public void onResults(Bundle results) {
                        ArrayList<String> list = results != null
                            ? results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                            : null;
                        String text = (list != null && !list.isEmpty() && list.get(0) != null)
                            ? list.get(0).trim()
                            : lastPartial;
                        deliveredResult = true;
                        JSObject payload = new JSObject();
                        payload.put("text", text != null ? text : "");
                        notifyListeners("voiceResult", payload);
                        notifyListeners("voiceEnd", new JSObject());
                    }

                    @Override
                    public void onError(int error) {
                        // Si ya captamos texto parcial antes de soltar, entregarlo en lugar de fallar
                        if (!deliveredResult && lastPartial != null && !lastPartial.isEmpty()
                            && (error == SpeechRecognizer.ERROR_NO_MATCH
                                || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT
                                || error == SpeechRecognizer.ERROR_CLIENT)) {
                            deliveredResult = true;
                            JSObject payload = new JSObject();
                            payload.put("text", lastPartial);
                            notifyListeners("voiceResult", payload);
                            notifyListeners("voiceEnd", new JSObject());
                            return;
                        }
                        // Si el idioma no está soportado (12/13), reintentar 1 vez con idioma por defecto del teléfono
                        if (!retriedDefaultLang && (error == 12 || error == 13)) {
                            beginListeningOnMainThread(null, null, true);
                            return;
                        }
                        JSObject payload = new JSObject();
                        payload.put("code", error);
                        payload.put("reason", mapErrorReason(error));
                        notifyListeners("voiceError", payload);
                        notifyListeners("voiceEnd", new JSObject());
                    }

                    @Override
                    public void onEvent(int eventType, Bundle params) {}
                });

                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getContext().getPackageName());
                if (lang != null && !lang.trim().isEmpty()) {
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
                    intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
                }
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

                recognizer.startListening(intent);
                if (call != null) {
                    JSObject out = new JSObject();
                    out.put("started", true);
                    out.put("permissionJustGranted", false);
                    call.resolve(out);
                }
            } catch (Exception err) {
                if (call != null) call.reject("SPEECH_ERROR");
            }
        });
    }

    @PluginMethod
    public void stopListening(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            pendingStop = true;
            try {
                if (recognizer != null && readyForSpeech) {
                    recognizer.stopListening();
                }
            } catch (Exception ignored) {}
            call.resolve();
        });
    }

    @PluginMethod
    public void cancelListening(PluginCall call) {
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            destroyRecognizerLocked();
            call.resolve();
        });
    }

    private void destroyRecognizerLocked() {
        mainHandler.removeCallbacksAndMessages(null);
        readyForSpeech = false;
        pendingStop = false;
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Exception ignored) {}
            recognizer = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (getActivity() != null) {
            getActivity().runOnUiThread(this::destroyRecognizerLocked);
        }
        super.handleOnDestroy();
    }

    private String mapErrorReason(int error) {
        if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) return "not-allowed";
        if (error == SpeechRecognizer.ERROR_NO_MATCH || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) return "no-speech";
        if (error == SpeechRecognizer.ERROR_NETWORK || error == SpeechRecognizer.ERROR_NETWORK_TIMEOUT) return "network";
        if (error == SpeechRecognizer.ERROR_RECOGNIZER_BUSY) return "busy";
        if (error == 12 || error == 13) return "language";
        return "error";
    }
}
