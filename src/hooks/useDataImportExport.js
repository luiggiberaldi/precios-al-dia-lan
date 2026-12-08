import { useState } from 'react';
import { storageService } from '../utils/storageService';
import localforage from 'localforage';
import { showToast } from '../components/Toast';
import { IDB_KEYS, LS_KEYS, PROTECTED_KEYS } from '../config/backupKeys';
import { validateBackupJson, applyBackupToStorage, clearAppKeysForRestore } from '../utils/backupRestoreService';
import { markBackupExported, backupFileName } from '../utils/backupReminder';
import { getNubeBackupRestorer } from '../nube/localWriteHook';
import { isNubeAccountsEnabled } from '../nube/nubeSupabase';

/**
 * Hook that encapsulates JSON import/export and delete-all-data logic.
 *
 * @param {Object}   params
 * @param {Function} params.auditLog
 * @param {Function} [params.triggerHaptic]
 * @param {Function} params.setImportStatus  – shared status setter (from useCloudBackup)
 * @param {Function} params.setStatusMessage – shared message setter (from useCloudBackup)
 */
export function useDataImportExport({
    auditLog,
    triggerHaptic,
    setImportStatus,
    setStatusMessage,
}) {
    const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
    const [deleteInput, setDeleteInput] = useState('');
    const [pendingImport, setPendingImport] = useState(null);

    const handleExport = async () => {
        try {
            setImportStatus('loading');
            setStatusMessage('Generando respaldo completo...');

            // HOOK-041: usa las listas canónicas de backupKeys.js.
            const idbData = {};
            for (const key of IDB_KEYS) {
                const data = await storageService.getItem(key, null);
                if (data !== null) idbData[key] = data;
            }

            const lsData = {};
            for (const key of LS_KEYS) {
                const val = localStorage.getItem(key);
                if (val !== null) lsData[key] = val;
            }

            const backupData = {
                timestamp: new Date().toISOString(),
                version: '2.0',
                appName: 'TasasAlDia_Bodegas',
                data: { idb: idbData, ls: lsData }
            };

            const blob = new Blob([JSON.stringify(backupData)], { type: 'application/json' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = backupFileName();
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            URL.revokeObjectURL(url);

            // Fecha del último respaldo para el aviso «hace N días» (Ajustes › Sistema).
            await markBackupExported().catch(() => {});
            setStatusMessage('Respaldo completo descargado.');
            setImportStatus('success');
            auditLog('SISTEMA', 'BACKUP_EXPORTADO', 'Backup completo exportado');
            setTimeout(() => setImportStatus(null), 3000);
        } catch (error) {
            console.error(error);
            setStatusMessage('Error al generar respaldo.');
            setImportStatus('error');
        }
    };

    const executeImportBackup = async (json) => {
        try {
            setImportStatus('loading');
            setStatusMessage('Limpiando datos del dispositivo...');
            const nube = getNubeBackupRestorer();

            // ── FASE 1: LIMPIEZA SELECTIVA (HOOK-025) ─────────────────────────
            await clearAppKeysForRestore();

            // ── FASE 2: RESTAURACIÓN (directo a localforage, sin eventos) ───────
            setStatusMessage('Restaurando respaldo...');

            await applyBackupToStorage(json, { writeMode: 'direct' });

            if (nube) {
                try {
                    const up = await nube.upload(json, { onProgress: setStatusMessage });
                    auditLog('SISTEMA', 'BACKUP_SUBIDO_NUBE', `Respaldo subido a la nube — stock de ${up.stock} producto(s), saldo de ${up.saldos} cliente(s)`);
                } catch (error) {
                    // El equipo ya quedó restaurado; la nube no. Sin recargar, para reintentar.
                    console.error('[IMPORT NUBE ERROR]', error);
                    setImportStatus('error');
                    setStatusMessage(`El respaldo quedó en este equipo, pero no se pudo subir a la nube (${error?.message || 'sin conexión'}). Las otras cajas no lo verán: vuelve a importarlo con internet.`);
                    return;
                }
            }

            setImportStatus('success');
            setStatusMessage('Restauración completa. Reiniciando sistema...');
            localStorage.setItem('pda_backup_imported_flag', 'true');
            localStorage.setItem('pda_check_dups_after_import', 'true');
            const idbKeyList = json.data?.idb ? Object.keys(json.data.idb).join(', ') : 'legacy';
            auditLog('SISTEMA', 'BACKUP_IMPORTADO', `Backup restaurado (${json.source || 'archivo'}) — ${idbKeyList}`);
            triggerHaptic?.();

            // Damos tiempo a guardar los datos antes de reiniciar
            setTimeout(() => window.location.reload(), 1200);
        } catch (error) {
            console.error('[IMPORT ERROR]', error);
            setImportStatus('error');
            setStatusMessage('Error al restaurar el respaldo. Intenta de nuevo.');
        }
    };

    const confirmImportBackup = async () => {
        if (!pendingImport?.json) return;
        const { json } = pendingImport;
        setPendingImport(null);
        await executeImportBackup(json);
    };

    const cancelImportBackup = () => {
        setPendingImport(null);
        setImportStatus(null);
        setStatusMessage('');
    };

    const handleFileChange = (event) => {
        const file = event.target.files[0];
        if (!file) return;
        event.target.value = '';
        const reader = new FileReader();
        reader.onload = async (e) => {
            try {
                setImportStatus('loading');
                setStatusMessage('Validando archivo...');
                const json = JSON.parse(e.target.result);

                // BACKUP-002: validar COMPLETAMENTE antes de pedir confirmación o borrar nada.
                validateBackupJson(json);

                const nube = getNubeBackupRestorer();
                if (nube) {
                    const allowed = nube.check();
                    if (!allowed.ok) {
                        setImportStatus('error');
                        setStatusMessage(allowed.message);
                        return;
                    }
                }

                // Pedir confirmación explícita antes de sobrescribir los datos actuales.
                setImportStatus(null);
                setStatusMessage('');
                setPendingImport({ fileName: file.name, json });
            } catch (error) {
                console.error('[IMPORT ERROR]', error);
                setImportStatus('error');
                setStatusMessage('Error: El archivo está dañado o no es un respaldo válido.');
            }
        };
        reader.readAsText(file);
    };

    const handleDeleteAllData = async () => {
        if (deleteInput !== 'ELIMINAR') return;
        // Nube: vaciar las ventas locales sube BAJAS de los registros de caja de esta caja al
        // servidor (el resumen del dueño la pierde y el libro de ventas no). No aplica.
        if (isNubeAccountsEnabled()) {
            showToast('En la nube el historial de ventas no se borra desde una caja', 'error');
            setShowDeleteConfirm(false);
            setDeleteInput('');
            return;
        }
        try {
            triggerHaptic && triggerHaptic();
            await storageService.setItem('bodega_sales_v1', []);
            auditLog('SISTEMA', 'HISTORIAL_BORRADO', 'Historial de ventas eliminado completamente');
            showToast('Historial de ventas eliminado exitosamente', 'success');
            setTimeout(() => window.location.reload(), 1500);
        } catch (err) {
            showToast('Error eliminando historial', 'error');
        }
    };

    return {
        showDeleteConfirm,
        setShowDeleteConfirm,
        deleteInput,
        setDeleteInput,
        pendingImport,
        confirmImportBackup,
        cancelImportBackup,
        handleExport,
        handleFileChange,
        handleDeleteAllData,
    };
}
