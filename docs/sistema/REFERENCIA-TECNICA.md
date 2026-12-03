# Referencia técnica — Precios al Día (LAN + Nube)

> **Última actualización:** 2026-12-03 · Extraída de `AGENT.md` para mantener la guía principal liviana.
> Para entender el negocio en 2 minutos, lee [ESTADO-ACTUAL.md](../ESTADO-ACTUAL.md) o [INICIO.md](INICIO.md).

---

## 1. Stack tecnológico

| Capa | Tecnología |
|---|---|
| Frontend | Vite 7 + React 19 (JavaScript ES2022) |
| Estilos | Tailwind CSS 3.4 + PostCSS |
| Estado | Zustand 5 (con persist) |
| Almacenamiento local | `localforage` (IndexedDB — arquitectura offline-first) |
| Servidor local LAN | Node.js + PGlite (PostgreSQL embebido en WASM) en `desktop/` (`lanServer.mjs`, `lanDb.mjs`) |
| Nube (Sync / Licencias) | Supabase (Auth + Postgres + Realtime) |
| Edge / PWA Web | Cloudflare Workers + Pages (`worker.js`, `wrangler.jsonc`, `wrangler.lan-web.jsonc`) |
| App móvil | Capacitor 8 (Android) + `vite-plugin-pwa` (Workbox) |
| PDF / Impresión | `jsPDF` + `html2canvas` + impresión térmica serial/browser |
| IA | Groq SDK (`llama-3.3-70b`) |
| Pruebas y calidad | Vitest + Playwright + ESLint 9 + `bun` (gestor canónico) |

---

## 2. Infraestructura compartida (reglas de oro)

| Módulo | Responsabilidad |
|---|---|
| `src/utils/dinero.js` | **Única puerta de aritmética financiera** (`round2`, `round3`, `round4`, `round0`, `ceilR`, `mulR`, `divR`, `sumR`, `subR`). ESLint prohíbe `Math.round`/`toFixed`/`parseFloat` en `src/utils/**` y `src/core/**`. |
| `src/utils/withLock.js` | Serializa escrituras críticas (`pos_write_lock`, `audit_log_lock`) vía `navigator.locks` con fallback en memoria. |
| `src/utils/deepFreeze.js` | Congela ventas retornadas por `checkoutProcessor.js` y `voidSaleProcessor.js`. |
| `src/utils/securityConstants.js` | Políticas de PIN (6 dígitos mín., PBKDF2 250k iteraciones, blacklist), rate-limit de login, auto-lock y tolerancias financieras. |
| `src/utils/crypto.js` | Hashing PBKDF2-HMAC-SHA-256 y comparación en tiempo constante. |
| `src/config/backupKeys.js` | Listas canónicas (`IDB_KEYS`, `LS_KEYS`, `LOCAL_KEYS`). `abasto-auth-storage` **nunca** se sincroniza a la nube. |
| `src/utils/envGuard.js` y `src/utils/syncFlags.js` | Validación de variables de entorno y prevención de eco en restauraciones cloud. |

---

## 3. Reglas financieras clave

- **Monedas:** USD (`round2`), Bs (entero con `ceilR`), COP (entero), gramos/kg (`round3`), tasas (`round4`).
- **Concurrencia:** todo read-modify-write de ventas, productos, clientes o auditoría va dentro de `withLock(...)`.
- **Inmutabilidad:** las ventas procesadas salen congeladas con `deepFreeze`.
- **Anulación y auditoría:** nada se borra; las ventas se anulan y las categorías fiscales (`VENTA`, `CLIENTE`, `PAGO`) nunca se purgan del log de auditoría.

---

## 4. Calidad, ESLint y Testing

- **ESLint (`eslint.config.js`):** bloquea `eval`, `new Function`, `document.write` y aritmética financiera cruda en `src/utils/**` y `src/core/**`.
- **Pruebas:**
  - `bun run test` — suite unitaria/integración con Vitest (`tests/`).
  - `bun run test:e2e` — pruebas de navegador con Playwright.
  - `bun run docs:check` — revisión automática de documentación (`scripts/docs-check.mjs`).
  - `bun run lint` / `bun run typecheck` / `bun run build`.

---

## 5. Despliegue y base de datos

- **Web / PWA (LAN Web y Supervisor):** Cloudflare Workers + Pages (`wrangler.jsonc`, `wrangler.lan-web.jsonc`). No asumir Vercel.
- **Migraciones activas:** viven en `supabase/nube/migrations/` (nube y PGlite local en `desktop/`), `supabase/lan/` (puente Supervisor) y `supabase/migrations/` (legacy).
- **Archivos `.sql` en la raíz del proyecto:** corresponden a scripts históricos de setup base (`supabase_cloud_schema.sql`, `supabase_rls_hardening.sql` y parches previos de Supervisor; `db_estacion_maestra_setup.sql` fue archivado en `docs/archivo/sql-historico/`). **No ejecutar ninguno a ciegas en producción** sin confirmar antes el proyecto destino, respaldo y si ya fue aplicado.

---

## 6. Historial técnico anterior (auditoría 2026)

- Los 130 hallazgos cerrados de la auditoría inicial están archivados en [ISSUES.md](../../ISSUES.md) y [CHANGES.md](../../CHANGES.md) (solo lectura histórica).
- Los errores nuevos se registran en [docs/ERRORES.md](../ERRORES.md) (`ERR-NNN`).
- Los trabajos grandes se registran en [docs/casos/INDICE.md](../casos/INDICE.md) (`CASO-NNN`).
