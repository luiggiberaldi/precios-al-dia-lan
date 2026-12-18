# CASO-023 — Paquetes comerciales (Bodega, Comercial, Dueño Total) y Servicio Técnico anual

- **Estado:** Verificado (migración `012_lan_licenses_tier_support.sql` aplicada y verificada en Supabase LAN)
- **Fecha:** 2026-12-18
- **Alcance:** `estacion-precios-al-dia` + `precios al dia lan` (`desktop/server/`, `src/`) + `TERMINOS_Y_CONDICIONES.md`

## En resumen

Implementa los 3 paquetes de venta de pago único (*Plan Bodega*, *Plan Comercial* y *Plan Dueño Total*) con licencia local permanente + 1 año de Servicio Técnico y funciones en la nube. Si vence el año y el cliente no renueva, la caja local sigue vendiendo normalmente y solo se pausan las funciones que consumen servidores en internet.

## Objetivo

Permitir vender **Precios al Día** en 3 paquetes de pago único (*Plan Bodega*, *Plan Comercial*, *Plan Dueño Total*) que otorgan **licencia local permanente** más **1 año de Servicio Técnico y servicios en la nube**, con renovación anual opcional sin apagar nunca la caja local si el cliente decide no renovar.

## Cambios realizados

1. **Base de datos (`supabase/lan/012_lan_licenses_tier_support.sql`):**
   - Columnas opcionales `tier` (`bodega`, `comercial`, `pro`) y `support_expires_at` en `public.lan_licenses`.
   - Retrocompatible: licencias viejas quedan con `NULL` (`legacy`) y mantienen todo activo.
2. **Estación Precios al Día (`estacion-precios-al-dia`):**
   - `src/lib/lan-model.ts`: presets `LAN_PACKAGE_PRESETS`, `deriveSupportState`, `extractLicenseMetaFromToken`, `buildSupportRenewalWhatsappMessage` y soporte anual en `evaluateAutoReminderTarget` (30d, 7d, 1d y vencido ayer).
   - `src/lib/actions.ts`, `src/lib/auto-reminders.ts`, `src/app/api/license/latest/route.ts`: lectura/escritura tolerante a la migración `012`, nueva acción `renewLanSupportAction` (+1 año firmado RSA) y recordatorios automáticos de WhatsApp para soporte anual.
   - `src/components/station-dashboard.tsx` y `src/components/business-detail-drawer.tsx`: selector rápido de paquetes al emitir, doble semáforo (Licencia de Caja vs Servicio Técnico y Nube), botón **«Renovar Servicio Técnico (+1 año)»** y edición de `tier` / `supportExpiresAt`.
3. **Sistema LAN y POS (`precios al dia lan`):**
   - `src/config/planFeatures.js` y espejo `desktop/server/planFeaturesCore.mjs` (verificado en pruebas unitarias para compatibilidad con Electron).
   - `desktop/server/lanDb.mjs`: lee y persiste `tier` + `supportExpiresAt` en `lan_auth.meta` (`license_signed_token`), los expone en `getCurrentLicense()`, `getOfflinePassport()` y eventos SSE `account_licenses`, y bloquea comandos remotos del Supervisor cuando `canSupervisorRemote` es `false`.
   - `desktop/server/dailyCloudBackup.mjs` y `desktop/server/cloudBridge.mjs`: pausan suavemente respaldo en la nube R2 y puente Supervisor remoto si el paquete no los incluye o venció el año de soporte, manteniendo copias locales y ventas en disco.
   - `src/nube/nubeLicense.js`, `src/hooks/usePlanFeatures.js`, `src/components/common/PlanLockModal.jsx`: propagación y candaditos amables en *Foto IA* (`InvoiceImportModal`), *Libro de Ventas CSV* (`ReportsView`), *Nómina simple* (`CustomersView`), *Gaveta compartida* (`SettingsTabVentas`) y *Conteo Ciego* (`ProductsView`), además de la vista de 3 bloques en `SettingsTabLicencia.jsx` y el aviso de cupo en `NubeScreens.jsx`.
4. **Términos y condiciones (`TERMINOS_Y_CONDICIONES.md`):**
   - Nueva cláusula **5.4 Paquetes Comerciales, Servicio Técnico Anual y Renovación**.

## Riesgos y reversión

- Las licencias existentes sin `tier` ni `support_expires_at` se clasifican como `legacy` y no pierden ninguna función.
- La Estación incluye fallback automático si todavía no se ha ejecutado `012_lan_licenses_tier_support.sql` en Supabase LAN.
- Para revertir: revertir los commits o poner `tier = NULL` y `support_expires_at = NULL` en una licencia puntual para devolverla a `legacy`.
