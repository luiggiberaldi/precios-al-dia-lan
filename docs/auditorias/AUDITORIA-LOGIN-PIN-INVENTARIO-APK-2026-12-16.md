# Auditoría UX y Operativa — Login, PIN e Inventario en Android APK (2026-12-16)

**Estado:** Aplicada completa (`#1` a `#6`) · **Versión:** `v2.3.54` (`versionCode 7`)

## Hallazgos aplicados hoy (`#1` a `#6`)
1. **Urgente — Doble teclado en Modal PIN (`LoginPinModal.jsx`):** `inputMode="none"` + `readOnly` en pantallas táctiles/Capacitor para que Android nunca abra el teclado virtual encima del teclado numérico de la app (conservando teclado físico/USB en PC).
2. **Urgente — Franja blanca vacía abajo en Inventario (`ProductsView.jsx`):** se eliminó el `pb-28 sm:pb-32` duplicado en el contenedor exterior para que la lista aproveche el 100% de la altura hasta la barra inferior.
3. **Urgente — Botón fantasma «Instalar App» en APK (`NubeScreens.jsx`):** `isNativeMobileApp()` (`Capacitor.isNativePlatform()`) oculta el botón *Instalar App* dentro del APK ya instalado.
4. **Victoria rápida — Textos cortados en Login (`NubeScreens.jsx`):** `Equipos y empleados` ya no se trunca con `...` y el pie de página envuelve ordenado en celular.
5. **Victoria rápida — Huecos blancos en tarjetas sin foto (`SmartImage.jsx`, `ProductCard.jsx`):** `onLoadStateChange` mantiene las tarjetas compactas (`h-8`) en móvil cuando la foto está vacía o falla al cargar.
6. **Mejora de fondo — Lector de huella nativo Android (`BiometricAuthPlugin.java`, `androidBiometric.js`, `LoginPinModal.jsx`):** AndroidX `BiometricPrompt` atado a 1 solo perfil por teléfono (opt-in con casilla *"Activar huella para entrar más rápido"* + botón de huella en la esquina inferior izquierda del teclado PIN).
