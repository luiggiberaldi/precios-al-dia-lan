# Ficha Técnica Maestra — Precios al Día LAN

> **Versión del sistema:** `v2.2.3` (Electron Desktop) / `2.0.6` (`package.json`) · **Fecha de auditoría:** 2026-12-03  
> **Método de elaboración:** Auditoría directa del código fuente (`src/`, `desktop/`, `supabase/`, `api/`, `worker.js`, `tests/`, `scripts/`) contrastada con [ESTADO-ACTUAL.md](../ESTADO-ACTUAL.md) y [FLUJOS-DEL-SISTEMA.md](FLUJOS-DEL-SISTEMA.md).

---

## En resumen

**Precios al Día LAN** es un sistema de punto de venta (POS) y gestión administrativa diseñado para bodegas y comercios venezolanos que operan en multimoneda (**USD**, **Bs** y **COP**). Su arquitectura **offline-first** (primero guarda en el equipo y luego sincroniza) garantiza que las cajas **nunca dejen de vender** aunque se corte internet o se apague la computadora principal (hasta 72 horas de autonomía por caja). Permite operar múltiples cajas conectadas por la red local del negocio (Wi-Fi o cable), compartir o separar la gaveta de efectivo, controlar inventario con presentaciones multinivel, gestionar fiados/Cashea/proveedores/nómina y supervisar todo remotamente desde el celular del dueño.

---

## 1. Ficha de Identidad y Stack Tecnológico

| Atributo | Especificación | Explicación sencilla |
|---|---|---|
| **Nombre del producto** | Precios al Día LAN (`preciosaldia-lan`) | Caja registradora multicaja con red local y supervisión remota |
| **Versión actual** | `2.2.3` (Desktop) / `2.0.6` (paquete raíz) | Versión empaquetada para Windows y web |
| **Modos de ejecución** | **LAN** (`VITE_LAN_MODE=true`), **Nube** (`VITE_NUBE_ACCOUNTS=true`), **Bodega Clásico** (local/P2P) | Misma app adaptada a red local del negocio o nube |
| **Frontend** | React `19.2.0` + Vite `7.2.4` + Tailwind CSS `3.4.17` | Interfaz rápida y adaptable a PC, tablet y celular |
| **Estado en memoria** | Zustand `5.0.11` + React Contexts (`Rate`, `Product`, `Cart`, `Security`) | Memoria de trabajo instantánea de la pantalla |
| **Almacén local de cada caja** | IndexedDB vía `localforage` `1.10.0` | Libreta privada de cada caja dentro del navegador/app |
| **Base de datos de Caja Principal** | **PGlite** (`@electric-sql/pglite` `0.5.16`) + `pgcrypto` | Un motor PostgreSQL real dentro de un archivo en la PC principal |
| **Servidor LAN embebido** | Node.js puro en Electron (`desktop/server/lanServer.mjs`) | Oficina central local en puertos TCP `47800` y UDP `47801` |
| **Empaquetado Escritorio** | Electron `33.0.2` + `electron-builder` `25.1.8` + `electron-updater` `6.8.11` | Instalador `.exe` para Windows con actualizaciones automáticas |
| **Nube / Relay / Licencias** | Supabase (PostgreSQL + Auth + Realtime) | Buzón en internet para supervisor remoto, licencias y modo nube |
| **Web / Edge / PWA** | Cloudflare Workers + Durable Objects (`worker.js`, `wrangler*.jsonc`) + `vite-plugin-pwa` | App web instalable en celular sin tienda de apps |
| **App Móvil Nativa** | Capacitor `8.2.0` (`com.preciosaldia.lan`, `capacitor.config.json`) | Base lista para Android (`android/` aún no generado en repo) |
| **Impresión y Documentos** | `jsPDF` `4.2.0` + `html2canvas` + WebSerial ESC/POS + Electron Silent Print | Tickets térmicos 58/80 mm, PDFs, etiquetas y apertura de gaveta |
| **Escaneo y Códigos** | `html5-qrcode`, `qrcode`, emulador de lector USB/Bluetooth | Escaneo de productos, carnets de empleados y QR de vinculación |
| **Asistente IA (desactivado)** | Groq SDK (`llama-3.3-70b-versatile`) + bot determinístico offline | Código presente pero oculto tras `SHOW_AI_ASSISTANT = false` |
| **Gestor y Calidad** | `bun` (gestor canónico), Vitest `4.1.9`, Playwright `1.62.1`, ESLint `9`, TypeScript `5.6` | 382 archivos de pruebas automáticas y candados de código |

---

## 2. Arquitectura Global y Topología de Red

La **Caja Principal** funciona como la **oficina central de la tienda**: guarda el libro oficial en PGlite y atiende a las demás cajas por el router del local. Las **cajas secundarias** trabajan con su propia libreta (IndexedDB) y sincronizan cambios en tiempo real por red local. Internet solo es necesario para descargar tasas BCV, buscar fotos nuevas, actualizar el programa o usar el Supervisor desde fuera del local.

```mermaid
flowchart LR
    subgraph LOCAL["Red Local del Negocio (Wi-Fi o Cable Ethernet)"]
        direction LR
        subgraph MASTER["PC Caja Principal (Windows + Electron)"]
            direction TB
            EM["Electron Main<br/>desktop/main.js"]
            SRV["Servidor LAN HTTP + SSE<br/>puerto TCP 47800"]
            UDP["Descubrimiento UDP<br/>puerto 47801"]
            DB[("PGlite (PostgreSQL WASM)<br/>pdn-lan-db<br/>31 migraciones SQL")]
            IMG[("Fotos locales<br/>pdn-lan-images")]
            BAK[("Respaldos disco<br/>pdn-lan-backups<br/>14 recientes + 30 días")]
            BR["Puente Cloud<br/>cloudBridge.mjs"]
            UIP["App React (Caja A)<br/>IndexedDB propia"]
            EM --> SRV
            SRV --> DB
            SRV --> IMG
            SRV --> BAK
            SRV --> UDP
            SRV --> BR
            UIP -->|"lanClient.js"| SRV
        end
        CAJAB["PC Caja Secundaria (Caja B, C...)<br/>Electron + IndexedDB propia"]
        SUPL["Celular/PC Dueño en Wi-Fi<br/>Navegador http://IP:47800<br/>Equipo de consulta"]
        CAJAB -->|"HTTP /lan/query, /lan/rpc<br/>SSE /lan/events"| SRV
        SUPL -->|"HTTP + SSE"| SRV
    end

    subgraph INTERNET["Internet (Opcional para operar)"]
        RELAY[("Supabase Relay<br/>supabase/lan/001-002<br/>Snapshots y Comandos")]
        CF["Cloudflare Workers<br/>preciosaldia-bodega /<br/>preciosaldia-lan-supervisor"]
        API["APIs Tasas y Fotos<br/>BCV, DolarApi, CriptoYa,<br/>OpenFoodFacts"]
        GH["GitHub Releases<br/>Instaladores .exe"]
    end

    SUPI["Celular del Dueño fuera del local<br/>cloudSupervisorClient.js"]

    BR <-->|"Cada 4 s reclama órdenes<br/>Sube snapshot"| RELAY
    SUPI <-->|"Login SUP-XXXXXX + PIN<br/>Lee snapshot / encola órdenes"| RELAY
    SUPI -.->|"Carga PWA"| CF
    UIP -.->|"Si hay internet"| API
    EM -.->|"Auto-updater"| GH
```

---

## 3. Capas de Despliegue y Plataformas

### 3.1 Escritorio Windows (Electron — `desktop/`)
- **Proceso principal (`desktop/main.js`)**: impide abrir dos ventanas a la vez (`requestSingleInstanceLock`), lee `lan-desktop-config.json` en `%APPDATA%` (`role: 'master' | 'client' | null`, `serverUrl`, `port: 47800`). Si es `master`, arranca `lanServer.mjs` y el respaldo automático cada 30 min.
- **Puente seguro IPC (`desktop/preload.js`)**: `contextIsolation: true`, `nodeIntegration: false`. Expone `window.electronAPI` (`lan.*`, `updater.*`, `printer.list`, `printer.printSilent`).
- **Firewall automático (`desktop/build/installer.nsh` + `scripts/lan/windows-firewall-rule.ps1`)**: el instalador NSIS crea reglas `PreciosAlDiaLAN-HTTP-TCP` (47800), `PreciosAlDiaLAN-Discovery-UDP` (47801) y `PreciosAlDiaLAN-App` restringidas a `remoteip=localsubnet`. Reparable desde Ajustes con elevación UAC.
- **Impresión silenciosa**: crea una ventana oculta (`sandbox: true, javascript: false`), incrusta el logo en base64 e imprime con `silent: true` (timeout 15 s). También expone `POST /lan/print` para que celulares o cajas secundarias impriman en la impresora conectada a la Caja Principal.
- **Empaquetado (`scripts/lan/prepare-desktop.mjs` y `publish-release.mjs`)**: compila `dist/`, valida ausencia de llaves legacy (`check-no-legacy-supabase.mjs`), copia `dist/` a `desktop/dist-web/`, desempaqueta los binarios WASM de PGlite (`asarUnpack`) y publica en GitHub Releases.

### 3.2 Web, PWA y Edge (Cloudflare Workers — `worker.js`, `wrangler*.jsonc`, `vite.config.js`)
- **PWA (`vite-plugin-pwa`)**: deshabilitada en build Electron (`ELECTRON_BUILD=true`, `base: './'`). En web precachea JS/CSS/HTML y fuentes `@fontsource` autoalojadas (hasta 4 MB); usa Workbox `CacheFirst` para imágenes de catálogo (1.400 entradas, 1 año) y `StaleWhileRevalidate` para `catalog.json`. En `--mode lan` usa `autoUpdate` + `skipWaiting: true`.
- **Cloudflare Worker Principal (`wrangler.jsonc` → `preciosaldia-bodega`)**:
  - **Durable Object `ShareStorage`** (base SQLite en el borde): almacena códigos de respaldo cifrados (`share_codes`), caché de tasas (`rates_cache`, 14 min) y límites de velocidad (`rate_limits`).
  - `GET /api/rates`: proxy cacheado de DolarApi con fallback a caché vencida.
  - `POST/GET /api/share`: intercambio de respaldos cifrados **AES-GCM-256** (clave derivada con **HKDF-SHA256** desde `BACKUP_ENCRYPTION_KEY` + `device_id`), códigos `XXXXX-XXXXX`, máx. 10 MB, TTL 24 h, límite 5 POST/h/IP.
  - `POST /api/chat`: proxy SSE a Groq (`llama-3.3-70b-versatile`) con rotación de llaves y bloqueo de inyección de rol `system`.
  - Cabeceras de seguridad: CSP, HSTS, `X-Frame-Options: DENY`, `nosniff`, `Cache-Control: no-store` en `index.html`, `sw.js` y `manifest.webmanifest`.
- **Cloudflare Worker Supervisor LAN (`wrangler.lan-web.jsonc` → `preciosaldia-lan-supervisor`)**: sirve el SPA estático `./dist/` para acceder al modo Supervisor desde cualquier celular con internet.

### 3.3 Android (Capacitor — `capacitor.config.json`)
- Configurado con `appId: "com.preciosaldia.lan"`, `webDir: "dist"`, `androidScheme: "https"` y `server.cleartext: true` (imprescindible para comunicarse con la Caja Principal en HTTP local `http://192.168.x.x:47800`). El directorio nativo `android/` aún no ha sido generado ni versionado.

---

## 4. Flujos de Arranque, Configuración y Acceso (Flujos 1–9)

### Flujo 1: Arranque de la Aplicación (`src/main.jsx`, `src/App.jsx`)
1. Si corre bajo `file://` (Electron), un interceptor global redirige cualquier `fetch('/api/...')` hacia `VITE_API_URL` o el backend web.
2. Solicita almacenamiento persistente (`navigator.storage.persist()`) para evitar que el navegador borre IndexedDB o fotos en caché.
3. Registra el Service Worker PWA (busca actualizaciones cada 30 min) y escucha `vite:preloadError` / errores de chunks (auto-recarga máx. 1 vez cada 8 s).
4. Instala guard de rueda del ratón (`blur()` en `input[type=number]` para evitar cambios accidentales de precio/cantidad).
5. Si `isNubeAccountsEnabled()` es verdadero (`VITE_LAN_MODE=true` o `VITE_NUBE_ACCOUNTS=true`), fuerza tema claro (`forceLightTheme.js`) y envuelve `<App />` en `<NubeSplash><NubeGate>...</NubeGate></NubeSplash>`.
6. Al superar `NubeGate`, `App.jsx` arranca servicios de fondo: `useOfflineQueue`, `useAutoBackup`, `useRates` (cada 15 min), `useAutoLock`, `purgeOldEntries` (auditoría vieja) y `maybeRunPackagingFixMigration`. Monta `RateProvider`, `CartProvider` y `ProductProvider`, y abre la pestaña inicial permitida para el rol (`defaultTabForUser`).

### Flujo 2: Arranque del Servidor LAN en Electron (`desktop/main.js`, `desktop/server/lanDb.mjs`, `lanServer.mjs`)
1. `requestSingleInstanceLock()` evita instancias duplicadas.
2. Si `role === 'master'`, abre PGlite en `pdn-lan-db`, aplica el `SUPABASE_SHIM` (`auth.users`, `auth.jwt()`, `auth.uid()`, roles `anon`/`authenticated`/`service_role`) y corre las migraciones pendientes `001`–`031`.
3. Genera o recupera el identificador único `lan_id` (`LAN-XXXXXXXXXXXX`) en `lan_auth.meta`.
4. Abre HTTP + SSE en `0.0.0.0:47800` y escucha descubrimiento UDP en `47801`.
5. Arranca el puente a internet (`cloudBridge.mjs`) si estaba configurado y programa respaldos en disco cada 30 min (solo si hubo cambios).
6. **Durabilidad ante apagones:** como PGlite corre sin `fsync`, `lanDb.mjs` serializa operaciones en una cola FIFO y ejecuta `CHECKPOINT;` cada **10 mutaciones** o tras **30 s de inactividad**, y siempre al cerrar la app.

### Flujo 3: Primera Configuración de PC y Descubrimiento LAN (`LanSetupScreen.jsx`, `lanConfig.js`, `lanClient.js`)
- Si el equipo no tiene dirección de servidor configurada:
  - En navegador abierto en `http://IP:47800`, auto-detecta que ya está en la Caja Principal.
  - En URL `?supervisor=cloud`, abre el acceso de Supervisor por internet.
  - En Electron, pregunta el papel de la PC: **Caja Principal (Servidor)** (`setMasterMode(47800)` → `http://127.0.0.1:47800`), **Caja Adicional** o **Supervisor por internet**.
- **Descubrimiento UDP**: la caja adicional envía broadcast `PDN_LAN_DISCOVER_V1` al puerto `47801` (espera 1,6 s). La Caja Principal responde `PDN_LAN_HERE_V1` con su `lanId`, nombre del negocio y sus IPs físicas (descartando adaptadores virtuales como WSL, Docker, Hyper-V o VPNs).
- **Validación de protocolo**: `probeLanServer` llama `GET /lan/health` y exige coincidencia exacta en `LAN_PROTOCOL_VERSION = 1`.
- **Auto-reconexión ante cambio de IP (DHCP)**: tras 3 fallos de red consecutivos, `lanClient.js` relanza el descubrimiento UDP buscando el mismo `lanId` y actualiza la IP automáticamente sin cerrar sesión.

### Flujo 4: Máquina de Estados de `NubeGate` (`src/nube/NubeGate.jsx`)

```mermaid
stateDiagram-v2
    [*] --> sin_direccion: LAN sin URL de servidor
    [*] --> cargando: Hay URL o modo Nube
    sin_direccion --> cargando: Elige rol o conecta
    sin_direccion --> supervisor_internet: Entra por internet
    cargando --> crear_cuenta: Caja Principal sin negocio
    cargando --> sin_registrar: Equipo sin registrar
    cargando --> listo: Sesión de PIN viva en caja
    cargando --> consulta: Sesión viva en equipo de consulta
    cargando --> elegir: Equipo registrado sin sesión o con pasaporte offline
    cargando --> error: Sin red y sin pasaporte
    error --> cargando: Reintentar
    crear_cuenta --> registrar: Negocio creado
    sin_registrar --> crear_cuenta: Dueño sin negocio
    sin_registrar --> registrar: Dueño inicia o canjea código
    registrar --> elegir: Equipo registrado
    elegir --> listo: PIN correcto en caja
    elegir --> consulta: PIN dueño/admin en consulta
    elegir --> administrar: PIN dueño en Equipos y empleados
    elegir --> dueno_administrar: Olvidó PIN (correo y clave)
    dueno_administrar --> administrar: Dueño confirmado
    administrar --> elegir: Cerrar panel
    listo --> elegir: Cerrar sesión o PIN cambiado
    listo --> sin_registrar: Equipo revocado
    consulta --> elegir: Salir
```

En `refresh()`: asegura sesión anónima del equipo (`POST /lan/auth/device`), consulta `getDeviceStatus`, verifica `guardReset` (`reset_epoch`), descarga/renueva el pasaporte offline en segundo plano y valida si existe una sesión de PIN activa (`checkMemberSession`).

### Flujo 5: Crear Negocio y Registrar Caja Principal (`accountService.js`, `create_account`, `register_device`)
- **Identidad dual**: cada equipo tiene una sesión anónima persistente (`pdn-device-auth`) que opera el POS todo el día; las credenciales del dueño corren en un cliente efímero (`persistSession: false`) que nunca se guarda en la caja.
- El dueño crea el negocio (`POST /lan/auth/local-owner` o `/lan/auth/owner/signup` con clave cifrada `scrypt`), ejecuta `create_account` (crea `accounts`, sede principal, licencia de prueba y al dueño en `account_members`) y registra el equipo con `register_device` (asigna letra `A` si es `caja`, o rol `consulta`, validando el límite `max_cajas` de la licencia).
- **Reglas de PIN**: Dueño, Encargado e Inventario exigen 6–32 dígitos y nunca `000000`; solo el **Cajero** puede tener PIN de 4 dígitos o entrar sin PIN.

### Flujo 6: Vincular Caja Adicional (`LanPairingModal.jsx`, `/lan/pairing/code`, `/lan/pairing/claim`)
1. El dueño genera un código de **6 dígitos** (válido 10 min) y dos QRs (uno para caja adicional, otro `?supervisor=1` para celular).
2. La caja nueva envía `POST /lan/pairing/claim` con el código.
3. **Antibruteforce**: 5 fallos por IP activan bloqueo exponencial (30 s hasta 15 min); 20 fallos globales anulan todos los códigos vivos.
4. Al acertar, marca `used_at` en todos los códigos vivos y entrega una sesión `kind='pairing'` de **15 min fijos** (no renovable) para ejecutar `register_device` (Caja `B`, `C`, etc.).

### Flujo 7: Entrada con PIN, Carnets y Pasaporte Offline de 72 h (`offlinePassport.js`, `badgeAuth.js`)
- El empleado toca su nombre o escanea su carnet (`PDA-XXXXXXXXXXXX`) y digita su PIN.
- **Online**: ejecuta `member_login_pin` → recibe token UUID válido 12 h (`pdn-member-session`) y guarda `{ id, nombre, rol, permisos }` en `abasto-device-session` (sin hashes).
- **Offline (Pasaporte de 72 h)**: cada caja mantiene en `pdn_lan_offline_passport_v1` una foto renovada cada 30 min con sedes, licencia, empleados y verificadores con sal (SHA-256 en JS puro, 20.000 iteraciones, funcional en HTTP local sin `crypto.subtle`).
  - **Regla de seguridad A-03**: la huella del PIN del **Dueño nunca se incluye en el pasaporte** de cajas secundarias (el dueño solo opera offline en la Caja Principal).
  - Bloqueo progresivo tras 5 fallos (30 s a 15 min).
  - Mientras opera offline, `runOfflineProbeUpgrade()` sondea `/lan/health` cada 15 s y, al volver la red, verifica primero `guardReset()` y promueve la sesión a sesión real del servidor.

### Flujo 8: Motor RBAC, Paquetes de Rol y Pantallas (`permissions.js`, `rbacConfig.js`, `roleTabs.js`, migraciones `024`/`030`)
- **4 roles normalizados**: `DUENO` (rango 40), `ENCARGADO` / `administrador` (30), `INVENTARIO` (20), `CAJERO` (10).
- **26–27 permisos atómicos** (`tab.*`, `sales.*`, `cash.*`, `rates.adjust`, `products.*`, `inventory.adjust`, `customers.*`, `reports.profit`, `payroll.manage`, `users.*`, `settings.critical`).
- **Jerarquía de evaluación (idéntica en frontend `can()` y PostgreSQL `nube_private.member_has_permission`)**:
  1. `DUENO` → siempre permitido.
  2. Excepción individual del empleado (`deny` gana sobre `allow`).
  3. **Paquete de rol** asignado al empleado (ej. *"Cajero de confianza"* = Cajero + anular), solo si el `baseRole` coincide.
  4. Matriz personalizada del rol.
  5. Matriz de fábrica.
- Al cambiar de usuario, `App.jsx` desmonta todas las vistas montadas previamente y redirige a `safeTab`.

### Flujo 9: Vigilancia de Sesión (`gate-guard`) y Cierre de Sesión (`NubeGate.jsx`, `useAutoLock.js`)
- Suscripción en vivo a `account_devices`, `account_members`, `account_licenses` y `sedes` + revisión cada 5 min y al volver a la pestaña.
- Si el dueño revoca el equipo, cambia el PIN o desactiva al empleado, la caja cierra sesión automáticamente con aviso claro.
- Al salir o bloquearse por inactividad (`useAutoLock`), ejecuta `flushNubeBeforeLogout` (presupuesto 2,5 s) para subir ventas/cierres pendientes mientras el token sigue vivo, borra el token local y llama `member_logout`.

---

## 5. Flujos de Negocio Core — Ventas, Dinero, Caja e Inventario (Flujos 10–17)

### Flujo 10: Reglas del Dinero y Motor Financiero (`dinero.js`, `FinancialEngine.js`)
- **Moneda contable base**: **USD** (`round2`). Los bolívares (`Bs`) se calculan con la tasa vigente y se redondean **hacia arriba** en precios (`ceilR`); `COP` a entero; granel/peso a 3 decimales (`round3`); tasas a 4 decimales (`round4`); precios < \$0,10 a 6 decimales (`round6`).
- **Aritmética sin drift IEEE-754**: todas las operaciones usan desplazamiento por string (`Number(\`${abs}e${decimals}\`)`, *round-half-away-from-zero*). ESLint bloquea `Math.round`, `.toFixed()` y `parseFloat` en código financiero.
- **Tolerancias (`FINANCIAL_EPSILON`)**: faltante ≤ \$0,01 no crea fiado (se registra en `redondeoUsd`). El vuelto entregado/acreditado nunca supera el vuelto real.
- **Ganancia e IVA (`FinancialEngine.js`)**: soporta IVA configurable (16% fábrica, añadido o incluido, productos exentos `(E)`, reparto exacto de centavos), `pricingMode === 'dual_usd'` (`priceBsUsdRef`), y separa rigurosamente ingresos reales, créditos (`fiado`, `cashea`), crédito interno (`saldo_favor`), aperturas/aportes (no ingresos) y propinas donadas.

### Flujo 11: Venta Completa — De la Cesta al Recibo (`SalesView.jsx`, `useCheckoutFlow.js`, `checkoutProcessor.js`)
1. **Validación previa**: exige caja abierta; si está cerrada, abre `AperturaCajaModal`.
2. **Armado de cesta**:
   - Buscador modo `hybrid` (teclado/escáner) o `grid` (táctil), búsqueda por voz (`es-VE`), lector de códigos de barras (incluye EAN-13 de balanzas `parseEan13ScaleBarcode`), categorías y productos frecuentes (`hotProducts.js`).
   - Soporta: unidades, **presentaciones multinivel** (1–3 niveles), **granel** (`kg_lt` o `gr_ml` con guardarraíl `< 1` y techo 5.000 kg), **venta libre** (`exactBs`), **avance de efectivo** (entrega efectivo, cobra electrónico + comisión), **mercancía al personal**, **descuentos** (`%` o fijo con permiso `SALES_DISCOUNT`) y **ventas en espera / Holds** (`bodega_pending_holds_v1`).
   - Re-sincronización viva con inventario (`cartSync.js`) y aviso de reprecio si cambió la tasa (`RepriceNotice.jsx`).
3. **Cobro (`CheckoutModalPOS` en PC / `MobileCheckout` en móvil)**:
   - Métodos de fábrica (`efectivo_bs`, `pago_movil`, `punto_venta`, `biopago`, `efectivo_usd`, `efectivo_cop`, `transferencia_cop`), personalizados, **Cashea** (con monto mínimo) y **Saldo a favor** (`INTERNAL_CREDIT`, exige cliente).
   - **Referencia de pago**: configurable como `none` / `optional` / `required` con alerta si se repite el mismo día.
   - **Vuelto**: opciones *Sugerido* (billete mínimo USD + resto en Bs redondeado), *Todo en \$*, *Todo en Bs*, *Mixto*, *Propina* (`tipDonated`) o *A su billetera* (exige cliente). Muestra `ChangeConfirmationModal` obligatorio y verifica fondo real de gaveta (`AvisoFondoGaveta` / `CAJA-FONDO-002`).
4. **Procesamiento atómico (todo o nada)**:
   - Anti doble-clic (`isProcessingRef`). Valida cesta, total > \$0,01, tasa > 0, coherencia `USD × tasa = Bs`, cliente obligatorio para fiado/Cashea/saldo a favor y anti-anomalía de vuelto (> 5× total).
   - Clasifica como `VENTA`, `VENTA_FIADA` o `VENTA_CASHEA` y congela el objeto con `deepFreeze`.
   - Dentro de `withLock('pos_write_lock')`: verifica idempotencia por `id`, asigna correlativo local, descuenta stock en unidades base (guardando `stockEffects`: antes, después y delta), verifica saldo del cliente (`walletSnapshot`), vincula `shiftId` si hay caja compartida, envía al servidor vía `nubeCommitSale` (Flujos 12–13), guarda en `bodega_sales_v1`, actualiza productos con `skipSyncPush` + `stockWatcher.adjustBaseline` (evita doble descuento), anota movimientos en libro de clientes y `bodega_cashea_ledger_v1`, y registra auditoría.
5. **Post-venta**: muestra `ReceiptModal` con impresión PDF térmica 58/80 mm, impresión HTML inteligente, impresión directa **ESC/POS vía WebSerial** (con apertura de gaveta y corte), impresión silenciosa LAN (`/lan/print`) o envío por WhatsApp; emite sonido, confeti y alerta de stock bajo.

### Flujo 12: Venta en el Servidor (`process_checkout` — migraciones `005`, `028`)
1. `createSaleSubmitter` drena primero cualquier cola offline pendiente (presupuesto 1,5 s) y llama `POST /lan/rpc/process_checkout` (timeout 8 s).
2. PostgreSQL valida la sesión de PIN vigente (`session_context`) y comprueba idempotencia por `sale.id` (si ya existe devuelve `already_registered: true` con el mismo número).
3. Agrupa cantidades por producto y bloquea filas de `stock_levels` en orden determinístico (`ORDER BY product_id FOR UPDATE`) para evitar *deadlocks* (bloqueos cruzados) entre cajas.
4. Lee `allow_negative_stock` desde `settings/pdn_business_config_v1` en el servidor (migración `028`). Si falta stock, no es venta offline y no se permite negativo, rechaza con `P0001`.
5. Incrementa `device_counters` (`#A-00001`), inserta en `sales`, inserta líneas `VENTA` en `stock_movements` (el trigger actualiza `stock_levels`), registra `stock_discrepancies` si hubo faltante, emite aviso SSE a todas las cajas y actualiza `pdn_last_online_v1`.

### Flujo 13: Cola de Ventas Sin Conexión (`src/nube/stockService.js`)
- Si hay error de red o sesión de pasaporte offline: verifica que el **permiso de 72 h** (`OFFLINE_LEASE_HOURS`) siga vigente desde `pdn_last_online_v1` y encola la venta en `pdn_sale_queue_v1`.
- Al volver la red, cada minuto o al regresar a la pestaña, `replay()` envía las ventas en orden FIFO con `p_offline = true` (el servidor **nunca** rechaza por falta de stock; crea una discrepancia para el dueño).
- **Cuarentena de errores permanentes**: errores de red/sesión detienen el replay sin perder la cola; errores PostgreSQL clase `22`/`23` (datos corruptos) apartan solo esa venta en `pdn_sale_rejected_v1` para no trabar las demás.

### Flujo 14: Anular una Venta — Con y Sin Conexión (`voidSaleProcessor.js`, `nubeAuthorize.js`, migraciones `029`/`030`)
1. Nunca se borra una venta: se marca `status: 'ANULADA'`.
2. Si el usuario no tiene permiso `SALES_VOID`, solicita autorización mediante **carnet o PIN** de un encargado (con bloqueo exponencial tras 5 fallos) y motivo obligatorio.
3. Bajo `withLock('pos_write_lock')`:
   - Si la venta aún estaba en `pdn_sale_queue_v1` (el servidor nunca la conoció), simplemente se extrae de la cola.
   - Si ya estaba en el servidor y hay conexión con sesión propia, ejecuta `process_void`.
   - Si se autorizó con carnet/PIN (online u offline), calcula una firma criptográfica en memoria `sha256(proof_key:void_id:sale_id)`. Online ejecuta `process_void_authorized`; offline la guarda en `pdn_void_queue_v1` (que sube **después** de la cola de ventas).
4. Devuelve stock exacto usando `stockEffects`, revierte movimientos de cliente y Cashea, registra auditoría `VENTA_ANULADA` con motivo y autorizador, y ofrece **reciclar los productos al carrito** (`RecycleOfferModal`).

### Flujo 15: Apertura de Caja y Aportes (`useCheckoutFlow.js`, `cashDrawerMode.js`, `sharedCashShiftBridge.js`, migración `023`)
- Dos modos configurables (`cash_drawer_mode`):
  - **Separada (`separate`, defecto)**: cada caja lleva su propia gaveta y turno.
  - **Compartida (`shared`)**: todas las cajas comparten una sola gaveta (máximo 1 turno abierto por cuenta, garantizado por índice único parcial y `pg_advisory_xact_lock` en `open_shared_cash_shift`).
- Crea `APERTURA_CAJA` (fondo USD/Bs/COP; no suma como ingreso). Impide aperturas duplicadas (`CAJA-APERTURA-001`). **El turno no se reinicia a medianoche** (`cashShift.js`).
- `APORTE_CAJA` permite ingresar efectivo adicional a la gaveta (requiere permiso `CASH_MANAGE`).

### Flujo 16: Arqueo y Cierre de Caja (`CierreCajaWizard.jsx`, `cajaEsperada.js`, `dailyCloseGenerator.js`, migraciones `023`/`025`)
1. **Paso 1 (Resumen)**: calcula el efectivo esperado por moneda usando `calcularEfectivoEsperado` (misma fórmula que la tarjeta de Inicio y el aviso de gaveta) y garantiza `cobrado + créditos = ventas netas`.
2. **Paso 2 (Conteo físico)**: el cajero cuenta USD, Bs y COP a mano. Soporta **cierre a ciegas** (oculta el esperado hasta confirmar).
3. **Paso 3 (Resultado)**: semáforo por moneda evaluado contra `FINANCIAL_EPSILON`.
4. Al confirmar (con protección anti doble-clic): en modo compartido llama `close_shared_cash_shift`; bajo `withLock('pos_write_lock')` marca `cajaCerrada` en todos los registros del turno, inserta `REGISTRO_CIERRE`, sube a la colección `cash`, genera PDF resumen/detallado o ticket térmico y registra auditoría `CIERRE_CAJA`.
5. El dueño puede ver todas las cajas consolidadas en `DashboardPorCaja.jsx` vía `cash_day_summary`.

### Flujo 17: Inventario, Presentaciones Multinivel, Stock y Fotos en 3 Capas (`ProductsView.jsx`, `presentations.js`, `imageSearchEngine.mjs`)
- **Presentaciones multinivel (1–3 niveles)**: 5 presets (Unidad, Bulto+Unidad, Caja+Unidad, Caja+Paquete+Unidad, Caja+Blíster+Tableta) con nombres, factores y códigos de barras propios por nivel. El stock siempre se almacena en **unidades base** (un bulto de 12 descuenta 12).
- **Gestión de catálogo**: formulario rápido o wizard con borrador persistente, costo + factor de margen, modo `dual_usd`, ajuste masivo de precios, detección de códigos de barras duplicados y nombres similares, fusión de productos duplicados (`duplicateMerge.js`), velocidad de rotación, valoración de inventario y etiquetas térmicas 58/80 mm calibrables (`labelGenerator.js`).
- **Sincronización desacoplada (Ficha vs. Stock)**:
  - La ficha del producto (nombre, precio, foto) viaja por `recordSync` (`push_records_v2` con fusión campo por campo; `strip_ledger_fields` quita el stock).
  - El stock viaja por el libro `stock_movements` (`process_stock_movements`: `AJUSTE`, `CONTEO`, `INICIAL`). `stockWatcher` detecta cambios en pantallas heredadas y `stockMirror` aplica eventos SSE de `stock_levels` sin releer todo. `stockSeed` migra stock inicial con ID determinístico para evitar duplicados.
- **Buscador automático de fotos en 3 capas (`GET /api/search-image`)**:
  1. **Capa 1 (Offline)**: índice local con >1.140 fotos `.webp` en la Caja Principal (con soporte de tildes/`ñ`).
  2. **Capa 2**: catálogo curado en Supabase.
  3. **Capa 3**: web ligera (tiendas, OpenFoodFacts, Bing) validando enlaces activos.
  - Al elegir una foto, se descarga vía `/api/image-proxy` y se guarda con `POST /lan/images` (máx. 2 MB) en `pdn-lan-images/`, quedando disponible para todas las cajas LAN bajo `/lan/images/<archivo>`.

---

## 6. Flujos de Gestión Administrativa y Financiera (Flujos 18–22)

### Flujo 18: Clientes, Fiado, Abonos, Billetera y Cashea (`CustomersView.jsx`, `customerLedgerSync.js`, migración `006`)
- **Libro append-only**: cada fiado (`DEBIT`) o abono/vuelto a billetera (`CREDIT`) es una línea inmutable en `bodega_customer_ledger_v1` → `customer_movements`. El saldo oficial (`customer_balances`) es `saldo = favor − deuda`.
- **Abonos (`COBRO_DEUDA`)**: soportan pago multi-método; si el abono supera la deuda, el excedente pasa automáticamente a **saldo a favor**.
- **Cashea**: registra ventas en `bodega_cashea_ledger_v1` y liquidaciones/remesas (`CasheaRemittanceModal` → `COBRO_CASHEA`).
- **Protecciones**: el servidor impide borrar clientes con saldo distinto de cero (`016`); las cajas omiten sobrescribir el saldo de clientes con movimientos locales aún en cola; incluye herramienta de conciliación y reparación (`pocketReconciliation.js`) y envío de estado de cuenta por WhatsApp.

### Flujo 19: Proveedores y Facturas (`useSupplierManagement.js`, `supplierLedgerSync.js`, migración `020`)
- CRUD de proveedores, registro de facturas con fotos (`invoicePhotos.js`), pagos con asignación a facturas (`supplierAllocation.js`), anulación de pagos y exportación de reportes PDF.
- Las deudas se sincronizan mediante libro append-only (`push_supplier_movements` → `supplier_balances`), evitando que dos cajas pisen la deuda. Solo `dueno` y `administrador` pueden escribir.

### Flujo 20: Nómina Simple (`payrollService.js`, `src/components/Payroll/`)
- Exclusiva del rol `DUENO` (`tab.payroll`) y exige **PIN de administrador** (`nubeAdminPin.js`) en cada operación.
- Gestiona alta/baja de empleados, períodos salariales con sueldo congelado, adelantos, pagos, bonos, descuentos y **mercancía al personal** (descuenta stock).
- Si un movimiento excede el saldo del período, arrastra deuda al siguiente período. Genera `GASTO_INTERNO` (`category: 'nomina'`, `isPayroll: true`, `afectaCaja: true`); si se paga en efectivo exige caja abierta y descuenta gaveta. Solo puede anularse desde Nómina.

### Flujo 21: Gastos Internos, Autoconsumo, Compras y Avances (`gastosInternosService.js`, `merchandisePurchases.js`, `cashAdvance.js`)
- **Gastos internos y autoconsumo**: operan bajo `withLock('pos_write_lock')`; autoconsumo descuenta stock y lo devuelve al anular.
- **Compras de mercancía**: registra fecha, proveedor, monto, moneda y tasa; sincroniza en la colección `purchases`.
- **Avances de efectivo**: entrega efectivo de la gaveta, cobra por pago móvil/punto más comisión, y se refleja automáticamente en efectivo esperado y utilidad.

### Flujo 22: Reportes, Calculadora, Billetera Bancaria y Asistente IA
- **Reportes (`ReportsView.jsx`)**: 4 sub-pestañas (*Métricas*, *Historial*, *Gastos*, *Compras*), filtros de rango (Hoy, Ayer, Semana, Mes, Mes anterior, Personalizado), alcance multi-caja (*Todas las cajas* vs *Esta caja*), utilidad protegida por `REPORTS_PROFIT`, conciliación de cartera y exportación PDF.
- **Calculadora (`CalculatorView.jsx`) y Billetera (`WalletView.jsx`)**: conversión rápida multimoneda y catálogo de cuentas bancarias / Pago Móvil / QR (26 bancos venezolanos).
- **Asistente IA (`AIAssistantWidget.jsx`)**: actualmente oculto (`SHOW_AI_ASSISTANT = false`). Integra modo online (Groq + contexto en vivo del POS) y modo offline determinístico (`deterministicBotEngine.js`) respetando restricciones RBAC.

---

## 7. Flujos de Sincronización, Tasas y Supervisión Remota (Flujos 23–26)

### Flujo 23: Sincronización Multicaja LAN y Nube (`useNubeSync.js`, `recordSync.js`, `realtimeChannel.js`)
- **Colecciones sincronizadas (`SYNCED_KEYS`)**:

| Clave Local (IndexedDB) | Colección Servidor | Dirección y Reglas Especiales |
|---|---|---|
| `bodega_products_v1` | `products` | Bidireccional; sin campos `stock*` (autoridad en `stock_levels`) |
| `bodega_customers_v1` | `customers` | Bidireccional; sin `deuda`/`favor`/`saldo` (autoridad en `customer_balances`) |
| `bodega_suppliers_v1` | `suppliers` | Bidireccional; sin `deuda` (autoridad en `supplier_balances`) |
| `bodega_supplier_invoices_v1` | `supplier_invoices` | Bidireccional |
| `bodega_employees_v1`, `bodega_payroll_entries_v1` | `employees`, `payroll_entries` | Bidireccional (Nómina) |
| `bodega_merchandise_purchases_v1` | `purchases` | Bidireccional |
| `bodega_payment_methods_v1` | `payment_methods` | Bidireccional |
| `bodega_cashea_ledger_v1` | `cashea` | Bidireccional |
| `bodega_pending_holds_v1` | `holds` | Bidireccional (ventas en espera) |
| `abasto_audit_log_v1` | `audit` | Append-only (últimas 400 entradas) |
| `bodega_sales_v1` | `cash` | **Push-only** (salvo caja compartida); máx. 120 días; aligerado (`slimCashRecord`) |
| `pdn_rate_v1`, `pdn_business_config_v1`, `my_categories_v1`, `bodega_accounts_v2` | `settings` | Bidireccional (solo dueño/admin escriben) |

- **Claves estrictamente locales (NUNCA sincronizadas)**: `abasto-auth-storage` (hashes PBKDF2), `abasto-device-session`, `abasto-admin-cred` (`sessionStorage`), `sb-*`, `pdn-member-session`, `pdn_lan_offline_passport_v1`, `pdn_badge_verifiers_v1`, `pda_premium_token`, `pda_license_cache`, `pda_device_id`, `bodega_pending_cart_v1`, y `PROTECTED_KEYS` (`pda_demo_flag_v1`, `bodega_autobackup_v1`, `priceCop_migration_v1`).
- **Ciclo de sync**:
  1. **Push delta**: detecta cambios por hash FNV-1a, sube en lotes de 200 vía `push_records_v2` con `base_version` para **fusión campo por campo (3-way merge)** en servidor (migración `016`). Poison-pills (clases `22`/`23`) van a `pdn_record_rejected_v1`.
  2. **Pull incremental**: consulta por cursor `(updated_at, id)` en páginas de 500 con solapamiento de **60 s**; `staleListGuard.js` impide que una pantalla con lista vieja borre registros nuevos; registros `cajaCerrada` o `ANULADA` jamás retroceden.
  3. **Tiempo real y ahorro de cuota (Egress)**: 4 canales livianos (`account_sync_state` ~100 B, `stock_levels`, `customer_balances`, `supplier_balances`) por SSE (`/lan/events`, keepalive 20 s, backpressure 512 KB) o Supabase Realtime. Con canales activos, el polling de respaldo baja a **5 min**; al desconectar, reintenta con backoff **2 s → 30 s** y resincroniza al reconectar.

### Flujo 24: Tasas de Cambio (`useRates.js`, `api/bcvRatesHelper.js`, `rateSync.js`)
1. Cada 15 min (caché 14 min), consulta en paralelo `/api/rates` (scraping BCV + CriptoYa Binance P2P `ceil(avg)+2` + fallback DolarApi), `ve.dolarapi.com`, `BcvApiClient` y `exchangerate-api` (EUR/COP).
2. Valida rango (`10–5000`), selecciona la **tasa BCV más alta** y dispara `rateDiscrepancyWarning` si la diferencia entre fuentes supera **3%**. Sin internet usa `monitor_rates_v12`.
3. **Difusión multicaja**: dueño/admin publica `settings/pdn_rate_v1` incluyendo `autoRates` (BCV/Euro/USDT) para que cajas LAN sin internet calculen con la misma tasa. Bloqueado hasta `markNubeRateReady()` tras el primer pull para que una caja recién encendida no pise la tasa vigente.

### Flujo 25: Modo Supervisor Local por Wi-Fi (`NubeOwnerDashboard.jsx`, `NubeGate` fase `consulta`)
- El dueño escanea el QR Supervisor o abre `http://IP:47800` en su celular, registra el dispositivo una vez como `consulta` e ingresa con PIN de dueño/administrador (cajeros bloqueados).
- **5 pestañas móviles**: *Resumen* (Hoy, Ventas, Cierres), *Productos* (Catálogo y Por sede), *Clientes* (cartera y abonos), *Proveedores* y *Control* (Cajas, Tasa y Discrepancias de stock).
- Cada mutación (precio, stock, anulación, abono, tasa) escribe en PGlite y dispara SSE instantáneo a todas las cajas.

### Flujo 26: Modo Supervisor por Internet — Puente Cloud (`cloudBridge.mjs` ↔ `cloudSupervisorClient.js`)
- **Activación**: `POST /lan/bridge/setup` → registra el negocio en Supabase Relay (`supabase/lan/001`–`002`) usando `masterSecret` (bcrypt) y entrega código `SUP-XXXXXX` + PIN remoto.
- **Bucle en Caja Principal**: cada **4 s** reclama hasta 20 órdenes (`lan_bridge_claim_commands`, rescata atascadas >60 s), ejecuta en `lanDb.executeSupervisorCommand` (`refresh_snapshot`, `save_product`, `delete_product`, `adjust_stock`, `update_rate`, `void_sale`, `customer_payment`, `resolve_discrepancy`), emite SSE a las cajas, confirma con `lan_bridge_ack_command` (con `pendingAcks` y LRU de 200 para nunca marcar una orden aplicada como fallida) y sube snapshot nuevo (debounce 1,2 s o cada 60 s).
- **Cliente remoto**: alojado en Cloudflare (`preciosaldia-lan-supervisor`), con **Optimistic Overlay** (refleja cambios al instante durante 120 s hasta que el snapshot confirme) y backoff exponencial en login.
- *(Nota: el sistema conserva en el código una arquitectura previa de Supervisor P2P sobre `sync_documents`/`supervisor_commands` para el modo Bodega clásico, la cual permanece apagada cuando `VITE_LAN_MODE=true`.)*

---

## 8. Flujos de Respaldo, Reinicio, Licencias, Actualizaciones y BD (Flujos 27–31)

### Flujo 27: Respaldos, Restauración y Triple-Lock Vault (`lanServer.mjs`, `storageService.js`, `importBackup.js`)
- **Respaldo automático en Caja Principal**: cada 30 min (solo si hubo cambios), exporta snapshot JSON (20 tablas + auth + verificadores + hasta 20 MB de fotos en base64) con escritura atómica `.tmp` → `rename`. Retención: **14 más recientes + 1 diario por 30 días**.
- **Restauración segura (`POST /lan/backup/restore`)**: carga todo en una transacción, ejecuta `nube_private.verify_invariants()` (si stock/saldos/ventas no cuadran hace rollback total), incrementa `reset_epoch` y notifica a las cajas para resync limpio.
- **Importación desde Bodega clásico (`importBackup.js`)**: solo dueño/admin; sube stock como `CONTEO` y saldos heredados como `SALDO_INICIAL_MIGRADO`.
- **Protección local Triple-Lock Vault (`storageService.js`)**: (1) **Circuit Breaker** en `bodega_products_v1` bloquea reducciones a <10% en catálogos >5 ítems; (2) **Shadow Snapshots** antes de sobrescribir; (3) cola de reintentos ante `QuotaExceededError`.

### Flujo 28: Zona de Peligro y Reinicio de Fábrica (`accountReset.js`, migración `014`)
- Exige rol `dueno`, autenticación explícita y confirmación literal `'REINICIAR'`.
- En servidor (`reset_account`): bloquea la cuenta, cierra todas las sesiones de empleados, archiva todos los datos en `nube_private.account_reset_archive`, borra datos operativos (preserva cuenta, licencia, sedes, equipos, empleados/PINs, métodos de pago y tasa), sube `reset_epoch` y emite `collection='reset'`.
- **Protección offline (`guardReset`)**: cualquier caja que estuvo desconectada compara `reset_epoch` **antes** de subir sus colas o autenticar; si subió, vacía IndexedDB y colas locales evitando que datos viejos resuciten.

### Flujo 29: Licenciamiento Offline RSA y Multi-Caja (`nubeLicense.js`, `lanDb.mjs`, `tokenCrypto.js`)
- Al crear negocio inicia licencia de prueba (`account_licenses`: `max_cajas`, `max_sedes`, `expires_at`).
- **Activación sin internet (`POST /lan/license/apply`)**: recibe token `datos.firma` emitido por la Estación Maestra, verifica firma **RSA-SHA256** contra la clave pública fija embebida, valida coincidencia de `accountId`/`lanId` y vencimiento (o `perpetual: true`), actualiza `account_licenses` y notifica a todas las cajas por SSE.
- En modo Bodega clásico, `useSecurity.jsx` soporta período de prueba (`demo3`/`demo7`) y mensualidad con **5 días de gracia** (`MONTHLY_GRACE_DAYS`).

### Flujo 30: Actualizaciones (`desktop/updater.js`, `LanUpdateBanner.jsx`, `UpdateBanner.jsx`)
- **Escritorio Windows**: `electron-updater` consulta GitHub Releases a los 8 s de iniciar y luego cada 15 min (silencia errores sin internet). Al pulsar *Instalar ahora*, detiene el servidor LAN ejecutando `CHECKPOINT` en PGlite, instala y reinicia.
- **Web/PWA**: Service Worker revisa cada 30 min y muestra `UpdateBanner`. `LAN_PROTOCOL_VERSION` impide que cajas desactualizadas escriban formatos incompatibles.

### Flujo 31: Modelo de Base de Datos (Tablas y Políticas RLS)

| Grupo | Tablas (`public` / `nube_private` / `lan_auth`) | Propósito y Seguridad (RLS) |
|---|---|---|
| **Identidad y Licencia** | `accounts`, `account_licenses`, `sedes`, `account_members`, `account_devices`, `member_sessions`, `member_badges`, `nube_settings` | Aislamiento estricto por `nube_private.my_account_id()`. `pin_hash` oculto por column-level grant; `member_sessions` y `member_badges` sin acceso directo PostgREST. |
| **Catálogo y Sync** | `account_records`, `account_record_history`, `account_sync_state` | Almacén JSONB versionado (≤100 KB/fila) con 3-way merge y avisos Realtime de ~100 B. |
| **Libros Financieros (Append-Only)** | `stock_movements`, `stock_levels`, `stock_discrepancies`, `sales`, `device_counters`, `customer_movements`, `customer_balances`, `supplier_movements`, `supplier_balances` | Triggers impiden `UPDATE`/`DELETE` en los libros de movimientos; triggers actualizan saldos y stock automáticamente bajo locks `FOR UPDATE`. |
| **Caja Compartida** | `shared_cash_shifts` | Índice único parcial `WHERE status='open'` (máx. 1 turno abierto por cuenta) + `pg_advisory_xact_lock`. |
| **Archivo Privado** | `nube_private.account_resets`, `nube_private.account_reset_archive` | Esquema no expuesto por PostgREST; respaldo íntegro previo a cada reinicio de cuenta. |
| **Auth Local LAN** | `lan_auth.applied_migrations`, `owner_credentials`, `sessions`, `pairing_codes`, `offline_pin_verifiers`, `meta` | Emulación local de Auth/RLS en PGlite, sesiones con expiración diferenciada (30 min dueño, 15 min pairing) y verificadores offline. |
| **Puente Internet** | `lan_cloud_accounts`, `lan_cloud_snapshots`, `lan_supervisor_sessions`, `lan_supervisor_commands` | `REVOKE ALL` para clientes; acceso exclusivo vía RPCs `SECURITY DEFINER` con backoff y rescate de órdenes >60 s. |

---

## 9. Calidad, Pruebas Automatizadas y Hallazgos Detectados

### 9.1 Cobertura y Candados de Calidad
- **382 archivos de prueba**: 359 pruebas unitarias/integración Vitest (270 en raíz, 44 en `tests/nube/`, 10 de SQL real en PGlite en `tests/nube/sql/`, 32 de red/caos LAN en `tests/lan/`, 3 de dashboard) + 23 pruebas E2E con Playwright (`tests/e2e/` y `tests/e2e-offline/`).
- **Git Hooks (`githooks/`)**:
  - `pre-commit`: corre `docs-check.mjs --staged --strict`, `eslint` sobre archivos staged y `tsc --noEmit`.
  - `pre-push`: ejecuta la suite E2E móvil de checkout (`test:e2e:checkout`, 11 casos).
- **Scripts de mantenimiento**: `scripts/docs-check.mjs`, `scripts/backupSupabaseProject.mjs` y `scripts/compareSupabaseSchemas.mjs` (detecta drift entre producción y staging).

### 9.2 Hallazgos Importantes Detectados (Auditoría Código vs. Documentación)

1. **Validación de códigos en Supabase (`ERR-034`, resuelto 2026-12-03):** `public.verify_activation_code` en producción (`sodgzkablshladvbtnes`) tenía la versión vieja de `db_estacion_maestra_setup.sql` que ignoraba `p_code`. Fue corregida en vivo con `supabase/migrations/20261203_verify_activation_code_hardening.sql` (normalizando guiones/`O`→`0` sobre `public.licenses`) y el script obsoleto fue archivado en `docs/archivo/sql-historico/db_estacion_maestra_setup.sql`.
2. **Carpeta Android (`capacitor.config.json`) y Asistente IA (`AIAssistantWidget.jsx`)**: Capacitor está configurado pero el directorio nativo `android/` no existe aún en el repositorio; el Asistente IA está implementado (online + offline) pero desactivado mediante `SHOW_AI_ASSISTANT = false`.
