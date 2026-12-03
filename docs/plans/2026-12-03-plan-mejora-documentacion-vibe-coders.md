# Plan de mejora de la documentación para vibe coders — Precios al Día LAN

**Fecha:** 2026-12-03 · **Estado:** Aplicado y verificado (`CASO-013`, Fases 1 a 6 completas) · **Entorno:** Solo documentación, orden de archivos sueltos y 1 ajuste al verificador de documentación (no toca código de ventas, caja, inventario, base de datos ni producción)

## En resumen

- **Para qué es este plan:** combinar lo mejor que ya funciona en **Precios al Día LAN** (su mapa de código-documentos y manuales por módulo) con lo mejor del sistema de **Construacero** (`OP-2026-127`: guía ultra liviana, Memoria Viva de 2 páginas, plantilla en español llano y guardián automático).
- **Qué problema resuelve hoy:** actualmente la guía principal (`AGENT.md`) pesa **35.6 KB** con datos viejos de agosto/octubre que contradicen a `README.md`, la bitácora pesa **111.8 KB** con fechas mezcladas arriba y abajo, y faltan reflejar los avances grandes recientes (LAN, multinivel, caja compartida, carnets offline, paquetes de rol y v2.0.1).
- **Cómo se aplica:** en **6 fases cortas e independientes**. No se borra historia ni se toca el código de negocio; puedes aprobar el plan completo o empezar solo por las primeras fases.

---

## 1. Foto actual (verificada el 3 de diciembre de 2026)

| Aspecto | Estado hoy en `precios al dia lan` | Qué significa para ti y para la IA |
|---|---|---|
| **Guía principal (`AGENT.md`)** | **35.6 KB** (721 líneas). Dice que producción está en Vercel (`m5-supervisor-canary`, octubre) y mezcla reglas de trato con un manual técnico gigante. | Cada vez que una IA abre un chat gasta mucha memoria leyendo texto viejo y puede confundirse con cómo se publica hoy. |
| **Contradicción `README.md` vs `AGENT.md`** | `README.md` dice *"Cloudflare, NO uses Vercel"*; `AGENT.md` dice *"Producción actual: Vercel"*. | Riesgo real de que un asistente tome decisiones equivocadas sobre despliegues o entornos. |
| **Foto actual del negocio** | `docs/sistema/INICIO.md` es del 13-nov. No refleja todavía `CASO-007` a `CASO-012` ni `v1.8`–`v2.0.1` (multinivel, caja compartida, buscador de fotos LAN, carnets, paquetes de rol, Web Supervisor PWA). | Una IA nueva no sabe cómo funciona el sistema **hoy** sin leer muchos casos y 793 líneas de bitácora. |
| **Bitácora (`bitacora.md`)** | **111.8 KB** (793 líneas, 74 entradas). Además tiene entradas de `2026-12-02` tanto arriba como abajo del archivo. | Archivo demasiado pesado para leerlo entero en cada sesión y con orden roto. |
| **Carpeta raíz** | **29 archivos sueltos** (8 PDFs de cierres, 7 scripts `.py`, 4 imágenes `.png`, 1 video `.mp4` de 8 MB, 2 auditorías `.md`, temporales `prods_tmp.json`/`seed_tmp.js`, `inventario 23.xls`, etc.) + 13 `.sql`. | Mucho ruido visual y riesgo de editar o subir archivos temporales por error. |
| **Guardián automático (`docs:check`)** | Corre bien (`✅ Documentación al día`) y revisa enlaces, `ERRORES.md`, `CASO-NNN` y `MAPA-CODIGO-DOCS.json`. | Hoy solo avisa (no frena) y aún no exige que exista una "Memoria Viva" ni que los casos nuevos tengan `## En resumen` en lenguaje llano. |

---

## 2. Qué conservamos (ventajas que ya tienes aquí)

No vamos a reemplazar tu sistema por el de Construacero: **Precios al Día LAN ya tiene 4 piezas superiores** que se quedan intactas:

1. **`docs/sistema/MAPA-CODIGO-DOCS.json`:** conecta cada carpeta de código con el manual que la explica y avisa qué documento revisar cuando cambia el código.
2. **Manuales por módulo (`docs/sistema/modulos/`):** guías enfocadas en Venta, Cierre de Caja, Inventario, Reglas del Dinero y Supervisor.
3. **`docs/ERRORES.md` + regla de propuesta honesta:** cada error queda con causa y solución, y el agente tiene la obligación de avisar si algo no cuadra.
4. **`scripts/docs-check.mjs` + `tests/docsCheck.test.js`:** ya tienes el motor de verificación creado y probado.

---

## 3. Plan en 6 fases

### Fase 1 — Adelgazar `AGENT.md` y alinear `README.md`
**Objetivo:** que cualquier IA entienda las reglas del proyecto en 5 segundos sin gastar memoria en texto viejo ni leer datos contradictorios.
- Reducir `AGENT.md` de **35.6 KB a ~6–8 KB**, dejando solo lo esencial:
  1. Perfil del dueño (*vibe coder*: español llano, analogías, impacto en el negocio, siguiente paso concreto).
  2. Ley de documentación (tabla corta + enlace a `LEY-DOCUMENTACION.md`).
  3. Reglas de oro del sistema (dinero con `dinero.js`, offline-first, locks, seguridad, producción primero).
  4. Mapa de dónde leer más (`ESTADO-ACTUAL.md`, `INICIO.md`, `REFERENCIA-TECNICA.md`, `INDICE.md`, `ERRORES.md`, `PENDIENTES.md`).
- Mover las secciones técnicas largas de `AGENT.md` a `docs/sistema/REFERENCIA-TECNICA.md`, marcando con un aviso claro las partes antiguas (agosto/octubre) para que ninguna IA las tome como vigentes.
- Alinear el encabezado de `README.md` y `AGENT.md` con la realidad actual (**v2.0.1**, modo LAN + Nube, PWA Supervisor en Cloudflare) y enlazar arriba la Memoria Viva.

### Fase 2 — Crear la "Memoria Viva" (`docs/ESTADO-ACTUAL.md`)
**Objetivo:** tener la **foto real del sistema hoy** en máximo 2 páginas y en español sencillo, para que tú y cualquier IA se pongan al día en 2 minutos.
- Crear `docs/ESTADO-ACTUAL.md` con 7 bloques cortos:
  1. **Caja, Ventas y Cobro** (monedas USD/Bs/COP, vueltos, tickets, anulación sin conexión).
  2. **Inventario y Productos** (presentaciones multinivel 1–3 niveles, granel, buscador de fotos en 3 capas LAN).
  3. **Apertura, Cierre y Caja Compartida** (gaveta separada vs. gaveta única atómica).
  4. **Gestión: Clientes, Proveedores y Nómina** (fiados, saldos a favor, adelantos/bonos/mercancía de empleados).
  5. **Red local (LAN), Modo Supervisor y Nube** (Caja Principal + cajas secundarias WiFi, Web Supervisor PWA con QR de 1 toque, sync offline-first y ahorro de egress).
  6. **Seguridad, Empleados y Permisos** (PINs, carnets offline, paquetes de rol personalizables).
  7. **Licencias, Respaldos y Despliegue** (Estación Maestra, respaldos diarios, cómo se publica hoy).
- Actualizar `docs/sistema/INICIO.md` con los cambios de finales de noviembre/diciembre y refrescar en `PENDIENTES.md` los puntos que ya se completaron (como el avance real de LAN en `P-013`).

### Fase 3 — Aligerar y ordenar `bitacora.md`
**Objetivo:** pasar de un archivo gigante de **111.8 KB** y orden mezclado a una bitácora ágil de **<25 KB**, sin borrar ni una sola entrada.
- Corregir el orden cronológico de `bitacora.md` (definir una sola dirección —la más reciente al final o al inicio, consistente con `LEY-DOCUMENTACION.md`— y reubicar las 4 entradas de `2026-12-02` que quedaron arriba).
- Mover las entradas históricas (anteriores al corte que elijamos, ej. anteriores al `2026-11-15`) a `docs/archivo/bitacora-historica-2026.md`.
- Dejar un enlace visible en la parte superior de `bitacora.md` apuntando al archivo histórico.

### Fase 4 — Plantilla de casos para vibe coders y 3 reglas nuevas
**Objetivo:** que todo documento nuevo nazca fácil de leer para ti y liviano para la IA.
- Crear `docs/casos/_PLANTILLA-CASO.md` con 5 bloques fijos:
  1. **Cabecera de estado real:** `Propuesto` · `En curso` · `En pruebas` · `Publicado / Verificado` · `Revertido`.
  2. **En resumen:** 3 viñetas cortas sin jerga (qué se hizo, qué cambia para el negocio, estado y siguiente paso).
  3. **Qué cambió para el negocio:** pantallas, reglas o pasos nuevos en palabras cotidianas.
  4. **Pruebas y respaldo:** qué se probó (o `"no verificado"` honestamente) y si hubo respaldo de base de datos.
  5. **Detalle técnico (solo para la IA):** al final, separado por una línea (archivos tocados, migraciones, comandos).
- Agregar **3 reglas cortas** en `docs/LEY-DOCUMENTACION.md` y `AGENT.md`:
  1. **Resumen en 1–2 líneas en índices:** cada fila de `docs/casos/INDICE.md` y `docs/ERRORES.md` es corta; el detalle va dentro de su ficha.
  2. **Cierre de cabecera:** al publicar o verificar un caso, se actualiza la línea de estado arriba del archivo (nunca dejar *"sin publicar"* en algo ya en vivo).
  3. **Memoria viva al día:** si un cambio altera una regla importante del negocio, se actualizan 2–3 líneas en `docs/ESTADO-ACTUAL.md` en el mismo cambio.

### Fase 5 — Limpiar la carpeta raíz (sin tocar código productivo)
**Objetivo:** dejar la carpeta principal ordenada y sin archivos temporales mezclados con el código.
- Mover las 2 auditorías sueltas (`AUDITORIA-EGRESS-2026-11-16.md` y `AUDITORIA-SYNC-DISPOSITIVOS-2026-11-19.md`) a `docs/auditorias/` (como manda `LEY-DOCUMENTACION.md`), corrigiendo cualquier enlace que apunte a ellas.
- Revisar y mover los archivos de prueba/trabajo sueltos (8 PDFs de cierres, 7 scripts `.py` sueltos, `cierre_text.txt`, `prods_tmp.json`, `seed_tmp.js`, `inventario 23.xls`, `inventario_extraido.*`, 4 `.png` sueltos y el video `.mp4` de 8 MB) a `scratch/` o `docs/archivo/raiz-2026-11/` **solo tras confirmar que ningún código ni prueba los usa**.
- **Los 13 archivos `.sql` de la raíz NO se mueven en esta fase** (para evitar romper scripts o referencias históricas); solo se añade una nota clara en `docs/sistema/REFERENCIA-TECNICA.md` indicando cuáles son base histórica y dónde viven las migraciones activas (`supabase/migrations/`).

### Fase 6 — Subir un peldaño el guardián automático (`docs:check`)
**Objetivo:** que el propio repositorio avise o frene automáticamente si a alguna IA se le olvida documentar o rompe la estructura.
- Extender `scripts/docs-check.mjs` (y su prueba `tests/docsCheck.test.js`) para verificar además:
  1. Que existan `docs/ESTADO-ACTUAL.md` y `docs/casos/_PLANTILLA-CASO.md`.
  2. Que `docs/ESTADO-ACTUAL.md` esté incluido en la revisión de enlaces rotos.
  3. Que todo caso nuevo (desde `CASO-013` en adelante) incluya la sección `## En resumen`.
  4. Que `bitacora.md` no supere un umbral de tamaño saludable (aviso amigable cuando toque archivar un nuevo bloque).
- Opcional (resuelve `P-002` de `PENDIENTES.md`): activar `--strict` en el hook de commit solo para fallos objetivos (enlaces rotos, IDs repetidos o error resuelto sin solución), manteniendo los avisos suaves para el resto.

---

## 4. Riesgos, qué NO toca y cómo se revierte

- **Qué NO toca:** no modifica ni una línea de `src/`, `api/`, `desktop/`, `worker.js`, `supabase/`, ni toca producción ni la base de datos.
- **Riesgo:** **muy bajo**. El único riesgo menor es mover un archivo suelto en la Fase 5 que algún enlace viejo citara; se mitiga corriendo `bun run docs:check` y `bun run test` antes y después de cada fase.
- **Cómo se revierte:** todo se hace en commits ordenados por fase (o en una rama aparte); si algo no te gusta, se revierte en 10 segundos con un solo comando de git sin afectar el sistema.

---

## 5. Hábitos recomendados en Antigravity para ahorrar memoria (tokens)

> **Analogía:** los *tokens* son como el espacio en tu escritorio. Si pones 20 carpetas viejas encima de la mesa, la IA trabaja más lento, se confunde más y consume más cuota.

1. **Un chat = una tarea:** cuando cambies de tema, abre una conversación nueva y cita solo el ID del caso (ej. *"revisa CASO-011"* o *"lee ESTADO-ACTUAL.md y vamos a ajustar Nómina"*).
2. **Usa `/compact`** cuando una conversación se alargue mucho para resumirla y liberar espacio sin perder el hilo.
3. **Usa `/learn`** cada vez que corrijas una costumbre de la IA para que la recuerde en futuras sesiones.
4. **Obsidian (opcional, gratis):** puedes abrir la carpeta `docs/` directamente con Obsidian para leer tus documentos con buscador rápido y mapa visual, sin mover ni convertir nada.

---

## 6. Qué necesitas decidir tú

1. ¿Aprobamos el **plan completo (Fases 1 a 6)**, o prefieres empezar primero por las **Fases 1 a 4** (documentación pura) y dejar limpieza de raíz y guardián estricto (Fases 5 y 6) para después?
2. En la **Fase 6**, ¿quieres que `docs:check` siga solo avisando o que ya frene commits cuando detecte un enlace roto o un ID repetido?
