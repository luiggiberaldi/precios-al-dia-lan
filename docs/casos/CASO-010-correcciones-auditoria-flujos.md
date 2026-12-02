# CASO-010 — Correcciones de la auditoría flujo por flujo (A-01 a A-10)

**Fecha:** 2026-11-30
**Estado:** Aplicado

## Qué pidió el dueño

Después de la [auditoría de flujos](../auditorias/AUDITORIA-FLUJOS-2026-11-30.md), corregir todos los hallazgos «de punta a punta».

## Qué se hizo

1. **Vincular una caja (A-01):** el código de 6 dígitos ya no se puede probar sin parar.
   - Desde un mismo equipo, 5 fallos seguidos traen una espera de 30 s que crece hasta 15 min.
   - A los 20 fallos en total se anulan todos los códigos vivos.
   - Al acertar un código, los demás quedan anulados.
   - La sesión que entrega el canje dura 15 minutos y no se renueva.
2. **Sesiones del dueño (A-02):** vencen tras 30 minutos sin uso y se renuevan mientras el dueño trabaja. Las sesiones propias de cada caja no cambian.
3. **Pasaporte sin conexión (A-03):** la huella del PIN del dueño ya no sale de la Caja Principal. Sin conexión, el dueño entra solo en la Caja Principal; en otra caja ve ese aviso. Las huellas de los empleados son 20 veces más lentas de descifrar (20.000 vueltas).
4. **Licencia (A-04):** el token tiene que decir para qué negocio (`accountId`) o para qué Caja Principal (`lanId`) es, y traer fecha de vencimiento. Solo puede omitirla si dice `perpetual: true`. En Ajustes → Licencia aparece el código del negocio para pedirla.
5. **Venta con la Caja Principal caída (A-05):** con ventas en cola, la caja espera como máximo 1,5 s a que la cola suba. Si la Caja Principal no responde, la venta nueva va a la cola y la subida sigue de fondo, en orden. Antes podía esperar hasta 8 s con las demás escrituras bloqueadas. Apenas vuelve la red, la venta nueva se sigue validando en línea.
6. **Respaldos en disco (A-06):** además de los 14 más nuevos, se guarda el último de cada día durante 30 días.
7. **Stock negativo (A-07):** lo decide la configuración del negocio en el servidor (migración `028`), no lo que diga la caja.
8. **Permiso de 72 h (A-09):** si el equipo no tiene marca de última conexión, el plazo empieza a contar en ese momento.
9. **Token en la dirección (A-10):** solo se acepta en `/lan/events`.

## Qué no cambió

- **A-08 (anular exige conexión):** no se tocó aquí. Se hizo después en [CASO-011](CASO-011-carnet-y-anulacion-sin-conexion.md).
- Ventas, cobros, cierres y la cola sin conexión siguen igual: mismos ids, sin duplicados y la cola nunca se vacía sola.

## Avisos para el dueño

- **Estación Maestra:** las licencias LAN que se emitan deben incluir `accountId` (o `lanId`) y `expiresAt`. Hoy la Estación todavía no emite tokens LAN, así que no hay licencias viejas afectadas.
- **Stock negativo:** si una caja tenía «Permitir vender sin stock» encendido solo en ese equipo y la configuración nunca llegó al servidor, ahora el servidor rechaza la venta sin stock en línea. Basta con apagar y volver a encender el interruptor en Ajustes para que suba.
- **Supabase en la nube:** la migración `028` se aplica sola en la Caja Principal LAN. No se aplicó a ningún proyecto Supabase remoto.
- **Dueño que atiende la caja:** si el dueño vende en una caja adicional y la Caja Principal se apaga, no podrá entrar con su PIN en esa caja. Conviene que tenga además un usuario cajero.

## Pruebas

- `tests/lan/lanAuditoriaFlujos.test.js`: A-01, A-02, A-03, A-04, A-05, A-06, A-09 y A-10.
- `tests/lan/lanAuditoriaStockNegativo.test.js`: A-07.
- Ajustadas:
  - `tests/lan/lanRestoreAndLicense.test.js` y `tests/realtimeSyncFixes.test.js`: nuevo formato de licencia.
  - `tests/nube/sql/f3Stock.test.js`: stock negativo según la configuración del servidor.
  - `tests/lan/lanOfflineBoot.test.jsx`: sin conexión entra una cajera, no el dueño.
  - `tests/lan/lanCashDaySummary.test.js`: la carga de stock inicial no pasaba `p_reason` y fallaba en silencio; lo tapaba el stock negativo que pedía la caja.

## Errores

ERR-018 a ERR-026 en [ERRORES.md](../ERRORES.md).
