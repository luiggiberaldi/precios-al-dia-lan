package com.preciosaldia.lan;

import android.content.Context;
import android.content.SharedPreferences;
import androidx.annotation.NonNull;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.concurrent.Executor;

/**
 * Plugin nativo de huella digital / biometría (AndroidX BiometricPrompt).
 * Vincula la huella a UN solo perfil (userId) por teléfono en SharedPreferences privado
 * para evitar accesos cruzados en equipos compartidos.
 */
@CapacitorPlugin(name = "BiometricAuth")
public class BiometricAuthPlugin extends Plugin {
    private static final String PREFS_NAME = "pdn_biometric_binding_v1";
    private static final String KEY_USER_ID = "enrolled_user_id";
    private static final String KEY_USER_PIN = "enrolled_user_pin";

    private SharedPreferences getPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    @PluginMethod
    public void isAvailable(PluginCall call) {
        try {
            BiometricManager manager = BiometricManager.from(getContext());
            int can = manager.canAuthenticate(
                BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
            );
            JSObject res = new JSObject();
            res.put("available", can == BiometricManager.BIOMETRIC_SUCCESS);
            call.resolve(res);
        } catch (Exception err) {
            JSObject res = new JSObject();
            res.put("available", false);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void hasProfilePin(PluginCall call) {
        String userId = call.getString("userId", "");
        SharedPreferences prefs = getPrefs();
        String savedId = prefs.getString(KEY_USER_ID, "");
        String savedPin = prefs.getString(KEY_USER_PIN, "");
        boolean enrolled = userId != null && !userId.isEmpty() && userId.equals(savedId) && !savedPin.isEmpty();
        JSObject res = new JSObject();
        res.put("enrolled", enrolled);
        call.resolve(res);
    }

    @PluginMethod
    public void saveProfilePin(PluginCall call) {
        String userId = call.getString("userId", "");
        String pin = call.getString("pin", "");
        if (userId == null || userId.isEmpty() || pin == null || pin.isEmpty()) {
            call.reject("Faltan datos para guardar la huella.");
            return;
        }
        getPrefs().edit()
            .putString(KEY_USER_ID, userId)
            .putString(KEY_USER_PIN, pin)
            .apply();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void clearProfilePin(PluginCall call) {
        getPrefs().edit().clear().apply();
        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void authenticateAndGetPin(PluginCall call) {
        final String userId = call.getString("userId", "");
        final String title = call.getString("title", "Entrar con huella");
        final String subtitle = call.getString("subtitle", "Confirma tu identidad para abrir tu turno");
        final String cancelText = call.getString("cancelText", "Usar PIN");

        SharedPreferences prefs = getPrefs();
        final String savedId = prefs.getString(KEY_USER_ID, "");
        final String savedPin = prefs.getString(KEY_USER_PIN, "");
        if (userId == null || !userId.equals(savedId) || savedPin.isEmpty()) {
            JSObject res = new JSObject();
            res.put("ok", false);
            res.put("reason", "not_enrolled");
            call.resolve(res);
            return;
        }

        if (!(getActivity() instanceof FragmentActivity)) {
            call.reject("Actividad no compatible con biometría.");
            return;
        }

        final FragmentActivity activity = (FragmentActivity) getActivity();
        activity.runOnUiThread(() -> {
            try {
                Executor executor = ContextCompat.getMainExecutor(activity);
                BiometricPrompt prompt = new BiometricPrompt(activity, executor, new BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(@NonNull BiometricPrompt.AuthenticationResult result) {
                        super.onAuthenticationSucceeded(result);
                        JSObject res = new JSObject();
                        res.put("ok", true);
                        res.put("pin", savedPin);
                        call.resolve(res);
                    }

                    @Override
                    public void onAuthenticationError(int errorCode, @NonNull CharSequence errString) {
                        super.onAuthenticationError(errorCode, errString);
                        JSObject res = new JSObject();
                        res.put("ok", false);
                        res.put("cancelled", errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                            errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                            errorCode == BiometricPrompt.ERROR_CANCELED);
                        res.put("error", errString.toString());
                        call.resolve(res);
                    }

                    @Override
                    public void onAuthenticationFailed() {
                        super.onAuthenticationFailed();
                        // El sistema permite reintentar automáticamente sin cerrar el diálogo
                    }
                });

                BiometricPrompt.PromptInfo promptInfo = new BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText(cancelText)
                    .setAllowedAuthenticators(
                        BiometricManager.Authenticators.BIOMETRIC_STRONG | BiometricManager.Authenticators.BIOMETRIC_WEAK
                    )
                    .build();

                prompt.authenticate(promptInfo);
            } catch (Exception err) {
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("error", err.getMessage());
                call.resolve(res);
            }
        });
    }
}
