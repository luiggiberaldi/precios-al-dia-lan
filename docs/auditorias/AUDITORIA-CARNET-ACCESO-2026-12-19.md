# Auditoría de Seguridad y Uso — Carnet de Acceso (2026-12-19)

**Modalidad:** Completa (código + captura aportada por el dueño; sin impresora térmica ni celular físico).
**Puntuación inicial:** `7.2 / 10` (provisional sobre lo observado).
**Estado:** Los 6 puntos fueron aprobados y aplicados el 2026-12-19.

## Resumen ejecutivo
- **Fortalezas conservadas:** el código del carnet nunca se guarda en texto plano en disco ni en base de datos (`salt + hash` en cajas, `proof_key` solo en la PC Principal), permisos en servidor (`029_carnets_y_anulacion_autorizada.sql`), firma única por anulación (`process_void_authorized`) y exigencia de PIN tras escanear en «¿Quién está operando?».
- **Mejoras aplicadas:**
  1. **Código enmascarado:** se dejó de mostrar e imprimir el código completo `PDA-...` en texto claro; ahora solo se muestra una referencia corta (`ID ••••XXXX`) para lectura exclusiva por QR o barras.
  2. **Revocación inmediata en red local:** `lanDb.mjs` emite evento `account_sync_state` (`collection: 'badges'`) al crear/revocar un carnet o desactivar un empleado; `useNubeSync.js` refresca los verificadores al recibirlo o al reconectar; y `authorizeNube` refresca en línea antes de aprobar con carnet.
  3. **Impresión segura y cierre automático:** se escapan todos los textos antes de `document.write` en la ventana de impresión y se cierra automáticamente con `window.onafterprint`.
  4. **Protección de mostrador y descarga PNG:** clic en fondo oscuro bloqueado mientras hay un carnet recién generado, aviso claro si se bloquea la ventana de impresión, botón **Guardar PNG** sin popups y candado anti doble toque (`busyRef`) en Generar y Revocar.
  5. **Cierre de respaldos heredados:** `authorizeNube` rechaza carnets `legacy` en todas las autorizaciones y `LockScreen.jsx` exige PIN tras escanear (salvo usuarios con `requirePin === false`).
  6. **Pantallas reales (`1366×768` y `360×800`):** contenedor del modal con `max-h-[90dvh] overflow-y-auto` y botones `min-h-11`.

## Qué no se verificó en esta sesión
- Impresión física en impresora térmica/láser y escaneo con pistola física USB/Bluetooth.
- Prueba visual en dispositivo Android físico (`360×800`).
