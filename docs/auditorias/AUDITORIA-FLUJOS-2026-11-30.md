# Auditoría flujo por flujo — 2026-11-30

> Hecha leyendo el código, flujo por flujo, a partir de los diagramas de [FLUJOS-DEL-SISTEMA.md](../sistema/FLUJOS-DEL-SISTEMA.md). **No se cambió código.** No se probó con clics en pantalla ni con equipos reales.
>
> **Confirmado** = se leyó el código y el problema existe tal cual. **Probable** = el código lo permite, pero depende de condiciones (red, tiempos) que no se reprodujeron.

> **Actualización 2026-11-30:** el mismo día se corrigieron A-01 a A-07, A-09 y A-10 (ver [CASO-010](../casos/CASO-010-correcciones-auditoria-flujos.md) y ERR-018 a ERR-026). A-08 (anular sin conexión) se hizo después, a pedido del dueño, en [CASO-011](../casos/CASO-011-carnet-y-anulacion-sin-conexion.md). Abajo se conserva el texto original de la auditoría.

## Resumen

| # | Flujo | Hallazgo | Gravedad | Estado |
|---|---|---|---|---|
| A-01 | 7 Vincular caja | El código de 6 dígitos se puede probar sin límite y entrega una **sesión de dueño** | Alta (seguridad) | Confirmado |
| A-02 | 6, 7 Sesiones | Las sesiones del dueño en la Caja Principal **nunca vencen** | Alta (seguridad) | Confirmado |
| A-03 | 8 Pasaporte | El pasaporte trae la huella del PIN de **todos** los empleados, también del dueño, y se descifra en minutos | Alta (seguridad) | Confirmado |
| A-04 | 27 Licencia | Una licencia firmada sirve en **cualquier** negocio y para siempre si no trae fecha | Alta (negocio) | Confirmado |
| A-05 | 10, 12 Venta sin conexión | Con la Caja Principal caída, cada venta puede tardar hasta **8 s** y bloquea las demás escrituras | Media (operación) | Probable |
| A-06 | 25 Respaldos | Solo se guardan **14 respaldos**: unas 7 horas de un día movido | Media (datos) | Confirmado |
| A-07 | 11 Venta en servidor | El servidor acepta stock negativo porque **la caja se lo pide** | Media (integridad) | Confirmado |
| A-08 | 13 Anular | Anular exige conexión con la Caja Principal | Baja (operación) | Confirmado, es por diseño |
| A-09 | 12 Cola | Un equipo que nunca habló con el servidor tiene permiso sin conexión ilimitado | Baja | Confirmado |
| A-10 | 4 Servidor | Se acepta el token en la URL (`?token=`) | Baja (seguridad) | Confirmado |

Flujos revisados **sin hallazgos**: arranque (2, 3), puerta de acceso (5), roles (9), validaciones del cobro (10.2, 10.3), apertura y cierre de caja (14, 15), clientes (16), inventario (17), sincronización (18), tasa (19), Supervisor local (21), puente por internet (22), vigilancia de sesión (23), reinicio de cuenta (26), actualizaciones (28) y fotos (29). Al final hay [cosas bien resueltas](#lo-que-está-bien-resuelto) que conviene no romper.

---

## A-01 · El código de vinculación se puede adivinar y da poder de dueño

- **Dónde:** `desktop/server/lanDb.mjs` → `claimPairingCode` (líneas ~461-495); ruta `POST /lan/pairing/claim` en `desktop/server/lanServer.mjs` (~430).
- **Qué pasa:** la ruta no pide sesión y no cuenta intentos fallidos. Si el código es correcto, crea una sesión **del dueño** (`is_anonymous = false`, `user_id = owner_user_id`).
- **Ejemplo:** el dueño genera un código para la Caja B. Durante los 10 minutos que vive, cualquier equipo conectado al Wi-Fi del local (un cliente con la clave del Wi-Fi, por ejemplo) puede probar códigos del 100000 al 999999. Hay 900.000 combinaciones y la base atiende de a una, así que no las cubre todas en 10 minutos, pero cada código vivo de más sube la probabilidad. Quien acierte queda como dueño: crea empleados, cambia precios, anula ventas, exporta el respaldo.
- **Comparación:** es como una cerradura de 6 números que se puede probar sin parar y sin alarma.
- **Propuesta:** contar fallos por IP y en total (por ejemplo, 5 fallos → esperar 30 s, con espera creciente, como ya hace `member_login_pin`); anular los códigos vivos al primer acierto; que la sesión que entrega el canje sirva **solo** para registrar el equipo y venza en minutos. Costo: bajo (unas 30 líneas en `lanDb.mjs` y una prueba en `tests/lan`).

## A-02 · Las sesiones del dueño no vencen

- **Dónde:** tabla `lan_auth.sessions` (`lanDb.mjs` ~61) sin columna de vencimiento; `getSessionByToken` (~380) no revisa fechas.
- **Qué pasa:** toda sesión de dueño (correo y clave, canje de código, clave maestra, PIN local) vale hasta que alguien la cierre a mano. La puerta (`NubeGate`) la cierra al terminar de administrar, pero si se corta la luz, se cierra la ventana o la sesión salió de A-01, queda viva para siempre.
- **Propuesta:** agregar `expires_at` (por ejemplo, 30 minutos para sesiones de dueño, sin vencimiento para las sesiones anónimas propias de cada equipo) y borrar las vencidas al arrancar. Costo: bajo. Hace que A-01 sea mucho menos grave.

## A-03 · El pasaporte sin conexión deja descifrar el PIN del dueño

- **Dónde:** `buildOfflinePassport` en `desktop/server/lanDb.mjs` (~925-985) y `src/lan/offlinePassport.js` (`PASSPORT_ITERATIONS = 1000`).
- **Qué pasa:** el pasaporte que recibe cada caja trae la sal y la huella del PIN de **todos** los empleados activos, también del dueño y los administradores. Se guarda en el `localStorage` de la caja. La huella son 1.000 vueltas de SHA-256: un PIN de 6 dígitos (un millón de combinaciones) se descifra en minutos en cualquier PC; uno de 4 dígitos, en segundos.
- **Ejemplo:** un empleado abre las herramientas del navegador en una caja adicional (o copia la carpeta del programa), saca el pasaporte y averigua el PIN del dueño. Con ese PIN entra a «Equipos y empleados» o al panel de consulta.
- **Comparación:** es como dejar en cada mostrador una copia de todas las llaves, metidas en un sobre que se abre con la mano.
- **Propuesta:** (1) mandar en el pasaporte solo las huellas de quien opera la caja (cajeros, encargado); el dueño y el administrador sin conexión entrarían solo en la Caja Principal; (2) subir las vueltas a 100.000 o más (PBKDF2), aunque eso solo frena y no impide; (3) que el panel de administración exija siempre la Caja Principal en línea. Costo: medio (cambia el arranque sin conexión; hay que volver a correr `offlinePassport.test.js` y `lanOfflineBoot.test.jsx`).

## A-04 · La licencia no está atada a un negocio

- **Dónde:** `applyOfflineLicenseToken` en `desktop/server/lanDb.mjs` (~988-1035).
- **Qué pasa:** se comprueba la firma RSA y la fecha, pero el contenido del token **no se compara** con el negocio ni con el `lan_id` del servidor. Si el token no trae `expiresAt`, la licencia no vence nunca.
- **Ejemplo:** un cliente compra una licencia de 5 cajas y pasa el mismo token a otros negocios; todos quedan con 5 cajas activas.
- **Propuesta:** que la Estación Maestra firme también el `lan_id` (o el id de la cuenta) y que `applyOfflineLicenseToken` rechace un token de otro servidor; para planes mensuales, exigir siempre `expiresAt`. Costo: bajo en la caja; requiere cambiar cómo firma la Estación.

## A-05 · Venta lenta con la Caja Principal caída

- **Dónde:** `createSaleSubmitter.submit` en `src/nube/stockService.js` (~159-190), llamado por `nubeCommitSale` **dentro** del candado `pos_write_lock` (`src/utils/checkoutProcessor.js` ~460).
- **Qué pasa:** si hay ventas en cola y el navegador «cree» que hay red (`navigator.onLine` sigue en verdadero aunque la Caja Principal esté apagada, porque el router funciona), `submit` primero espera `replay()`. Ese intento puede tardar hasta el tope de 8 s (`withTimeout`). Mientras tanto el candado sigue tomado: no se pueden guardar abonos, gastos ni otra venta.
- **Cuándo pasa:** cuando la red no responde rápido (la PC Principal está apagada y el router sigue encendido). Si el servidor rechaza la conexión al instante, el fallo es rápido. **No se reprodujo.**
- **Propuesta:** recordar el último fallo de red y, si fue hace menos de unos 30 s, mandar la venta directo a la cola sin reintentar; o sacar el `replay()` previo del candado. Costo: bajo. Requiere una prueba con un servidor que no responde.

## A-06 · Pocos respaldos en disco

- **Dónde:** `saveDiskBackupNow` en `desktop/server/lanServer.mjs` (~849-875).
- **Qué pasa:** se guarda un respaldo cada 30 minutos, si hubo cambios, y se conservan los **14 más nuevos**. En un día de trabajo continuo eso cubre unas 7 horas: un error que se descubre al día siguiente (por ejemplo, un borrado masivo o una restauración equivocada) ya no tiene copia anterior.
- **Propuesta:** conservar, además, el último respaldo de cada día durante 30 días (rotación diaria y semanal). Costo: bajo (unos cuantos MB por día).

## A-07 · El permiso de stock negativo lo decide la caja

- **Dónde:** `process_checkout(..., p_allow_negative)` en `supabase/nube/migrations/005_libro_stock_y_cobro.sql`; la caja lo manda desde `localStorage.allow_negative_stock` (`src/nube/useNubeSync.js` ~202).
- **Qué pasa:** el servidor confía en lo que dice la caja. Con las herramientas del navegador se puede encender ese valor en una caja y vender sin stock aunque el dueño lo tenga apagado. La venta queda registrada con su diferencia (`stock_discrepancies`), así que no se pierde el rastro.
- **Propuesta:** que `process_checkout` lea `allow_negative_stock` de la configuración del negocio guardada en el servidor (`settings/pdn_business_config_v1`) e ignore el parámetro. Costo: bajo (migración nueva).

## A-08 · Anular necesita conexión

- **Dónde:** `nubeVoidSale` en `src/nube/checkoutBridge.js`.
- **Qué pasa:** si la venta llegó al servidor y la Caja Principal no responde, no se puede anular. Es **una decisión de diseño** (nada se resuelve a ciegas, G10), pero en un apagón el cajero no puede corregir una venta equivocada.
- **Propuesta (opcional):** una cola de anulaciones pendientes con aviso, igual que la de ventas. Costo: medio. Decide el dueño.

## A-09 · Permiso sin conexión ilimitado para un equipo que nunca se conectó

- **Dónde:** `leaseValid` en `src/nube/stockService.js` (~113-117): si no existe `pdn_last_online_v1`, devuelve verdadero.
- **Qué pasa:** en la práctica no ocurre, porque para vender hace falta haber entrado con PIN (lo que marca la última conexión). Se deja anotado porque la regla de las 72 h depende de ese detalle.
- **Propuesta:** marcar la última conexión al registrar el equipo. Costo: mínimo.

## A-10 · Token en la dirección

- **Dónde:** `bearerToken` en `desktop/server/lanServer.mjs` (~111-115) acepta `?token=` además de la cabecera `Authorization`.
- **Qué pasa:** un token en la dirección puede quedar en el historial del navegador o en registros. Hoy el cliente usa la cabecera (también para SSE).
- **Propuesta:** aceptar `?token=` solo en `/lan/events`, o en ninguna ruta si nadie lo usa. Costo: mínimo.

---

## Lo que está bien resuelto

Conviene no romper estas piezas al arreglar lo de arriba:

- **Ventas y movimientos con id propio:** reenviar una venta, un movimiento de stock o de cliente no lo duplica (`process_checkout` responde «ya registrada»). Las órdenes del Supervisor remoto traen sus ids desde el celular, así que reaplicarlas tras un reinicio del puente es seguro.
- **Bloqueo de filas en orden fijo** en `process_checkout`: dos cajas vendiendo el último producto no se traban y una de las dos recibe «sin stock».
- **La cola nunca se vacía sola**, y una venta rechazada para siempre se aparta sin trabar a las demás.
- **El PIN en el servidor** tiene bloqueo creciente (5 fallos → 30 s … 15 min), igual que la clave maestra.
- **Restaurar un respaldo** revisa los cuadres (`verify_invariants`) dentro de una transacción y deshace todo si algo no cuadra.
- **Respaldo en disco** escrito primero como `.tmp` y luego renombrado: un corte de luz no deja un archivo a medias.
- **Puente a internet:** no marca como «fallida» una orden ya aplicada si el aviso de recibido falla por red.
- **Doble clic** bloqueado en cobro, cierre, abonos y productos (v1.7.4).
- **Protocolo versionado:** una caja vieja no escribe con un formato distinto.

## Propuestas al dueño (máximo tres, según la ley)

1. **A-01 + A-02 (vinculación y sesiones):** limitar intentos del código y hacer que las sesiones de dueño venzan. Si no se hace, cualquiera conectado al Wi-Fi del local puede intentar quedar como dueño mientras haya un código vivo. → `P-021`
2. **A-03 (pasaporte):** no mandar las huellas del dueño y del administrador a las cajas. Si no se hace, un empleado con algo de conocimiento puede averiguar el PIN del dueño. → `P-022`
3. **A-04 (licencia):** atar el token al servidor. Si no se hace, una licencia vendida puede usarse en muchos negocios. → `P-023`

Las demás (A-05 a A-10) son mejoras de menor costo. Se pueden hacer en una sola tanda cuando el dueño lo decida.
