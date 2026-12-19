# Equipos y empleados · 2026-12-19

Auditoría del flujo de administración del dueño. Captura aportada, código y reproducción aislada con datos ficticios. Cobertura inicial ponderada del 58,3 %, sin nota global. Se aplicaron los diez cambios locales del [CASO-024](../casos/CASO-024-equipos-empleados.md).

1. Al repetir Enter durante el guardado se enviaban dos solicitudes. Ahora se bloquea la repetición hasta terminar o permitir reintento.
2. Una conexión desconocida aparentaba un total normal. Ahora el resumen distingue confirmado según los equipos disponibles, parcial y sin verificar. No garantiza que no queden movimientos en cola.
3. El dueño revisa la advertencia de expulsión ante turno abierto o conexión incierta y debe autorizar explícitamente la excepción.
4. Resumen y Equipos consultan actividad cada 30 segundos mientras estén visibles sin formularios. Actualización manual y conservación del último dato ante fallos.
5. Resumen, Equipos y Empleados tienen navegación independiente.
6. Se separan conexión y turno. La apertura se consulta independientemente de la última venta.
7. Equipos explica el límite de licencia y permite reconectar o vincular equipos de consulta.
8. La desactivación se trasladó a Más opciones.
9. Las acciones de equipos y empleados comprobadas miden 44 píxeles de alto.
10. El resumen móvil incluye ventas, vendido, cobros y egresos.

Se ensayaron los componentes en navegador de 1366×768 y 360×800. No se hicieron ventas, bajas ni expulsiones reales. Quedan fuera de la verificación los teléfonos físicos y las conexiones de la tienda.
