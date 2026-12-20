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
| ERR-036 | `withLock()` re-ejecutaba el callback completo cuando `fn()` lanzaba error | 2026-12-03 | Resuelto | CASO-014 |
| ERR-037 | Doble reversión de cartera de clientes al anular ventas fiadas en modo LAN/Nube | 2026-12-03 | Resuelto | CASO-014 |
| ERR-038 | Egresos y remesas en COP descuadraban el cierre (`0 COP` o USD en bucket COP) | 2026-12-03 | Resuelto | CASO-014 |
| ERR-039 | `calculateSupervisorPaymentBreakdown` duplicaba fiados en efectivo Bs y omitía vueltos/egresos | 2026-12-03 | Resuelto | CASO-014 |
| ERR-040 | Vuelto en Bs con redondeo `ceil` recortaba `changeUsd` y gaveta `$0` se trataba como infinita | 2026-12-03 | Resuelto | CASO-014 |
| ERR-041 | `_shiftRound` en `dinero.js` devolvía `NaN` para montos en `[1e-12, 1e-6)` | 2026-12-03 | Resuelto | CASO-015 |
| ERR-042 | Descuentos con decimales se redondeaban a entero y `totalCop` omitía IVA / precisión | 2026-12-03 | Resuelto | CASO-015 |
| ERR-043 | Avances de efectivo permitían `qty > 1` sin escalar gaveta y sumaban comisión COP como USD | 2026-12-03 | Resuelto | CASO-015 |
| ERR-044 | Ganancia en USD se deformaba al cambiar la tasa, ignoraba Doble Precio y contaba créditos manuales al 100% | 2026-12-03 | Resuelto | CASO-015 |
| ERR-045 | Ventas de exactamente `$0,01` eran rechazadas y `useCheckoutFlow` podía quedar bloqueado tras error post-commit | 2026-12-03 | Resuelto | CASO-015 |
| ERR-046 | Reconstruir cartera leía solo el último `balanceAfterUsd` (fallaba en multicaja offline) y tolerancia `+0.005` dejaba deuda de `$0,01` | 2026-12-03 | Resuelto | CASO-016 |
| ERR-047 | Factura de proveedor «ya pagada desde caja» se guardaba sin lock, sin `shiftId` y con fecha `YYYY-MM-DD` fuera del turno | 2026-12-03 | Resuelto | CASO-016 |
| ERR-048 | `APORTE_CAJA` antes de abrir turno desaparecía del arqueo al abrir la caja | 2026-12-03 | Resuelto | CASO-016 |
| ERR-049 | `groupSalesByCierreId`, `todayGastos` y `topProducts` mezclaban anuladas, egresos fuera de caja o pagos a proveedores | 2026-12-03 | Resuelto | CASO-016 |
| ERR-050 | `calculateInventoryMetrics` en Supervisor restaba stocks negativos en `totalQty` (desfase con Dashboard) | 2026-12-03 | Resuelto | CASO-016 |
| ERR-051 | Servidor LAN aceptaba `'NaN'`, totales negativos o tasa `<= 0` y `supplier_movements` no tenía trigger de inmutabilidad | 2026-12-03 | Resuelto | CASO-017 |
| ERR-052 | En Gaveta Compartida (`shared`), un movimiento offline rezagado podía entrar con `cajaCerrada: false` en un turno ya cerrado | 2026-12-03 | Resuelto | CASO-017 |
| ERR-053 | `/lan/rpc/:fn` degradaba tokens expirados a `anon` (HTTP 200) en vez de responder HTTP `401` como `/lan/query` | 2026-12-03 | Resuelto | CASO-017 |
| ERR-054 | Anular offline un fiado offline desde sesión de cajero dejaba deuda fantasma y trababa la cola de cartera en `42501` | 2026-12-03 | Resuelto | CASO-017 |
| ERR-055 | En PWA Supervisor, pulsar Editar/Nuevo producto dejaba pantalla blanca (`Rendered more hooks`) y mostraba logo azul viejo en pantallas grandes | 2026-12-10 | Resuelto | — |
| ERR-056 | Al volver del instalador Android se bloquean Instalar y Más tarde | 2026-12-16 | Abierto | CASO-022 |
| ERR-057 | Falta el icono de Apple solicitado sin red en la PWA | 2026-12-16 | Abierto | — |
| ERR-058 | La prueba sin internet esperaba una caja abierta en la pantalla de conexión | 2026-12-16 | Resuelto | — |
| ERR-059 | Importar respaldo en Caja Principal fallaba con `function public.device_status() does not exist` | 2026-12-18 | Resuelto | — |
| ERR-060 | Botón «Entregar realista» en confirmación de vuelto móvil llamaba a `deliverAllUsdChange` (dólares con centavos) | 2026-12-18 | Resuelto | — |
| ERR-061 | Enter repetido enviaba dos veces el formulario de empleado | 2026-12-19 | Resuelto | CASO-024 |
| ERR-062 | Total aparentemente completo sin lectura de conexión | 2026-12-19 | Resuelto | CASO-024 |
| ERR-063 | El toque central en Clientes queda bloqueado al volver de Nómina en móvil | 2026-12-20 | Resuelto | v2.3.72 |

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


## ERR-036 — `withLock()` re-ejecutaba el callback completo cuando `fn()` lanzaba error

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/withLock.js`.
- **Síntoma:** si una operación dentro de `withLock` (como un cobro o anulación) fallaba después de iniciarse en Electron/HTTPS, `navigator.locks.request` rechazaba y el `catch` volvía a ejecutar `fn()` en `_memoryMutex`.
- **Causa:** el `catch` no distinguía entre un fallo del API `navigator.locks` y un error lanzado por la propia función `fn()`.
- **Solución:** se agregó bandera `fnStarted` en `src/utils/withLock.js` para propagar el error inmediatamente si `fn()` ya había comenzado.
- **Cómo comprobarlo:** `tests/withLock.test.js`.

## ERR-037 — Doble reversión de cartera de clientes al anular ventas fiadas en modo LAN/Nube

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/voidSaleProcessor.js`, `supabase/nube/migrations/033_integridad_financiera_fase1.sql`.
- **Síntoma:** al anular una venta fiada en LAN, el servidor ya revertía la deuda (`void-rev:<id>`), pero la caja subía una segunda reversión con UUID nuevo y duplicaba el crédito al cliente.
- **Causa:** `buildVoidReversalMovements` no fijaba `id: 'void-rev:<originalId>'` y `push_customer_movements` no verificaba idempotencia por `reversal_of`.
- **Solución:** ID determinista `void-rev:<originalId>` en cliente y chequeo idempotente por `(account_id, customer_id, reversal_of)` en migración `033_integridad_financiera_fase1.sql`.
- **Cómo comprobarlo:** `tests/fase1IntegridadFinanciera.test.js` y `tests/nube/sql/f4Clientes.test.js`.

## ERR-038 — Egresos y remesas en COP descuadraban el cierre (`0 COP` o USD en bucket COP)

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/supplierPayment.js`, `src/utils/casheaRemittanceProcessor.js`, `src/core/FinancialEngine.js`.
- **Síntoma:** gastos internos y pagos a proveedores en efectivo COP restaban `0 COP` en el cierre; remesas Cashea COP sumaban dólares en el bucket COP; ventas COP tenían drift por reconversión `USD × tasaCop`.
- **Causa:** `FinancialEngine.calculatePaymentBreakdown` ignoraba `p.amountCop` y `p.amountInput`, y los builders de proveedor/Cashea omitían `tasaCop`.
- **Solución:** se persiste `tasaCop` y `amountCop`, y `FinancialEngine` prioriza `p.amountCop` y `p.amountInput` (COP) antes de reconvertir.
- **Cómo comprobarlo:** `tests/fase1IntegridadFinanciera.test.js`.

## ERR-039 — `calculateSupervisorPaymentBreakdown` duplicaba fiados en efectivo Bs y omitía vueltos/egresos

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/services/supervisorFinancials.js`.
- **Síntoma:** en el Modo Supervisor, una venta 100% fiada sin `payments` se sumaba en `fiado` y también en `efectivo_bs`; además no restaba vueltos, no filtraba anuladas y excluía egresos/avances.
- **Causa:** `isSupervisorPaymentMovement` no filtraba `ANULADA` ni incluía `GASTO_INTERNO`/`PAGO_PROVEEDOR`/`AVANCE_EFECTIVO`, y la rama sin `payments` no omitía créditos puros.
- **Solución:** filtrado estricto de anuladas y `afectaCaja === false`, exclusión de créditos sin pagos del fallback `efectivo_bs`, soporte de egresos/avances/COP y descuento de vueltos `changeUsd`/`changeBs`.
- **Cómo comprobarlo:** `tests/fase1IntegridadFinanciera.test.js`.

## ERR-040 — Vuelto en Bs con redondeo `ceil` recortaba `changeUsd` y gaveta `$0` se trataba como infinita

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/components/Sales/CheckoutModal.jsx`, `src/components/Sales/CheckoutModalPOS/parts/changeReparto.js`.
- **Síntoma:** en `CheckoutModal`, redondear vuelto en Bs hacia arriba (`ceil`) hacía que `checkoutProcessor` recortara el vuelto en USD a fracciones imposibles (ej. `$0,95`); además una gaveta con `$0` en USD se trataba como `Infinity`.
- **Causa:** `CheckoutModal.jsx` pasaba `bsRoundStep` en modo `ceil` y ambos archivos evaluaban `floatUsd > 0 ? floatUsd : Infinity`.
- **Solución:** se alineó `CheckoutModal.jsx` con `changeReparto.js` (`bsRoundStep` solo en modo `floor`) y se corrigió la evaluación de `floatUsd >= 0` en ambos archivos.
- **Cómo comprobarlo:** `tests/fase1IntegridadFinanciera.test.js`.


## ERR-041 — `_shiftRound` en `dinero.js` devolvía `NaN` para montos en `[1e-12, 1e-6)`

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/dinero.js`.
- **Síntoma:** `divR(0.01, 20000)` o `round6(0.0000005)` devolvían `NaN`.
- **Causa:** `String(abs)` emitía notación científica (`"5e-7"`), produciendo `"5e-7e2"` al concatenar el exponente.
- **Solución:** para `abs < 1e-6` se usa multiplicación directa por `10 ** decimals` (sin pérdida de ULP a esa escala).
- **Cómo comprobarlo:** `tests/fase2PrecisionYGanancia.test.js`.

## ERR-042 — Descuentos con decimales se redondeaban a entero y `totalCop` omitía IVA / precisión

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/core/FinancialEngine.js`, `src/utils/checkoutProcessor.js`, `src/components/Sales/CheckoutModalPOS/parts/useCheckoutPosPay.js`.
- **Síntoma:** un descuento de `12,5%` se aplicaba como `13%`; `totalCop` en `checkoutProcessor` omitía el IVA; `useCheckoutPosPay` enviaba divisiones sin `divR`.
- **Causa:** `divR(discountData.value, 100)` truncaba el porcentaje a 2 decimales y `checkoutProcessor` recalculaba `totalCop` aparte.
- **Solución:** cálculo directo `round2((subtotalUsd * value) / 100)`, reutilización de `FinancialEngine.buildCartTotals(...).totalCop` y uso de `divR`/`mulR` en POS.
- **Cómo comprobarlo:** `tests/fase2PrecisionYGanancia.test.js`.

## ERR-043 — Avances de efectivo permitían `qty > 1` sin escalar gaveta y sumaban comisión COP como USD

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/views/SalesView.jsx`, `src/core/FinancialEngine.js`.
- **Síntoma:** subir la cantidad de un avance a `2` cobraba el doble pero solo descontaba 1× de la gaveta; un avance en COP sumaba pesos como dólares en `_comision_avance`.
- **Causa:** `updateQty` no bloqueaba `isCashAdvance` y `FinancialEngine` ignoraba `item.qty` y `currency === 'COP'`.
- **Solución:** `updateQty` bloquea `delta > 0` en avances y `FinancialEngine` multiplica por `qty` y convierte `COP` con `tasaCop`.
- **Cómo comprobarlo:** `tests/fase2PrecisionYGanancia.test.js`.

## ERR-044 — Ganancia en USD se deformaba al cambiar la tasa, ignoraba Doble Precio y contaba créditos manuales al 100%

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/core/FinancialEngine.js`, `src/utils/closeDaySummary.js`, `src/services/supervisorFinancials.js`, `src/utils/reportsProcessor.js`, `src/utils/customerTransactionProcessor.js`.
- **Síntoma:** si la tasa BCV subía a mitad del día, la ganancia en USD caía a la mitad; Doble Precio en Bs subreportaba ganancia; los créditos manuales salían como 100% ganancia; no se exponía ganancia neta descontando gastos/nómina.
- **Causa:** se dividía el acumulado histórico en Bs entre la tasa de cierre actual y no se congelaba `effectivePriceUsd` / `costFrozen` / `isManualCredit`.
- **Solución:** nuevo `calculateAggregateProfitUsd` por tasa de cada venta, congelamiento de `effectivePriceUsd` y `costFrozen`, ganancia `0` para créditos manuales y exposición de `operatingExpensesUsd` y `netProfitUsd`.
- **Cómo comprobarlo:** `tests/fase2PrecisionYGanancia.test.js`.

## ERR-045 — Ventas de exactamente `$0,01` eran rechazadas y `useCheckoutFlow` podía quedar bloqueado tras error post-commit

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/checkoutProcessor.js`, `src/hooks/useCheckoutFlow.js`.
- **Síntoma:** cobrar exactamente `$0,01` fallaba con «No se pueden generar ventas de $0.00»; un error en notificaciones/impresión dejaba `isProcessingRef` en `true`.
- **Causa:** condición `<= 0.01` en vez de `< 0.01` y ausencia de `try / finally` en `handleCheckout`.
- **Solución:** condición `< 0.01` y bloque `try / finally` garantizando la liberación de `isProcessingRef`.
- **Cómo comprobarlo:** `tests/fase2PrecisionYGanancia.test.js`.


## ERR-046 — Reconstruir cartera leía solo el último `balanceAfterUsd` (fallaba en multicaja offline) y tolerancia `+0.005` dejaba deuda de `$0,01`

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/customerLedger.js`, `src/services/customerWalletService.js`.
- **Síntoma:** tras sincronizar movimientos offline de dos cajas, «Reparar cartera» podía dejar el saldo mal; pagar `$1,005` con `$1,00` a favor dejaba `$0,01` de deuda.
- **Causa:** `calculateLedgerBalance` leía el último `balanceAfterUsd` en vez de sumar los movimientos y `CREDIT_USED` usaba `+ 0.005`.
- **Solución:** suma exacta `CREDIT` − `DEBIT` de todos los movimientos no anulados y validación estricta `round2(amount) > round2(available)`.
- **Cómo comprobarlo:** `tests/fase3CarteraProveedoresTurnos.test.js`.

## ERR-047 — Factura de proveedor «ya pagada desde caja» se guardaba sin lock, sin `shiftId` y con fecha `YYYY-MM-DD` fuera del turno

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/hooks/useSupplierManagement.js`.
- **Síntoma:** al registrar una factura pagada desde caja, el pago podía no descontarse del efectivo esperado del turno abierto.
- **Causa:** `invoiceData.date` (`YYYY-MM-DD`) parseaba a medianoche UTC (antes de la apertura) y no se estampaba `shiftId` ni se usaba `withLock`.
- **Solución:** escritura bajo `withLock('pos_write_lock')`, `timestamp: new Date().toISOString()` y `shiftId` del turno abierto.
- **Cómo comprobarlo:** inspección de `useSupplierManagement.js` y prueba en `tests/fase3CarteraProveedoresTurnos.test.js`.

## ERR-048 — `APORTE_CAJA` antes de abrir turno desaparecía del arqueo al abrir la caja

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/views/DashboardView.jsx`.
- **Síntoma:** un aporte registrado antes de abrir turno dejaba un sobrante falso al cerrar.
- **Causa:** se permitía guardar `APORTE_CAJA` sin turno abierto (`openShift === null`).
- **Solución:** se exige turno abierto antes de registrar un aporte de efectivo, con aviso claro en pantalla.
- **Cómo comprobarlo:** inspección de `DashboardView.jsx` (`handleSaveAporteFromDashboard`).

## ERR-049 — `groupSalesByCierreId`, `todayGastos` y `topProducts` mezclaban anuladas, egresos fuera de caja o pagos a proveedores

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/utils/reportsProcessor.js`, `src/hooks/useDashboardMetrics.js`.
- **Síntoma:** cierres históricos sumaban ventas anuladas y egresos externos; `todayGastosUsd` incluía mercancía de nómina; `topProducts` podía incluir pagos a proveedores.
- **Causa:** faltaban filtros de `status !== 'ANULADA'`, `afectaCaja !== false`, `isAutoconsumo !== true` y tipo de venta.
- **Solución:** filtros estrictos aplicados en los tres cálculos.
- **Cómo comprobarlo:** `tests/fase3CarteraProveedoresTurnos.test.js`.

## ERR-050 — `calculateInventoryMetrics` en Supervisor restaba stocks negativos en `totalQty` (desfase con Dashboard)

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/services/supervisorMetrics.js`.
- **Síntoma:** si un producto tenía stock negativo, el Supervisor mostraba menos unidades totales que el Dashboard.
- **Causa:** `totalQty += product.stock` incluía valores negativos mientras `computeInventoryValuation` los ignora.
- **Solución:** acumular `totalQty` solo cuando `product.stock > 0`.
- **Cómo comprobarlo:** `tests/fase3CarteraProveedoresTurnos.test.js`.


## ERR-051 — Servidor LAN aceptaba `'NaN'`, totales negativos o tasa `<= 0` y `supplier_movements` no tenía trigger de inmutabilidad

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `supabase/nube/migrations/034_blindaje_lan_fase4.sql`.
- **Síntoma:** `'NaN'::numeric` burlaba los chequeos `<= 0` en PostgreSQL y podía corromper stock/saldos; `supplier_movements` carecía de trigger `BEFORE UPDATE OR DELETE`.
- **Causa:** faltaba validación explícita `= 'NaN'::numeric`, rangos de `total_usd`/`total_bs`/`rate` y trigger de inmutabilidad.
- **Solución:** migración `034_blindaje_lan_fase4.sql` rechaza `NaN`, negativos y tasa `<= 0` con `22023`, e instala `supplier_movements_no_change`.
- **Cómo comprobarlo:** `tests/nube/sql/fase4BlindajeLan.test.js`.

## ERR-052 — En Gaveta Compartida (`shared`), un movimiento offline rezagado podía entrar con `cajaCerrada: false` en un turno ya cerrado

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `supabase/nube/migrations/034_blindaje_lan_fase4.sql` (`public.push_records_v2`).
- **Síntoma:** si Caja B sincronizaba tarde una venta/gasto de un turno que Caja A ya cerró, entraba abierto y contaminaba el turno siguiente.
- **Causa:** `push_records_v2` solo revisaba `shared_cash_shifts.status = 'closed'` para `APERTURA_CAJA`.
- **Solución:** la guarda aplica ahora a cualquier registro de `cash` con `shiftId` cerrado, marcándolo `cajaCerrada = true, lateAfterClose = true`.
- **Cómo comprobarlo:** `tests/nube/sql/fase4BlindajeLan.test.js`.

## ERR-053 — `/lan/rpc/:fn` degradaba tokens expirados a `anon` (HTTP 200) en vez de responder HTTP `401` como `/lan/query`

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `desktop/server/lanServer.mjs`.
- **Síntoma:** un cliente con sesión LAN expirada recibía HTTP 200 con error Postgres `42501` en vez de disparar el flujo de sesión expirada `401`.
- **Causa:** faltaba la guarda `if (token && !session) return 401` en `/lan/rpc/:fn`.
- **Solución:** se agregó la misma verificación `401` de `/lan/query`.
- **Cómo comprobarlo:** inspección de `desktop/server/lanServer.mjs` líneas 601–610.

## ERR-054 — Anular offline un fiado offline desde sesión de cajero dejaba deuda fantasma y trababa la cola de cartera en `42501`

- **Fecha:** 2026-12-03
- **Estado:** Resuelto
- **Dónde:** `src/nube/customerLedgerSync.js`.
- **Síntoma:** al reconectar, subía el `VENTA_FIADA` pero el servidor rechazaba la `ANULACION` por permisos de cajero.
- **Causa:** ambos movimientos se encolaban en `customerLedgerSync` aunque el original nunca había subido al servidor.
- **Solución:** `onLedgerWrite` detecta el par pendiente (`original` en cola + `ANULACION` con `reversal_of`) y cancela ambos a `$0` neto sin enviarlos.
- **Cómo comprobarlo:** `tests/fase4OfflineQueueCancel.test.js`.

## ERR-055 — En PWA Supervisor, pulsar Editar/Nuevo producto dejaba pantalla blanca y mostraba logo azul viejo en pantallas grandes

- **Fecha:** 2026-12-10
- **Estado:** Resuelto
- **Dónde:** `src/nube/supervisor/SupervisorLanProductModal.jsx`, `src/nube/NubeOwnerDashboard.jsx`.
- **Síntoma:** al tocar *Editar* (o *Nuevo producto*) en la PWA de Supervisor, toda la pantalla quedaba en blanco; además en pantallas grandes (`sm+`) la cabecera mostraba el logo azul viejo (`logo-lan-mark.png`) y el campo `costCop` recibía el setter `setCostCop` en vez del valor.
- **Causa:** `SupervisorLanProductModal.jsx` declaraba dos `useCallback` (`handleAutoSearchImage` y `handleSelectImage`) **después** de `if (!isOpen) return null;`, violando la regla de hooks de React al abrirse el modal. `NubeOwnerDashboard.jsx` era el último archivo con referencia a `logo-lan-mark.png`.
- **Solución:** se movieron ambos `useCallback` antes del `if (!isOpen) return null;`, se corrigió `costCop={costCop}`, se reemplazó `logo-lan-mark.png`/`logo-lan-mark-dark.png` por `./logo.png`/`./logodark.png` (turquesa oficial `CASO-018`) y se ajustó el badge `Sin señal` con `connectionLost` para evitar falsos positivos en local.
- **Cómo comprobarlo:** abrir *Productos → Editar* en la PWA de Supervisor (abre el modal sin pantalla blanca) y verificar el logo turquesa en pantalla ancha.

## ERR-056 — Android bloquea los dos botones al volver del instalador

- **Estado:** Abierto
- **Fecha:** 2026-12-16
- **Dónde:** `src/lan/LanUpdateBanner.jsx`, `AppUpdaterPlugin.java`.
- **Cómo comprobarlo:** con una descarga preparada, tocar Instalar y cancelar en el instalador. Se reprodujo en el componente simulando la vuelta, falta confirmar en un dispositivo. El aviso ocupa toda la pantalla.
- **Causa:** Android confirma que abrió el instalador. La aplicación interpreta esa respuesta como si fuera a reiniciarse y mantiene los controles desactivados.
- **Solución temporal:** el arreglo local reactiva los controles cuando Android abre el instalador. El aviso muestra errores y ofrece descargar otra copia si falta el archivo. Pasaron las pruebas simuladas. Falta comprobar la cancelación y el reintento con un teléfono antes de cerrar esta ficha.

## ERR-057 — Icono de Apple sin red

- **Estado:** Abierto
- **Fecha:** 2026-12-16
- **Cómo comprobarlo:** cargar la PWA LAN 2.3.55, esperar que guarde los recursos, apagar el servidor y pedir la ruta de Apple de `index.html`. Falla `/apple-touch-icon-180x180.png` y responde 200 la copia idéntica `/apple-touch-icon.png`.
- **Solución temporal:** `index.html` ya apunta a `/apple-touch-icon.png` y `tests/pwaAssets.test.js` revisa también `index.html`. Pasaron `pwaAssets.test.js` (3/3), `test:e2e:offline` (7/7) y la verificación del build LAN en `vite preview` con el servidor apagado (`180×180` + manifiesto). Falta confirmar visualmente en Safari de un iPhone físico al añadir a Inicio antes de cerrar esta ficha.

## ERR-058 — Las pruebas sin internet no llegaban al inicio

- **Estado:** Resuelto
- **Fecha:** 2026-12-16
- **Causa:** la compilación de prueba pedía conectarse a una caja principal. Los datos de prueba pertenecen a una caja independiente.
- **Solución:** seleccionar caja independiente solo en `playwright.offline.config.js`. La prueba LAN se hizo aparte. Pasaron las seis pruebas de `bun run test:e2e:offline --workers=1`.


## ERR-059 — Importar respaldo en Caja Principal fallaba con `function public.device_status() does not exist`

- **Fecha:** 2026-12-18
- **Estado:** Resuelto
- **Dónde ocurría:** *Ajustes › Sistema › Restaurar o recibir datos* (`src/components/ShareInventoryModal.jsx`).
- **Síntoma:** al confirmar cualquier respaldo (por archivo o código) en modo LAN/Nube, la ventana mostraba el error rojo `function public.device_status() does not exist` y bloqueaba por completo la carga.
- **Causa raíz:** `confirmImport` invocaba un RPC inexistente (`device.rpc('device_status')`) en lugar de usar `ensureDeviceSession` + `getDeviceStatus` de `src/nube/accountService.js`. Además, no excluía `bodega_sales_v1`, no comprobaba `backupHasLedger` antes de subir saldos, podía pisar la tasa local con `"0"` y descartaba en silencio productos con fotos > 90 KB.
- **Solución:** reemplazado por `ensureDeviceSession(device)` + `getDeviceStatus(device, userId)`, alineadas las barandas con `backupRestore.js`, protegidas las llaves de tasa (`applySafeLocalSettings`), rescatados productos con foto > 90 KB en `importBackup.js` y traducidos los errores técnicos a español de mostrador.

## ERR-060 — Botón «Entregar realista» en confirmación de vuelto móvil asignaba todo en dólares con centavos

- **Fecha:** 2026-12-18
- **Estado:** Resuelto
- **Dónde ocurría:** *Vender › Cobrar (móvil)* (`src/components/Sales/CheckoutModal.jsx`, `ChangeConfirmationModal`).
- **Síntoma:** el botón decía «Entregar realista: \$X + Bs Y», pero al tocarlo cargaba todo el vuelto en `changeUsdGiven` con centavos imposibles de entregar físicamente y dejaba `changeBsGiven` en vacío.
- **Causa raíz:** `CheckoutModal.jsx` pasaba `onDeliverAllUsd={deliverAllUsdChange}` en lugar de `deliverRealisticChange`.
- **Solución:** se conectó `deliverRealisticChange`, se agregó candado `submittingRef` contra doble toque y se ajustó el botón `Todo` de «Cambio en \$» en `MobileChangeAllocation.jsx` para entregar solo billetes enteros.

## ERR-061 — Envío repetido de empleado

**Estado:** Resuelto · 2026-12-19 · CASO-024

Al repetir Enter durante el guardado se emitían dos solicitudes porque el teclado ignoraba el estado del botón.

**Solución:** NubeTeamUI ahora bloquea de inmediato el envío por ambas vías y permite reintentar al fallar. Diez pulsaciones dieron una solicitud en la prueba aislada.

## ERR-062 — Total sin verificar

**Estado:** Resuelto · 2026-12-19 · CASO-024

Cuando fallaba la consulta de conexión, el resumen omitía el aviso parcial.

**Solución:** Ahora distingue estado desconocido, parcial y confirmado según las respuestas disponibles. Si falla el resumen, señala el último dato recibido o permite reintentar sin inventar ceros.

## ERR-063 — Clientes no responde al toque central en móvil

**Estado:** Resuelto · 2026-12-20 · `v2.3.72`

En Gestión, abrir Nómina e intentar volver a Clientes. En Chromium táctil a 360 y 390 px de ancho, una capa invisible de 80 × 80 px interceptó los toques al 25 % y al 50 % del ancho del botón. Al 75 % sí respondió.

**Solución:** Se eliminó el `div` invisible de `w-20 h-20` en `src/App.jsx` y se movió `handleLogoClick` directamente al logotipo en `SideNav.jsx` (escritorio) y `DashboardSummary.jsx` (móvil). Ver la [auditoría móvil](auditorias/AUDITORIA-MOVIL-2026-12-20.md).
