# CASO-024 — Equipos y empleados

**Fecha:** 2026-12-19
**Estado:** Aplicado

## En resumen

El dueño consulta las cajas y gestiona equipos y empleados en tres secciones. Se aplicaron los diez puntos del [informe](../auditorias/AUDITORIA-EQUIPOS-EMPLEADOS-2026-12-19.md). Cambios locales, sin publicación.

## 1. Qué pidió el dueño y qué cambió para el negocio

El resumen distingue datos anteriores de totales parciales. Las acciones repetidas quedan bloqueadas durante el envío y las expulsiones de riesgo requieren una decisión adicional del dueño. La fecha de apertura permite detectar un turno que pasó la medianoche.

## 2. Qué NO cambió

Se conservan el acceso del dueño, las reglas de la licencia, los registros de ventas, la contabilidad y las operaciones de alta y baja existentes.

## 3. Verificación y respaldo

Pruebas aisladas de formularios, totales, consulta de apertura y cierre, navegador simulado de 1366×768 y 360×800. Android físico y pérdida real de conexión de la tienda no verificados. Respaldo previo no aplicable, sin tocar datos reales. Errores ERR-061 y ERR-062.

## 4. Detalle técnico

NubeGate consulta teamActivity y ManageStatus organiza la actualización. NubeScreens integra las secciones y NubeTeamUI protege los envíos. El servidor local distingue un fallo de consulta de una lista vacía. La migración 040 agrega una función de lectura independiente. Si falta, el panel conserva el estado abierto sin inventar la fecha. Para revertir, restaurar los componentes y el servidor previos. La consulta adicional puede quedar sin uso.
