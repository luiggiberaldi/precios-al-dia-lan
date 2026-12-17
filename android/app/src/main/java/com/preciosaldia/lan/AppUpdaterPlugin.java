package com.preciosaldia.lan;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Plugin nativo para auto-actualización de APK en Android (descarga con progreso
 * en caché de la app e instalación vía FileProvider + instalador del sistema).
 */
@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long code = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            JSObject res = new JSObject();
            res.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            res.put("versionCode", code);
            call.resolve(res);
        } catch (Exception err) {
            call.reject("No se pudo leer la versión instalada: " + err.getMessage());
        }
    }

    @PluginMethod
    public void downloadApk(PluginCall call) {
        final String rawUrl = call.getString("url", "");
        final String fileName = call.getString("fileName", "update.apk").replaceAll("[^a-zA-Z0-9._-]", "_");
        if (rawUrl == null || !rawUrl.startsWith("https://")) {
            call.reject("URL de actualización inválida (debe usar HTTPS).");
            return;
        }

        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, fileName);
                File tmpFile = new File(dir, fileName + ".part");

                // Seguir redirecciones HTTPS (GitHub Releases redirige a objects.githubusercontent.com)
                String currentUrl = rawUrl;
                for (int hops = 0; hops < 5; hops++) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "PreciosAlDia-Android-Updater");
                    int status = conn.getResponseCode();
                    if (status == HttpURLConnection.HTTP_MOVED_PERM ||
                        status == HttpURLConnection.HTTP_MOVED_TEMP ||
                        status == 307 || status == 308) {
                        String next = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (next == null || next.isEmpty()) break;
                        currentUrl = next;
                    } else {
                        break;
                    }
                }

                if (conn == null || conn.getResponseCode() != HttpURLConnection.HTTP_OK) {
                    int code = conn != null ? conn.getResponseCode() : 0;
                    call.reject("No se pudo descargar la actualización (HTTP " + code + ").");
                    return;
                }

                long totalBytes = conn.getContentLengthLong();
                long transferred = 0;
                long lastEmitMs = 0;
                long startMs = System.currentTimeMillis();

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(tmpFile)) {
                    byte[] buffer = new byte[16384];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        transferred += read;
                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 250) {
                            lastEmitMs = now;
                            emitProgress(transferred, totalBytes, startMs, now);
                        }
                    }
                    out.flush();
                }

                if (outFile.exists()) outFile.delete();
                if (!tmpFile.renameTo(outFile)) {
                    call.reject("No se pudo guardar el archivo de actualización.");
                    return;
                }

                emitProgress(transferred, totalBytes > 0 ? totalBytes : transferred, startMs, System.currentTimeMillis());

                JSObject res = new JSObject();
                res.put("ok", true);
                res.put("filePath", outFile.getAbsolutePath());
                res.put("bytes", transferred);
                call.resolve(res);
            } catch (Exception err) {
                call.reject("Error descargando actualización: " + err.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        }).start();
    }

    @PluginMethod
    public void installApk(PluginCall call) {
        final String filePath = call.getString("filePath", "");
        if (filePath == null || filePath.isEmpty()) {
            call.reject("Falta la ruta del archivo APK.");
            return;
        }
        File file = new File(filePath);
        if (!file.exists()) {
            call.reject("El archivo de actualización ya no existe. Descárgalo de nuevo.", "APK_NOT_FOUND");
            return;
        }

        Context ctx = getContext();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
                Intent permIntent = new Intent(
                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(permIntent);
                JSObject res = new JSObject();
                res.put("ok", false);
                res.put("needsPermission", true);
                call.resolve(res);
                return;
            }

            Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
            Intent intent = new Intent(Intent.ACTION_VIEW);
            intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);

            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Exception err) {
            call.reject("No se pudo abrir el instalador de Android: " + err.getMessage());
        }
    }

    private void emitProgress(long transferred, long totalBytes, long startMs, long nowMs) {
        int pct = totalBytes > 0 ? (int) Math.min(100, Math.round((transferred * 100.0) / totalBytes)) : 0;
        long elapsedMs = Math.max(1, nowMs - startMs);
        long bps = (transferred * 1000L) / elapsedMs;
        JSObject data = new JSObject();
        data.put("percent", pct);
        data.put("transferredBytes", transferred);
        data.put("totalBytes", totalBytes);
        data.put("bytesPerSecond", bps);
        notifyListeners("downloadProgress", data);
    }
}
