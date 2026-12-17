# CASO-022 — Actualización Android, icono de Apple y pruebas de caja

**Fecha:** 2026-12-16  
**Estado:** Aplicado

## En resumen

- En Android, la caja permite posponer o reintentar después de abrir el instalador. Si el archivo desaparece, ofrece descargarlo de nuevo. La pantalla muestra cómo recuperar el permiso si falta.
- La aplicación web pide el icono de Apple que guarda para usar sin internet.
- Cada recorrido de caja entrega su propio resultado. Las pruebas del asistente usan respuestas simuladas y verifican también su ausencia al abrir Inicio normalmente.

## Verificación

Las pruebas aisladas del actualizador y de los recursos web pasaron. Los resultados por plataforma se registran en el [plan de correcciones](../plans/2026-12-16-fixeo-general-lan-pwa-android.md).

La cancelación en un teléfono Android, el icono al añadir la aplicación a Inicio en un iPhone y el ejercicio en dos cajas físicas requieren equipos de prueba. El entorno usa datos ficticios.

## Archivos y reversión

Los cambios de producto están en el aviso y el actualizador de Android, el enlace del icono en la página principal y la condición de prueba del asistente. Para retroceder, revertir únicamente el bloque de código y pruebas que falló. Evitar desinstalar una caja con ventas locales.

Errores relacionados en el [registro de errores](../ERRORES.md). ERR-056 y ERR-057.
