#!/usr/bin/env node
/**
 * Compila Precios al Día LAN para Android y genera el APK firmado en:
 *   android/app/build/outputs/apk/release/Precios-al-Dia-v<version>.apk
 *
 * Sincroniza la versión desde desktop/package.json automáticamente.
 */
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const desktopPkg = JSON.parse(fs.readFileSync(path.join(root, 'desktop', 'package.json'), 'utf8'));
const version = String(desktopPkg.version || '2.3.53').trim();

// Sincronizar versionName en android/app/build.gradle
const gradlePath = path.join(root, 'android', 'app', 'build.gradle');
let gradle = fs.readFileSync(gradlePath, 'utf8');
gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${version}"`);
fs.writeFileSync(gradlePath, gradle, 'utf8');

const env = { ...process.env };
const studioJbr = 'C:\\Program Files\\Android\\Android Studio\\jbr';
if (!env.JAVA_HOME && fs.existsSync(studioJbr)) {
    env.JAVA_HOME = studioJbr;
    env.PATH = `${path.join(studioJbr, 'bin')};${env.PATH || ''}`;
}
const defaultSdk = path.join(env.LOCALAPPDATA || '', 'Android', 'Sdk');
if (!env.ANDROID_HOME && fs.existsSync(defaultSdk)) {
    env.ANDROID_HOME = defaultSdk;
}

console.log(`[android:apk] 1/3 Compilando bundle web LAN (v${version})...`);
execSync('bun run build', { cwd: root, env, stdio: 'inherit' });

console.log('[android:apk] 2/3 Sincronizando proyecto Capacitor Android...');
execSync('bunx cap sync android', { cwd: root, env, stdio: 'inherit' });

console.log('[android:apk] 3/3 Compilando APK firmado Release...');
const gradlew = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';
execSync(`${gradlew} assembleRelease`, { cwd: path.join(root, 'android'), env, stdio: 'inherit' });

const outApk = path.join(root, 'android', 'app', 'build', 'outputs', 'apk', 'release', `Precios-al-Dia-v${version}.apk`);
if (fs.existsSync(outApk)) {
    const mb = (fs.statSync(outApk).size / (1024 * 1024)).toFixed(2);
    console.log(`\n✅ APK generado: ${outApk} (${mb} MB)`);
    console.log('   Sube este archivo al mismo Release de GitHub (luiggiberaldi/precios-al-dia-lan) para activar la actualización automática en Android.');
}
