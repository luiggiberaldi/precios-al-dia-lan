/**
 * Arnés de auto-rescate al arranque de la Caja Principal (Precios al Día LAN).
 *
 * Protege contra dos fallos críticos de tienda en Windows:
 *  1. Corte eléctrico repentino que corrompe la base PGlite en disco: aparta la
 *     carpeta dañada a resguardo (sin borrarla), levanta una base limpia y
 *     restaura automáticamente el último respaldo `.json.gz` guardado cada 30 min.
 *  2. Puerto TCP ocupado (`EADDRINUSE`) o bloqueado (`EACCES`): traduce el error
 *     técnico a una instrucción clara en español sencillo.
 */
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';

const gunzipAsync = promisify(zlib.gunzip);

export function formatMasterStartupError(err, port = 47800) {
    const code = String(err?.code || '');
    const msg = String(err?.message || err || '');
    if (code === 'EADDRINUSE' || /EADDRINUSE/i.test(msg)) {
        return `Otro programa está usando el canal de red del sistema (puerto ${port}). Cierra ventanas duplicadas de Precios al Día o reinicia esta computadora.`;
    }
    if (code === 'EACCES' || /EACCES/i.test(msg)) {
        return `Windows bloqueó el permiso de red del puerto ${port}. Abre el programa como administrador o revisa el permiso de Firewall.`;
    }
    return msg || 'No se pudo iniciar la Caja Principal.';
}

export function findLatestDiskBackup(backupsDir) {
    if (!backupsDir || !fs.existsSync(backupsDir)) return null;
    try {
        const entries = fs.readdirSync(backupsDir)
            .filter((name) => name.startsWith('respaldo-lan-') && (name.endsWith('.json.gz') || name.endsWith('.json')))
            .sort();
        for (let i = entries.length - 1; i >= 0; i -= 1) {
            const fileName = entries[i];
            const filePath = path.join(backupsDir, fileName);
            try {
                const stat = fs.statSync(filePath);
                if (stat.isFile() && stat.size > 0) {
                    return { filePath, fileName, mtimeMs: stat.mtimeMs, sizeBytes: stat.size };
                }
            } catch {
                /* probar respaldo anterior */
            }
        }
        return null;
    } catch {
        return null;
    }
}

export async function readDiskBackupSnapshot(filePath) {
    const buf = await fs.promises.readFile(filePath);
    if (!buf.length) throw new Error('El archivo de respaldo está vacío.');
    const isGzip = (buf.length >= 2 && buf[0] === 0x1f && buf[1] === 0x8b) || filePath.endsWith('.gz');
    const raw = isGzip ? (await gunzipAsync(buf)).toString('utf8') : buf.toString('utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
        throw new Error('El archivo de respaldo no tiene un formato válido.');
    }
    return parsed;
}

export function quarantineCorruptDbDir(dataDir, now = new Date()) {
    if (!dataDir || !fs.existsSync(dataDir)) return null;
    const stamp = now.toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const target = `${dataDir}-resguardo-${stamp}`;
    fs.renameSync(dataDir, target);
    return target;
}

export async function startMasterWithRecovery({
    dataDir,
    backupsDir,
    port = 47800,
    startServer,
    log = console,
} = {}) {
    try {
        const server = await startServer();
        return { server, recovered: false, backupFile: null, quarantineDir: null };
    } catch (firstErr) {
        const code = String(firstErr?.code || '');
        const msg = String(firstErr?.message || firstErr || '');
        if (code === 'EADDRINUSE' || code === 'EACCES' || /EADDRINUSE|EACCES/i.test(msg)) {
            throw Object.assign(new Error(formatMasterStartupError(firstErr, port)), { code: code || 'STARTUP_PORT_ERROR', cause: firstErr });
        }

        const latestBackup = findLatestDiskBackup(backupsDir);
        if (!dataDir || !fs.existsSync(dataDir) || !latestBackup) {
            throw Object.assign(new Error(formatMasterStartupError(firstErr, port)), { cause: firstErr });
        }

        log.warn?.('[LAN-RECOVERY] Error abriendo base local; intentando auto-rescate desde respaldo:', latestBackup.fileName);
        const snapshot = await readDiskBackupSnapshot(latestBackup.filePath);
        const quarantineDir = quarantineCorruptDbDir(dataDir);
        const server = await startServer();
        await server.lanDb.restoreJsonSnapshot(snapshot);
        if (snapshot.images && typeof server.restoreLanImagesSnapshot === 'function') {
            server.restoreLanImagesSnapshot(snapshot.images);
        }
        return {
            server,
            recovered: true,
            backupFile: latestBackup.fileName,
            quarantineDir,
        };
    }
}
