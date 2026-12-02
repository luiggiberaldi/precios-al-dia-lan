# CASO-011 — Carnet que funciona de verdad y anular sin conexión

**Fecha:** 2026-11-30
**Estado:** Aplicado

## Qué pidió el dueño

Que se pueda anular sin conexión, autorizando con el carnet o con el encargado que esté en el local («que todo sea lo más offline posible»), y que la lógica del carnet tenga sentido y sea 100 % funcional.

## Qué estaba mal

1. **Un cajero autorizado con carnet no podía anular.** La ventana aceptaba el carnet, pero el servidor exigía que la sesión conectada fuera de dueño o administrador.
2. **Sin conexión el carnet no servía.** La ventana pedía la lista de empleados al servidor.
3. **Un PIN mal escrito en la ventana sumaba fallos a todos los encargados y al dueño**, porque se probaba contra cada uno en el servidor.
4. **Las huellas de los carnets vivían en la configuración del negocio.** Un administrador podía inventarse un carnet del dueño. Además, un empleado desactivado seguía con su carnet válido, y dos cajas que generaban carnets a la vez se pisaban.
5. **Con la Caja Principal apagada y el router encendido, quien entró sin conexión no podía vender.** La falta de token se tomaba como «sesión vencida» y no como «sin conexión».
6. **Anular exigía conexión** (A-08).

## Qué se hizo

- **Carnets en el servidor** (migración `029`, tabla `member_badges`).
  - El dueño hace el carnet de cualquiera. Un encargado, solo de cajeros, de inventario y el suyo.
  - Al desactivar a un empleado, su carnet deja de valer.
  - Revocar un carnet lo anula en todas las cajas.
- **La caja reconoce el carnet sin conexión.** Usa los verificadores que llegan por el pasaporte y por una copia local (`pdn_badge_verifiers_v1`). La caja nunca guarda el código del carnet ni la llave para firmar.
- **Firma de la anulación.** Al pasar el carnet, la caja calcula en memoria una llave y firma la anulación. El servidor repite la cuenta: si no coincide, o el carnet fue revocado, la rechaza.
- **PIN del encargado sin conexión.**
  - La caja lo reconoce con el pasaporte y firma de la misma forma.
  - La Caja Principal guarda la llave del PIN; se crea en el primer ingreso en línea con ese PIN.
  - El dueño, cuyo PIN no sale de la Caja Principal (A-03), autoriza sin conexión con su carnet.
- **Ventana de autorización nueva** (`src/nube/nubeAuthorize.js`).
  - Funciona con la lista de empleados del pasaporte cuando no hay red.
  - Para saber de quién es un PIN, primero lo busca en la caja; al servidor solo lo manda para ese empleado.
  - 5 errores seguidos en la caja traen una espera de 30 s que crece hasta 15 min.
- **Anular sin conexión.**
  - **Fase 1:** si la venta todavía no subió, se saca de la cola. El servidor nunca la supo.
  - **Fase 2:** si ya estaba en el servidor, la caja anula en el acto y deja la orden firmada en una cola (`pdn_void_queue_v1`). Al volver la conexión sube después de las ventas pendientes.
  - Si el servidor no la acepta, se aparta como «anulación con problema» con botón de reintentar.
  - El panel del dueño la muestra como «Anulada sin conexión · carnet» o «· PIN».
- **Motivo de la anulación:** hay un campo para escribirlo. Es obligatorio cuando autoriza otra persona.
- **Venta con sesión sin conexión:** va a la cola en vez de rechazarse.

## Qué no cambió

- Ventas, cobros, cierres y la cola de ventas siguen igual.
- El modo local sin nube (usuarios de Bodega) sigue con sus carnets de siempre.
- **No se hizo** el tope de monto o cantidad de anulaciones sin conexión que se mencionó como opcional.

## Avisos para el dueño

- **Hay que regenerar los carnets que ya están impresos.** Desde Ajustes → Usuarios se ven como «carnet de la versión anterior». Siguen sirviendo para elegir quién entra, pero no para firmar anulaciones.
- **El PIN de un encargado** sirve para anular sin conexión después de que ese encargado entre una vez en línea con su PIN.
- **La migración `029`** se aplica sola en la Caja Principal LAN. No se aplicó a ningún Supabase remoto.

## Pruebas

- `tests/lan/lanCarnetsAnulacionOffline.test.js` (8):
  - quién hace carnets y que los verificadores no lleven la llave;
  - revocar y desactivar;
  - anulación con carnet, con firma falsa y con carnet revocado;
  - PIN sin conexión;
  - cola de anulaciones en orden después de las ventas;
  - fase 1;
  - venta con sesión sin conexión;
  - la ventana de autorización con su bloqueo.
- `tests/nube/checkoutBridgeVoidOffline.test.js` (5): qué hace la caja al anular según conexión y autorización.

## Errores

ERR-027 a ERR-032 en [ERRORES.md](../ERRORES.md).
