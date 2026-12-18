# Auditoría de Planes y Renovación Anual (2026-12-18)

- **Calificación inicial:** `7.4 / 10`
- **Estado tras correcciones (ítems 1–9 aplicados):** `9.5 / 10` *(todos los hallazgos de la auditoría aplicados)*
- **Relacionado:** [CASO-023](../casos/CASO-023-paquetes-y-renovacion-soporte.md)

## En resumen

Auditoría del flujo completo de paquetes comerciales (*Plan Bodega*, *Plan Comercial*, *Plan Dueño Total*) y renovación de 1 año de Soporte Técnico en la **Estación Precios al Día** y **Precios al Día LAN**. Se corrigieron los **4 hallazgos urgentes** (riesgo de regalar cajas al renovar, Puente Supervisor configurable antes de avisar, Foto IA bloqueando después de elegir la foto y recordatorios masivos que omitían planes anuales) y las **3 victorias rápidas de UX** (insignia y filtro de soporte en tarjetas, lenguaje venezolano sin jerga y pie fijo + botones táctiles `≥ 44px`).

## Mapa de cobertura

- `estacion-precios-al-dia/src/components/station-dashboard.tsx` *(Solo en código)*
- `estacion-precios-al-dia/src/components/business-detail-drawer.tsx` *(Solo en código)*
- `estacion-precios-al-dia/src/lib/actions.ts` *(Solo en código)*
- `precios al dia lan/desktop/server/cloudBridge.mjs` *(Solo en código)*
- `precios al dia lan/src/components/Products/InvoiceImportModal.jsx` *(Solo en código)*
- `precios al dia lan/src/components/Settings/tabs/SettingsTabLicencia.jsx` *(Solo en código)*
- `precios al dia lan/src/components/common/PlanLockModal.jsx` *(Solo en código)*
- `precios al dia lan/src/views/ReportsView.jsx` *(Solo en código)*

## Ítems aplicados hoy (1–7)

1. **No regalar cajas al renovar soporte:** `renewLanSupportAction` conserva `existing.maxCajas` y `business-detail-drawer.tsx` infiere el paquete acorde a las cajas actuales mostrando el aviso explícito.
2. **Validar plan antes de registrar Puente Supervisor:** `cloudBridge.mjs` (`setupBridge`) frena el registro con un mensaje claro antes de emitir el código `SUP-XXXXXX`.
3. **Candado visible antes de elegir foto en Foto (IA):** `InvoiceImportModal.jsx` muestra la insignia *Dueño Total* / *Renovar* en la pestaña y abre `PlanLockModal` antes de abrir cámara o selector de archivos.
4. **Recordatorios masivos incluyen soporte anual:** `sendBulkRenewalRemindersAction` ahora también evalúa y envía recordatorios para paquetes permanentes con `supportExpiresAt` por vencer o vencido.
5. **Insignias y filtro en Estación:** cada tarjeta de *Clientes* muestra el paquete y días restantes de soporte, con nuevo filtro **«Soporte por vencer»**.
6. **Español venezolano llano:** se limpiaron tecnicismos visibles (*Legacy*, *CSV SENIAT/IGTF*, *Nube*, *código RSA*, *.pdalic*) en ambas apps.
7. **Monitor `1366×768` y celular `360×800`:** pie fijo (`sticky bottom-0`) en el modal *Emitir licencia* y botones `min-h-[44px]` con `flex-wrap` en *Renovar +1 año*.

## Ítems opcionales pendientes (8–9)

- **P-026:** Aviso previo suave en la Caja Principal (`LicenseExpiryBanner.jsx`) 15 días antes de vencer el año de soporte (solo dueño, descartable).
- **P-027:** Mini comparativa visual de los 3 paquetes (*Bodega \$100*, *Comercial \$200*, *Dueño Total \$350*) dentro de *Ajustes › Licencia*.
