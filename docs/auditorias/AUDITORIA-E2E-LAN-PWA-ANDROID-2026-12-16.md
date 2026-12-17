# Auditoría de caja, PWA y Android · 16 de diciembre de 2026

Revisión local de la versión LAN 2.3.55, base e09d194. Se usaron datos ficticios. No se publicaron cambios. La comprobación de ventas corresponde a una caja independiente. La aplicación de red se revisó por separado.

**34 escenarios aprobados en tres grupos.** Pasaron juntos los 15 recorridos de caja tras actualizar los pasos de prueba. También pasaron los 13 casos de cobro móvil y los 6 sin internet. El recuento excluye reintentos, el fallo conocido de Android, dos pruebas del asistente desactivado y una prueba del icono de Apple que fallaron.

Los registros locales están en `test-results/complete16.log`, `test-results/retry16.log` y `test-results/off16b.log`. El segundo mezcla los 13 cobros móviles con un intento previo de fiados que se detuvo por los nombres de botones. El primero recoge la repetición completa corregida.

## Prioridades

| Prioridad | Impacto y reproducción | Acción recomendada |
|---|---|---|
| Alta · ERR-056 | El instalador de Android confirma que se abrió. Si se cancela, el aviso puede impedir volver a vender. En la simulación del regreso, Instalar siguió bloqueado y Más tarde depende de la misma condición. | Al volver, permitir cerrar o reintentar y mostrar el motivo si falta permiso. Probar cancelación y reintento en un teléfono antes de distribuir otra versión. |
| Baja · ERR-057 | Sin red falla la ruta del icono que pide la página para Apple. La copia con otro nombre sí abre. No se verificó cómo lo muestra iOS. | Apuntar a la copia disponible y comprobar la ruta real de la página en la prueba de imágenes. |
| Media · pruebas | La configuración sin internet pedía una caja principal. Varias pruebas buscaban rótulos antiguos. En cierre se ingresaban Bs 80 extra por una venta ya cobrada en dólares. | Se ajustaron las pruebas, sin tocar el cálculo de caja. Separar los escenarios independientes para que un fallo de un botón no bloquee el resto. |

## Comprobaciones de negocio

| Operación | Resultado observado |
|---|---|
| Cobro y vuelto | Café y harina por $3, recibo Bs 120 a tasa 40. Con $5 se asignaron $2 de vuelto. |
| Cobro móvil | Pago de $2 y Bs 80 para cubrir $4. El recibo conservó 750 ml tras cambiar la preferencia a litros. Se probaron pantallas de 360, 390 y 430 px en navegador. |
| Venta sin internet | Tras cerrar la pestaña y abrir otra en la misma sesión, una venta de $3 con dos productos. Café de 50 a 49 y harina de 30 a 29. No se simuló un apagón. |
| Cliente y fiado | Venta de $5 con $2 pagados y $3 de deuda. Un abono de Bs 120 dejó deuda cero y un solo cobro. |
| Saldo a favor | Un fiado de $3 redujo $18,50 a $15,50 sin deuda. Apareció en Fiados del mes hasta anularlo. Pagar $5 con saldo dejó $13,50 en las dos modalidades de cobro. |
| Inventario | Precio editado de $2 a $4 reflejado en la cesta. Un producto nuevo de $7,25 siguió visible tras recargar. |
| Anulación | El producto volvió de 49 a 50 unidades. La cesta recuperó los artículos. |
| Cierre | Apertura de $100 y Bs 4.000 más $2 en efectivo dio $102 y Bs 4.000. Se guardó el arqueo y se descargó el PDF con el resumen. |
| Gasto independiente | La salida de Bs 200 dejó Bs 3.800 y $100. |
| Reportes y navegación | Se descargó el reporte de cuentas por cobrar. Se abrieron seis vistas a 360 px y las cinco secciones de ajustes. Tres rótulos históricos de Ventas ya no aparecen. Su ausencia no prueba pérdida de funciones. |

## Sesiones separadas

**PWA LAN.** Se sirvió localmente el contenido web 2.3.55 incluido en Android. Tras apagar el servidor se recargó la pantalla de conexión desde el almacenamiento del navegador a 360 px, sin desborde. El manifiesto respondió. La compilación genérica de pruebas muestra 2.0.6 porque usa otra fuente de versión. No equivale a la versión LAN publicada. Las seis pruebas sin conexión de caja independiente pasaron, incluidos los temas claro y oscuro, móvil, fuentes, logo propio y venta.

**Android.** El paquete com.preciosaldia.lan 2.3.55, código 8, pasó la verificación de firma v2. No había teléfono conectado. El emulador Small Phone inició pero no autorizó la instalación y se cerró. Se probó la ventana de actualización de forma aislada, simulando la respuesta del instalador. La prueba quedó marcada como fallo conocido y debe quitarse esa marca al resolver ERR-056. Quedan sin verificar instalación, huella, cámara, conexión con caja principal y actualización real.

**Límites.** La batería general se interrumpió por presión de memoria. Se repitieron los escenarios por grupos. La prueba del asistente busca un botón desactivado expresamente en App.jsx. La prueba de imágenes busca el nombre anterior del icono solo en src. Los avisos de conexión sin cuenta durante la simulación no demuestran una falla de la nube. No se comprobó la sincronización entre dos cajas reales, el supervisor autenticado, los respaldos remotos ni el uso de impresora física.

## Repetición y reversión

Para repetir la caja local usar `bun run test:e2e:auditoria --workers=1` y para el modo sin internet `bun run test:e2e:offline --workers=1`. Generan datos de navegador aislados y resultados locales. El segundo vuelve a generar la copia de prueba en node_modules/.cache. Para deshacer el trabajo basta con revertir los cambios de pruebas y documentación de esta auditoría. No hay datos comerciales que restaurar.
