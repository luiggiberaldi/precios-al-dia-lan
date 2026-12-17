# Plan de descargas de Precios al Día

La página ayudará a elegir según la tarea. El dueño o encargado abre **Supervisor** para consultar su negocio. El cajero instala **Caja para Android** en el teléfono o tablet que usará para vender en el local. Precios al Día mantiene las dos opciones móviles.

## Lo que verá el cliente

**¿Qué vas a hacer en este equipo?**

| Opción | Texto | Botón |
| --- | --- | --- |
| **Quiero supervisar mi negocio** | Revisa ventas, cierres de caja e inventario desde tu celular. Para iPhone y Android. | **Abrir Supervisor** |
| **Voy a usar este equipo como caja** | Cobra, escanea productos y envía tickets a imprimir. Para teléfonos y tablets Android conectados al Wi‑Fi del negocio. | **Descargar Caja para Android** |

- Poner Supervisor primero. Mostrar las tarjetas lado a lado si hay espacio y una debajo de la otra en el celular. Cada una lleva un botón principal con un nombre que se entiende sin depender del color o del icono.
- Añadir el enlace **Descargas** al encabezado de la web y llevarlo a la misma sección desde **Te ayudamos a instalarlo**. Usar los mismos nombres en las preguntas frecuentes y en la guía de entrega. Presentar la instalación de la Caja Principal en Windows como ayuda aparte de las dos opciones móviles.
- En iPhone, mantener visible la indicación **Solo Android** en la tarjeta de Caja y ofrecer **Abrir Supervisor** como acción disponible. En computadora, permitir compartir el enlace de descargas con el equipo que se va a instalar.

## Qué pasa después de cada botón

1. **Supervisor.** Abrir `https://app.preciosaldia.com/?supervisor=cloud&install=1`, previa comprobación de que corresponde al entorno público. Reutilizar la ayuda de instalación del Supervisor. En Android, usar el aviso del navegador cuando esté disponible. En iPhone, mostrar los pasos en Safari para añadirlo a la pantalla de inicio. Si falta vincular el negocio, indicar que el QR se genera en la Caja Principal. El enlace público abre la entrada general y el QR del negocio se comparte desde la Caja Principal.
2. **Caja para Android.** Descargar el instalador oficial publicado en GitHub Releases. Guardar una sola dirección de descarga en la web y actualizarla al publicar cada versión Android, apuntando al archivo firmado de esa versión. Debajo del botón, añadir **Instala la app, conéctate al Wi‑Fi del negocio y vincúlala con tu Caja Principal**. Si todavía no hay un instalador listo, mostrar **Descarga temporalmente no disponible** y el acceso de ayuda por WhatsApp que ya tiene la web.

## Orden de implementación

1. Confirmar la fuente publicada y probar ambos destinos. En el proyecto vecino `pagina precios al dia`, `src/app/page.tsx` y `next.config.ts` apuntan a `public/preciosaldia-intro.html`. Esa es la primera ubicación a revisar para el bloque `#descargas`. Comprobar si el HTML homónimo de la raíz se distribuye por separado antes de actualizarlo.
2. Añadir las tarjetas, el enlace de navegación y la aclaración en preguntas frecuentes con los estilos existentes de la web. Mantener el texto en una sola pantalla de lectura natural en móvil y comprobar que el cuadro de ayuda de la página deja libres ambos botones.
3. Revisar los textos actuales de instalación del Supervisor y el QR en `src/lan/LanPairingModal.jsx`. El texto actual **Instalar App en tu celular** puede quedar como **Instalar Supervisor en tu celular**. Reutilizar el enlace que forma `src/lan/cloudSupervisorClient.js` y conservar el recorrido de vinculación existente.
4. Dejar la comprobación del enlace directo en la rutina de publicación de Android. Si la web pública presenta un problema, retirar el bloque o restaurar su versión anterior. El principal riesgo es ofrecer un instalador viejo o llevar al cliente al recorrido equivocado. La revisión previa debe cubrir ambas cosas antes de pedir autorización para publicar.

## Cómo sabremos que quedó claro

- Pedir a un dueño y a un cajero que elijan en un Android sin ayuda. El dueño debe abrir **Supervisor** y el cajero debe identificar **Caja para Android** en su primer intento. Repetir la elección del dueño en iPhone.
- Completar el recorrido de Supervisor en Android y iPhone, desde la web hasta la instalación y la vinculación con un negocio de prueba. Confirmar que una persona que ya lo vinculó llega a su negocio.
- En un Android de prueba, descargar el instalador, confirmar que abre la versión esperada, vincularlo por Wi‑Fi y hacer una venta de prueba con escaneo e impresión. Revisar también el mensaje que aparece cuando falta el archivo.
- Revisar la página en una pantalla angosta y en computadora. Comprobar la lectura de los botones, la navegación con teclado, el contraste y el acceso de ayuda. Probar que la ayuda de Windows sigue siendo fácil de encontrar.

**Estado del plan.** Se revisaron los archivos locales de la web y los recorridos en el código. La página publicada, sus enlaces y la instalación en equipos físicos quedan por verificar durante la implementación.
