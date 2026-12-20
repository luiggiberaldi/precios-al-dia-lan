package com.preciosaldia.lan;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.speech.RecognizerIntent;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayList;

/**
 * Plugin nativo de búsqueda por voz en Android (RecognizerIntent + permiso RECORD_AUDIO).
 * Evita los fallos de webkitSpeechRecognition dentro de WebView y pide el permiso nativo
 * de micrófono automáticamente en Android 9–16.
 */
@CapacitorPlugin(
    name = "VoiceSearch",
    permissions = {
        @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class VoiceSearchPlugin extends Plugin {

    @PluginMethod
    public void listen(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            requestPermissionForAlias("microphone", call, "micPermissionCallback");
            return;
        }
        launchRecognizer(call);
    }

    @PermissionCallback
    private void micPermissionCallback(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) {
            launchRecognizer(call);
        } else {
            call.reject("PERMISSION_DENIED");
        }
    }

    private void launchRecognizer(PluginCall call) {
        String lang = call.getString("language", "es-VE");
        String prompt = call.getString("prompt", "Di el nombre del producto…");

        Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang);
        intent.putExtra(RecognizerIntent.EXTRA_PROMPT, prompt);
        intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1);

        try {
            startActivityForResult(call, intent, "onSpeechResult");
        } catch (ActivityNotFoundException err) {
            call.reject("NO_SPEECH_SERVICE");
        } catch (Exception err) {
            call.reject("SPEECH_ERROR");
        }
    }

    @ActivityCallback
    private void onSpeechResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        JSObject out = new JSObject();
        if (result.getResultCode() == Activity.RESULT_OK && result.getData() != null) {
            ArrayList<String> matches = result.getData().getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
            String best = (matches != null && !matches.isEmpty() && matches.get(0) != null)
                ? matches.get(0).trim()
                : "";
            out.put("text", best);
            out.put("cancelled", false);
            call.resolve(out);
            return;
        }
        out.put("text", "");
        out.put("cancelled", true);
        call.resolve(out);
    }
}
