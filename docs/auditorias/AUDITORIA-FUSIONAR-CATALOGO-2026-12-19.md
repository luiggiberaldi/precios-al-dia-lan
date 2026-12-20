# Auditoría UX y Funcional — Traer datos de Precios al Día (Fusionar catálogo) (2026-12-19)

**Estado:** Aplicada **Opción A** (100% completada).  
**Archivos modificados:** `src/nube/NubeScreens.jsx`, `src/nube/NubeGate.jsx`, `src/components/ShareInventoryModal.jsx`, `tests/shareTransferHybrid.test.jsx`.

## En resumen
- **Calificación inicial (solo este bloque):** `4.2 / 10` *(provisional sobre captura aportada y código; techo `≤ 6.5 / 10` por fallos críticos confirmados en dinero y mercancía)*.
- **Cobertura:** Captura aportada (escritorio) + revisión de código de *Equipos y empleados › Resumen* (`NubeScreens.jsx`, `NubeGate.jsx`, `importBackup.js`) comparada con *Ajustes › Sistema › Respaldar o pasar datos* (`ShareInventoryModal.jsx`). No se ejecutó importación real en vivo ni pruebas en celular físico `360×800`.

## Hallazgos y resolución aplicada (Opción A)
1. **Crítico — Cantidades y deudas obligatorias sin elección:** `NubeGate.jsx` ejecutaba siempre `importInitialStock` e `importInitialBalances` al confirmar. **Resuelto:** retirada la entrada duplicada de *Equipos y empleados* y agregada la casilla opcional **«Cargar también las deudas y saldos de clientes»** (`importIncludeBalances`) en `ShareInventoryModal.jsx`, acompañando la casilla opcional de cantidades ya existente (`importIncludeStock`).
2. **Crítico — Riesgo de duplicar ventas y saldos con PIN de dueño:** en `NubeGate.jsx`, `exclude: session ? [] : ['bodega_sales_v1']` permitía subir ventas viejas al entrar con PIN, no validaba `!backupHasLedger(json)` y omitía `sedeId`. **Resuelto:** eliminado el flujo legado de `NubeGate.jsx`; toda fusión opcional pasa por `ShareInventoryModal.jsx`, que ya excluye `bodega_sales_v1`, protege con `!backupHasLedger` y pasa `sedeId`.
3. **Alto — Sin soporte `.json.gz` ni avisos de fotos recortadas:** la tarjeta vieja solo aceptaba `.json` crudo y lanzaba errores técnicos de `JSON.parse`. **Resuelto:** centralizado en `ShareInventoryModal.jsx` (código 24 h + `.json.gz` / `.json` + errores en español de mostrador + aviso de fotos pesadas).
4. **Medio — Tres rutas distintas para respaldos:** se redujo a dos caminos claros y sin solapamiento: **Red Local › Respaldos** (restauración completa `.json.gz` de la Caja Principal) y **Ajustes › Sistema › Respaldar o pasar datos** (paso y fusión opcional por bloques).
5. **Bajo — Cierre prematuro del modal y palabra técnica «stock»:** eliminado junto con la tarjeta vieja; `ShareInventoryModal.jsx` mantiene pie fijo y lenguaje de mostrador venezolano.
