package com.preciosaldia.lan;

import android.content.Context;
import android.net.wifi.WifiManager;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Plugin nativo de descubrimiento LAN para Android:
 * 1) Intenta broadcast UDP (puerto 47801, PDN_LAN_DISCOVER_V1 -> PDN_LAN_HERE_V1).
 * 2) Si el router o firewall de Windows bloquea UDP, escanea rápido la subred Wi-Fi (/24)
 *    en el puerto TCP 47800 consultando /lan/health.
 */
@CapacitorPlugin(name = "LanDiscovery")
public class LanDiscoveryPlugin extends Plugin {
    private static final int DISCOVERY_PORT = 47801;
    private static final int DEFAULT_LAN_PORT = 47800;
    private static final String DISCOVER_MAGIC = "PDN_LAN_DISCOVER_V1";
    private static final String REPLY_MAGIC = "PDN_LAN_HERE_V1";

    @PluginMethod
    public void discoverServers(PluginCall call) {
        final int timeoutMs = Math.max(800, Math.min(4000, call.getInt("timeoutMs", 1200)));

        new Thread(() -> {
            WifiManager.MulticastLock multicastLock = null;
            DatagramSocket socket = null;
            Map<String, JSObject> found = Collections.synchronizedMap(new LinkedHashMap<>());

            try {
                Context ctx = getContext();
                if (ctx != null) {
                    WifiManager wifi = (WifiManager) ctx.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                    if (wifi != null) {
                        multicastLock = wifi.createMulticastLock("PreciosAlDiaLanDiscovery");
                        multicastLock.setReferenceCounted(true);
                        multicastLock.acquire();
                    }
                }

                // Paso 1: Descubrimiento rápido por UDP broadcast
                socket = new DatagramSocket();
                socket.setBroadcast(true);
                socket.setSoTimeout(250);

                byte[] payload = DISCOVER_MAGIC.getBytes(StandardCharsets.UTF_8);
                Set<InetAddress> targets = collectBroadcastTargets();
                sendProbe(socket, payload, targets);

                long start = System.currentTimeMillis();
                boolean resent = false;
                byte[] buf = new byte[4096];

                while (System.currentTimeMillis() - start < timeoutMs) {
                    if (!resent && System.currentTimeMillis() - start >= 350 && found.isEmpty()) {
                        resent = true;
                        sendProbe(socket, payload, targets);
                    }
                    try {
                        DatagramPacket packet = new DatagramPacket(buf, buf.length);
                        socket.receive(packet);
                        String text = new String(packet.getData(), packet.getOffset(), packet.getLength(), StandardCharsets.UTF_8).trim();
                        JSONObject json = new JSONObject(text);
                        if (!REPLY_MAGIC.equals(json.optString("magic"))) continue;

                        int port = json.optInt("port", DEFAULT_LAN_PORT);
                        String senderIp = packet.getAddress() != null ? packet.getAddress().getHostAddress() : "";
                        String primaryUrl = (senderIp != null && !senderIp.isEmpty())
                            ? "http://" + senderIp + ":" + port
                            : "";

                        JSONArray urlsArr = json.optJSONArray("urls");
                        if (primaryUrl.isEmpty() && urlsArr != null && urlsArr.length() > 0) {
                            primaryUrl = urlsArr.optString(0, "");
                        }
                        if (primaryUrl.isEmpty()) continue;

                        putServer(found, primaryUrl, json.optString("businessName", ""), json.optString("lanId", ""), port);
                    } catch (SocketTimeoutException ignored) {
                        // Seguir esperando hasta timeoutMs
                    } catch (Exception ignored) {
                        // Paquete ignorado
                    }
                }

                // Paso 2: Si UDP no encontró nada (router o firewall bloquea UDP 47801),
                // escanear en paralelo la subred Wi-Fi /24 en TCP 47800.
                if (found.isEmpty()) {
                    scanLocalSubnets(found);
                }

                JSArray servers = new JSArray();
                synchronized (found) {
                    for (JSObject srv : found.values()) {
                        servers.put(srv);
                    }
                }
                JSObject result = new JSObject();
                result.put("servers", servers);
                call.resolve(result);
            } catch (Exception err) {
                call.reject("No se pudo buscar en la red Wi-Fi: " + err.getMessage());
            } finally {
                if (socket != null) {
                    try { socket.close(); } catch (Exception ignored) {}
                }
                if (multicastLock != null && multicastLock.isHeld()) {
                    try { multicastLock.release(); } catch (Exception ignored) {}
                }
            }
        }).start();
    }

    private void putServer(Map<String, JSObject> found, String url, String businessName, String lanId, int port) {
        String cleanName = (businessName != null && !businessName.trim().isEmpty())
            ? businessName.trim()
            : "Caja Principal";
        String key = (lanId != null && !lanId.isEmpty()) ? lanId : url;
        JSObject item = new JSObject();
        item.put("url", url);
        item.put("businessName", cleanName);
        item.put("lanId", lanId != null ? lanId : "");
        item.put("port", port);
        found.put(key, item);
    }

    private void scanLocalSubnets(Map<String, JSObject> found) {
        List<String> localIps = collectLocalIpv4Addresses();
        Set<String> prefixes = new HashSet<>();
        for (String ip : localIps) {
            int lastDot = ip.lastIndexOf('.');
            if (lastDot > 0) {
                prefixes.add(ip.substring(0, lastDot + 1));
            }
        }
        if (prefixes.isEmpty()) return;

        ExecutorService pool = Executors.newFixedThreadPool(36);
        try {
            for (String prefix : prefixes) {
                for (int host = 1; host <= 254; host++) {
                    final String candidateIp = prefix + host;
                    if (localIps.contains(candidateIp)) continue;
                    pool.submit(() -> probeHealthEndpoint(candidateIp, DEFAULT_LAN_PORT, found));
                }
            }
            pool.shutdown();
            pool.awaitTermination(3800, TimeUnit.MILLISECONDS);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } finally {
            pool.shutdownNow();
        }
    }

    private void probeHealthEndpoint(String ip, int port, Map<String, JSObject> found) {
        // Comprobación TCP ultrarrápida antes de abrir HTTP
        try (Socket s = new Socket()) {
            s.connect(new InetSocketAddress(ip, port), 320);
        } catch (Exception ignored) {
            return;
        }

        HttpURLConnection conn = null;
        try {
            URL url = new URL("http://" + ip + ":" + port + "/lan/health");
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(600);
            conn.setReadTimeout(900);
            conn.setRequestMethod("GET");
            if (conn.getResponseCode() != 200) return;

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) sb.append(line);
            }
            JSONObject json = new JSONObject(sb.toString());
            if (!json.optBoolean("ok", false) || !"lan".equals(json.optString("edition"))) return;

            putServer(
                found,
                "http://" + ip + ":" + port,
                json.optString("businessName", ""),
                json.optString("lanId", ""),
                json.optInt("port", port)
            );
        } catch (Exception ignored) {
            // No es una Caja Principal
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private List<String> collectLocalIpv4Addresses() {
        List<String> out = new ArrayList<>();
        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                Enumeration<InetAddress> addrs = iface.getInetAddresses();
                while (addrs.hasMoreElements()) {
                    InetAddress addr = addrs.nextElement();
                    if (addr instanceof Inet4Address && !addr.isLoopbackAddress()) {
                        String ip = addr.getHostAddress();
                        if (ip != null && (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172."))) {
                            out.add(ip);
                        }
                    }
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    private Set<InetAddress> collectBroadcastTargets() {
        Set<InetAddress> targets = new HashSet<>();
        try {
            targets.add(InetAddress.getByName("255.255.255.255"));
        } catch (Exception ignored) {}

        try {
            Enumeration<NetworkInterface> ifaces = NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                NetworkInterface iface = ifaces.nextElement();
                if (!iface.isUp() || iface.isLoopback()) continue;
                for (InterfaceAddress addr : iface.getInterfaceAddresses()) {
                    if (addr.getAddress() instanceof Inet4Address && addr.getBroadcast() != null) {
                        targets.add(addr.getBroadcast());
                    }
                }
            }
        } catch (Exception ignored) {}

        return targets;
    }

    private void sendProbe(DatagramSocket socket, byte[] payload, Set<InetAddress> targets) {
        for (InetAddress target : targets) {
            try {
                DatagramPacket packet = new DatagramPacket(payload, payload.length, target, DISCOVERY_PORT);
                socket.send(packet);
            } catch (Exception ignored) {}
        }
    }
}
