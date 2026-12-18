#!/usr/bin/env node
/**
 * Compila Precios al Día LAN para Windows y publica el instalador + latest.yml en GitHub Releases.
 * Lee GH_TOKEN / GITHUB_TOKEN desde .env o .env.local sin imprimir credenciales.
 */
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';

const root = process.cwd();

function loadEnvToken() {
    for (const file of ['.env.local', '.env']) {
        const full = path.join(root, file);
        if (!fs.existsSync(full)) continue;
        const lines = fs.readFileSync(full, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
        for (const raw of lines) {
            const m = raw.match(/^\s*(GH_TOKEN|GITHUB_TOKEN)\s*=\s*(.+)\s*$/);
            if (m && m[2]) return m[2].trim();
        }
    }
    return process.env.GH_TOKEN || process.env.GITHUB_TOKEN || '';
}

const token = loadEnvToken();
if (!token) {
    console.error('[release] Falta GH_TOKEN o GITHUB_TOKEN en .env / .env.local.');
    process.exit(1);
}

const env = {
    ...process.env,
    ELECTRON_BUILD: 'true',
    VITE_NUBE_ACCOUNTS: 'true',
    VITE_LAN_MODE: 'true',
    GH_TOKEN: token,
};

console.log('[release] 0/5 Sincronizando versión de package.json con desktop/package.json...');
const desktopDir = path.join(root, 'desktop');
const desktopPkg = JSON.parse(fs.readFileSync(path.join(desktopDir, 'package.json'), 'utf8'));
const rootPkgPath = path.join(root, 'package.json');
const rootPkg = JSON.parse(fs.readFileSync(rootPkgPath, 'utf8'));
if (desktopPkg.version && rootPkg.version !== desktopPkg.version) {
    rootPkg.version = desktopPkg.version;
    fs.writeFileSync(rootPkgPath, `${JSON.stringify(rootPkg, null, 2)}\n`, 'utf8');
    console.log(`[release] package.json actualizado a v${desktopPkg.version}.`);
}

console.log('[release] 1/5 Compilando frontend Electron...');
execSync('bun run build', { cwd: root, stdio: 'inherit', env });

console.log('[release] 2/5 Verificando build sin llaves de Supabase heredadas...');
execSync('node scripts/nube/check-no-legacy-supabase.mjs dist', { cwd: root, stdio: 'inherit', env });

console.log('[release] 3/5 Preparando dist-web para app.asar...');
execSync('node scripts/lan/prepare-desktop.mjs', { cwd: root, stdio: 'inherit', env });

console.log('[release] 4/5 Empaquetando y publicando release Windows en GitHub...');
const ebBin = path.join(desktopDir, 'node_modules', '.bin', process.platform === 'win32' ? 'electron-builder.cmd' : 'electron-builder');
execSync(`"${ebBin}" --win --publish always`, { cwd: desktopDir, stdio: 'inherit', env });

// 5/5 Si existe el APK firmado de esta versión, adjuntarlo al mismo GitHub Release
const version = String(desktopPkg.version || '').trim();
const apkName = `Precios-al-Dia-v${version}.apk`;
const apkPath = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', apkName);

if (fs.existsSync(apkPath)) {
    console.log(`[release] 5/5 Adjuntando ${apkName} al release v${version} en GitHub...`);
    const owner = desktopPkg?.build?.publish?.[0]?.owner || 'luiggiberaldi';
    const repo = desktopPkg?.build?.publish?.[0]?.repo || 'precios-al-dia-lan';
    const headers = {
        Authorization: `Bearer ${token}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'PreciosAlDia-Release-Script',
    };
    const relRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/tags/v${version}`, { headers });
    if (!relRes.ok) {
        console.warn(`[release] Aviso: no se encontró el release v${version} (HTTP ${relRes.status}); sube el APK manualmente si hace falta.`);
    } else {
        const rel = await relRes.json();
        const existing = (rel.assets || []).find((a) => a.name === apkName);
        if (existing) {
            await fetch(`https://api.github.com/repos/${owner}/${repo}/releases/assets/${existing.id}`, {
                method: 'DELETE',
                headers,
            });
        }
        const uploadUrl = `https://uploads.github.com/repos/${owner}/${repo}/releases/${rel.id}/assets?name=${encodeURIComponent(apkName)}`;
        const apkBuf = fs.readFileSync(apkPath);
        const upRes = await fetch(uploadUrl, {
            method: 'POST',
            headers: { ...headers, 'Content-Type': 'application/vnd.android.package-archive' },
            body: apkBuf,
        });
        if (!upRes.ok) {
            throw new Error(`Error subiendo ${apkName} al release (HTTP ${upRes.status})`);
        }
        console.log(`[release] ✅ ${apkName} publicado en GitHub Releases (v${version}).`);
    }
} else {
    console.log(`[release] 5/5 Sin APK local (${apkName}); solo se publicó Windows.`);
}
