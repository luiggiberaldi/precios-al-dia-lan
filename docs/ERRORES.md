# Registro de errores y soluciones

Cada error encontrado va aquí, con su solución. Reglas en [LEY-DOCUMENTACION.md](LEY-DOCUMENTACION.md). La foto de la auditoría de marzo está en `ISSUES.md` (raíz) y no se mezcla con este registro.

## Resumen

| ID | Título | Fecha | Estado | Caso |
|---|---|---|---|---|
| ERR-001 | Se podían abrir dos cajas a la vez | 2026-11-13 | Resuelto | CASO-002 |
| ERR-002 | El cobro calculaba mal el fondo de la gaveta | 2026-11-13 | Resuelto | CASO-002 |
| ERR-003 | Vuelto en Bs sin tener Bs: aviso casi invisible | 2026-11-13 | Resuelto | CASO-002 |
| ERR-004 | Stock de bultos descontaba bultos en vez de unidades | 2026-10-21 | Resuelto | — |
| ERR-005 | Señales del Supervisor rechazadas por reloj del cliente | 2026-10-20 | Resuelto | — |
| ERR-006 | Explosión de egress en sync_documents | 2026-10-23 | Resuelto | — |
| ERR-007 | Un producto sin precio se agregaba a la cesta a $0.00 | 2026-11-14 | Resuelto | CASO-003 |
| ERR-008 | Tema oscuro: precios de las fichas y total de la cesta casi invisibles | 2026-11-14 | Descartado | CASO-003 |
| ERR-009 | Un faltante de hasta $0,01 se cobraba sin dejar rastro | 2026-11-14 | Resuelto | CASO-004 |
| ERR-010 | La confirmación del vuelto mostraba Bs con 3 decimales | 2026-11-14 | Resuelto | CASO-004 |
| ERR-011 | `Esc` en un campo del cobro cerraba todo el cobro | 2026-11-14 | Resuelto | CASO-004 |
| ERR-012 | «Todo en $» anotaba dólares con centavos que no existen | 2026-11-14 | Resuelto (mitigado) | CASO-004 |
| ERR-013 | El recibo en pantalla no decía que el vuelto fue a la billetera | 2026-11-14 | Resuelto | — |
| ERR-014 | Vender mostraba el saldo del cliente de antes de la última venta | 2026-11-14 | Resuelto | — |
| ERR-015 | El cierre contaba como «saldo a favor generado» solo el sobrante de abonos | 2026-11-14 | Resuelto | — |
| ERR-016 | «Reparar cartera» guardaba la lista de clientes que tenía la pantalla | 2026-11-14 | Resuelto | — |
| ERR-017 | En modo «Caja compartida» ninguna de las dos cajas podía cerrar turno (bloqueo mutuo) | 2026-11-28 | Resuelto | CASO-008 |
| ERR-018 | El código de vinculación se podía probar sin límite y daba sesión de dueño (A-01) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-019 | Las sesiones del dueño en la Caja Principal nunca vencían (A-02) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-020 | El pasaporte sin conexión traía la huella del PIN del dueño (A-03) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-021 | Una licencia LAN servía en cualquier negocio y sin fecha no vencía (A-04) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-022 | Con la Caja Principal caída cada venta podía esperar 8 s con el candado tomado (A-05) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-023 | Solo se guardaban 14 respaldos en disco (A-06) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-024 | El permiso de vender sin stock lo decidía la caja (A-07) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-025 | Equipo sin marca de última conexión: permiso sin conexión ilimitado (A-09) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-026 | El servidor LAN aceptaba el token en la dirección en todas las rutas (A-10) | 2026-11-30 | Resuelto | CASO-010 |
| ERR-027 | Un cajero autorizado con carnet o PIN de un encargado no podía anular en el servidor | 2026-11-30 | Resuelto | CASO-011 |
| ERR-028 | El carnet no servía sin conexión con la Caja Principal | 2026-11-30 | Resuelto | CASO-011 |
| ERR-029 | Un PIN mal escrito en la autorización sumaba fallos a todos los encargados y al dueño | 2026-11-30 | Resuelto | CASO-011 |
| ERR-030 | Las huellas de los carnets vivían en la configuración del negocio | 2026-11-30 | Resuelto | CASO-011 |
| ERR-031 | Con la Caja Principal apagada y el router encendido, quien entró sin conexión no podía vender | 2026-11-30 | Resuelto | CASO-011 |
| ERR-032 | Anular exigía conexión con la Caja Principal (A-08) | 2026-11-30 | Resuelto | CASO-011 |
| ERR-033 | El servidor ignoraba los permisos personalizados al anular | 2026-11-30 | Resuelto | CASO-012 |
| ERR-034 | `verify_activation_code` en producción ignoraba el código de activación | 2026-12-03 | Resuelto | — |
| ERR-035 | Al reconectar o reemplazar Caja 2 chocaba el correlativo (`sales_account_id_number_key`) | 2026-12-03 | Resuelto | — |

ERR-004 a ERR-006 se reconstruyeron desde informes ya existentes; el detalle completo está en esos informes. ERR-001 a ERR-003 se arreglaron y guardaron el 2026-11-13 (commit «fix(caja): …», ver CASO-002).

---

## ERR-001 — Se podían abrir dos cajas a la vez

- **Fecha:** 2026-11-13
- **Estado:** Resuelto
- **Dónde:** `src/hooks/useCheckoutFlow.js` (`handleSaveApertura`)
- **Síntoma:** con dos pestañas, o una pantalla vieja, se registraban dos aperturas; el sistema solo mira la más nueva y el fondo de la primera se perdía de las cuentas.
- **Causa:** al guardar no se revisaba si ya había una caja abierta.
- **Solución:** dentro del candado de escritura, antes de guardar se busca una caja abierta; si existe se usa esa y se avisa «La caja ya estaba abierta». Marca en el código: `CAJA-APERTURA-001`.
- **Cómo comprobarlo:** abrir caja en dos pestañas; la segunda reutiliza la apertura.
- **Relacionados:** [CASO-002](casos/CASO-002-caja-apertura-y-fondo.md).

## ERR-002 — El cobro calculaba mal el fondo de la gaveta

- **Fecha:** 2026-11-13
- **Estado:** Resuelto
- **Dónde:** cálculo de `currentFloat` en el cobro; `src/utils/fondoGaveta.js` (nuevo)
- **Síntoma:** el aviso «excede el fondo» fallaba; después de medianoche el sistema «olvidaba» el fondo.
- **Causa:** el cálculo filtraba por fecha del calendario en vez de por turno y no restaba los vueltos ya entregados.
- **Solución:** una sola regla del turno abierto (`calcularFondoEnGaveta`). Marca: `CAJA-FONDO-001`.
- **Cómo comprobarlo:** cobrar pasada la medianoche con la caja abierta; el fondo sigue contando.
- **Relacionados:** [CASO-002](casos/CASO-002-caja-apertura-y-fondo.md).

## ERR-003 — Vuelto en Bs sin tener Bs: aviso casi invisible

- **Fecha:** 2026-11-13
- **Estado:** Resuelto
- **Dónde:** pantalla de cobro (`src/components/Sales/AvisoFondoGaveta.jsx` y componentes del cobro)
- **Síntoma:** se podía dar vuelto en Bs sin tenerlos; así nació el «Efectivo esperado −2.159,35 Bs».
- **Causa:** el aviso era una letra naranja diminuta que nadie leía.
- **Solución:** aviso legible de efectivo insuficiente. Marca: `CAJA-FONDO-002`.
- **Cómo comprobarlo:** dar vuelto en Bs sin Bs en la gaveta; sale el aviso grande.
- **Relacionados:** [CASO-002](casos/CASO-002-caja-apertura-y-fondo.md).

## ERR-004 — Stock de bultos descontaba bultos en vez de unidades

- **Fecha:** 2026-10-21
- **Estado:** Resuelto
- **Dónde:** `src/utils/checkoutProcessor.js`, `src/utils/voidSaleProcessor.js`
- **Síntoma:** vender 1 caja de 12 descontaba 1 unidad del stock en vez de 12 (y una unidad suelta podía descontar 0).
- **Causa:** la conversión bulto ↔ unidades estaba invertida; el stock siempre se guarda en unidades.
- **Solución:** ver el plan [2026-10-21-fix-deduccion-stock-bultos-unidades](plans/2026-10-21-fix-deduccion-stock-bultos-unidades.md) y el informe [REPORTE-FIX-STOCK-BULTOS-2026-10-21](reports/REPORTE-FIX-STOCK-BULTOS-2026-10-21.md).
- **Cómo comprobarlo:** vender un bulto y revisar que el stock baja en unidades.

## ERR-005 — Señales del Supervisor rechazadas por reloj del cliente

- **Fecha:** 2026-10-20
- **Estado:** Resuelto (la mitigación del reloj; el resto sigue en el plan del incidente)
- **Dónde:** función `create_supervisor_command` (Supabase)
- **Síntoma:** «envío señales y no llegan»: el servidor respondía `400 "Ventana temporal inválida"`.
- **Causa:** validaba la hora absoluta del reloj del equipo; además la base estaba saturada por documentos de sincronización gigantes y los errores eran invisibles en la pantalla.
- **Solución:** la ventana se construye con `now()` del servidor. Postmortem: [2026-10-20-postmortem-senales-perdidas-y-codigo-vinculacion](reports/2026-10-20-postmortem-senales-perdidas-y-codigo-vinculacion.md).
- **Cómo comprobarlo:** enviar una orden desde el Supervisor; llega a la caja.

## ERR-006 — Explosión de egress en sync_documents

- **Fecha:** 2026-10-23
- **Estado:** Resuelto (fases 1 y 4; fases 2 y 3 pendientes según el informe)
- **Dónde:** consultas a `public.sync_documents` (Supabase PostgREST)
- **Síntoma:** ~318 MB de salida de datos en un día, cuando lo normal era 50–70 MB.
- **Causa:** el 92,7 % venía de las respuestas JSON de esa tabla.
- **Solución:** ver [REPORTE-CAUSA-RAIZ-EGRESS-Y-SOLUCION](reports/REPORTE-CAUSA-RAIZ-EGRESS-Y-SOLUCION.md).
- **Cómo comprobarlo:** revisar el egress diario en la consola de Supabase.

## ERR-007 — Un producto sin precio se agregaba a la cesta a $0.00

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** Vender, fichas de la rejilla (`src/components/Sales/CategoryBar.jsx`)
- **Síntoma:** al tocar la ficha de un producto sin precio, entraba a la cesta a $0.00 sin ningún aviso. Se podía cobrar regalado sin darse cuenta.
- **Causa:** la ficha llamaba directo a «agregar a la cesta» sin revisar el precio. Farmacia ya lo había resuelto.
- **Solución:** `handleAdd` revisa el precio (de caja o de unidad). Si no hay, sale el aviso «no tiene precio. Asígnalo en Inventario antes de venderlo» y no se agrega. La ficha lleva borde rojo.
- **Cómo comprobarlo:** crear un producto con precio 0 y tocar su ficha en Vender: aparece el aviso y la cesta no cambia.
- **Relacionados:** CASO-003.

## ERR-008 — Tema oscuro: precios de las fichas y total de la cesta casi invisibles

- **Fecha:** 2026-11-14
- **Estado:** Descartado (2026-11-14: el dueño decidió que el sistema no usará tema oscuro)
- **Dónde:** Vender en tema oscuro (`CategoryBar.jsx`, `CartPanel.jsx`; colores en `src/styles/tokens.css`)
- **Síntoma:** con el tema oscuro, la ficha sigue clara (casi blanca) y el precio en $ y el total de la cesta salen en blanco: no se leen.
- **Causa (probable):** en tema oscuro la paleta `slate` se invierte (tokens), así que `dark:bg-slate-900` termina claro, mientras `dark:text-white` sigue blanco. Ya pasaba antes de CASO-003 (mismas clases en el último commit).
- **Qué se intentó:** nada todavía; Bodega abre en tema claro de fábrica, por eso no se notaba.
- **Decisión:** el dueño dijo «el sistema no utilizará tema oscuro». No se arregla; Bodega trabaja solo en tema claro (el de fábrica). Si algún día se activa el tema oscuro, este error hay que resolverlo antes.
- **Cómo comprobarlo:** Ajustes → tema oscuro, ir a Vender y mirar el precio de cualquier ficha sin bulto/unidad y el «TOTAL $» de la cesta.
- **Relacionados:** CASO-003, P-007.

## ERR-009 — Un faltante de hasta $0,01 se cobraba sin dejar rastro

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/utils/checkoutProcessor.js`.
- **Síntoma:** por redondeo de los Bs podía faltar $0,01; la venta pasaba como pagada y no quedaba anotado en ningún lado. Al cuadrar, un centavo que nadie podía explicar.
- **Causa:** la regla «hasta $0,01 no se fía» existía, pero no guardaba la diferencia (Farmacia sí, CASO-004 de Farmacia).
- **Solución:** la venta guarda `redondeoUsd` (0 si el pago fue exacto). No cambia ningún total.
- **Cómo comprobarlo:** `tests/redondeoUsd.test.js` (3 pruebas).
- **Relacionados:** CASO-004.

## ERR-010 — La confirmación del vuelto mostraba Bs con 3 decimales

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/components/Sales/CheckoutModalPOS/components/ChangeConfirmationModal.jsx` (`formatBs`).
- **Síntoma:** podía salir «Bs 7.375,006» (mismo error que ERR-116 de Farmacia).
- **Causa:** el formato fijaba el mínimo de decimales pero no el máximo, y recibía `vuelto × tasa` sin redondear.
- **Solución:** `round2` y `maximumFractionDigits: 2`.
- **Cómo comprobarlo:** cobrar con vuelto; «Vuelto total» en Bs muestra 2 decimales.
- **Relacionados:** CASO-004.

## ERR-011 — `Esc` en un campo del cobro cerraba todo el cobro

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `PaymentInputs.jsx` (Esc vacía el campo) y `SalesView.jsx` (Esc en la ventana cierra el cobro).
- **Síntoma:** el cajero pulsaba `Esc` para borrar un monto y se cerraba el cobro entero, perdiendo lo escrito y el cliente elegido. Con la confirmación del vuelto abierta, `Esc` también cerraba todo.
- **Causa:** el campo vaciaba el monto pero dejaba subir la tecla hasta la ventana, donde Vender cierra el cobro.
- **Solución:** con un monto escrito, el campo detiene la tecla (solo borra). Con el campo vacío, `Esc` sigue cerrando el cobro. La confirmación del vuelto atiende `Esc` antes que Vender y cierra solo ella.
- **Cómo comprobarlo:** `tests/e2e/cobro-pos.e2e.spec.js` («Esc con un monto escrito…» y «La confirmación muestra el aviso…»).
- **Relacionados:** CASO-004.

## ERR-012 — «Todo en $» anotaba dólares con centavos que no existen

- **Fecha:** 2026-11-14
- **Estado:** Resuelto (mitigado)
- **Dónde:** cobro de PC (`CheckoutModalPOS`).
- **Síntoma:** con un vuelto de $3,27, «Todo en $» anotaba «entregué $3,27 en dólares». En la vida real se dan $3 y el resto en Bs, así que el «Efectivo esperado» del cierre se desviaba (menos dólares, más Bs).
- **Causa:** el desglose realista (`computeRealisticSplit`) solo lo usaba el cobro de celular.
- **Solución:** opción «Sugerido: $3 + Bs …» en el cobro de PC, con los ajustes de Caja & Vuelto; «Todo en $» con centavos avisa. No se bloquea (decisión del dueño).
- **Cómo comprobarlo:** `tests/cobroSugerido.test.js` y la prueba «Sugerido» de `tests/e2e/cobro-pos.e2e.spec.js`.
- **Relacionados:** CASO-004.

## ERR-013 — El recibo en pantalla no decía que el vuelto fue a la billetera

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/components/Sales/ReceiptModal.jsx`.
- **Síntoma:** venta de $5 pagada con $10 y vuelto «A su billetera»: el recibo mostraba «Efectivo en Dólares $10» y nada más. El cliente no veía a dónde fueron sus $5. El ticket impreso sí lo decía («Saldo a favor acreditado»).
- **Causa:** el recibo de pantalla no leía `vueltoParaMonedero`.
- **Solución:** línea «Vuelto a su billetera: $X» (`data-testid="recibo-vuelto-billetera"`).
- **Cómo comprobarlo:** `tests/e2e/clientes-billetera.e2e.spec.js` («Vuelto A su billetera…»).
- **Relacionados:** verificación de clientes del 2026-11-14.

## ERR-014 — Vender mostraba el saldo del cliente de antes de la última venta

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/hooks/useSalesData.js` (`handleReloadContent`).
- **Síntoma:** María tenía $3 a favor, compró con vuelto de $5 a su billetera. En el siguiente cobro el sistema seguía mostrando «$3,00» (lo guardado era $8). Pasaba igual al gastar el saldo: seguía mostrando el saldo viejo. Se corregía al cambiar de pestaña o recargar. No se perdía dinero: el cobro revisa el saldo real antes de guardar.
- **Causa:** al cobrar, la venta se guarda antes que el saldo del cliente. La recarga que dispara la venta (50 ms después) leía el saldo todavía viejo y pisaba el nuevo.
- **Solución:** escribir la lista de clientes también recarga, y solo se aplica la recarga más reciente.
- **Cómo comprobarlo:** `tests/e2e/clientes-billetera.e2e.spec.js` («Vuelto A su billetera…», al final). Sin el arreglo falla 2 de 2 veces.
- **Relacionados:** verificación de clientes del 2026-11-14.

## ERR-015 — El cierre contaba como «saldo a favor generado» solo el sobrante de abonos

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/utils/closeDaySummary.js` (resumen del PDF del cierre).
- **Síntoma:** en un día con $5 de vuelto a billetera y $3 de sobrante de un abono, el Inicio y Reportes decían «Saldo a favor generado USD 8» y el resumen del cierre decía $3.
- **Causa:** el resumen tomaba el dato de cuentas por cobrar (solo abonos) en lugar de la regla del motor (`getGeneratedWalletCredit`).
- **Solución:** el resumen usa `getGeneratedWalletCredit` en todas las ventas no anuladas.
- **Cómo comprobarlo:** `tests/clientesBilleteraFlujo.test.js` («ERR-015…»).
- **Relacionados:** verificación de clientes del 2026-11-14.

## ERR-016 — «Reparar cartera» guardaba la lista de clientes que tenía la pantalla

- **Fecha:** 2026-11-14
- **Estado:** Resuelto
- **Dónde:** `src/views/ReportsView.jsx` (`handleRepairLedger`) → ahora `rebuildAllCustomersFromLedger` en `src/services/customerWalletService.js`.
- **Síntoma (posible, solo con el interruptor técnico «Recalcular deudas» encendido):** con Reportes abierto en una pestaña y la caja cobrando en otra, pulsar «Reconstruir saldos» guardaba la lista de clientes de cuando se abrió Reportes. Se perdían abonos y saldos nuevos, y hasta clientes creados después. En la misma pestaña el riesgo era mínimo porque Reportes se recarga al guardar.
- **Causa:** la reparación usaba los datos en memoria y guardaba sin el candado de escritura `pos_write_lock`. El aviso de «se guardó algo» no cruza pestañas.
- **Solución:** la reparación lee clientes y ledger de nuevo dentro del candado y solo reescribe a los clientes descuadrados. También: anular desde Reportes ahora actualiza los clientes en pantalla.
- **Cómo comprobarlo:** `tests/ledgerRepairFresh.test.js` (5, incluida la que muestra el comportamiento viejo) y la prueba «Reconstruir…» de `tests/e2e/reportes-fiado.e2e.spec.js`.
- **Relacionados:** PLAN-FIXEO-CLIENTES-BILLETERA, fase F1.

## ERR-017 — En modo «Caja compartida» ninguna de las dos cajas podía cerrar turno (bloqueo mutuo)

- **Fecha:** 2026-11-28
- **Estado:** Resuelto
- **Dónde:** `supabase/nube/migrations/025_fix_cierre_caja_compartida.sql`, `src/views/DashboardView.jsx`, `src/nube/recordSync.js`, `src/nube/useNubeSync.js` y procesadores de movimientos de caja (`gastosInternosService.js`, `customerTransactionProcessor.js`, `casheaRemittanceProcessor.js`, `useSupplierManagement.js`).
- **Síntoma:** con 2 PCs operando en «Caja compartida (Gaveta única)», al pulsar «Cerrar Caja» en cualquiera de los dos equipos aparecía el aviso «La caja compartida ya fue cerrada desde otro equipo.» y el botón naranja «Cerrar Caja» seguía abierto en ambas PCs sin permitir cerrar ni volver al modo de cajas independientes.
- **Causa:** (1) `close_shared_cash_shift` devolvía `already_closed: true` cuando `shared_cash_shifts` no tenía fila abierta (aperturas previas al cambio de modo, aperturas locales en reconexión o movimientos sin `shiftId` como gastos de caja chica), y `DashboardView` abortaba el cierre local al recibir esa marca; (2) `mergeIntoLocal` en `recordSync.js` no emparejaba registros heredados con sufijo `@deviceId` contra `data.id`, dejando copias abiertas; (3) cerrar sin vaciar antes la cola local permitía que una subida atrasada reescribiera `cajaCerrada: false` en el servidor.
- **Solución:** migración `025` que cierra atómicamente movimientos abiertos aunque no exista fila abierta en `shared_cash_shifts`, reconcilia residuales cuando el turno ya estaba cerrado e impide en `push_records_v2` reabrir registros ya cerrados; subida previa (`flush`) antes del cierre en `useNubeSync.js`; reconciliación por `data.id` y deduplicación en `recordSync.js`; validación de `remoteClose.shift` y cierre local garantizado en `DashboardView.jsx`; y sellado de `shiftId` en gastos internos, aportes desde Inicio, abonos/créditos, remesas Cashea y pagos a proveedores.
- **Cómo comprobarlo:** `tests/nube/sql/f7CajaCompartida.test.js`, `tests/sharedCashSync.test.js` y `tests/lan/lanSharedCashDrawer.test.js`.
- **Relacionados:** CASO-008.

## ERR-018 — El código de vinculación se podía probar sin límite y daba sesión de dueño (A-01)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanDb.mjs` (`claimPairingCode`), `desktop/server/lanServer.mjs` (ruta `/lan/pairing/claim`).
- **Síntoma y causa:** hallazgo A-01 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `claimPairingCode` en `desktop/server/lanDb.mjs` cuenta fallos por equipo (IP): 5 seguidos → espera de 30 s que crece hasta 15 min. A los 20 fallos en total se anulan todos los códigos vivos. Al primer acierto también se anulan los demás códigos vivos. La sesión que entrega el canje es de tipo `pairing` y dura 15 minutos fijos.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-019 — Las sesiones del dueño en la Caja Principal nunca vencían (A-02)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanDb.mjs` (`lan_auth.sessions`, `getSessionByToken`).
- **Síntoma y causa:** hallazgo A-02 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `lan_auth.sessions` tiene ahora `expires_at` y `kind`. Las sesiones de dueño vencen tras 30 minutos sin uso y se renuevan solas mientras se usan. Las de cada equipo (anónimas) no vencen. Al arrancar se borran las vencidas, y las de dueño viejas sin fecha reciben 30 minutos.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-020 — El pasaporte sin conexión traía la huella del PIN del dueño (A-03)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanDb.mjs` (`buildOfflinePassport`, `saveOfflinePinVerifier`), `src/lan/offlinePassport.js`.
- **Síntoma y causa:** hallazgo A-03 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `buildOfflinePassport` ya no manda la huella del PIN del dueño. Sin conexión, el dueño entra solo en la Caja Principal; la caja muestra ese aviso (`src/lan/offlinePassport.js`). Las huellas nuevas usan 20.000 vueltas en vez de 1.000. Las viejas se renuevan solas en el siguiente login con PIN en línea.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-021 — Una licencia LAN servía en cualquier negocio y sin fecha no vencía (A-04)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanDb.mjs` (`applyOfflineLicenseToken`), `src/lan/LanPairingModal.jsx`.
- **Síntoma y causa:** hallazgo A-04 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `applyOfflineLicenseToken` exige que el token diga `accountId` (el negocio) o `lanId` (la Caja Principal) y que coincida. También exige `expiresAt`, salvo que el token diga `perpetual: true`. En Ajustes → Licencia se muestra el código del negocio para pedir la licencia.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-022 — Con la Caja Principal caída cada venta podía esperar 8 s con el candado tomado (A-05)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/nube/stockService.js` (`createSaleSubmitter`).
- **Síntoma y causa:** hallazgo A-05 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `createSaleSubmitter` (`src/nube/stockService.js`) espera la subida de la cola como máximo `replayBudgetMs` (1,5 s). Si la Caja Principal no responde, la venta nueva va a la cola y la subida sigue de fondo, en orden.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-023 — Solo se guardaban 14 respaldos en disco (A-06)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanServer.mjs` (`saveDiskBackupNow`, `selectDiskBackupsToDelete`).
- **Síntoma y causa:** hallazgo A-06 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `selectDiskBackupsToDelete` (`desktop/server/lanServer.mjs`) conserva los 14 respaldos más nuevos y, además, el último de cada día durante 30 días.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-024 — El permiso de vender sin stock lo decidía la caja (A-07)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `supabase/nube/migrations/028_stock_negativo_desde_servidor.sql`.
- **Síntoma y causa:** hallazgo A-07 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** migración `supabase/nube/migrations/028_stock_negativo_desde_servidor.sql`: `process_checkout` lee `allow_negative_stock` de `settings/pdn_business_config_v1` en el servidor e ignora `p_allow_negative`.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaStockNegativo.test.js`.
- **Relacionados:** CASO-010.

## ERR-025 — Equipo sin marca de última conexión: permiso sin conexión ilimitado (A-09)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/nube/stockService.js` (`leaseValid`).
- **Síntoma y causa:** hallazgo A-09 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** si no existe `pdn_last_online_v1`, el plazo de 72 h empieza a contar en ese momento.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-026 — El servidor LAN aceptaba el token en la dirección en todas las rutas (A-10)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanServer.mjs` (`bearerToken`).
- **Síntoma y causa:** hallazgo A-10 de [AUDITORIA-FLUJOS-2026-11-30.md](auditorias/AUDITORIA-FLUJOS-2026-11-30.md), donde está el detalle.
- **Solución:** `bearerToken` acepta `?token=` solo en `/lan/events`; en las demás rutas solo vale la cabecera `Authorization`.
- **Cómo comprobarlo:** `tests/lan/lanAuditoriaFlujos.test.js`.
- **Relacionados:** CASO-010.

## ERR-027 — Un cajero autorizado con carnet o PIN de un encargado no podía anular en el servidor

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/components/security/PermissionPinPrompt.jsx`, `public.process_void` (019).
- **Causa:** La ventana aprobaba, pero `process_void` exige que la sesión conectada sea de dueño o administrador.
- **Solución:** Nueva `process_void_authorized` (migración 029): anula con la identidad del equipo y la firma de quien autorizó (carnet o PIN), comprobada en el servidor.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js`.
- **Relacionados:** CASO-011.

## ERR-028 — El carnet no servía sin conexión con la Caja Principal

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `PermissionPinPrompt.jsx` (`authorizeInNube`).
- **Causa:** La lista de empleados se pedía siempre al servidor; sin red quedaba vacía.
- **Solución:** `src/nube/nubeAuthorize.js` usa la lista del pasaporte y los verificadores de carnet guardados en la caja.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js` (ventana de autorización).
- **Relacionados:** CASO-011.

## ERR-029 — Un PIN mal escrito en la autorización sumaba fallos a todos los encargados y al dueño

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `PermissionPinPrompt.jsx`.
- **Causa:** Se probaba el PIN contra cada empleado con permiso en el servidor (`member_login_pin`).
- **Solución:** Primero se busca en la caja de quién es el PIN (pasaporte); al servidor solo va para ese empleado. Bloqueo propio de la ventana: 5 errores → 30 s … 15 min.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js` (ventana de autorización).
- **Relacionados:** CASO-011.

## ERR-030 — Las huellas de los carnets vivían en la configuración del negocio

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/security/rbacConfig.js` (`memberBadges` en `pda_rbac_config_v1`).
- **Causa:** Cualquier administrador podía escribir ahí (incluso un carnet del dueño), un empleado desactivado conservaba su carnet y dos cajas generando carnets a la vez se pisaban.
- **Solución:** Tabla `member_badges` con reglas de quién hace cada carnet (029); `src/nube/badgeAuth.js`. Los carnets viejos solo sirven para elegir quién entra.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js` (reglas, revocar, desactivar).
- **Relacionados:** CASO-011.

## ERR-031 — Con la Caja Principal apagada y el router encendido, quien entró sin conexión no podía vender

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/nube/stockService.js` (`createSaleSubmitter.call`).
- **Causa:** Sin token de servidor la venta se trataba como «sesión vencida» (rechazo), no como «sin conexión».
- **Solución:** `isOfflineSession`: con sesión del pasaporte la venta va a la cola.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js` (sesión sin conexión).
- **Relacionados:** CASO-011.

## ERR-032 — Anular exigía conexión con la Caja Principal (A-08)

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `src/nube/checkoutBridge.js` (`nubeVoidSale`).
- **Causa:** Decisión de diseño anterior: nada se anulaba sin el servidor.
- **Solución:** Fase 1: la venta que no subió se saca de la cola. Fase 2: cola de anulaciones firmadas (`pdn_void_queue_v1`) que sube después de las ventas.
- **Cómo comprobarlo:** `tests/lan/lanCarnetsAnulacionOffline.test.js`, `tests/nube/checkoutBridgeVoidOffline.test.js`.
- **Relacionados:** CASO-011.

## ERR-033 — El servidor ignoraba los permisos personalizados al anular

- **Fecha:** 2026-11-30
- **Estado:** Resuelto
- **Dónde:** `public.process_void` (019), `nube_private.has_permission` (026).
- **Causa:** el servidor solo miraba el rol (dueño o administrador). La matriz por rol, las excepciones por empleado de `pda_rbac_config_v1` y los paquetes nuevos se aplicaban solo en la caja. Un cajero con permiso de anular veía el botón, pero la anulación fallaba; un encargado al que el dueño le quitó el permiso igual podía anular llamando al servidor.
- **Solución:** migración `030`: `nube_private.member_has_permission` lee esa configuración con la misma regla que `can()`. La usan `process_void` y `process_void_authorized`.
- **Cómo comprobarlo:** `tests/lan/lanPaquetesDeRol.test.js`.
- **Relacionados:** CASO-012, CASO-011.

## ERR-034 — `verify_activation_code` en producción ignoraba el código de activación

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `public.verify_activation_code` en Supabase producción (`sodgzkablshladvbtnes`) y script histórico `db_estacion_maestra_setup.sql`.
- **Síntoma:** para cualquier equipo activo en `cloud_licenses`, la función devolvía `true` con cualquier texto inventado en `p_code`; además no consultaba `public.licenses` (704 filas, todas con guiones).
- **Causa:** en producción estaba desplegada la versión vieja de `db_estacion_maestra_setup.sql`, que consultaba `cloud_licenses` y nunca filtraba por `p_code`.
- **Solución:** aplicada migración `supabase/migrations/20261203_verify_activation_code_hardening.sql` en producción validando `public.licenses` con normalización de guiones, mayúsculas y `O` → `0` (alineada con `src/hooks/useSecurity.jsx`) y revocando `SELECT (code)` a `anon`/`authenticated`. Archivado `db_estacion_maestra_setup.sql` en `docs/archivo/sql-historico/db_estacion_maestra_setup.sql`.
- **Cómo comprobarlo:** probado en vivo en `sodgzkablshladvbtnes`: código real con guiones (`true`), código real sin guiones (`true`), código falso (`false`), vacío (`false`) y `NULL` (`false`).

## ERR-035 — Al reconectar o reemplazar Caja 2 chocaba el correlativo (`sales_account_id_number_key`)

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `supabase/nube/migrations/032_fix_correlativo_caja_reutilizada.sql` (`public.process_checkout`), `src/utils/saleHistoryInfo.js`, `src/components/Dashboard/SalesHistory.jsx`, `src/components/Sales/ReceiptModal.jsx`, `src/utils/ticketGenerator.js`, `src/utils/ticketHtmlTemplate.js`, `src/services/PrinterSerial.js`, `src/hooks/useCheckoutFlow.js`.
- **Síntoma:** al volver a abrir o reconectar una laptop como Caja 2, cada intento de venta (y las ventas en cola) se abortaba con `duplicate key value violates unique constraint "sales_account_id_number_key"`. Además, el historial mostraba dos correlativos juntos (`#0000078 A-00035`) y el recibo mostraba un código de orden aleatorio.
- **Causa:** al expulsar y volver a registrar una caja, `register_device` reutilizaba la letra libre (p. ej. `B`) pero creaba un `device_id` nuevo sin fila en `device_counters`. Al cobrar, `process_checkout` empezaba en `#B-00001`, chocando con ventas históricas de esa letra; al revertirse la transacción, el contador nunca avanzaba y bloqueaba todo cobro futuro.
- **Solución:** migración `032_fix_correlativo_caja_reutilizada.sql` que sincroniza `device_counters` con el máximo real usado en `public.sales` por `(account_id, letra)` y en `process_checkout` serializa la numeración por `(account_id, letra)` con `pg_advisory_xact_lock`, tomando `greatest(device_counters.last_number, max_used) + 1`. En pantalla y tickets se unificó un solo código legible por caja (`C1-00035`, `C2-00012`) con búsqueda directa en el historial.
- **Cómo comprobarlo:** `tests/lan/lanCorrelativoCajaReutilizada.test.js` y `tests/nube/salesHistoryCajas.test.jsx`.
