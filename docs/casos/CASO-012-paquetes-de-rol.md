# CASO-012 — Paquetes de rol al crear empleados

**Fecha:** 2026-11-30
**Estado:** Aplicado

## Qué pidió el dueño

Al crear un empleado, poder elegirle además de su rol un «rol predeterminado» con permisos extraordinarios, por ejemplo un cajero que anula. El ejemplo no tiene que existir de fábrica: se crea solo si sirve. Vale igual para el cajero que para el encargado. El dueño siempre tiene todos los permisos.

## Qué se hizo

- **Paquetes de rol** (Ajustes → Usuarios → «Paquetes de rol», solo el dueño).
  - Un paquete es una variante con nombre de un rol: Cajero, Encargado o Inventario.
  - Se marcan los permisos que tendrá. En verde los extra; tachados los del rol que se le quitan.
  - No hay paquetes de fábrica.
  - Se guardan en `pda_rbac_config_v1` (`rolePacks`, `memberPacks`) y viajan a todas las cajas con la configuración del negocio.
- **Al crear o editar un empleado**, el dueño elige el rol y, si hay paquetes de ese rol, el paquete. Por defecto queda «Estándar». La lista muestra el paquete de cada empleado.
- **Regla de permisos**, igual en la caja (`can()`) y en el servidor:
  1. El dueño puede todo.
  2. Después cuentan las excepciones de ese empleado.
  3. Luego el paquete, solo si el rol actual del empleado es el rol base del paquete.
  4. Luego la matriz del rol que haya personalizado el dueño.
  5. Por último, la matriz de fábrica.
- **El servidor aplica la misma regla al anular** (migración `030`, `nube_private.member_has_permission`).
  - Un cajero con un paquete que incluye «Anular ventas» anula con su propia sesión.
  - Sin conexión, anula con su propio carnet o PIN (CASO-011).
  - Antes el servidor solo miraba el rol: el cajero veía el botón, pero la anulación fallaba.

## Qué cambia sin que nadie lo toque

Ahora el servidor respeta, al anular, la matriz por rol y las excepciones que el dueño ya había configurado. Si el dueño le había quitado «Anular ventas» al Encargado, el servidor ya no deja anular a los encargados con su sesión. Antes lo dejaba aunque la caja escondiera el botón.

## Límites

- Los paquetes solo los crea, edita y asigna el dueño desde la pantalla. La configuración del negocio también la puede escribir un administrador, como ya pasaba con la matriz de permisos.
- En el servidor solo **anular** usa esta regla. Los demás permisos, como descuentos o ver costos, se controlan en la caja, como antes.
- En el modo local sin nube (usuarios de Bodega) no hay selector de paquete.

## Pruebas

- `tests/lan/lanPaquetesDeRol.test.js` (4):
  - la regla en la caja, incluidos el paquete que quita permisos, el dueño y borrar un paquete;
  - las validaciones de nombre, rol base y nombre repetido;
  - en el servidor: un cajero con paquete anula y uno sin paquete no; un paquete que quita «anular» a la encargada se respeta; el dueño siempre puede.
- `tests/memberFormRolePack.test.jsx` (2): el selector al crear empleado.

## Errores

ERR-033 en [ERRORES.md](../ERRORES.md).
