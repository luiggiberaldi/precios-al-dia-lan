# Auditoría UX y Funcional — Respaldar, Pasar y Restaurar Datos (2026-12-18)

**Estado:** Aplicadas correcciones y mejoras **`#1` a `#9`** (100% completadas).  
**Archivos modificados:** `src/components/ShareInventoryModal.jsx`, `src/nube/importBackup.js`, `src/components/Settings/tabs/SettingsTabSistema.jsx`.

## En resumen
- **Calificación inicial:** `4.5 / 10` (flujo híbrido código 24 h + archivo muy bien planteado, pero importación en Caja Principal LAN/Nube bloqueada por error SQL `function public.device_status() does not exist`).
- **Cobertura:** Capturas reales + código de *Ajustes › Sistema › Respaldos* y *Modal Respaldar o pasar datos › Importar*; revisión en código de *Exportar* y motor de subida (`importBackup.js` / `backupRestore.js`).

## Correcciones y mejoras aplicadas (`#1` a `#9`)
1. **Urgente — Importación rota (`device_status()`) (`ShareInventoryModal.jsx`):** reemplazado el RPC inexistente `device.rpc('device_status')` por `ensureDeviceSession(device)` + `getDeviceStatus(device, deviceUserId)` de `accountService.js`.
2. **Urgente — Sin duplicación de ventas ni saldos de clientes (`ShareInventoryModal.jsx`):** alineado con `backupRestore.js` excluyendo `bodega_sales_v1` del empuje masivo y protegiendo `importInitialBalances` con `if (!backupHasLedger(effectivePayload))`.
3. **Urgente — Tasa local protegida (`ShareInventoryModal.jsx`):** `applySafeLocalSettings` ignora valores `"0"` o vacíos en `street_rate_bs`, `bodega_custom_rate` y `tasa_cop` para nunca pisar la tasa activa del negocio.
4. **Urgente — Productos con fotos pesadas (> 90 KB) ya no se pierden en silencio (`importBackup.js`):** si un producto supera 90 KB por su imagen incrustada, se conserva el producto sin esa foto y se informa al usuario en el resumen final.
5. **Victoria rápida — Errores en español de mostrador (`ShareInventoryModal.jsx`):** `friendlyTransferError` traduce errores técnicos SQL/JSON/red a mensajes claros y accionables.
6. **Victoria rápida — Freno contra doble toque (`ShareInventoryModal.jsx`):** candado `busyRef` en carga de código, archivo y confirmación de importación.
7. **Victoria rápida — Ícono unificado y modo sin internet (`SettingsTabSistema.jsx`, `ShareInventoryModal.jsx`):** ícono `<Download />` consistente en *Restaurar o recibir datos* y apertura automática en *Con archivo* cuando `navigator.onLine === false`.
8. **Mejora de fondo — Pie fijo (`sticky bottom-0`) + pantalla de éxito confirmado (`ShareInventoryModal.jsx`):** botones siempre visibles en `1366×768` y `360×800`, y resumen final real con conteo de productos/clientes antes de recargar.
9. **Mejora de fondo — Interruptor de cantidades al importar (`ShareInventoryModal.jsx`):** permite elegir en la vista previa si cargar las cantidades del archivo o inicializarlas en 0.
