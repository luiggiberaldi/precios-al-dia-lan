# AGENT.md — Guía rápida para asistentes de IA (`precios al dia lan`)

> **Última actualización:** 2026-12-09 · **Versión actual:** `v2.3.26`
> **Cómo funciona el sistema HOY (leer primero):** [docs/ESTADO-ACTUAL.md](docs/ESTADO-ACTUAL.md)

---

## 1. Perfil del dueño — LEER ANTES DE CUALQUIER RESPUESTA

**Luigi es *vibe coder*: construye sin programar y no lee código.** Toda respuesta, plan, resumen o documento debe cumplir:

1. **Siempre en español sencillo, cero jerga suelta.** Si un término técnico es inevitable (*commit*, *migración*, *RLS*, *egress*, *worker*), explícalo con una **analogía cotidiana** en la misma frase.
2. **Primero el impacto en el negocio** (ventas, caja, inventario, clientes, riesgo); el detalle técnico va aparte o al final.
3. **Resúmenes cortos primero:** 2–3 líneas de conclusión arriba del todo.
4. **Termina siempre con el siguiente paso concreto** en forma de instrucción o decisión clara, no como sugerencia vaga.
5. **Nunca propongas un comando, cambio o archivo sin explicar qué hace, qué riesgo tiene y cómo se revierte** en palabras simples.
6. **Producción primero:** antes de tocar algo con usuarios reales o base de datos viva, explica las consecuencias en una frase y pide confirmación explícita.
7. **Cambios atómicos y honestos:** completa cada tarea como una unidad verificable, corre las pruebas disponibles y di claramente qué se verificó y qué no (`"no verificado"` si no se probó).

---

## 2. Ley de documentación — OBLIGATORIA

**Si no está escrito, no pasó.** Regla completa en [docs/LEY-DOCUMENTACION.md](docs/LEY-DOCUMENTACION.md).

| Qué ocurrió | Dónde se anota |
|---|---|
| Cualquier cambio de código, configuración o base de datos | Entrada nueva en [bitacora.md](bitacora.md) |
| Trabajo grande (varios archivos, visible, o dinero/inventario/licencias) | Caso `CASO-NNN` en [docs/casos/](docs/casos/INDICE.md) usando [docs/casos/_PLANTILLA-CASO.md](docs/casos/_PLANTILLA-CASO.md) |
| Error encontrado (bug, build roto, test caído) | Ficha `ERR-NNN` en [docs/ERRORES.md](docs/ERRORES.md) **con su solución** |
| Algo pendiente para después | [PENDIENTES.md](PENDIENTES.md) (`P-NNN`) |
| Cambio en una regla importante del negocio | Actualizar 2–3 líneas en [docs/ESTADO-ACTUAL.md](docs/ESTADO-ACTUAL.md) en el mismo cambio |

**Reglas clave:**
- **IDs correlativos sin repetir:** relee el último `CASO-NNN`, `ERR-NNN` o `P-NNN` antes de crear uno nuevo.
- **Filas cortas en índices:** cada fila de `INDICE.md` o `ERRORES.md` ocupa máximo 1–2 líneas; el detalle vive dentro de su ficha.
- **Estado real arriba del caso:** al publicar o verificar, actualiza también la línea `**Estado:**` al inicio del documento.
- **Proponer lo que no cuadra:** si detectas algo riesgoso o mejorable, avísalo en 4 líneas (máximo 3 propuestas por tarea); nunca calles un problema.
- **Verificar antes de cerrar:** correr `bun run docs:check` (valida enlaces, IDs, casos, errores y mapa de módulos).

---

## 3. Reglas de oro del código

- **Dinero:** usa **solo** `src/utils/dinero.js` (`round2`, `ceilR`, `mulR`, `divR`, `sumR`, `subR`). Nunca `Math.round`, `toFixed` ni `parseFloat` para dinero (ESLint lo bloquea).
- **Offline-first:** toda escritura va primero al almacén local (`IndexedDB` / PGlite LAN); la nube sincroniza después sin frenar la caja.
- **Concurrencia e inmutabilidad:** operaciones de ventas, stock, clientes y auditoría van dentro de `withLock(...)`; las ventas procesadas salen con `deepFreeze`.
- **Seguridad:** nunca subir `.env` ni secretos; `abasto-auth-storage` nunca se sincroniza a la nube; RLS estricta en Supabase (`auth.uid()::text = device_id`).
- **Gestor de paquetes y despliegue:** usar **`bun`** (no `npm`). La web/PWA se publica en **Cloudflare** (`wrangler.jsonc` / `wrangler.lan-web.jsonc`); no asumir Vercel.

---

## 4. Dónde encontrar cada cosa

| Necesitas saber... | Abre este archivo |
|---|---|
| Cómo funciona el sistema **hoy** (en 2 páginas) | [docs/ESTADO-ACTUAL.md](docs/ESTADO-ACTUAL.md) |
| Introducción y mapa de pantallas/carpetas | [docs/sistema/INICIO.md](docs/sistema/INICIO.md) |
| Ficha técnica completa (arquitectura, BD y 31 flujos) | [docs/sistema/FICHA-TECNICA.md](docs/sistema/FICHA-TECNICA.md) |
| Diagramas de flujo paso a paso | [docs/sistema/FLUJOS-DEL-SISTEMA.md](docs/sistema/FLUJOS-DEL-SISTEMA.md) |
| Manuales por módulo (Venta, Caja, Inventario, Dinero, Supervisor) | `docs/sistema/modulos/` |
| Stack, infraestructura, SQLs y detalles técnicos | [docs/sistema/REFERENCIA-TECNICA.md](docs/sistema/REFERENCIA-TECNICA.md) |
| Historial de casos grandes | [docs/casos/INDICE.md](docs/casos/INDICE.md) |
| Errores y sus soluciones | [docs/ERRORES.md](docs/ERRORES.md) |
| Tareas pendientes | [PENDIENTES.md](PENDIENTES.md) |
| Cómo funciona el verificador `docs:check` | [docs/sistema/MANTENIMIENTO.md](docs/sistema/MANTENIMIENTO.md) |

---

## 5. Comandos rápidos

```bash
bun run dev          # Servidor local de desarrollo (http://localhost:5173)
bun run test         # Pruebas automáticas (Vitest)
bun run lint         # Revisión de reglas financieras y de seguridad (ESLint)
bun run docs:check   # Revisión automática de documentación
bun run build        # Compilación de producción (dist/)
```
