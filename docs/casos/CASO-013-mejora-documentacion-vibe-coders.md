# CASO-013 — Mejora integral de documentación para vibe coders

**Fecha:** 2026-12-03
**Estado:** Verificado

## En resumen

- **Qué se hizo:** se aplicaron las 6 fases del plan de documentación para vibe coders: `AGENT.md` pasó de 35.6 KB a ~4.5 KB, se creó la Memoria Viva (`docs/ESTADO-ACTUAL.md`, v2.2.3), se ordenó y aligeró `bitacora.md` (de 111.8 KB a ~16 KB archivando lo anterior sin borrar nada), se creó la plantilla de casos (`_PLANTILLA-CASO.md`), se limpiaron archivos sueltos de la raíz y se reforzó el verificador automático `docs:check`.
- **Qué significa para el negocio:** cada conversación con una IA es más rápida, consume menos cuota y evita confusiones con datos viejos (como Vercel vs. Cloudflare o funciones de antes de LAN). Además tú puedes leer cómo funciona el sistema hoy en 2 páginas sin jerga.
- **Estado y siguiente paso:** las 6 fases están aplicadas, verificadas y con el guardián en modo estricto activo en `githooks/pre-commit` y `.github/workflows/ci.yml` (`P-002` cerrado).

---

## 1. Qué pidió el dueño y qué cambió para el negocio

- Se auditó el sistema de documentación de Construacero (`OP-2026-127`) frente al de Precios al Día LAN y se adoptó lo mejor de ambos mundos:
  - **Guía liviana (`AGENT.md`):** ahora es corta, directa y alineada con `v2.2.3` y Cloudflare; el detalle técnico pasó a `docs/sistema/REFERENCIA-TECNICA.md`.
  - **Memoria Viva (`docs/ESTADO-ACTUAL.md`):** resume en 2 páginas cómo opera hoy el sistema (Caja, Multinivel, Auto-foto LAN, Caja compartida, Nómina, Supervisor PWA, Carnets offline y Paquetes de rol).
  - **Bitácora ordenada:** se unificó el orden cronológico y se archivaron las 66 entradas anteriores en `docs/archivo/bitacora-historica-2026.md`.
  - **Plantilla vibe coder (`docs/casos/_PLANTILLA-CASO.md`):** resumen simple arriba, detalle técnico para la IA al final.
  - **Raíz ordenada:** 2 auditorías movidas a `docs/auditorias/` y 27 archivos sueltos (PDFs, scripts `.py`, imágenes y temporales) movidos a `scratch/raiz-archivo-2026-12/`.
  - **Guardián `docs:check` reforzado:** valida existencia de `ESTADO-ACTUAL.md` y `_PLANTILLA-CASO.md`, exige `## En resumen` desde `CASO-013` y avisa si `bitacora.md` supera 45 KB.

## 2. Qué NO cambió

- No se tocó ni una línea de código productivo (`src/`, `api/`, `desktop/`, `worker.js`, `supabase/`), ni los 13 archivos `.sql` de la raíz, ni producción.
- No se borró ningún dato ni historial: todo lo archivado sigue disponible en `docs/archivo/` y `scratch/raiz-archivo-2026-12/`.

## 3. Verificación y respaldo

- **Pruebas:** `node scripts/docs-check.mjs --strict` y `bun run test tests/docsCheck.test.js` en verde.
- **Respaldo previo:** No aplica (no se tocó base de datos).
- **Errores relacionados:** Ninguno.

---

## 4. Detalle técnico (referencia para la IA)

- Plan completo: `docs/plans/2026-12-03-plan-mejora-documentacion-vibe-coders.md`.
- Archivos creados: `docs/ESTADO-ACTUAL.md`, `docs/sistema/REFERENCIA-TECNICA.md`, `docs/archivo/bitacora-historica-2026.md`, `docs/casos/_PLANTILLA-CASO.md`, `docs/casos/CASO-013-mejora-documentacion-vibe-coders.md`.
- Archivos actualizados: `AGENT.md`, `README.md`, `bitacora.md`, `PENDIENTES.md`, `docs/LEY-DOCUMENTACION.md`, `docs/sistema/INICIO.md`, `docs/sistema/MANTENIMIENTO.md`, `docs/casos/INDICE.md`, `scripts/docs-check.mjs`, `tests/docsCheck.test.js`.
- Movidos con `git mv`: `AUDITORIA-EGRESS-2026-11-16.md` y `AUDITORIA-SYNC-DISPOSITIVOS-2026-11-19.md` → `docs/auditorias/`.
