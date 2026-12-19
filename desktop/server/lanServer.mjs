/**
 * Servidor HTTP + SSE + descubrimiento UDP de Precios al Día LAN.
 *
 * Corre dentro de la PC Principal (Electron o standalone Node) y expone la base
 * local (lanDb.mjs) para que todas las cajas de la red local trabajen en tiempo real
 * sin necesitar internet.
 */
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { createLanDb } from './lanDb.mjs';
import { createCloudBridge } from './cloudBridge.mjs';
import { createDailyCloudBackupManager } from './dailyCloudBackup.mjs';
import { createLicenseHeartbeatManager } from './licenseHeartbeat.mjs';
import { searchProductImagesMultiTier, fetchExternalImageSafe } from './imageSearchEngine.mjs';

const gzipAsync = promisify(zlib.gzip);
const gunzipAsync = promisify(zlib.gunzip);

export const LAN_PROTOCOL_VERSION = 1;
export const DEFAULT_LAN_PORT = 47800;
export const DEFAULT_DISCOVERY_PORT = 47801;
const DISCOVER_MAGIC = 'PDN_LAN_DISCOVER_V1';
const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_BACKUP_RESTORE_BYTES = 200 * 1024 * 1024;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const VIRTUAL_IFACE_RE = /(vethernet|wsl|hyper-v|docker|podman|\bbr-|veth|virbr|vmware|vmnet|virtualbox|vbox|tailscale|wireguard|\bwg\d*|zerotier|hamachi|radmin|nordlynx|openvpn|\btap|\btun|loopback|isatap|teredo|bluetooth|pseudo)/i;
const PHYSICAL_IFACE_RE = /(ethernet|wi-?fi|wlan|en\d+|eth\d+|local area connection|conexi[oó]n de [aá]rea local|red inal[aá]mbrica)/i;
const VIRTUAL_MAC_PREFIXES = ['00:15:5d:', '00:50:56:', '00:0c:29:', '08:00:27:', '52:54:00:', '02:42:ac:'];

function isCgnatIpv4(ip) {
    const m = ip.match(/^100\.(\d{1,3})\./);
    if (!m) return false;
    const second = Number(m[1]);
    return second >= 64 && second <= 127;
}

function isPrivate172(ip) {
    const m = ip.match(/^172\.(\d{1,3})\./);
    if (!m) return false;
    const second = Number(m[1]);
    return second >= 16 && second <= 31;
}

function isLinkLocalIpv4(ip) {
    return /^169\.254\./.test(ip);
}

function scoreLanCandidate(ifaceName, ip) {
    let score = 0;
    if (PHYSICAL_IFACE_RE.test(ifaceName)) score += 50;
    if (/^192\.168\./.test(ip)) score += 30;
    else if (/^10\./.test(ip)) score += 20;
    else if (isPrivate172(ip)) score += 10;
    else if (isLinkLocalIpv4(ip)) score += 2;
    else score += 5;
    return score;
}

/**
 * Devuelve las direcciones IPv4 LAN ordenadas por prioridad, filtrando interfaces
 * virtuales (Hyper-V, WSL, Docker, VPNs) cuando existe al menos un adaptador físico real.
 * Incluye enlaces directos PC-a-PC (APIPA 169.254.x.x) solo en adaptadores físicos reales,
 * con menor prioridad que redes con router (192.168/10/172).
 */
export function getLanIpv4Addresses(interfaces = os.networkInterfaces()) {
    const physical = [];
    const linkLocalFallback = [];
    const virtualFallback = [];

    for (const [ifaceName, list] of Object.entries(interfaces || {})) {
        for (const info of list || []) {
            const isIpv4 = info && (info.family === 'IPv4' || info.family === 4);
            if (!isIpv4 || info.internal) continue;

            const ip = String(info.address || '').trim();
            if (!ip || ip === '0.0.0.0' || ip.startsWith('127.')) continue;

            const mac = String(info.mac || '').toLowerCase();
            const isVirtual = VIRTUAL_IFACE_RE.test(ifaceName)
                || VIRTUAL_MAC_PREFIXES.some((prefix) => mac.startsWith(prefix))
                || isCgnatIpv4(ip);

            // Las IP 169.254.x.x solo sirven como cable directo en adaptadores físicos reales;
            // en interfaces virtuales (Hyper-V/WSL/Docker) son ruido sin conectividad.
            if (isLinkLocalIpv4(ip)) {
                if (!isVirtual) linkLocalFallback.push({ ip, score: scoreLanCandidate(ifaceName, ip) });
                continue;
            }

            const entry = { ip, score: scoreLanCandidate(ifaceName, ip) };
            if (isVirtual) virtualFallback.push(entry);
            else physical.push(entry);
        }
    }

    const pool = physical.length > 0
        ? physical
        : (linkLocalFallback.length > 0 ? linkLocalFallback : virtualFallback);
    pool.sort((a, b) => b.score - a.score);

    const seen = new Set();
    const ips = [];
    for (const item of pool) {
        if (seen.has(item.ip)) continue;
        seen.add(item.ip);
        ips.push(item.ip);
    }
    return ips;
}

function computeDirectedBroadcast(ip, netmask) {
    const ipParts = String(ip || '').split('.').map(Number);
    const maskParts = String(netmask || '').split('.').map(Number);
    if (ipParts.length !== 4 || maskParts.length !== 4) return null;
    if (ipParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    if (maskParts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null;
    const bcast = ipParts.map((oct, i) => (oct | (~maskParts[i] & 255))).join('.');
    if (bcast === '255.255.255.255' || bcast === '0.0.0.0') return null;
    return bcast;
}

/**
 * Calcula las direcciones de broadcast dirigido por subred (ej. 192.168.1.255)
 * para las interfaces IPv4 activas, priorizando adaptadores físicos.
 * En Windows con múltiples adaptadores, 255.255.255.255 suele salir solo por una
 * interfaz; el broadcast dirigido garantiza que llegue a la red cableada/Wi-Fi real.
 */
export function getLanBroadcastAddresses(interfaces = os.networkInterfaces()) {
    const physical = [];
    const virtualFallback = [];

    for (const [ifaceName, list] of Object.entries(interfaces || {})) {
        for (const info of list || []) {
            const isIpv4 = info && (info.family === 'IPv4' || info.family === 4);
            if (!isIpv4 || info.internal) continue;

            const ip = String(info.address || '').trim();
            if (!ip || ip === '0.0.0.0' || ip.startsWith('127.')) continue;

            const bcast = computeDirectedBroadcast(ip, info.netmask);
            if (!bcast) continue;

            const mac = String(info.mac || '').toLowerCase();
            const isVirtual = VIRTUAL_IFACE_RE.test(ifaceName)
                || VIRTUAL_MAC_PREFIXES.some((prefix) => mac.startsWith(prefix))
                || isCgnatIpv4(ip);

            if (isLinkLocalIpv4(ip) && isVirtual) continue;

            const entry = { bcast, score: scoreLanCandidate(ifaceName, ip) };
            if (isVirtual) virtualFallback.push(entry);
            else physical.push(entry);
        }
    }

    const pool = physical.length > 0 ? physical : virtualFallback;
    pool.sort((a, b) => b.score - a.score);

    const seen = new Set();
    const out = [];
    for (const item of pool) {
        if (seen.has(item.bcast)) continue;
        seen.add(item.bcast);
        out.push(item.bcast);
    }
    return out;
}

function sendJson(res, statusCode, payload) {
    const body = JSON.stringify(payload);
    res.writeHead(statusCode, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
    });
    res.end(body);
}

function readBody(req, limitBytes = MAX_JSON_BYTES) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
            total += chunk.length;
            if (total > limitBytes) {
                reject(Object.assign(new Error('Petición demasiado grande'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
        req.on('error', reject);
    });
}

async function readJsonBody(req) {
    const raw = await readBody(req);
    if (!raw.trim()) return {};
    try {
        return JSON.parse(raw);
    } catch {
        throw Object.assign(new Error('JSON inválido'), { status: 400 });
    }
}

async function readBackupJsonBody(req, limitBytes = MAX_BACKUP_RESTORE_BYTES) {
    const buf = await new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        req.on('data', (chunk) => {
            total += chunk.length;
            if (total > limitBytes) {
                reject(Object.assign(new Error('El respaldo excede el límite máximo permitido (200 MB)'), { status: 413 }));
                req.destroy();
                return;
            }
            chunks.push(chunk);
        });
        req.on('end', () => resolve(Buffer.concat(chunks)));
        req.on('error', reject);
    });
    if (!buf.length) return {};
    const isGzip = (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b)
        || String(req.headers['content-encoding'] || '').toLowerCase().includes('gzip');
    let raw;
    try {
        raw = isGzip ? (await gunzipAsync(buf)).toString('utf8') : buf.toString('utf8');
    } catch {
        throw Object.assign(new Error('Archivo de respaldo comprimido inválido o dañado'), { status: 400 });
    }
    if (!raw.trim()) return {};
    try {
        return JSON.parse(raw);
    } catch {
        throw Object.assign(new Error('JSON inválido en el respaldo'), { status: 400 });
    }
}

function isLocalhostRequest(req) {
    const addr = req.socket?.remoteAddress || '';
    return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function isAllowedLanOrigin(origin, req = null) {
    if (!origin || typeof origin !== 'string') return false;
    if (origin === 'null') {
        // Solo aceptar `Origin: null` (ventanas Electron `file://`) cuando el request proviene de esta misma PC.
        return Boolean(req && isLocalhostRequest(req));
    }
    if (origin.startsWith('file://') || origin.startsWith('app://') || origin.startsWith('capacitor://')) {
        return true;
    }
    try {
        const u = new URL(origin);
        if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
        const h = u.hostname.toLowerCase();
        if (h === 'localhost' || h === '127.0.0.1' || h === '::1' || h === '[::1]' || h.endsWith('.local')) return true;
        if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
        if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(h)) return true;
        const m172 = h.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
        if (m172) {
            const oct = Number(m172[1]);
            if (oct >= 16 && oct <= 31) return true;
        }
        return false;
    } catch {
        return false;
    }
}

function safeSecretMatch(provided, expected) {
    if (!provided || !expected || typeof provided !== 'string' || typeof expected !== 'string') return false;
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(expected, 'utf8');
    if (a.length !== b.length) return false;
    return crypto.timingSafeEqual(a, b);
}

function bearerToken(req, urlObj) {
    const auth = req.headers.authorization || '';
    if (auth.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim();
    // A-10: el token en la dirección (`?token=`) solo se acepta para el stream de eventos,
    // donde un EventSource no puede mandar cabeceras. En otras rutas quedaría en registros.
    if (urlObj?.pathname === '/lan/events') return urlObj.searchParams.get('token') || null;
    return null;
}

/**
 * A-06: qué respaldos en disco borrar. Se conservan los `keepRecent` más nuevos y, además,
 * el último de cada día durante `keepDays` días (un error descubierto días después todavía
 * tiene una copia anterior). Nombres: `respaldo-lan-AAAA-MM-DDTHH-MM-SS.json`.
 */
export function selectDiskBackupsToDelete(fileNames, { keepRecent = 14, keepDays = 30 } = {}) {
    const files = [...fileNames].sort();
    const keep = new Set(files.slice(-keepRecent));
    const lastOfDay = new Map();
    for (const f of files) {
        const day = f.slice('respaldo-lan-'.length, 'respaldo-lan-'.length + 10);
        lastOfDay.set(day, f);
    }
    const days = [...lastOfDay.keys()].sort().slice(-keepDays);
    for (const d of days) keep.add(lastOfDay.get(d));
    return files.filter((f) => !keep.has(f));
}

export async function createLanServer({
    port = DEFAULT_LAN_PORT,
    host = '0.0.0.0',
    dataDir = null,
    imagesDir = null,
    backupsDir = null,
    staticDir = null,
    migrationsDir = undefined,
    enableDiscovery = true,
    discoveryPort = DEFAULT_DISCOVERY_PORT,
    cloudUrl = process.env.PDN_CLOUD_BRIDGE_URL || '',
    cloudAnonKey = process.env.PDN_CLOUD_BRIDGE_KEY || '',
    cloudPollMs = 4000,
    cloudRpcCaller = null,
    enableWebImageFallback = true,
    imageSearchFetch = undefined,
    localAdminSecret = crypto.randomBytes(24).toString('hex'),
    listPrinters = null,
    printHtmlSilent = null,
} = {}) {
    const lanDb = await createLanDb({ dataDir, migrationsDir });
    const hasValidLocalSecret = (req) => isLocalhostRequest(req) && safeSecretMatch(req.headers['x-pdn-local-secret'], localAdminSecret);
    const isAdminAuthorized = (req, session) => Boolean((session && !session.user?.anonymous) || hasValidLocalSecret(req));
    const resolvedImagesDir = imagesDir || (dataDir ? path.join(path.dirname(dataDir), 'pdn-lan-images') : null);
    const resolvedBackupsDir = backupsDir || (dataDir ? path.join(path.dirname(dataDir), 'pdn-lan-backups') : null);
    if (resolvedImagesDir) fs.mkdirSync(resolvedImagesDir, { recursive: true });
    if (resolvedBackupsDir) fs.mkdirSync(resolvedBackupsDir, { recursive: true });

    const memoryImages = new Map();
    const sseClients = new Set();
    const MAX_SSE_BUFFER_BYTES = 512 * 1024;
    const MAX_SNAPSHOT_IMAGES_BYTES = 20 * 1024 * 1024;
    let cloudBridge = null;

    function collectLanImagesSnapshot() {
        const images = {};
        let totalBytes = 0;
        if (resolvedImagesDir && fs.existsSync(resolvedImagesDir)) {
            for (const name of fs.readdirSync(resolvedImagesDir).sort()) {
                const safeName = path.basename(name);
                if (!/\.(png|jpg|jpeg|webp)$/i.test(safeName)) continue;
                const full = path.join(resolvedImagesDir, safeName);
                try {
                    const stat = fs.statSync(full);
                    if (!stat.isFile() || totalBytes + stat.size > MAX_SNAPSHOT_IMAGES_BYTES) continue;
                    const buf = fs.readFileSync(full);
                    totalBytes += buf.length;
                    images[safeName] = buf.toString('base64');
                } catch { /* ignorar archivo ilegible */ }
            }
        } else {
            for (const [name, entry] of memoryImages.entries()) {
                const safeName = path.basename(name);
                if (!entry?.buf || totalBytes + entry.buf.length > MAX_SNAPSHOT_IMAGES_BYTES) continue;
                totalBytes += entry.buf.length;
                images[safeName] = entry.buf.toString('base64');
            }
        }
        return images;
    }

    function restoreLanImagesSnapshot(images) {
        if (!images || typeof images !== 'object') return;
        for (const [rawName, b64] of Object.entries(images)) {
            if (typeof b64 !== 'string' || !b64) continue;
            const safeName = path.basename(rawName);
            if (!/^[a-zA-Z0-9_-]+\.(png|jpg|jpeg|webp)$/i.test(safeName)) continue;
            const buf = Buffer.from(b64, 'base64');
            if (!buf.length || buf.length > MAX_IMAGE_BYTES) continue;
            if (resolvedImagesDir) {
                fs.writeFileSync(path.join(resolvedImagesDir, safeName), buf);
            } else {
                const ext = path.extname(safeName).toLowerCase();
                const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
                memoryImages.set(safeName, { mime, buf });
            }
        }
    }

    function dropSseClient(client) {
        sseClients.delete(client);
        try {
            if (!client.res.writableEnded && !client.res.destroyed) client.res.end();
        } catch {
            /* ignorar cierre */
        }
    }

    function writeSseChunk(client, chunk) {
        if (client.res.writableEnded || client.res.destroyed || (client.res.writableLength || 0) > MAX_SSE_BUFFER_BYTES) {
            dropSseClient(client);
            return;
        }
        try {
            client.res.write(chunk);
        } catch {
            dropSseClient(client);
        }
    }

    function broadcastEvents(events) {
        if (Array.isArray(events) && events.length) {
            cloudBridge?.scheduleSnapshotPush?.();
        }
        if (!Array.isArray(events) || !events.length || !sseClients.size) return;
        for (const ev of events) {
            const payload = `event: db_change\ndata: ${JSON.stringify(ev)}\n\n`;
            const evAccountId = ev?.new?.account_id || ev?.account_id || null;
            for (const client of [...sseClients]) {
                if (evAccountId && client.accountId && String(evAccountId) !== String(client.accountId)) continue;
                writeSseChunk(client, payload);
            }
        }
    }

    cloudBridge = createCloudBridge({
        lanDb,
        cloudUrl,
        cloudAnonKey,
        pollIntervalMs: cloudPollMs,
        rpcCaller: cloudRpcCaller,
        onBroadcastEvents: broadcastEvents,
    });
    await cloudBridge.initFromDb();

    const dailyCloudBackup = createDailyCloudBackupManager({ lanDb });
    const licenseHeartbeat = createLicenseHeartbeatManager({ lanDb, broadcastEvents });
    if (!process.env.VITEST) {
        dailyCloudBackup.start();
        licenseHeartbeat.start();
    }

    const server = http.createServer(async (req, res) => {
        const reqOrigin = req.headers.origin;
        if (reqOrigin && isAllowedLanOrigin(reqOrigin, req)) {
            res.setHeader('Access-Control-Allow-Origin', reqOrigin);
            res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
            res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-PDN-Local-Secret');
        }
        res.setHeader('Vary', 'Origin');

        if (req.method === 'OPTIONS') {
            res.writeHead(reqOrigin && !isAllowedLanOrigin(reqOrigin, req) ? 403 : 204);
            res.end();
            return;
        }

        const urlObj = new URL(req.url || '/', 'http://127.0.0.1');
        const pathname = urlObj.pathname;

        try {
            if (req.method === 'GET' && pathname === '/lan/health') {
                const summary = await lanDb.getServerSummary();
                const addr = server.address();
                const activePort = typeof addr === 'object' && addr ? addr.port : port;
                const ips = getLanIpv4Addresses();
                sendJson(res, 200, {
                    ok: true,
                    edition: 'lan',
                    protocolVersion: LAN_PROTOCOL_VERSION,
                    serverTime: new Date().toISOString(),
                    port: activePort,
                    urls: ips.map((ip) => `http://${ip}:${activePort}`),
                    ...summary,
                });
                return;
            }

            // ── Auth ────────────────────────────────────────────────────────
            if (req.method === 'POST' && pathname === '/lan/auth/device') {
                const session = await lanDb.createDeviceSession();
                sendJson(res, 200, session);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/owner/signup') {
                const { email, password } = await readJsonBody(req);
                const session = await lanDb.signUpOwner(email, password);
                sendJson(res, 200, session);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/owner/signin') {
                const { email, password } = await readJsonBody(req);
                const session = await lanDb.signInOwner(email, password);
                sendJson(res, 200, session);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/owner/signout') {
                const token = bearerToken(req, urlObj);
                await lanDb.signOutToken(token);
                sendJson(res, 200, { ok: true });
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/owner/password') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session) {
                    sendJson(res, 401, { error: 'Sesión no válida' });
                    return;
                }
                const { password } = await readJsonBody(req);
                const out = await lanDb.updateOwnerPassword(session.user, password);
                sendJson(res, 200, out);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/local-owner') {
                if (!isLocalhostRequest(req)) {
                    sendJson(res, 403, { error: 'Solo disponible desde la Caja Principal.' });
                    return;
                }
                const session = await lanDb.bootstrapLocalOwner();
                sendJson(res, 200, session);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/owner-pin') {
                if (!isLocalhostRequest(req)) {
                    sendJson(res, 403, { error: 'Solo disponible desde la Caja Principal.' });
                    return;
                }
                const { pin } = await readJsonBody(req);
                const session = await lanDb.signInLocalOwnerByPin(pin);
                sendJson(res, 200, session);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/local-reset-pin') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isLocalhostRequest(req) || !isAdminAuthorized(req, session)) {
                    sendJson(res, 403, { error: 'Autorización de Caja Principal requerida para restablecer el PIN.' });
                    return;
                }
                const { pin, masterKey } = await readJsonBody(req);
                const sessionOut = await lanDb.resetLocalOwnerPin(pin, masterKey);
                if (sessionOut.events?.length) broadcastEvents(sessionOut.events);
                if (sessionOut.pinChanged && pin) {
                    cloudBridge?.syncOwnerPin?.(pin).catch(() => {});
                }
                sendJson(res, 200, sessionOut);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/master-key-login') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !isLocalhostRequest(req)) {
                    sendJson(res, 401, { error: 'Sesión de caja requerida para usar la Clave Maestra.' });
                    return;
                }
                const { masterKey, newPin = null } = await readJsonBody(req);
                const out = await lanDb.authenticateWithMasterKey(masterKey, {
                    newPin,
                    deviceAuthUserId: session?.user?.anonymous ? session.user.id : null,
                });
                if (out.events?.length) broadcastEvents(out.events);
                if (out.pinChanged && newPin) {
                    cloudBridge?.syncOwnerPin?.(newPin).catch(() => {});
                }
                sendJson(res, 200, out);
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/auth/master-key-status') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida.' });
                    return;
                }
                const statusOut = await lanDb.getMasterKeyStatus();
                sendJson(res, 200, statusOut);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/auth/master-key') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida.' });
                    return;
                }
                const { newMasterKey, currentMasterKey = null, memberSessionToken = null } = await readJsonBody(req);
                const out = await lanDb.setOwnerMasterKey({
                    newMasterKey,
                    currentMasterKey,
                    ownerUser: session?.user || null,
                    memberSessionToken,
                    deviceAuthUserId: session?.user?.anonymous ? session.user.id : null,
                });
                sendJson(res, 200, out);
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/auth/session') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                sendJson(res, 200, { session });
                return;
            }

            // ── Vinculación por QR / Código de 6 dígitos ────────────────────
            if (req.method === 'POST' && pathname === '/lan/pairing/code') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo la Caja Principal autenticada o el dueño pueden generar códigos.' });
                    return;
                }
                const { accountId } = await readJsonBody(req);
                const pairing = await lanDb.createPairingCode({ accountId });
                const addr = server.address();
                const activePort = typeof addr === 'object' && addr ? addr.port : port;
                const urls = getLanIpv4Addresses().map((ip) => `http://${ip}:${activePort}`);
                sendJson(res, 200, { ...pairing, urls, primaryUrl: urls[0] || `http://127.0.0.1:${activePort}` });
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/pairing/claim') {
                const { code } = await readJsonBody(req);
                const claimed = await lanDb.claimPairingCode(code, { clientKey: req.socket?.remoteAddress || 'desconocido' });
                sendJson(res, 200, claimed);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/devices/rebind') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session || session.user?.anonymous) {
                    sendJson(res, 401, { error: 'Solo el dueño puede reconectar una caja.' });
                    return;
                }
                const { deviceId, deviceUserId } = await readJsonBody(req);
                const { device, events } = await lanDb.rebindDevice(session.user, { deviceId, deviceUserId });
                if (events?.length) broadcastEvents(events);
                sendJson(res, 200, { ok: true, device });
                return;
            }

            // ── Consultas y RPCs compatibles con src/nube ───────────────────
            if (req.method === 'POST' && pathname === '/lan/query') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                // MED-10: si el cliente envió un token explícito que ya expiró o fue revocado,
                // responder 401 en lugar de degradarlo silenciosamente a `anon`.
                if (token && !session) {
                    sendJson(res, 401, { error: 'Sesión LAN expirada o revocada.' });
                    return;
                }
                const spec = await readJsonBody(req);
                const result = await lanDb.runSelectQuery(session?.user || null, spec);
                sendJson(res, 200, result);
                return;
            }

            if (req.method === 'POST' && pathname.startsWith('/lan/rpc/')) {
                const fn = decodeURIComponent(pathname.slice('/lan/rpc/'.length));
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                // CASO-017 (ERR-053): alinear con /lan/query — si el cliente envió un token
                // explícito expirado o revocado, responder 401 en vez de degradar a `anon`.
                if (token && !session) {
                    sendJson(res, 401, { error: 'Sesión LAN expirada o revocada.' });
                    return;
                }
                const args = await readJsonBody(req);
                const { data, error, events } = await lanDb.runRpc(session?.user || null, fn, args);
                if (!error && events?.length) {
                    broadcastEvents(events);
                }
                if (!error && (fn === 'owner_set_own_pin' || fn === 'member_change_own_pin')) {
                    const newOwnerPin = args?.p_pin || args?.p_new_pin;
                    const ownerChanged = fn === 'owner_set_own_pin'
                        || (Array.isArray(events) && events.some((e) => e.table === 'account_members' && e.new?.role === 'dueno'));
                    if (ownerChanged && newOwnerPin) {
                        cloudBridge?.syncOwnerPin?.(newOwnerPin).catch(() => {});
                    }
                }
                sendJson(res, 200, { data, error });
                return;
            }

            // ── Stream en vivo (SSE) ────────────────────────────────────────
            if (req.method === 'GET' && pathname === '/lan/events') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session) {
                    sendJson(res, 401, { error: 'Token requerido para escuchar eventos' });
                    return;
                }
                req.socket?.setKeepAlive?.(true, 15_000);
                req.socket?.setNoDelay?.(true);
                res.writeHead(200, {
                    'Content-Type': 'text/event-stream; charset=utf-8',
                    'Cache-Control': 'no-cache, no-transform',
                    Connection: 'keep-alive',
                });
                res.flushHeaders?.();
                res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, userId: session.user.id })}\n\n`);
                const entry = { res, userId: session.user.id, accountId: session.accountId || null, connectedAt: new Date().toISOString() };
                sseClients.add(entry);
                const cleanup = () => { sseClients.delete(entry); };
                req.on('close', cleanup);
                res.on('close', cleanup);
                res.on('error', cleanup);
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/devices/live') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida' });
                    return;
                }
                const activeAuthIds = [...new Set([...sseClients].map((c) => c?.userId).filter(Boolean))];
                const liveDeviceIds = await lanDb.getLiveDeviceIdsForAuthUsers(activeAuthIds).catch(() => null);
                if (!liveDeviceIds) {
                    sendJson(res, 503, { error: 'No se pudo verificar la conexión de los equipos.' });
                    return;
                }
                sendJson(res, 200, {
                    liveDeviceIds,
                    count: liveDeviceIds.length,
                    serverTime: new Date().toISOString(),
                });
                return;
            }

            // ── Imágenes de productos locales ───────────────────────────────
            if (req.method === 'POST' && pathname === '/lan/images') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session) {
                    sendJson(res, 401, { error: 'Sesión requerida' });
                    return;
                }
                const { dataUri, id } = await readJsonBody(req);
                const match = String(dataUri || '').match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,(.+)$/i);
                if (!match) {
                    sendJson(res, 400, { error: 'Formato de imagen inválido' });
                    return;
                }
                const buf = Buffer.from(match[2], 'base64');
                if (!buf.length || buf.length > MAX_IMAGE_BYTES) {
                    sendJson(res, 400, { error: 'La imagen excede el tamaño máximo permitido (2 MB)' });
                    return;
                }
                const mime = match[1].toLowerCase();
                const ext = mime.includes('png') ? 'png' : mime.includes('webp') ? 'webp' : 'jpg';
                const safeId = String(id || crypto.randomUUID()).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 80);
                const fileName = `${safeId}.${ext}`;
                const staleExts = ['png', 'jpg', 'webp'].filter((e) => e !== ext);
                if (resolvedImagesDir) {
                    for (const oldExt of staleExts) {
                        const oldFile = path.join(resolvedImagesDir, `${safeId}.${oldExt}`);
                        try { if (fs.existsSync(oldFile)) fs.unlinkSync(oldFile); } catch { /* noop */ }
                    }
                    fs.writeFileSync(path.join(resolvedImagesDir, fileName), buf);
                } else {
                    for (const oldExt of staleExts) memoryImages.delete(`${safeId}.${oldExt}`);
                    memoryImages.set(fileName, { mime, buf });
                }
                sendJson(res, 200, { ok: true, path: `/lan/images/${fileName}?v=${Date.now()}` });
                return;
            }

            if (req.method === 'GET' && pathname.startsWith('/lan/images/')) {
                const fileName = path.basename(pathname.slice('/lan/images/'.length));
                const ext = path.extname(fileName).toLowerCase();
                const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
                if (resolvedImagesDir) {
                    const target = path.join(resolvedImagesDir, fileName);
                    if (!fs.existsSync(target)) {
                        sendJson(res, 404, { error: 'Imagen no encontrada' });
                        return;
                    }
                    const buf = fs.readFileSync(target);
                    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'public, max-age=86400' });
                    res.end(buf);
                    return;
                }
                const mem = memoryImages.get(fileName);
                if (!mem) {
                    sendJson(res, 404, { error: 'Imagen no encontrada' });
                    return;
                }
                res.writeHead(200, { 'Content-Type': mem.mime, 'Cache-Control': 'public, max-age=86400' });
                res.end(mem.buf);
                return;
            }

            // ── Pasaporte Offline, Licencia RSA y Restaurar respaldo ────────
            if (req.method === 'GET' && pathname === '/lan/device/offline-passport') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session) {
                    sendJson(res, 401, { error: 'Sesión requerida' });
                    return;
                }
                const passport = await lanDb.buildOfflinePassport(session.user);
                sendJson(res, 200, passport);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/license/apply') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo el dueño o la Caja Principal autenticada pueden activar la licencia.' });
                    return;
                }
                const { licenseToken } = await readJsonBody(req);
                const license = await lanDb.applyOfflineLicenseToken(
                    session?.user || null,
                    licenseToken,
                    undefined,
                    { allowLocalAdmin: hasValidLocalSecret(req) },
                );
                if (license?.account_id) {
                    broadcastEvents([{ table: 'account_licenses', account_id: license.account_id, new: license }]);
                }
                sendJson(res, 200, { ok: true, license });
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/license/check') {
                const result = await licenseHeartbeat.checkNow();
                sendJson(res, 200, result);
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/daily-backup/status') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida.' });
                    return;
                }
                const status = await dailyCloudBackup.getStatus();
                sendJson(res, 200, { ok: true, status });
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/daily-backup/run') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida.' });
                    return;
                }
                const result = await dailyCloudBackup.runBackup({ force: true });
                sendJson(res, result.ok ? 200 : 502, result);
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/promo/status') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión requerida.' });
                    return;
                }
                const redeemed = await lanDb.getRedeemedPromoCode();
                sendJson(res, 200, { ok: true, redeemed });
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/promo/redeem') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo el dueño o la Caja Principal autenticada pueden canjear códigos promocionales.' });
                    return;
                }
                const { promoCode } = await readJsonBody(req);
                const result = await lanDb.redeemPromoCode(
                    session?.user || null,
                    promoCode,
                    { allowLocalAdmin: hasValidLocalSecret(req) },
                );
                if (result?.license?.account_id) {
                    broadcastEvents([{ table: 'account_licenses', account_id: result.license.account_id, new: result.license }]);
                }
                sendJson(res, 200, { ok: true, license: result.license, promo: result.promo });
                return;
            }

            if (req.method === 'GET' && pathname === '/lan/backup/snapshot') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo el dueño o la Caja Principal autenticada pueden exportar respaldos.' });
                    return;
                }
                const snapshot = await lanDb.exportJsonSnapshot();
                snapshot.images = collectLanImagesSnapshot();
                sendJson(res, 200, snapshot);
                return;
            }

            if (req.method === 'POST' && pathname === '/lan/backup/restore') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                const srvSummary = await lanDb.getServerSummary();
                // Si el servidor ya tiene cuenta configurada, exigir dueño o secreto local;
                // si está vacío (recuperación inicial en PC nueva), permitir desde localhost.
                const allowedEmptyLocal = !srvSummary.hasAccount && isLocalhostRequest(req);
                if (!allowedEmptyLocal && !isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo el dueño o la Caja Principal autenticada pueden restaurar respaldos.' });
                    return;
                }
                const snapshot = await readBackupJsonBody(req);
                const restored = await lanDb.restoreJsonSnapshot(snapshot);
                if (snapshot?.images) restoreLanImagesSnapshot(snapshot.images);
                const { resetEvents = [], ...summary } = restored;
                if (resetEvents.length) {
                    broadcastEvents(resetEvents);
                    await new Promise((r) => setTimeout(r, 80));
                }
                for (const client of [...sseClients]) {
                    dropSseClient(client);
                }
                cloudBridge?.scheduleSnapshotPush?.();
                sendJson(res, 200, { ok: true, summary });
                return;
            }

            // ── Puente de internet para Modo Supervisor remoto ──────────────
            if (pathname.startsWith('/lan/bridge/')) {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!isAdminAuthorized(req, session)) {
                    sendJson(res, 401, { error: 'Solo la Caja Principal autenticada o el dueño administran el puente de internet.' });
                    return;
                }
                if (req.method === 'GET' && pathname === '/lan/bridge/status') {
                    sendJson(res, 200, cloudBridge.getPublicStatus());
                    return;
                }
                if (req.method === 'POST' && pathname === '/lan/bridge/setup') {
                    const body = await readJsonBody(req);
                    const status = await cloudBridge.setupBridge(body);
                    sendJson(res, 200, { ok: true, status });
                    return;
                }
                if (req.method === 'POST' && pathname === '/lan/bridge/disable') {
                    const status = await cloudBridge.disableBridge();
                    sendJson(res, 200, { ok: true, status });
                    return;
                }
                if (req.method === 'POST' && pathname === '/lan/bridge/sync') {
                    const resSync = await cloudBridge.syncOnce();
                    sendJson(res, 200, { ok: true, ...resSync, status: cloudBridge.getPublicStatus() });
                    return;
                }
            }

            // ── Impresión silenciosa centralizada en la Caja Principal (LAN) ─
            if (pathname === '/lan/printers' || pathname === '/lan/print') {
                const token = bearerToken(req, urlObj);
                const session = await lanDb.getSessionByToken(token);
                if (!session && !hasValidLocalSecret(req)) {
                    sendJson(res, 401, { error: 'Sesión LAN requerida para usar la impresora.' });
                    return;
                }
                if (req.method === 'GET' && pathname === '/lan/printers') {
                    if (typeof listPrinters !== 'function') {
                        sendJson(res, 200, { supported: false, printers: [] });
                        return;
                    }
                    const printers = await listPrinters();
                    sendJson(res, 200, { supported: true, printers: Array.isArray(printers) ? printers : [] });
                    return;
                }
                if (req.method === 'POST' && pathname === '/lan/print') {
                    if (typeof printHtmlSilent !== 'function') {
                        sendJson(res, 501, { ok: false, error: 'La Caja Principal no tiene impresión silenciosa disponible.' });
                        return;
                    }
                    const body = await readJsonBody(req);
                    const html = typeof body?.html === 'string' ? body.html : '';
                    const deviceName = typeof body?.deviceName === 'string' ? body.deviceName : '';
                    const paperWidth = body?.paperWidth === '80' ? '80' : '58';
                    if (!html.trim()) {
                        sendJson(res, 400, { ok: false, error: 'Falta el HTML del ticket a imprimir.' });
                        return;
                    }
                    if (html.length > 512_000) {
                        sendJson(res, 413, { ok: false, error: 'El ticket excede el tamaño máximo permitido.' });
                        return;
                    }
                    const printResult = await printHtmlSilent({ html, deviceName, paperWidth });
                    if (!printResult?.ok) {
                        sendJson(res, 500, { ok: false, error: printResult?.error || 'Error imprimiendo en la Caja Principal.' });
                        return;
                    }
                    sendJson(res, 200, { ok: true });
                    return;
                }
            }

            // ── Búsqueda automática de fotos de productos (Offline + Cloud + Tiendas VE + Web) ─
            if (req.method === 'GET' && pathname === '/api/search-image') {
                const query = urlObj.searchParams.get('q') || '';
                const barcode = urlObj.searchParams.get('barcode') || '';
                const forceWeb = urlObj.searchParams.get('forceWeb') === '1' || urlObj.searchParams.get('forceWeb') === 'true';
                if (query.trim().length < 2 && barcode.replace(/\D/g, '').length < 8) {
                    sendJson(res, 400, { error: "Falta el parámetro 'q' (mín. 2 letras) o un código de barras válido." });
                    return;
                }
                const matches = await searchProductImagesMultiTier(query, {
                    staticDir,
                    barcode,
                    forceWeb,
                    supabaseUrl: cloudUrl,
                    supabaseKey: cloudAnonKey,
                    enableWebFallback: enableWebImageFallback,
                    fetchImpl: imageSearchFetch || globalThis.fetch,
                });
                sendJson(res, 200, { success: true, matches });
                return;
            }

            if (req.method === 'GET' && pathname === '/api/image-proxy') {
                const targetUrl = urlObj.searchParams.get('url') || '';
                const format = urlObj.searchParams.get('format') || '';
                if (!targetUrl) {
                    sendJson(res, 400, { error: 'Falta el parámetro url.' });
                    return;
                }
                try {
                    const { buffer, contentType, dataUri } = await fetchExternalImageSafe(targetUrl, {
                        fetchImpl: imageSearchFetch || globalThis.fetch,
                    });
                    if (format === 'json') {
                        sendJson(res, 200, { success: true, contentType, dataUri });
                        return;
                    }
                    res.writeHead(200, {
                        'Content-Type': contentType,
                        'Cache-Control': 'public, max-age=86400',
                        'Content-Length': buffer.length,
                        'Access-Control-Allow-Origin': '*',
                        'Cross-Origin-Resource-Policy': 'cross-origin',
                    });
                    res.end(buffer);
                } catch (proxyErr) {
                    sendJson(res, proxyErr?.status || 502, { error: proxyErr?.message || 'No se pudo descargar la imagen.' });
                }
                return;
            }

            // ── Catálogo local de imágenes cuando staticDir no está activo (dev LAN) ─
            if (req.method === 'GET' && !staticDir && pathname.startsWith('/images/catalog/')) {
                const relCatalog = pathname.replace(/^\/+/, '');
                if (/(^|[\\/])\.\.([\\/]|$)/.test(relCatalog)) {
                    sendJson(res, 403, { error: 'Ruta prohibida' });
                    return;
                }
                const publicRoot = path.resolve(process.cwd(), 'public');
                const fallbackTarget = path.resolve(publicRoot, relCatalog);
                if (fallbackTarget.startsWith(publicRoot + path.sep) && fs.existsSync(fallbackTarget) && fs.statSync(fallbackTarget).isFile()) {
                    const ext = path.extname(fallbackTarget).toLowerCase();
                    const contentType = ext === '.json'
                        ? 'application/json; charset=utf-8'
                        : ext === '.png'
                        ? 'image/png'
                        : ext === '.jpg' || ext === '.jpeg'
                        ? 'image/jpeg'
                        : 'image/webp';
                    const buf = fs.readFileSync(fallbackTarget);
                    res.writeHead(200, { 'Content-Type': contentType, 'Cache-Control': 'public, max-age=86400' });
                    res.end(buf);
                    return;
                }
            }

            // ── Servir web estática en red local (para Supervisor móvil/PC) ─
            if (req.method === 'GET' && staticDir && !pathname.startsWith('/lan/') && !pathname.startsWith('/api/')) {
                // MED-09: rechazar cualquier intento de path traversal antes y después de resolver.
                const rawUrlPath = String(req.url || '/').split('?')[0];
                let decodedRaw = rawUrlPath;
                try { decodedRaw = decodeURIComponent(rawUrlPath); } catch { /* mantener crudo */ }
                if (/(^|[\\/])\.\.([\\/]|$)/.test(rawUrlPath) || /(^|[\\/])\.\.([\\/]|$)/.test(decodedRaw)) {
                    sendJson(res, 403, { error: 'Ruta prohibida' });
                    return;
                }
                const resolvedRoot = path.resolve(staticDir);
                const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
                let target = path.resolve(resolvedRoot, rel);
                if (target !== resolvedRoot && !target.startsWith(resolvedRoot + path.sep)) {
                    sendJson(res, 403, { error: 'Ruta prohibida' });
                    return;
                }
                if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
                    target = path.join(resolvedRoot, 'index.html');
                }
                if (fs.existsSync(target) && fs.statSync(target).isFile()) {
                    const ext = path.extname(target).toLowerCase();
                    const mimeMap = {
                        '.html': 'text/html; charset=utf-8',
                        '.js': 'application/javascript; charset=utf-8',
                        '.mjs': 'application/javascript; charset=utf-8',
                        '.css': 'text/css; charset=utf-8',
                        '.json': 'application/json; charset=utf-8',
                        '.webmanifest': 'application/manifest+json; charset=utf-8',
                        '.png': 'image/png',
                        '.jpg': 'image/jpeg',
                        '.jpeg': 'image/jpeg',
                        '.webp': 'image/webp',
                        '.svg': 'image/svg+xml',
                        '.ico': 'image/x-icon',
                        '.woff2': 'font/woff2',
                        '.woff': 'font/woff',
                    };
                    const contentType = mimeMap[ext] || 'application/octet-stream';
                    if (target.includes(`.asar${path.sep}`) || target.includes('.asar/')) {
                        const buf = fs.readFileSync(target);
                        res.writeHead(200, { 'Content-Type': contentType, 'Content-Length': buf.length });
                        res.end(buf);
                    } else {
                        res.writeHead(200, { 'Content-Type': contentType });
                        fs.createReadStream(target).pipe(res);
                    }
                    return;
                }
            }

            sendJson(res, 404, { error: 'Ruta LAN no encontrada' });
        } catch (err) {
            sendJson(res, err?.status || 500, { error: err?.message || 'Error interno del servidor LAN' });
        }
    });

    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, () => {
            server.off('error', reject);
            resolve();
        });
    });

    const address = server.address();
    const boundPort = typeof address === 'object' && address ? address.port : port;

    const keepaliveTimer = setInterval(() => {
        for (const client of [...sseClients]) {
            writeSseChunk(client, ': keepalive\n\n');
        }
    }, 20_000);
    keepaliveTimer.unref?.();

    let discoverySocket = null;
    if (enableDiscovery) {
        try {
            discoverySocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
            discoverySocket.on('message', async (msg, rinfo) => {
                if (msg.toString('utf8').trim() !== DISCOVER_MAGIC) return;
                const summary = await lanDb.getServerSummary().catch(() => ({}));
                const ips = getLanIpv4Addresses();
                const reply = JSON.stringify({
                    magic: 'PDN_LAN_HERE_V1',
                    protocolVersion: LAN_PROTOCOL_VERSION,
                    port: boundPort,
                    urls: ips.map((ip) => `http://${ip}:${boundPort}`),
                    ...summary,
                });
                discoverySocket.send(Buffer.from(reply), rinfo.port, rinfo.address);
            });
            discoverySocket.on('error', () => {
                // Si el puerto UDP ya está ocupado en esta máquina, seguimos sin discovery UDP.
            });
            discoverySocket.bind(discoveryPort);
        } catch {
            discoverySocket = null;
        }
    }

    let diskBackupInFlight = null;

    async function saveDiskBackupNow({ onlyIfDirty = false } = {}) {
        if (!resolvedBackupsDir) return null;
        if (onlyIfDirty && !lanDb.hasPendingBackupChanges?.()) return null;
        if (diskBackupInFlight) return diskBackupInFlight;
        diskBackupInFlight = (async () => {
            const snapshot = await lanDb.exportJsonSnapshot();
            snapshot.images = collectLanImagesSnapshot();
            const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
            const filePath = path.join(resolvedBackupsDir, `respaldo-lan-${stamp}.json.gz`);
            const tmpPath = `${filePath}.tmp`;
            const compressed = await gzipAsync(Buffer.from(JSON.stringify(snapshot), 'utf8'));
            await fs.promises.writeFile(tmpPath, compressed);
            await fs.promises.rename(tmpPath, filePath);
            lanDb.markBackupSaved?.();
            const entries = await fs.promises.readdir(resolvedBackupsDir);
            const files = entries
                .filter((f) => f.startsWith('respaldo-lan-') && (f.endsWith('.json') || f.endsWith('.json.gz')))
                .sort();
            for (const old of selectDiskBackupsToDelete(files)) {
                await fs.promises.unlink(path.join(resolvedBackupsDir, old)).catch(() => {});
            }
            return filePath;
        })().finally(() => {
            diskBackupInFlight = null;
        });
        return diskBackupInFlight;
    }

    async function close() {
        licenseHeartbeat?.stop?.();
        dailyCloudBackup?.stop?.();
        cloudBridge?.stop?.();
        clearInterval(keepaliveTimer);
        for (const client of sseClients) {
            try {
                client.res.end();
            } catch {
                // ignorar al cerrar
            }
        }
        sseClients.clear();
        if (discoverySocket) {
            try {
                discoverySocket.close();
            } catch {
                // ignorar
            }
        }
        await new Promise((resolve) => {
            server.close(() => resolve());
            server.closeAllConnections?.();
        });
        await lanDb.close();
    }

    return {
        port: boundPort,
        baseUrl: `http://127.0.0.1:${boundPort}`,
        urls: getLanIpv4Addresses().map((ip) => `http://${ip}:${boundPort}`),
        localAdminSecret,
        lanDb,
        cloudBridge,
        dailyCloudBackup,
        licenseHeartbeat,
        saveDiskBackupNow,
        restoreLanImagesSnapshot,
        close,
    };
}

export function discoverLanServers({ timeoutMs = 1500, discoveryPort = DEFAULT_DISCOVERY_PORT } = {}) {
    return new Promise((resolve) => {
        const found = new Map();
        const socket = dgram.createSocket('udp4');
        const finish = () => {
            try {
                socket.close();
            } catch {
                // ignorar
            }
            resolve([...found.values()]);
        };
        const timer = setTimeout(finish, timeoutMs);
        socket.on('error', () => {
            clearTimeout(timer);
            finish();
        });
        socket.on('message', (msg, rinfo) => {
            try {
                const parsed = JSON.parse(msg.toString('utf8'));
                if (parsed?.magic !== 'PDN_LAN_HERE_V1') return;
                const preferredUrl = `http://${rinfo.address}:${parsed.port}`;
                found.set(parsed.lanId || preferredUrl, {
                    lanId: parsed.lanId || null,
                    accountId: parsed.accountId || null,
                    businessName: parsed.businessName || 'Caja Principal',
                    hasAccount: Boolean(parsed.hasAccount),
                    protocolVersion: parsed.protocolVersion || 1,
                    url: preferredUrl,
                    urls: parsed.urls || [preferredUrl],
                });
            } catch {
                // ignorar paquetes ajenos
            }
        });
        socket.bind(0, () => {
            try {
                socket.setBroadcast(true);
            } catch {
                // ignorar si la interfaz no permite broadcast
            }
            const buf = Buffer.from(DISCOVER_MAGIC);
            const targets = [...new Set([...getLanBroadcastAddresses(), '255.255.255.255', '127.0.0.1'])];
            for (const target of targets) {
                try {
                    socket.send(buf, discoveryPort, target);
                } catch {
                    // ignorar fallo individual de una interfaz y continuar con las demás
                }
            }
        });
    });
}
