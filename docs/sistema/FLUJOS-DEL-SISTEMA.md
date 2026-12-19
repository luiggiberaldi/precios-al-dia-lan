# Diagramas de flujo del sistema — Precios al Día LAN

> Revisado 2026-12-15 leyendo el código (no con clics en pantalla). Cada diagrama dice de qué archivos sale. Si un diagrama no coincide con el código, es un error de documentación: anótalo en [ERRORES.md](../ERRORES.md) y corrígelo aquí.
>
> Los diagramas están en **Mermaid** (dibujos escritos como texto). GitHub y VS Code (con la extensión «Markdown Preview Mermaid Support») los muestran como dibujos.

## Cómo leer los diagramas

| Forma | Significa |
|---|---|
| Rectángulo | Un paso que hace el sistema |
| Rombo `{ }` | Una pregunta: el camino se divide según la respuesta |
| Óvalo `([ ])` | Inicio o fin del flujo |
| Cilindro `[( )]` | Donde se guardan datos (base de datos, almacén del equipo) |
| Flecha punteada | Algo que pasa en segundo plano o después |
| Caja roja | Rechazo o error mostrado al usuario |
| Caja verde | Resultado correcto |

## Índice

1. [Mapa general: quién habla con quién](#1-mapa-general-quién-habla-con-quién)
2. [Arranque de la aplicación](#2-arranque-de-la-aplicación)
3. [Arranque del programa de escritorio (Electron)](#3-arranque-del-programa-de-escritorio-electron)
4. [Primera configuración: qué papel tiene esta PC](#4-primera-configuración-qué-papel-tiene-esta-pc)
5. [La puerta de acceso (NubeGate): todas sus fases](#5-la-puerta-de-acceso-nubegate-todas-sus-fases)
6. [Crear el negocio y registrar la Caja Principal](#6-crear-el-negocio-y-registrar-la-caja-principal)
7. [Vincular una caja adicional (código de 6 dígitos o QR)](#7-vincular-una-caja-adicional-código-de-6-dígitos-o-qr)
8. [Entrar con PIN, con o sin conexión (pasaporte de 72 h)](#8-entrar-con-pin-con-o-sin-conexión-pasaporte-de-72-h)
9. [Roles y pantallas permitidas](#9-roles-y-pantallas-permitidas)
10. [Venta completa: de la cesta al recibo](#10-venta-completa-de-la-cesta-al-recibo)
11. [La venta en el servidor (process_checkout)](#11-la-venta-en-el-servidor-process_checkout)
12. [Cola de ventas sin conexión](#12-cola-de-ventas-sin-conexión)
13. [Anular una venta](#13-anular-una-venta)
14. [Abrir caja (separada o compartida)](#14-abrir-caja-separada-o-compartida)
15. [Cerrar caja](#15-cerrar-caja)
16. [Clientes: fiado, abono y saldo a favor](#16-clientes-fiado-abono-y-saldo-a-favor)
17. [Inventario: productos y stock](#17-inventario-productos-y-stock)
18. [Sincronización entre cajas](#18-sincronización-entre-cajas)
19. [Tasa de cambio](#19-tasa-de-cambio)
20. [Proveedores, nómina, gastos internos y compras](#20-proveedores-nómina-gastos-internos-y-compras)
21. [Modo Supervisor dentro del local (Wi-Fi)](#21-modo-supervisor-dentro-del-local-wi-fi)
22. [Modo Supervisor por internet (puente)](#22-modo-supervisor-por-internet-puente)
23. [Vigilancia de la sesión: expulsiones y cambios en vivo](#23-vigilancia-de-la-sesión-expulsiones-y-cambios-en-vivo)
24. [Cerrar sesión](#24-cerrar-sesión)
25. [Respaldos y restauración](#25-respaldos-y-restauración)
26. [Reinicio de fábrica de la cuenta](#26-reinicio-de-fábrica-de-la-cuenta)
27. [Licencia](#27-licencia)
28. [Actualizaciones](#28-actualizaciones)
29. [Búsqueda de fotos de producto (3 capas)](#29-búsqueda-de-fotos-de-producto-3-capas)

---

## 1. Mapa general: quién habla con quién

**La idea:** la Caja Principal es como la **oficina central de la tienda**: guarda el cuaderno oficial (la base de datos). Las demás cajas son **mostradores** que trabajan con su propia libreta y le copian todo a la oficina por el cable de la red local (el router). Internet solo hace falta para que el dueño mire desde fuera del local.

```mermaid
flowchart LR
    subgraph LOCAL["Red local del negocio (router Wi-Fi o cable)"]
        direction LR
        subgraph PRINCIPAL["PC Caja Principal (Windows)"]
            direction TB
            EM["Electron<br/>desktop/main.js"]
            SRV["Servidor LAN<br/>desktop/server/lanServer.mjs<br/>puerto 47800 HTTP + SSE"]
            UDP["Descubrimiento UDP<br/>puerto 47801"]
            DB[("Base local PGlite<br/>desktop/server/lanDb.mjs<br/>mismas migraciones que la nube")]
            IMG[("Fotos<br/>pdn-lan-images")]
            BAK[("Respaldos en disco<br/>pdn-lan-backups<br/>14 recientes + 1 por día, 30 días")]
            BR["Puente a internet<br/>desktop/server/cloudBridge.mjs"]
            UIP["App React<br/>dist/ en ventana Electron"]
            EM --> SRV
            SRV --> DB
            SRV --> IMG
            SRV --> BAK
            SRV --> UDP
            SRV --> BR
            UIP -->|"lanClient.js"| SRV
        end
        CAJAB["PC Caja adicional<br/>App React en Electron<br/>IndexedDB propia"]
        SUPL["Celular o PC del dueño<br/>navegador en http://IP:47800<br/>equipo de consulta"]
        CAJAB -->|"HTTP /lan/query /lan/rpc<br/>SSE /lan/events"| SRV
        SUPL -->|"HTTP + SSE"| SRV
    end
    subgraph NUBE["Internet"]
        RELAY[("Supabase relay<br/>supabase/lan/001 y 002<br/>resúmenes y órdenes")]
        API["Funciones web<br/>api/rates.js tasas BCV<br/>api/search-image.js"]
        GH["GitHub Releases<br/>instaladores nuevos"]
    end
    SUPI["Celular del dueño fuera del local<br/>cloudSupervisorClient.js"]
    BR <-->|"cada 4 s reclama órdenes<br/>sube resumen"| RELAY
    SUPI <-->|"lee resumen<br/>encola órdenes"| RELAY
    UIP -.->|"si hay internet"| API
    EM -.->|"busca actualización"| GH
```

**Piezas clave:**

| Pieza | Archivo | Qué hace |
|---|---|---|
| App React | `src/main.jsx`, `src/App.jsx` | La misma app para todas las cajas y el Supervisor |
| Puerta de acceso | `src/nube/NubeGate.jsx` | Decide si el equipo está registrado, quién entra y con qué PIN |
| Cliente LAN | `src/lan/lanClient.js` | Imita a Supabase (`.from()`, `.rpc()`, `.channel()`) pero habla con la Caja Principal |
| Servidor LAN | `desktop/server/lanServer.mjs` | Atiende HTTP, avisos en vivo (SSE) y descubrimiento UDP |
| Base local | `desktop/server/lanDb.mjs` | Postgres en un archivo (PGlite) con las migraciones de `supabase/nube/migrations/` |
| Copia local de cada caja | `src/utils/storageService.js` | IndexedDB: `bodega_sales_v1`, `bodega_products_v1`, `bodega_customers_v1`… |
| Sincronizador | `src/nube/useNubeSync.js`, `src/nube/recordSync.js` | Sube y baja cambios registro por registro |

> **Nota sobre el Supervisor «viejo» de Bodega** (`useRemoteCommands`, `useCloudSync`, `sync_documents`): en esta edición queda **apagado**, porque `isNubeAccountsEnabled()` es verdadero cuando `VITE_LAN_MODE=true` y `App.jsx` les pasa `deviceId = null`. El Supervisor de la edición LAN es el de las secciones [21](#21-modo-supervisor-dentro-del-local-wi-fi) y [22](#22-modo-supervisor-por-internet-puente).

---

## 2. Arranque de la aplicación

**Archivos:** `src/main.jsx`, `src/App.jsx`, `src/nube/NubeSplash.jsx`, `src/nube/NubeGate.jsx`.

```mermaid
flowchart TD
    A(["Se abre la app<br/>ventana Electron o navegador"]) --> B{"¿Protocolo file://?<br/>app empaquetada"}
    B -->|"Sí"| B1["Desvía fetch('/api/...')<br/>a VITE_API_URL o Vercel"]
    B -->|"No"| C
    B1 --> C["Pide almacenamiento persistente<br/>navigator.storage.persist()"]
    C --> D["Registra Service Worker PWA<br/>revisa versión nueva cada 30 min"]
    D --> E["Escucha errores de módulos viejos<br/>vite:preloadError: recarga máx. 1 vez cada 8 s"]
    E --> F["Migra teléfono del negocio<br/>a localStorage"]
    F --> G["Monta React:<br/>ToastProvider, SecurityProvider, AppRouter"]
    G --> H{"¿Enlace de recuperación<br/>de contraseña en la URL?<br/>solo sin modo Nube"}
    H -->|"Sí"| H1["ResetPasswordView"]
    H -->|"No"| I{"isNubeAccountsEnabled()<br/>VITE_NUBE_ACCOUNTS o VITE_LAN_MODE"}
    I -->|"No: Bodega clásica"| APP
    I -->|"Sí: edición LAN"| J["Fuerza tema claro"]
    J --> K["NubeSplash: animación del logo"]
    K --> L["NubeGate: puerta de acceso<br/>ver sección 5"]
    L -->|"fase listo"| APP["App.jsx"]
    APP --> M{"¿pda_pairing_mode = monitor?"}
    M -->|"Sí"| M1["OwnerMonitorView<br/>vista del dueño heredada"]
    M -->|"No"| N["Arranca servicios de fondo"]
    N --> N1["useOfflineQueue: ¿hay red?"]
    N --> N2["useAutoBackup: copia local"]
    N --> N3["useRates: tasas cada 15 min"]
    N --> N4["useAutoLock: bloqueo por inactividad"]
    N --> N5["purgeOldEntries: limpia auditoría vieja"]
    N --> N6["maybeRunPackagingFixMigration<br/>corrige empaques una sola vez"]
    N1 & N2 & N3 & N4 & N5 & N6 --> O["Proveedores de datos:<br/>RateProvider, CartProvider, ProductProvider"]
    O --> P{"¿Login activo y<br/>sin usuario?"}
    P -->|"Sí"| P1["LockScreen"]
    P -->|"No"| Q["Abre la pestaña inicial<br/>según el rol: defaultTabForUser"]
    Q --> R(["App lista: Inicio, Vender,<br/>Inventario, Gestión, Reportes, Ajustes"])
```

---

## 3. Arranque del programa de escritorio (Electron)

**Archivos:** `desktop/main.js`, `desktop/preload.js`, `desktop/updater.js`, `desktop/server/lanServer.mjs`.

**La idea:** como un **local con una sola llave**: si ya hay una ventana abierta, la segunda no abre, solo trae la primera al frente.

```mermaid
flowchart TD
    A(["Doble clic en el programa"]) --> B{"requestSingleInstanceLock()<br/>¿ya hay otra abierta?"}
    B -->|"Sí"| B1["Cierra esta copia y<br/>trae la ventana abierta al frente"]
    B -->|"No"| C["Crea el actualizador<br/>electron-updater"]
    C --> D["Registra canales IPC:<br/>lan:getConfig, lan:setMasterMode,<br/>lan:setClientMode, lan:discoverServers,<br/>lan:exportBackupNow, lan:repairFirewall,<br/>app:checkForUpdates..."]
    D --> E["Lee lan-desktop-config.json<br/>role, serverUrl, port"]
    E --> F{"role"}
    F -->|"master"| G["startMasterServer(47800)"]
    F -->|"client o vacío"| W
    G --> G1["createLanDb: abre PGlite en pdn-lan-db"]
    G1 --> G2["Aplica migraciones 0NN_*.sql<br/>que falten"]
    G2 --> G3["Crea lan_id único<br/>LAN-XXXXXXXXXXXX"]
    G3 --> G4["Abre HTTP + SSE en 0.0.0.0:47800<br/>y UDP 47801"]
    G4 --> G5["Inicia el puente a internet<br/>si estaba configurado"]
    G5 --> G6["Cada 30 min: respaldo en disco<br/>solo si hubo cambios"]
    G6 --> W["Crea la ventana y carga dist/index.html"]
    W --> X["Programa revisiones de actualización"]
    X --> Y(["La app React arranca: sección 2"])
    Z(["Cerrar programa"]) --> Z1{"¿Servidor encendido?"}
    Z1 -->|"Sí"| Z2["Detiene servidor:<br/>CHECKPOINT y cierra la base"]
    Z1 -->|"No"| Z3["Sale"]
    Z2 --> Z3
```

**Durabilidad de la base:** PGlite escribe sin `fsync`; por eso `desktop/server/lanDb.mjs` hace `CHECKPOINT` (pasar a limpio en disco) cada **10 cambios** o tras **30 s** sin actividad. Todas las operaciones entran en **fila india** (una cola), porque PGlite atiende una sola cosa a la vez.

---

## 4. Primera configuración: qué papel tiene esta PC

**Archivos:** `src/lan/LanSetupScreen.jsx`, `src/lan/lanConfig.js`, `src/lan/lanClient.js` (`probeLanServer`), `desktop/server/lanServer.mjs` (`discoverLanServers`).

```mermaid
flowchart TD
    A(["NubeGate sin dirección de servidor"]) --> B{"¿Corre en Electron?"}
    B -->|"No: navegador"| B1{"¿La URL ya es la de<br/>una Caja Principal?<br/>IP local o .local en 47800"}
    B1 -->|"Sí"| OK
    B1 -->|"No"| B2{"¿URL con ?supervisor=cloud?"}
    B2 -->|"Sí"| CLOUD
    B2 -->|"No"| CONN
    B -->|"Sí"| R["Pantalla: ¿Qué es esta PC?"]
    R -->|"Caja Principal (Servidor)"| M1["electronLan.setMasterMode(47800)"]
    M1 --> M2["Electron arranca el servidor<br/>sección 3, rama master"]
    M2 --> M3["Guarda role=master y<br/>serverUrl=http://127.0.0.1:47800"]
    M3 --> M4["Opcional: regla de Firewall de Windows<br/>windows-firewall-rule.ps1"]
    M4 --> OK
    R -->|"Caja adicional"| CONN["Pantalla Conectar"]
    R -->|"Supervisor por internet"| CLOUD
    CONN --> D1["Busca automáticamente en la red:<br/>difusión UDP PDN_LAN_DISCOVER_V1<br/>espera 1,6 s"]
    D1 --> D2{"¿Encontró Cajas Principales?"}
    D2 -->|"Sí"| D3["Muestra la lista con IP y nombre"]
    D2 -->|"No"| D4["Escribir IP a mano<br/>ej. 192.168.1.50:47800"]
    D3 --> P
    D4 --> P["probeLanServer: GET /lan/health<br/>con tiempo límite"]
    P --> P1{"¿Responde ok y misma<br/>versión de protocolo?"}
    P1 -->|"No"| P2["Error: no responde o<br/>versión distinta: actualiza la app"]
    P2 --> CONN
    P1 -->|"Sí"| P3["setClientMode(serverUrl)<br/>guarda role=client y lan_id"]
    P3 --> OK(["Dirección lista: NubeGate.refresh()<br/>sección 5"])
    CLOUD["Formulario Supervisor:<br/>URL y llave de Supabase,<br/>código SUP-XXXXXX y PIN"] --> C1["lan_supervisor_login"]
    C1 --> C2{"¿Correcto?"}
    C2 -->|"No"| C3["Error y espera creciente<br/>tras varios fallos"]
    C2 -->|"Sí"| C4(["Panel del dueño remoto<br/>sección 22"])
```

**Si la Caja Principal cambia de IP** (el router le dio otra): tras varios fallos de red seguidos, `lanClient.js` vuelve a buscar por UDP un servidor con **el mismo `lan_id`** y se reconecta solo (como reconocer a la misma persona aunque se haya mudado de casa).

---

## 5. La puerta de acceso (NubeGate): todas sus fases

**Archivo:** `src/nube/NubeGate.jsx`. Cada caja pasa por aquí antes de ver la app.

```mermaid
stateDiagram-v2
    [*] --> sin_direccion: modo LAN sin URL de servidor
    [*] --> cargando: hay URL o modo Nube
    state "Sin dirección (LanSetupScreen)" as sin_direccion
    state "cargando" as cargando
    state "error" as error
    state "crear-cuenta" as crear_cuenta
    state "sin-registrar" as sin_registrar
    state "registrar" as registrar
    state "elegir (¿quién opera?)" as elegir
    state "listo (app abierta)" as listo
    state "consulta (panel del dueño)" as consulta
    state "dueno-administrar" as dueno_administrar
    state "administrar (Equipos y empleados)" as administrar

    sin_direccion --> cargando: elige rol o conecta
    sin_direccion --> supervisor_internet: entra por internet
    state "Supervisor por internet" as supervisor_internet

    cargando --> crear_cuenta: Caja Principal sin negocio
    cargando --> sin_registrar: equipo sin registrar
    cargando --> listo: sesión de PIN guardada y viva
    cargando --> consulta: sesión viva en equipo de consulta
    cargando --> elegir: equipo registrado sin sesión
    cargando --> elegir: sin red pero pasaporte válido
    cargando --> error: sin red y sin pasaporte

    error --> cargando: Reintentar

    crear_cuenta --> registrar: negocio creado
    sin_registrar --> crear_cuenta: dueño sin negocio
    sin_registrar --> registrar: dueño entra o canjea código
    registrar --> elegir: equipo registrado como caja
    registrar --> sin_registrar: Volver

    elegir --> listo: PIN correcto en caja
    elegir --> consulta: PIN de dueño o admin en equipo de consulta
    elegir --> administrar: PIN del dueño en Equipos y empleados
    elegir --> dueno_administrar: olvidó PIN: correo y clave
    dueno_administrar --> administrar: dueño confirmado
    dueno_administrar --> elegir: Volver
    administrar --> elegir: cerrar panel

    listo --> elegir: cerrar sesión o PIN cambiado en otra caja
    listo --> sin_registrar: el dueño quitó este equipo
    consulta --> elegir: salir
```

**Qué se revisa en `refresh()` (paso a paso):**

```mermaid
flowchart TD
    A(["refresh()"]) --> B["ensureDeviceSession:<br/>sesión propia del equipo<br/>POST /lan/auth/device si no hay"]
    B --> C["getDeviceStatus:<br/>equipo, cuenta, sedes, licencia"]
    C -->|"error de red"| N1{"¿Modo LAN y pasaporte<br/>sin conexión vigente?"}
    N1 -->|"No"| N2["fase error"]
    N1 -->|"Sí"| N3["Usa datos del pasaporte<br/>modo sin conexión"]
    N3 --> N4{"¿Sesión guardada de un<br/>empleado del pasaporte?"}
    N4 -->|"Sí"| LISTO
    N4 -->|"No"| ELEGIR
    C --> D{"¿Equipo registrado?"}
    D -->|"No"| D1["Borra pasaporte"]
    D1 --> D2{"¿Caja Principal sin<br/>negocio creado?"}
    D2 -->|"Sí"| CREAR["fase crear-cuenta"]
    D2 -->|"No"| SINREG["fase sin-registrar"]
    D -->|"Sí"| E["Descarga pasaporte nuevo<br/>en segundo plano"]
    E --> F{"guardReset:<br/>¿el dueño reinició la cuenta?"}
    F -->|"Sí"| F1["Vacía el equipo y recarga<br/>sección 26"]
    F -->|"No"| G{"¿Sesión de PIN guardada?"}
    G -->|"No"| H["listMembers"]
    H --> ELEGIR["fase elegir"]
    G -->|"Sí, era sin conexión"| G1["Intenta loginWithPin real<br/>con el PIN en memoria"]
    G1 -->|"ok"| LISTO
    G -->|"Sí"| G2["checkMemberSession(token)"]
    G2 -->|"viva y equipo de consulta"| CONS["fase consulta"]
    G2 -->|"viva"| LISTO["applyToAuthStore<br/>fase listo"]
    G2 -->|"vencida"| G3["Borra sesión"]
    G3 --> H
```

---

## 6. Crear el negocio y registrar la Caja Principal

**Archivos:** `src/nube/NubeGate.jsx` (`handleCreateAccount`), `src/nube/accountService.js`, `src/nube/NubeScreens.jsx`, `desktop/server/lanServer.mjs` (`/lan/auth/owner/signup`, `/lan/auth/local-owner`), RPC `create_account`, `register_device`, `upsert_member` (`supabase/nube/migrations/001…`).

```mermaid
sequenceDiagram
    autonumber
    actor D as Dueño
    participant G as NubeGate
    participant C as lanClient
    participant S as Servidor LAN
    participant B as Base PGlite
    D->>G: Primera vez en la Caja Principal
    G->>C: health()
    C->>S: GET /lan/health
    S-->>G: hasAccount = false
    G->>D: Pantalla Crear cuenta (sin correo obligatorio)
    D->>G: Nombre del negocio, clave y PIN del dueño
    G->>C: alta del dueño (sesión temporal, no se guarda)
    C->>S: POST /lan/auth/owner/signup o local-owner
    S->>B: crea usuario dueño con clave cifrada (scrypt)
    G->>C: rpc create_account
    C->>S: POST /lan/rpc/create_account
    S->>B: accounts, sede principal, licencia de prueba, dueño en account_members
    G->>D: Pantalla Registrar equipo
    D->>G: Este equipo es Caja (letra A) o Consulta
    G->>C: rpc register_device
    S->>B: account_devices con caja_letter A
    Note over B: La licencia limita cuántas cajas se registran (max_cajas)
    G->>G: Cierra la sesión temporal del dueño
    G->>D: Selector ¿Quién está operando?
```

**Reglas del PIN** (`012_cajero_pin_4_o_sin_pin.sql`, `024_rbac_roles_permisos.sql`): dueño, administrador e inventario usan PIN de **6 a 32 dígitos** y nunca `000000`; solo el **cajero** puede tener PIN de 4 dígitos o entrar sin PIN.

---

## 7. Vincular una caja adicional (código de 6 dígitos o QR)

**Archivos:** `src/lan/LanPairingModal.jsx`, `src/nube/NubeGate.jsx` (`handleClaimPairingCode`), `desktop/server/lanDb.mjs` (`createPairingCode`, `claimPairingCode`), rutas `/lan/pairing/code` y `/lan/pairing/claim`.

**La idea:** como **dar una llave de un solo uso**: la Caja Principal entrega un número de 6 dígitos que sirve una vez y caduca en 10 minutos.

```mermaid
sequenceDiagram
    autonumber
    actor D as Dueño
    participant P as Caja Principal (app)
    participant S as Servidor LAN
    participant B as Base PGlite
    participant N as Caja nueva
    D->>P: Equipos y empleados, Conectar caja
    P->>S: POST /lan/pairing/code
    S->>B: pairing_codes(código aleatorio, expira en 10 min)
    S-->>P: código 123456 y URLs del servidor
    P->>D: Muestra código, QR de caja y QR Supervisor móvil (?supervisor=1)
    N->>N: Configuración: Caja adicional (sección 4)
    N->>S: POST /lan/pairing/claim con el código
    S->>S: ¿este equipo está bloqueado?<br/>5 fallos seguidos: espera 30 s hasta 15 min
    S->>B: ¿existe, no usado y no vencido?
    alt código válido
        B-->>S: marca used_at en este y en todos los códigos vivos
        S-->>N: sesión de vinculación del dueño (15 min fijos)
        N->>S: rpc register_device (Caja B)
        S->>B: account_devices caja_letter B
        S-->>N: equipo registrado
        N->>N: Selector de empleado
    else vencido, usado o inexistente
        S->>S: suma un fallo, a los 20 en total anula todos los códigos vivos
        S-->>N: error: pide un código nuevo
    end
```

Si el dueño está presente, también puede registrar la caja nueva entrando con su correo y clave en la pantalla «Registra este equipo» (fase `sin-registrar`).

---

## 8. Entrar con PIN, con o sin conexión (pasaporte de 72 h)

**Archivos:** `src/nube/NubeGate.jsx`, `src/lan/offlinePassport.js`, `src/components/security/LoginPinModal.jsx`, RPC `member_login_pin`, ruta `/lan/device/offline-passport`.

**La idea:** el **pasaporte** es como un **carnet de empleado plastificado** que la caja guarda: si la oficina central (Caja Principal) está cerrada, la caja igual reconoce al empleado por su PIN durante 72 horas. Nunca guarda el PIN, solo una «huella» de él.

```mermaid
flowchart TD
    A(["Selector: ¿Quién está operando?"]) --> B{"¿Se escaneó un carnet<br/>con código de barras?"}
    B -->|"Sí"| B1["findMemberIdByBadge:<br/>elige al empleado"]
    B -->|"No"| B2["Toca su nombre"]
    B1 & B2 --> C{"¿Cajero sin PIN?"}
    C -->|"Sí"| LOGIN
    C -->|"No"| D["Escribe el PIN"]
    D --> LOGIN{"¿Modo sin conexión?"}
    LOGIN -->|"No"| E["rpc member_login_pin"]
    E --> E1{"Respuesta del servidor"}
    E1 -->|"PIN correcto"| E2["Guarda sesión con token<br/>saveMemberSession"]
    E1 -->|"PIN incorrecto"| E3["Error; tras 5 fallos<br/>espera creciente"]
    E1 -->|"Error de red"| OFF
    LOGIN -->|"Sí"| OFF["verifyOfflinePin con el pasaporte"]
    OFF --> O1{"¿Pasaporte vigente?<br/>menos de 72 h"}
    O1 -->|"No"| O2["Error: tu permiso sin conexión<br/>venció, conéctate con la Caja Principal"]
    O1 -->|"Sí"| O3{"¿Empleado bloqueado<br/>por intentos?"}
    O3 -->|"Sí"| O4["Espera N segundos"]
    O3 -->|"No"| OD{"¿Es el dueño?"}
    OD -->|"Sí"| OD1["Error: el dueño entra sin conexión<br/>solo en la Caja Principal"]
    OD -->|"No"| O5{"¿Huella del PIN coincide?<br/>SHA-256 con sal, 20.000 vueltas"}
    O5 -->|"No"| O6["Suma fallo: a los 5 fallos<br/>bloqueo 30 s, luego 1 min, 2 min...<br/>máximo 15 min"]
    O5 -->|"Sí"| O7["Sesión sin conexión<br/>PIN guardado solo en memoria"]
    E2 --> F{"¿Equipo de consulta?"}
    O7 --> F
    F -->|"Sí"| F1(["Panel del dueño: sección 21"])
    F -->|"No"| F2["applyToAuthStore:<br/>id, nombre, rol"]
    F2 --> G(["App abierta como ese empleado"])
    O7 -.->|"cada 15 s y al volver la red"| U["runOfflineProbeUpgrade:<br/>¿responde /lan/health?"]
    U -.->|"Sí"| U1["loginWithPin real con el PIN en memoria<br/>pasa a sesión normal y baja pasaporte nuevo"]
```

**Cuándo se renueva el pasaporte:** al entrar, cada 30 minutos y cada vez que cambian empleados, licencia o sedes (aviso en vivo).

---

## 9. Roles y pantallas permitidas

**Archivos:** `src/security/permissions.js`, `src/app/roleTabs.js`, `src/security/rbacConfig.js`, `supabase/nube/migrations/024_rbac_roles_permisos.sql` y `026_…`.

**Paquetes de rol (CASO-012):** el dueño crea variantes con nombre de un rol, con permisos extra o quitados (ej.: «Cajero de confianza» = Cajero + anular). Las elige al crear o editar un empleado. Para cada permiso, el que manda es el primero de esta lista: dueño (todo), excepción del empleado, paquete (si su rol coincide), matriz del rol, matriz de fábrica. Al anular, el servidor aplica la misma regla (`member_has_permission`, migración 030).

```mermaid
flowchart LR
    subgraph ROLES["Rol del empleado"]
        R1["Dueño<br/>DUENO / dueno"]
        R2["Encargado<br/>ENCARGADO / administrador"]
        R3["Inventario<br/>INVENTARIO / inventario"]
        R4["Cajero<br/>CAJERO / cajero"]
    end
    subgraph TABS["Pantallas"]
        T1["Inicio"]
        T2["Vender"]
        T3["Inventario"]
        T4["Gestión: Clientes"]
        T5["Gestión: Proveedores"]
        T6["Gestión: Nómina"]
        T7["Reportes"]
        T8["Ajustes"]
    end
    R1 --> T1 & T2 & T3 & T4 & T5 & T6 & T7 & T8
    R2 --> T1 & T2 & T3 & T4 & T5 & T7 & T8
    R3 --> T3 & T5
    R4 --> T1 & T2 & T3 & T4
```

```mermaid
flowchart TD
    A(["El usuario intenta abrir una pestaña<br/>clic, atajo o Ctrl+K"]) --> B["goTo(tab)"]
    B --> C{"canOpenTab(tab, usuario):<br/>¿su rol tiene el permiso?"}
    C -->|"Sí"| D["activateTab: monta la vista<br/>y la deja montada"]
    C -->|"No"| E["No pasa nada"]
    F(["Cambia el usuario o el rol"]) --> G["Desmonta las vistas del usuario anterior"]
    G --> H{"¿La pestaña actual sigue permitida?"}
    H -->|"No"| I["safeTab: lo lleva a su pantalla inicial"]
    H -->|"Sí"| J["Se queda"]
    K(["Acción sensible<br/>ej. nómina, borrar"]) --> L["PermissionPinPrompt o nubeAdminPin"]
    L --> M{"PIN de dueño o admin<br/>validado por el servidor<br/>o por el pasaporte"}
    M -->|"Sí"| N["Permite la acción"]
    M -->|"No o 000000"| O["Rechaza"]
```

El **servidor revisa de nuevo** los permisos (`nube_private.has_permission`): aunque alguien engañe a la pantalla, la base no deja, por ejemplo, que un cajero mueva inventario o cambie la tasa.

---

## 10. Venta completa: de la cesta al recibo

**Archivos:** `src/views/SalesView.jsx`, `src/components/Sales/`, `src/hooks/useCheckoutFlow.js`, `src/utils/checkoutProcessor.js`, `src/nube/checkoutBridge.js`, `src/utils/withLock.js`.

**La idea:** cobrar es como **llenar una planilla y sellarla**: primero se revisa que todo cuadre; luego, con la puerta cerrada (el candado), se anota la venta, se resta el stock y se carga la deuda o el saldo del cliente. O se hace todo o no se hace nada.

### 10.1 Armar la cesta y abrir el cobro

```mermaid
flowchart TD
    A(["Pantalla Vender"]) --> B{"¿Caja abierta?"}
    B -->|"No"| B1["Pide abrir caja: sección 14"]
    B -->|"Sí"| C["Buscar producto:<br/>texto, voz, código de barras o categoría"]
    C --> D["Agregar a la cesta<br/>unidad, bulto o granel en kg o L"]
    D --> E["Ajustar cantidad, descuento,<br/>apartar venta en espera (holds)"]
    E --> F["Elegir cliente opcional"]
    F --> G["F9 o botón Cobrar"]
    G --> H["Ventana de cobro<br/>CheckoutModalPOS en PC<br/>MobileCheckout en celular"]
    H --> I["Panel: Total, Pagado,<br/>Falta o Vuelto"]
    I --> J["Agregar pagos: Efectivo Bs, Pago Móvil,<br/>Punto, Biopago, Efectivo $, COP,<br/>Cashea, Saldo a favor, propios"]
    J --> K{"¿El método pide referencia?"}
    K -->|"Obligatoria"| K1["Pide últimos 4 dígitos<br/>avisa si se repite hoy"]
    K -->|"No u Opcional"| L
    K1 --> L{"¿Pagado mayor que el total?"}
    L -->|"Sí"| M["¿Cómo entregas el vuelto?<br/>Sugerido, Todo en $, Todo en Bs,<br/>En $ y Bs, Lo deja, A su billetera"]
    M --> M1{"¿Vuelto en efectivo mayor<br/>que el fondo de la gaveta?"}
    M1 -->|"Sí"| M2["Aviso CAJA-FONDO-002"]
    M1 -->|"No"| N
    M2 --> N["Confirmar distribución<br/>Enter confirma, Esc vuelve"]
    L -->|"Falta dinero"| L1{"¿Hay cliente?"}
    L1 -->|"Sí"| L2["El resto queda fiado"]
    L1 -->|"No"| L3["Botón FALTAN $X<br/>no deja cobrar"]
    L -->|"Exacto"| P
    L2 --> P
    N --> P(["COBRAR: handleCheckout"])
```

### 10.2 Lo que pasa al pulsar COBRAR

```mermaid
flowchart TD
    A(["handleCheckout(pagos, vuelto)"]) --> A1{"¿Ya está procesando?<br/>isProcessingRef"}
    A1 -->|"Sí"| A2["Ignora el doble clic"]
    A1 -->|"No"| B["processSaleTransaction"]
    B --> V1{"¿Cesta vacía?"}
    V1 -->|"Sí"| X1["Carrito vacío"]
    V1 -->|"No"| V2["Recalcula totales e IVA<br/>FinancialEngine.buildCartTotals"]
    V2 --> V3{"¿Total NaN o negativo?"}
    V3 -->|"Sí"| X2["Integridad matemática comprometida"]
    V3 -->|"No"| V4{"¿Total menor o igual a $0,01?"}
    V4 -->|"Sí"| X3["No se pueden generar ventas de $0.00"]
    V4 -->|"No"| V5{"¿Pagos válidos?"}
    V5 -->|"No"| X4["Datos de pago inválidos"]
    V5 -->|"Sí"| V6{"¿Usa saldo a favor sin cliente?"}
    V6 -->|"Sí"| X5["Se requiere cliente"]
    V6 -->|"No"| V7{"¿Tasa mayor que 0?"}
    V7 -->|"No"| X6["Tasa inválida: configúrala"]
    V7 -->|"Sí"| V8{"¿Total Bs = total $ × tasa<br/>dentro de la tolerancia?"}
    V8 -->|"No"| X7["Inconsistencia USD/Bs"]
    V8 -->|"Sí"| IGTF["IGTF 3% opcional<br/>solo sobre pagos en divisas<br/>con tope en el total"]
    IGTF --> V9{"¿Modo crédito con sobrepago?"}
    V9 -->|"Sí"| X8["Cambia a Contado"]
    V9 -->|"No"| V10{"¿Falta dinero o hay Cashea<br/>sin cliente?"}
    V10 -->|"Sí"| X9["Se requiere cliente"]
    V10 -->|"No"| V11{"¿Vuelto mayor que 5 veces el total?"}
    V11 -->|"Sí"| X10["Vuelto anómalo"]
    V11 -->|"No"| T["Decide el tipo:<br/>Cashea: VENTA_CASHEA<br/>queda deuda: VENTA_FIADA<br/>si no: VENTA"]
    T --> T1["Normaliza el vuelto:<br/>nunca más que el vuelto real<br/>faltante de hasta $0,01 va a redondeoUsd"]
    T1 --> T2["Arma la venta y la congela<br/>deepFreeze"]
    T2 --> LOCK["withLock pos_write_lock<br/>sección 10.3"]
    X1 & X2 & X3 & X4 & X5 & X6 & X7 & X8 & X9 & X10 --> ERR["Toast de error y sonido<br/>la cesta no se toca"]
    LOCK -->|"rechazada"| ERR
    LOCK -->|"ok"| OK1["Actualiza productos, clientes<br/>y la lista de ventas en pantalla"]
    OK1 --> OK2["Muestra recibo: imprimir ticket,<br/>compartir por WhatsApp"]
    OK2 --> OK3["Sonido, confeti,<br/>aviso de stock bajo"]
    OK3 --> OK4(["Vacía la cesta y cierra el cobro"])

    classDef bad fill:#fee2e2,stroke:#dc2626,color:#7f1d1d
    classDef good fill:#dcfce7,stroke:#16a34a,color:#14532d
    class X1,X2,X3,X4,X5,X6,X7,X8,X9,X10,ERR bad
    class OK4 good
```

### 10.3 Dentro del candado (todo o nada)

```mermaid
flowchart TD
    A(["Entra al candado pos_write_lock"]) --> B["Lee ventas frescas del equipo"]
    B --> C{"¿Ya existe una venta con este id?"}
    C -->|"Sí"| C1(["Devuelve la existente<br/>duplicate: true"])
    C -->|"No"| D["Número local de venta = mayor + 1"]
    D --> E["Lee productos frescos"]
    E --> F["Por cada producto de la cesta:<br/>resta en UNIDADES<br/>bulto de 12 resta 12, granel en kg o L"]
    F --> G{"¿Queda stock negativo?"}
    G -->|"Sí y está permitido"| G1["Lo permite y lo anota en auditoría"]
    G -->|"No"| H
    G1 --> H["Guarda stockEffects:<br/>antes, después y diferencia"]
    H --> I{"¿Hay cliente?"}
    I -->|"Sí"| I1{"¿El cliente existe y su<br/>saldo a favor alcanza?"}
    I1 -->|"No"| R1(["Rechaza: cliente no existe<br/>o saldo insuficiente"])
    I1 -->|"Sí"| I2["Foto del saldo: walletSnapshot"]
    I -->|"No"| J
    I2 --> J{"¿Caja compartida abierta?"}
    J -->|"Sí"| J1["Liga la venta al shiftId"]
    J -->|"No"| K
    J1 --> K["nubeCommitSale:<br/>manda la venta al servidor<br/>secciones 11 y 12"]
    K --> K1{"Respuesta"}
    K1 -->|"rechazada, ej. sin stock"| R2(["Rechaza la venta<br/>no se guarda nada"])
    K1 -->|"registrada: código C1-00035"| L
    K1 -->|"sin conexión: en cola"| L["Guarda la venta en bodega_sales_v1<br/>con su dato nube"]
    L --> M["Auditoría: VENTA_COMPLETADA,<br/>VENTA_FIADA o VENTA_CASHEA"]
    M --> N["Guarda productos con skipSyncPush<br/>el stock ya viajó con la venta"]
    N --> N1["adjustBaseline: avisa al vigilante<br/>de stock para no restar dos veces"]
    N1 --> O{"¿Cliente con fiado, saldo<br/>a favor o vuelto a billetera?"}
    O -->|"Sí"| O1["Movimientos en el libro del cliente:<br/>DEBIT por fiado o uso de saldo<br/>CREDIT por vuelto a billetera"]
    O -->|"No"| P
    O1 --> P{"¿Pago con Cashea?"}
    P -->|"Sí"| P1["Suma casheaDeuda al cliente y<br/>anota en bodega_cashea_ledger_v1"]
    P -->|"No"| Q
    P1 --> Q(["Sale del candado: success"])
```

---

## 11. La venta en el servidor (process_checkout)

**Archivos:** `src/nube/stockService.js` (`createSaleSubmitter`), `supabase/nube/migrations/005_libro_stock_y_cobro.sql`.

**La idea:** el stock oficial es un **libro donde solo se agregan líneas** (nunca se borra). Si dos cajas venden el último producto al mismo tiempo, el servidor pone en fila a las dos y solo una lo consigue.

```mermaid
sequenceDiagram
    autonumber
    participant CJ as Caja (checkoutProcessor)
    participant SB as createSaleSubmitter
    participant LC as lanClient
    participant SV as Servidor LAN
    participant DB as Base PGlite
    CJ->>SB: submit(venta con id creado en el equipo)
    alt hay ventas viejas en cola y hay red
        SB->>SB: replay() primero, en orden
    end
    SB->>LC: rpc process_checkout(sesión, venta, offline=false)
    LC->>SV: POST /lan/rpc/process_checkout (tiempo límite 8 s)
    SV->>DB: transacción con el rol del empleado
    DB->>DB: session_context: ¿sesión de PIN viva en ESTE equipo?
    alt sesión vencida
        DB-->>CJ: 42501 Tu sesión venció, vuelve a entrar con tu PIN
    end
    DB->>DB: ¿ya existe la venta con ese id?
    alt ya registrada (reintento)
        DB-->>CJ: mismo número, already_registered = true
    end
    DB->>DB: suma cantidades por producto
    DB->>DB: bloquea filas de stock_levels en orden fijo
    DB->>DB: ¿el negocio permite negativo?<br/>settings/pdn_business_config_v1 en el servidor (028)
    alt falta stock y no es offline ni se permite negativo
        DB-->>CJ: P0001 Sin stock suficiente (hay X, pides Y)
    else hay stock, o venta offline, o negativo permitido
        DB->>DB: caja_letter_counters + 1 (O(1)) da código legible C1-00035
        DB->>DB: inserta en sales
        DB->>DB: inserta movimientos VENTA en stock_movements
        DB->>DB: el disparador actualiza stock_levels
        DB->>DB: si faltó stock, anota stock_discrepancies para el dueño
        DB-->>SV: sale_id, número, faltantes
        SV-->>LC: respuesta
        SV--)SV: aviso SSE a todas las cajas (stock_levels cambió)
        LC-->>SB: ok
        SB->>SB: marca última vez en línea (pdn_last_online_v1)
        SB-->>CJ: ok con número
    end
```

---

## 12. Cola de ventas sin conexión

**Archivo:** `src/nube/stockService.js`. Claves: `pdn_sale_queue_v1` (cola), `pdn_sale_rejected_v1` (ventas con problema), `pdn_last_online_v1`.

**La idea:** si se cae la red, la caja **sigue vendiendo** y apunta las ventas en una lista de pendientes. Cuando vuelve la red, las entrega en orden. La lista **nunca se borra sola**: solo sale lo que el servidor confirmó.

```mermaid
flowchart TD
    A(["submit(venta)"]) --> B{"¿Hay ventas en la cola?"}
    B -->|"Sí y hay red"| B1["replay(): sube la cola primero<br/>espera como máximo 1,5 s, luego sigue de fondo"]
    B1 --> C
    B -->|"No"| D
    C{"¿Sigue habiendo cola?"} -->|"Sí"| C1{"¿Permiso de 72 h vigente?<br/>desde la última vez en línea"}
    C1 -->|"No"| X["Rechaza: llevas más de 72 horas<br/>sin conexión, conéctate"]
    C1 -->|"Sí"| C2["Agrega la venta al final de la cola"]
    C2 --> C3(["ok: en cola, pendiente de subir"])
    C -->|"No"| D["process_checkout en línea"]
    D --> E{"Resultado"}
    E -->|"ok"| E1(["ok con número"])
    E -->|"error de red"| C1
    E -->|"rechazo real, ej. sin stock"| X2(["Rechaza: mensaje del servidor"])

    R(["replay()<br/>al volver la red, cada minuto,<br/>al volver a la pestaña"]) --> R1{"¿Cola vacía?"}
    R1 -->|"Sí"| R9(["Fin"])
    R1 -->|"No"| R2["Toma la primera venta"]
    R2 --> R3["process_checkout con offline=true<br/>el servidor nunca la rechaza por stock"]
    R3 --> R4{"Resultado"}
    R4 -->|"ok o ya registrada"| R5["La saca de la cola<br/>actualiza su número en pantalla"]
    R5 --> R1
    R4 -->|"rechazo definitivo<br/>error de datos clase 22 o 23"| R6["La aparta en ventas con problema<br/>y sigue con la siguiente"]
    R6 --> R1
    R4 -->|"error pasajero: red o sesión"| R7(["Se detiene; reintenta luego"])
```

Si al subir una venta sin conexión faltaba stock, el servidor la guarda igual y anota una **diferencia pendiente** (`stock_discrepancies`) que el dueño cierra con una nota (`resolve_discrepancy`) desde su panel.

---

## 13. Anular una venta

**Archivos:** `src/utils/voidSaleProcessor.js`, `src/nube/checkoutBridge.js` (`nubeVoidSale`), `src/nube/nubeAuthorize.js`, `src/nube/badgeAuth.js`, `src/nube/stockService.js` (cola de anulaciones), RPC `process_void` y `process_void_authorized` (migraciones 029 y 030), `src/hooks/useVoidImpact.js`.

**La idea (CASO-011):** se puede anular **con o sin conexión**. Si quien anula no tiene permiso, un encargado autoriza con su **carnet** o su **PIN**. La caja firma la anulación con una llave que calcula en memoria; el servidor repite la cuenta antes de aceptarla. Sin conexión, la orden firmada espera en una cola y sube después de las ventas.

```mermaid
flowchart TD
    A(["Anular venta<br/>Inicio o Reportes"]) --> P{"¿Tiene permiso?<br/>rol, paquete o excepción"}
    P -->|"No"| PA["Ventana de autorización:<br/>carnet o PIN de un encargado"]
    PA --> PB{"¿Carnet o PIN válido<br/>y con permiso?"}
    PB -->|"No"| PX["Error; 5 errores seguidos:<br/>espera 30 s hasta 15 min"]
    PB -->|"Sí"| B
    P -->|"Sí"| B["Confirma: impacto y motivo<br/>obligatorio si autorizó otro"]
    B --> D["withLock pos_write_lock<br/>relee la venta"]
    D --> F{"¿Tiene nube.saleId?"}
    F -->|"No"| H
    F -->|"Sí"| F1{"¿Estaba en ventas con problema?"}
    F1 -->|"Sí"| H
    F1 -->|"No"| F3{"¿Sigue en la cola de ventas?"}
    F3 -->|"Sí"| F4["Fase 1: se saca de la cola<br/>el servidor nunca la supo"]
    F4 --> H
    F3 -->|"No"| G{"¿Cómo se autorizó?"}
    G -->|"carnet o PIN sin conexión"| G1["Firma: sha256 de llave, id y venta"]
    G1 --> G2{"¿Responde la Caja Principal?"}
    G2 -->|"Sí"| G3["process_void_authorized:<br/>comprueba firma y permiso"]
    G2 -->|"No"| G4["Cola de anulaciones<br/>sube después de las ventas"]
    G -->|"su propia sesión<br/>o PIN en línea"| G5["process_void"]
    G5 --> G6{"Resultado"}
    G6 -->|"sin conexión"| G7["Pide carnet o PIN<br/>para firmar"]
    G7 --> PA
    G6 -->|"ok"| H
    G3 -->|"ok"| H
    G4 --> H
    G3 -->|"rechazo"| X2["No se pudo anular"]
    G6 -->|"rechazo"| X2
    H["Devuelve el stock con los<br/>stockEffects guardados"] --> I["Marca la venta ANULADA<br/>con voidInfo si fue sin conexión"]
    I --> J["Revierte cartera del cliente y Cashea"]
    J --> L(["Auditoría VENTA_ANULADA<br/>con motivo y quién autorizó"])
    classDef bad fill:#fee2e2,stroke:#dc2626,color:#7f1d1d
    class PX,X2 bad
```

Si una anulación en cola no se acepta al subir (por ejemplo, el carnet fue revocado), se aparta como «anulación con problema» y no traba la cola. El panel del dueño marca las anulaciones hechas sin conexión.

---

## 14. Abrir caja (separada o compartida)

**Archivos:** `src/hooks/useCheckoutFlow.js` (`handleSaveApertura`, `handleSaveAporte`), `src/components/Dashboard/AperturaCajaModal.jsx`, `src/utils/cashDrawerMode.js`, `src/nube/sharedCashShiftBridge.js`, `supabase/nube/migrations/023_caja_compartida_turnos.sql`.

**Dos modos** (`cash_drawer_mode` en la configuración del negocio):
- **Separada** (por defecto): cada caja tiene su propia gaveta y su propio turno. Cerrar la A no cierra la B.
- **Compartida**: todas las cajas usan **una sola gaveta**; hay como máximo un turno abierto por cuenta.

```mermaid
flowchart TD
    A(["Abrir caja: fondo en $, Bs y COP"]) --> B{"¿Algún monto negativo?"}
    B -->|"Sí"| X1["Los montos no pueden ser negativos"]
    B -->|"No"| C["Arma registro APERTURA_CAJA<br/>no cuenta como ingreso"]
    C --> D{"¿Modo compartido y<br/>puente activo?"}
    D -->|"Sí"| E["rpc open_shared_cash_shift"]
    E --> E1{"¿Ya había un turno abierto?"}
    E1 -->|"Sí"| E2["Usa el turno existente<br/>already_open"]
    E1 -->|"No"| E3["Crea el turno compartido"]
    E2 & E3 --> F
    D -->|"No"| F["withLock pos_write_lock"]
    F --> G{"¿Ya hay caja abierta<br/>en este equipo?"}
    G -->|"Sí"| G1["La reutiliza y avisa<br/>CAJA-APERTURA-001"]
    G -->|"No"| G2["Guarda la apertura<br/>en bodega_sales_v1"]
    G2 --> H["El sincronizador la sube<br/>a la colección cash"]
    G1 & H --> I(["Caja abierta: ya se puede vender"])
    J(["Aporte de efectivo"]) --> J1{"¿Permiso CASH_MANAGE?"}
    J1 -->|"No"| X2["Sin permiso"]
    J1 -->|"Sí"| J2["Guarda APORTE_CAJA en el candado"]
```

**Qué cuenta en el turno** (`src/utils/cashShift.js`): la apertura más nueva sin `cajaCerrada` es el turno abierto. **No se reinicia a medianoche.** Cuentan ventas (contado, fiada, Cashea), cobros de deuda, pagos a proveedores, gastos internos (incluida nómina), avances de efectivo y aportes; no cuentan las anuladas ni los egresos con `afectaCaja: false`.

---

## 15. Cerrar caja

**Archivos:** `src/components/Dashboard/CierreCajaWizard.jsx`, `src/views/DashboardView.jsx`, `src/utils/cajaEsperada.js`, `src/utils/closeDaySummary.js`, `src/utils/dailyCloseGenerator.js`, RPC `close_shared_cash_shift`, `cash_day_summary`.

```mermaid
flowchart TD
    A(["Inicio: Cerrar caja"]) --> S1["Paso 1 Resumen:<br/>ventas, cobros, gastos, fiado, Cashea,<br/>efectivo esperado por moneda"]
    S1 --> S1a["calcularEfectivoEsperado:<br/>la MISMA fórmula que la tarjeta del Inicio"]
    S1a --> S2["Paso 2 Conteo:<br/>el cajero cuenta $, Bs y COP a mano"]
    S2 --> S3{"¿Cierre a ciegas?"}
    S3 -->|"Sí"| S3a["Oculta montos, ganancia y métodos<br/>en Paso 1 y diferencias en Paso 3"]
    S3 -->|"No"| S3b["Paso 3 Resultado:<br/>semáforo por moneda con tolerancia<br/>FINANCIAL_EPSILON"]
    S3a & S3b --> C["Confirmar: bloquea doble clic"]
    C --> D["Arma REGISTRO_CIERRE:<br/>número de cierre, resumen con todayProfitUsd,<br/>avances, cartera al cierre"]
    D --> E{"¿Modo compartido?"}
    E -->|"Sí"| F0{"¿Faltan ventas por subir<br/>o sin conexión LAN?"}
    F0 -->|"Sí"| F0X["Frena cierre para evitar descuadre"]
    F0 -->|"No"| F["rpc close_shared_cash_shift"]
    F --> F1{"¿Ya lo cerró otra caja?"}
    F1 -->|"Sí"| F2["Marca cerrados los registros de ese turno<br/>aviso: ya fue cerrada desde otro equipo"]
    F1 -->|"No"| G
    E -->|"No"| G["withLock: marca cajaCerrada en todos<br/>los registros del turno y agrega el cierre"]
    G --> H["El sincronizador sube el cierre"]
    H --> I["PDF: resumen y detallado<br/>dailyCloseGenerator"]
    I --> J["Auditoría CIERRE_CAJA"]
    J --> K(["Caja cerrada: la próxima venta<br/>pide abrir caja"])
```

**Por qué la gaveta no coincide con lo vendido:** lo fiado y lo de Cashea suman a las ventas pero **no entran a la gaveta**. El resumen garantiza `cobrado + créditos = ventas netas`. En *Reportes* se puede exportar el **Libro de Ventas (CSV)** para contadores con `Exento + Base + IVA + IGTF = Total` y ventas anuladas en cero. El dueño ve todas las cajas juntas con `cash_day_summary` (en Inicio: «Por caja»).

---

## 16. Clientes: fiado, abono y saldo a favor

**Archivos:** `src/utils/customerTransactionProcessor.js`, `src/utils/customerLedger.js`, `src/nube/customerLedgerSync.js`, `src/views/CustomersView.jsx`, RPC `push_customer_movements`, `supabase/nube/migrations/006_libro_clientes.sql`.

**La idea:** el saldo del cliente es la **suma de su libreta**. Cada fiado o abono es una línea; nunca se tacha, se corrige con otra línea. Así dos cajas que anotan a la vez no se pisan.

```mermaid
flowchart TD
    A(["Gestión, Clientes"]) --> B{"Acción"}
    B -->|"Abono, pago de deuda"| C["Monto y método<br/>o varios métodos"]
    B -->|"Fiado manual"| D["Monto que queda debiendo"]
    B -->|"Venta fiada o con saldo"| E["Viene del cobro: sección 10.3"]
    C & D --> F["withLock pos_write_lock"]
    F --> G["Registro en caja:<br/>ABONO crea COBRO_DEUDA<br/>fiado crea VENTA_FIADA"]
    G --> H["Línea en el libro local<br/>bodega_customer_ledger_v1<br/>CREDIT suma, DEBIT resta"]
    E --> H
    H --> I{"¿El abono supera la deuda?"}
    I -->|"Sí"| I1["El sobrante queda como saldo a favor"]
    I -->|"No"| J
    I1 --> J["customerLedgerSync.onLedgerWrite"]
    J --> K["Sube cada movimiento NUEVO por id<br/>push_customer_movements"]
    K --> L{"Resultado"}
    L -->|"ok"| M["El servidor suma en customer_balances<br/>en la misma transacción"]
    L -->|"error pasajero"| N["Queda en la cola, se reintenta"]
    L -->|"error de datos 22 o 23"| O["Se aparta en pdn_ledger_rejected_v1<br/>sin trabar la cola"]
    M --> P["Aviso en vivo a las otras cajas"]
    P --> Q["Cada caja baja el SALDO OFICIAL<br/>salvo clientes con movimientos<br/>pendientes en su cola"]
    Q --> R(["Mismo saldo en todas las cajas"])
```

`saldo = favor − deuda`. El **saldo a favor** usado como pago es crédito interno, no dinero que entra hoy. El servidor **no deja borrar** un cliente con saldo (`016_fusion_por_campo_y_borrado_de_clientes.sql`).

---

## 17. Inventario: productos y stock

**Archivos:** `src/views/ProductsView.jsx`, `src/components/Products/`, `src/hooks/useProductForm.js`, `src/nube/recordSync.js`, `src/nube/stockWatcher.js`, `src/nube/stockMirror.js`, `src/nube/stockSeed.js`, RPC `push_records_v2`, `process_stock_movements`.

**La idea:** los **datos del producto** (nombre, precio, foto) viajan como una ficha; el **stock** viaja aparte, como líneas del libro de stock. Si una pantalla vieja guarda la lista completa con un stock distinto, un **vigilante** nota la diferencia y la manda como ajuste.

```mermaid
flowchart TD
    A(["Crear o editar producto,<br/>ajuste rápido, carga por lote,<br/>compra, ajuste de precios en bloque"]) --> B["Guarda la lista completa<br/>bodega_products_v1"]
    B --> C["localWriteHook avisa al sincronizador"]
    C --> D["recordSync: compara cada producto<br/>con lo último confirmado"]
    D --> E{"¿Cambió la ficha?<br/>sin contar el stock"}
    E -->|"Sí"| F["push_records_v2 solo de lo cambiado<br/>con la versión base"]
    F --> F1{"¿Otra caja lo cambió antes?"}
    F1 -->|"Sí"| F2["Fusión campo por campo<br/>se conservan ambos cambios"]
    F1 -->|"No"| F3["Guardado: versión + 1"]
    E -->|"No"| G
    C --> G["stockWatcher: ¿el stock cambió<br/>respecto al último conocido?"]
    G -->|"Sí"| H["Movimiento AJUSTE con id<br/>process_stock_movements"]
    H --> H1{"¿Permitido?<br/>dueño, encargado o inventario"}
    H1 -->|"No"| H2["Se anota el error y el próximo refresco<br/>devuelve el stock real del servidor"]
    H1 -->|"Sí"| H3["stock_levels actualizado"]
    G -->|"No"| Z
    H3 --> I["Aviso SSE a todas las cajas"]
    I --> J["stockMirror.applyRealtime:<br/>escribe el nuevo stock sin releer todo"]
    J --> Z(["Todas las cajas ven el mismo stock"])
```

```mermaid
flowchart LR
    A(["Arranque con respaldo restaurado"]) --> B["stockSeed: productos con stock local<br/>y SIN fila en el servidor"]
    B --> C["Movimiento INICIAL con id estable<br/>cuenta + sede + producto"]
    C --> D["Otra caja con el mismo respaldo<br/>no lo duplica"]
    E(["Conteo físico"]) --> F["Movimiento CONTEO:<br/>el servidor calcula la diferencia"]
```

**Reglas del stock:** siempre en **unidades** (un bulto de 12 descuenta 12); granel en kg o litros con hasta 3 decimales; presentaciones multinivel en `src/utils/presentations.js` (CASO-007).

---

## 18. Sincronización entre cajas

**Archivos:** `src/nube/useNubeSync.js`, `src/nube/recordSync.js`, `src/nube/realtimeChannel.js`, `src/lan/lanClient.js`, `desktop/server/lanServer.mjs` (`/lan/events`).

**La idea:** cada caja tiene su **fotocopia local**. Cuando escribe, envía solo las hojas que cambió. Cuando otra caja cambia algo, la Caja Principal grita «¡cambió productos!» (aviso de unos 100 bytes) y cada caja va a buscar solo lo nuevo.

### 18.1 Qué se sincroniza

| Dato local | Colección en el servidor | Detalle |
|---|---|---|
| `bodega_products_v1` | `products` | Sin stock (va por el libro de stock) |
| `bodega_customers_v1` | `customers` | Sin saldos (van por el libro de clientes) |
| `bodega_suppliers_v1`, `bodega_supplier_invoices_v1` | `suppliers`, `supplier_invoices` | Deuda por `push_supplier_movements` |
| `bodega_employees_v1`, `bodega_payroll_entries_v1` | `employees`, `payroll_entries` | Nómina |
| `bodega_merchandise_purchases_v1` | `purchases` | Compras de mercancía |
| `bodega_payment_methods_v1` | `payment_methods` | Métodos de pago |
| `bodega_cashea_ledger_v1` | `cashea` | Libro de Cashea |
| `bodega_pending_holds_v1` | `holds` | Ventas en espera |
| `abasto_audit_log_v1` | `audit` | Solo agregar, últimas 400 |
| `bodega_sales_v1` | `cash` | **Solo sube**; cada caja sube su turno; registros de hasta 120 días |
| `pdn_rate_v1`, `pdn_business_config_v1`, `my_categories_v1`, `bodega_accounts_v2` | `settings` | Tasa, IVA, datos del negocio, categorías |

### 18.2 El ciclo completo

```mermaid
sequenceDiagram
    autonumber
    participant A as Caja A
    participant SV as Servidor LAN
    participant DB as Base PGlite
    participant B as Caja B
    Note over A,B: Al entrar un empleado: useNubeSync arranca
    A->>SV: flush (sube lo pendiente)
    A->>SV: replay de ventas en cola
    A->>SV: pull (baja lo cambiado desde el último cursor)
    A->>SV: seedMissingStock, libro de clientes y proveedores
    A->>SV: GET /lan/events (canal SSE abierto)
    B->>SV: GET /lan/events
    Note over A: El cajero edita un cliente
    A->>A: storageService.setItem guarda en IndexedDB
    A->>A: localWriteHook: recordSync calcula diferencias
    A->>SV: rpc push_records_v2 (solo el cliente cambiado, con base_version)
    SV->>DB: account_records versión + 1 y account_sync_state
    SV--)A: evento SSE account_sync_state customers
    SV--)B: evento SSE account_sync_state customers
    B->>SV: query account_records donde updated_at mayor que el cursor
    SV-->>B: solo los cambiados
    B->>B: mergeIntoLocal conserva saldos y stock locales
    B->>B: dispara app_storage_update y la pantalla se refresca
    Note over A,B: Red de seguridad
    loop cada 60 s y al volver a la pestaña
        A->>SV: flush, replay, pull, stock y libros
    end
    Note over A,B: Si el canal SSE se corta
    A->>A: keepChannel reabre con espera de 2 s a 30 s y se pone al día
```

**Reglas para que nada se pierda:**
- Cada registro tiene **su id**: reenviarlo no lo duplica.
- La cola de pendientes **nunca se vacía sola** ante errores pasajeros.
- Un registro que el servidor rechaza para siempre se aparta (`pdn_record_rejected_v1`) sin trabar a los demás.
- Una pantalla con una lista vieja no borra lo que creó otra caja: `staleListGuard.js` funde solo lo que la pantalla tocó.
- Un registro marcado `cajaCerrada` o `ANULADA` en el equipo nunca vuelve atrás al bajar.

---

## 19. Tasa de cambio

**Archivos:** `src/hooks/useRates.js`, `api/rates.js`, `src/services/RateService.js`, `src/nube/rateSync.js`, `src/context/RateContext.jsx`.

```mermaid
flowchart TD
    A(["Al abrir y cada 15 min"]) --> B["useRates.updateData"]
    B --> C["Pide /api/rates<br/>proxy con caché de 14 min"]
    C --> D{"¿Respondió?"}
    D -->|"No"| E["Fuentes externas de respaldo"]
    D -->|"Sí"| F
    E --> F{"¿Hay algún valor válido?"}
    F -->|"No: sin internet"| G["Usa la última tasa guardada<br/>monitor_rates_v12"]
    F -->|"Sí"| H["Elige candidatos: BCV, Euro, USDT<br/>avisa si hay discrepancia"]
    H --> I["Guarda en monitor_rates_v12"]
    G & I --> J{"¿Modo de tasa?"}
    J -->|"BCV, Euro o USDT"| K["Tasa automática"]
    J -->|"Manual"| L["Tasa escrita por el dueño"]
    K & L --> M{"¿Quién cambia la tasa?"}
    M -->|"Dueño o encargado"| N["rateSync: guarda pdn_rate_v1<br/>con autoRates incluidas"]
    M -->|"Cajero"| O["Solo la usa; el servidor no<br/>le deja cambiar settings"]
    N --> P["push_records a settings"]
    P --> Q["Las otras cajas la bajan<br/>aunque no tengan internet"]
    Q --> R["Escribe las claves de siempre y<br/>dispara app_storage_update"]
    R --> S(["RateContext: precios en Bs y COP<br/>recalculados en todas las cajas"])
```

Antes de la primera bajada, una caja **no publica** su tasa: así un equipo que estuvo apagado no pisa la tasa que puso otra caja.

---

## 20. Proveedores, nómina, gastos internos y compras

**Archivos:** `src/hooks/useSupplierManagement.js`, `src/utils/supplierPayment.js`, `src/nube/supplierLedgerSync.js`, `src/services/payrollService.js`, `src/services/gastosInternosService.js`, `src/utils/merchandisePurchases.js`, `src/utils/cashAdvance.js`.

```mermaid
flowchart TD
    A(["Gestión"]) --> P["Proveedores"]
    A --> N["Nómina<br/>solo dueño"]
    A --> GI["Gastos internos"]
    A --> CM["Compras de mercancía"]
    A --> AV["Avance de efectivo"]

    P --> P1["Cargar factura: aumenta deuda"]
    P --> P2["Pagar proveedor"]
    P1 & P2 --> P3["Movimiento con id estable<br/>push_supplier_movements"]
    P3 --> P4["supplier_balances suma en el servidor<br/>dos cajas no se pisan la deuda"]
    P2 --> P5["Registro de egreso en caja<br/>si saca efectivo exige caja abierta"]

    N --> N1["Empleados: alta, baja, activar"]
    N --> N2["Adelanto, pago, bono, descuento"]
    N --> N3["Mercancía que se lleva el empleado<br/>descuenta stock"]
    N2 --> N4["Gasto interno category nomina<br/>isPayroll y afectaCaja true"]
    N4 --> N5{"¿En efectivo?"}
    N5 -->|"Sí"| N6["Exige caja abierta<br/>baja la gaveta"]
    N5 -->|"No, ej. pago móvil"| N7["No baja la gaveta"]
    N --> N8["Anular solo desde Nómina"]
    N2 & N3 --> NP["PIN de administrador<br/>nubeAdminPin"]

    GI --> G1["Gasto: saveGastoInterno"]
    GI --> G2["Autoconsumo: descuenta stock"]
    G1 & G2 --> G3["withLock y confirma que quedó guardado"]

    CM --> C1["buildPurchase: fecha, proveedor,<br/>monto, moneda, tasa"]
    C1 --> C2["Sube a la colección purchases"]

    AV --> V1["Entrega efectivo y cobra por<br/>pago móvil más comisión"]
    V1 --> V2["Cuenta en el turno de caja"]

    P5 & N6 & G3 & V2 --> Z(["Todo aparece en el cierre de caja"])
```

---

## 21. Modo Supervisor dentro del local (Wi-Fi)

**Archivos:** `src/nube/NubeGate.jsx` (fase `consulta`), `src/nube/NubeOwnerDashboard.jsx`, `src/nube/ownerDashboard.js`, `desktop/server/lanServer.mjs` (sirve `dist/`).

**La idea:** el celular del dueño es como un **mostrador más** que entra por el Wi-Fi del local, pero registrado como **equipo de consulta**: no vende, solo mira y manda cambios.

```mermaid
sequenceDiagram
    autonumber
    actor D as Dueño (celular en el Wi-Fi)
    participant N as Navegador
    participant SV as Servidor LAN
    participant DB as Base PGlite
    participant CJ as Cajas
    D->>N: Escanea QR Supervisor móvil o abre http://IP:47800
    N->>SV: GET / (la app desde dist/)
    N->>N: getLanServerUrl detecta que el origen ya es la Caja Principal
    N->>SV: Registro como equipo de consulta (una sola vez)
    D->>N: Elige dueño o administrador y escribe su PIN
    N->>SV: rpc member_login_pin
    SV-->>N: sesión (cajeros no pueden entrar en consulta)
    N->>N: fase consulta: NubeOwnerDashboard
    N->>SV: lee ventas, stock, fiados, caja del día (con permisos de la cuenta)
    D->>N: Cambia un precio
    N->>SV: rpc push_records_v2
    D->>N: Ajusta stock de una sede
    N->>SV: rpc process_stock_movements
    D->>N: Anula venta, registra abono, cierra diferencia, cambia tasa
    N->>SV: process_void, push_customer_movements, resolve_discrepancy, push_records_v2
    SV->>DB: aplica en la base
    SV--)CJ: avisos SSE: las cajas se actualizan al instante
```

---

## 22. Modo Supervisor por internet (puente)

**Archivos:** `desktop/server/cloudBridge.mjs`, `src/lan/cloudSupervisorClient.js`, `supabase/lan/001_puente_supervisor.sql`, `supabase/lan/002_puente_supervisor_hardening.sql`, `desktop/server/lanDb.mjs` (`executeSupervisorCommand`).

**La idea:** es un **buzón en internet**. La Caja Principal deja una foto del negocio y recoge las órdenes del dueño cada 4 segundos. El dueño nunca entra directo a la red del local.

### 22.1 Activar el puente

```mermaid
flowchart TD
    A(["Caja Principal: Equipos y empleados,<br/>Conectar, pestaña Internet"]) --> B["Pega URL y llave pública de Supabase<br/>o usa VITE_LAN_CLOUD_URL y KEY"]
    B --> C["Define el PIN remoto del dueño"]
    C --> D["POST /lan/bridge/setup"]
    D --> E["rpc lan_bridge_register<br/>con el secreto del puente"]
    E --> F{"¿Respondió ok?"}
    F -->|"No"| G["No se activa ni se guarda nada"]
    F -->|"Sí"| H["Guarda configuración y entrega<br/>el código de negocio SUP-XXXXXX"]
    H --> I["Empieza el ciclo cada 4 s"]
```

### 22.2 Una orden del dueño de punta a punta

```mermaid
sequenceDiagram
    autonumber
    actor D as Dueño fuera del local
    participant APP as App Supervisor (cloudSupervisorClient)
    participant R as Supabase relay
    participant BR as Puente en Caja Principal
    participant DB as Base PGlite
    participant CJ as Cajas del local
    D->>APP: Código SUP-XXXXXX y PIN
    APP->>R: lan_supervisor_login
    R-->>APP: token de sesión (fallos repetidos: espera creciente)
    APP->>R: lan_supervisor_get_snapshot
    R-->>APP: resumen: ventas, stock, fiados, caja
    D->>APP: Cambiar precio de un producto
    APP->>R: lan_supervisor_enqueue(save_product)
    loop cada 4 s
        BR->>R: lan_bridge_claim_commands (hasta 20)
    end
    R-->>BR: orden save_product
    alt la orden no se había aplicado antes
        BR->>DB: executeSupervisorCommand como el dueño
        DB->>DB: push_records_v2 y process_stock_movements
        BR--)CJ: avisos SSE a las cajas
    end
    BR->>R: lan_bridge_ack_command(applied o failed)
    Note over BR: Si el aviso de recibido falla por red, se guarda y se reintenta. Nunca se reescribe una orden aplicada como fallida
    BR->>R: lan_bridge_push_snapshot (resumen nuevo)
    APP->>R: vuelve a leer el resumen
    R-->>APP: precio actualizado
```

**Órdenes que entiende la Caja Principal:** `refresh_snapshot`, `save_product`, `delete_product`, `adjust_stock`, `update_rate`, `void_sale`, `customer_payment`, `resolve_discrepancy`. Cualquier otra se rechaza («Acción desconocida»). El resumen se sube al haber cambios y, como mínimo, cada 60 s. Órdenes atascadas en `processing` más de 60 s se rescatan (migración 002).

---

## 23. Vigilancia de la sesión: expulsiones y cambios en vivo

**Archivo:** `src/nube/NubeGate.jsx`.

```mermaid
flowchart TD
    A(["Fases elegir, listo o consulta"]) --> B["Canal en vivo gate-guard:<br/>account_devices, account_members,<br/>account_licenses, sedes"]
    A --> C["Revisión cada 5 min y<br/>al volver a la pestaña"]
    A --> D["Renovar pasaporte cada 30 min"]
    B -->|"este equipo revocado"| E
    B -->|"cambian empleados"| F["Recarga lista de empleados<br/>y pasaporte"]
    B -->|"cambia licencia o sedes"| G["Recarga pasaporte"]
    F & G --> E
    C --> E["check()"]
    E --> E0{"¿Reinicio de cuenta?"}
    E0 -->|"Sí"| R["Vacía y recarga: sección 26"]
    E0 -->|"No"| E1["getDeviceStatus"]
    E1 --> E2{"¿El equipo sigue registrado?"}
    E2 -->|"No"| X["Borra pasaporte y sesión<br/>aviso: el dueño quitó este equipo<br/>fase sin-registrar"]
    E2 -->|"Sí"| E3["Actualiza licencia"]
    E3 --> E4{"¿Sesión sin conexión con PIN en memoria?"}
    E4 -->|"Sí"| E5["Intenta pasar a sesión real"]
    E4 -->|"No"| E6{"¿El token de PIN sigue vivo?"}
    E6 -->|"No"| Y["Aviso: tu sesión se cerró desde<br/>otra caja: PIN nuevo o usuario desactivado"]
    Y --> Y1["Cierra sesión: sección 24"]
    E6 -->|"Sí"| OK(["Sigue trabajando"])
    E1 -->|"sin red"| OK2(["Sigue con el permiso de 72 h"])
```

---

## 24. Cerrar sesión

```mermaid
flowchart TD
    A(["Salir o bloqueo automático<br/>useAutoLock"]) --> B["usuarioActivo = null"]
    B --> C{"¿Modo sin conexión?"}
    C -->|"No"| D["flushNubeBeforeLogout 2,5 s:<br/>sube ventas, cierres y cambios<br/>mientras el token sigue vivo"]
    C -->|"Sí"| E
    D --> E["Borra la sesión guardada<br/>y el PIN en memoria"]
    E --> F["member_logout en el servidor"]
    F --> G(["Selector: ¿Quién está operando?"])
```

---

## 25. Respaldos y restauración

**Archivos:** `desktop/server/lanServer.mjs` (`saveDiskBackupNow`, `/lan/backup/snapshot`, `/lan/backup/restore`), `desktop/server/lanDb.mjs` (`exportJsonSnapshot`, `verify_invariants`), `src/hooks/useAutoBackup.js`, `src/nube/backupRestore.js`, `src/nube/importBackup.js`.

```mermaid
flowchart TD
    subgraph AUTO["Respaldo automático en la Caja Principal"]
        A1(["Cada 30 min"]) --> A2{"¿Hubo cambios desde<br/>el último respaldo?"}
        A2 -->|"No"| A3["No hace nada"]
        A2 -->|"Sí"| A4["exportJsonSnapshot<br/>más las fotos"]
        A4 --> A5["Escribe archivo .tmp y lo renombra<br/>respaldo-lan-FECHA.json"]
        A5 --> A6["Borra los viejos: quedan los 14 más nuevos<br/>y el último de cada día por 30 días"]
    end
    subgraph MANUAL["Exportar y restaurar"]
        B1(["Exportar respaldo ahora"]) --> B2["GET /lan/backup/snapshot<br/>o lan:exportBackupNow"]
        B3(["Restaurar respaldo JSON"]) --> B4["POST /lan/backup/restore"]
        B4 --> B5["Carga todo en una transacción"]
        B5 --> B6{"verify_invariants:<br/>¿cuadran stock, saldos y ventas?"}
        B6 -->|"No"| B7["Deshace todo: el respaldo<br/>tiene descuadres internos"]
        B6 -->|"Sí"| B8["Confirma y avisa a las cajas"]
    end
    subgraph EQUIPO["Copia en cada caja"]
        C1(["useAutoBackup"]) --> C2["Copia local en el equipo<br/>el respaldo remoto de Bodega queda apagado"]
        C3(["Importar respaldo de Bodega<br/>en un equipo con cuenta"]) --> C4["Solo dueño o administrador"]
        C4 --> C5["Sube productos, clientes, proveedores,<br/>métodos de pago y categorías"]
        C5 --> C6["Stock como CONTEO:<br/>la base queda igual al respaldo"]
        C6 --> C7["Saldos como SALDO_INICIAL_MIGRADO<br/>si el respaldo no trae el libro"]
    end
```

---

## 26. Reinicio de fábrica de la cuenta

**Archivos:** `src/nube/accountReset.js`, `supabase/nube/migrations/014_reinicio_de_cuenta.sql`.

```mermaid
flowchart TD
    A(["Dueño: Reiniciar cuenta<br/>escribe REINICIAR"]) --> B["rpc reset_account con<br/>sesión de correo del dueño"]
    B --> C["Servidor: archiva los datos del negocio,<br/>sube reset_epoch y cierra todas las sesiones"]
    C --> D(["Cada caja, al revisar"])
    D --> E{"¿reset_epoch del servidor mayor<br/>que el último que vio?"}
    E -->|"No"| F["Sigue normal"]
    E -->|"Sí"| G["Vacía la copia local y las colas<br/>ANTES de dejar entrar a nadie"]
    G --> H["Conserva: métodos de pago, tasa,<br/>catálogo de usuarios y preferencias"]
    H --> I["Avisa cuántas cosas sin subir se descartaron"]
    I --> J(["Recarga: selector de empleado"])
```

Sin este paso, una caja que estuvo apagada volvería a subir los datos viejos como si fueran nuevos.

---

## 27. Licencia

**Archivos:** `src/nube/nubeLicense.js`, `src/config/licensePolicy.js`, `desktop/server/lanDb.mjs` (`applyOfflineLicenseToken`), ruta `/lan/license/apply`, `supabase/nube/migrations/011_licencia_prueba_2_equipos.sql`.

```mermaid
flowchart TD
    A(["Se crea el negocio"]) --> B["Licencia de prueba:<br/>máximo de cajas y sedes"]
    B --> C{"¿Registrar una caja más?"}
    C -->|"Dentro del límite"| D["register_device asigna la letra siguiente"]
    C -->|"Pasa el límite"| E["Rechaza: amplía la licencia"]
    E --> F(["El dueño recibe un token<br/>de la Estación Maestra"])
    F --> G["POST /lan/license/apply"]
    G --> H{"¿Formato datos.firma?"}
    H -->|"No"| X1["Formato de token inválido"]
    H -->|"Sí"| I{"¿Firma RSA-SHA256 válida<br/>con la clave pública fija?"}
    I -->|"No"| X2["Firma RSA inválida"]
    I -->|"Sí"| I2{"¿Es de este negocio?<br/>accountId o lanId"}
    I2 -->|"No o no lo dice"| X4["Licencia de otro negocio"]
    I2 -->|"Sí"| I3{"¿Trae vencimiento<br/>o dice perpetual?"}
    I3 -->|"No"| X5["Falta la fecha de vencimiento"]
    I3 -->|"Sí"| J{"¿Ya venció?"}
    J -->|"Sí"| X3["Token vencido"]
    J -->|"No"| K["Actualiza account_licenses:<br/>estado, max_cajas, max_sedes, vence"]
    K --> L["Aviso en vivo: cada caja<br/>recarga la licencia y el pasaporte"]
    L --> M(["setNubeLicense: funciones premium<br/>según la licencia"])
```

Funciona **sin internet**: la firma se comprueba en la propia Caja Principal.

---

## 28. Actualizaciones

**Archivos:** `desktop/updater.js`, `src/lan/LanUpdateBanner.jsx`, `src/components/UpdateBanner.jsx`, `scripts/lan/publish-release.mjs`, `.github/workflows/release-desktop.yml`.

```mermaid
flowchart TD
    subgraph ESCRITORIO["Programa de Windows"]
        A1(["Al arrancar y periódicamente<br/>o botón Buscar actualización"]) --> A2["electron-updater consulta<br/>GitHub Releases"]
        A2 --> A3{"¿Versión nueva?"}
        A3 -->|"No"| A4["Nada"]
        A3 -->|"Sí"| A5["Descarga sola en segundo plano"]
        A5 --> A6["LanUpdateBanner: Instalar ahora"]
        A6 --> A7["Detiene el servidor LAN<br/>CHECKPOINT"]
        A7 --> A8["Instala y reinicia"]
    end
    subgraph WEB["App en navegador (Supervisor local)"]
        B1(["Service Worker revisa cada 30 min"]) --> B2{"¿Versión nueva?"}
        B2 -->|"Sí"| B3["UpdateBanner: recargar"]
    end
    subgraph PUBLICAR["Publicar una versión"]
        C1(["desktop:build"]) --> C2["vite build modo LAN"]
        C2 --> C3["prepare-desktop: copia dist y migraciones"]
        C3 --> C4["electron-builder: instalador .exe"]
        C4 --> C5["desktop:release: sube a GitHub Releases"]
    end
```

El servidor LAN rechaza clientes con otra **versión de protocolo** (`LAN_PROTOCOL_VERSION`): una caja vieja ve «actualiza la app» en vez de escribir datos con un formato distinto.

---

## 29. Búsqueda de fotos de producto (3 capas)

**Archivos:** `desktop/server/imageSearchEngine.mjs`, `src/services/productImageSearchService.js`, rutas `/api/search-image`, `/api/image-proxy`, `/lan/images`. Detalle en [CASO-009](../casos/CASO-009-buscador-fotos-tres-capas-lan.md).

```mermaid
flowchart TD
    A(["Formulario de producto: Auto-foto"]) --> B["GET /api/search-image<br/>en la Caja Principal"]
    B --> C["Capa 1, sin internet:<br/>fotos locales del catálogo"]
    C --> D{"¿Suficientes opciones?"}
    D -->|"Sí"| R
    D -->|"No"| E["Capa 2: catálogo curado en Supabase"]
    E --> F{"¿Suficientes?"}
    F -->|"Sí"| R
    F -->|"No"| G["Capa 3: web ligera<br/>tiendas, OpenFoodFacts, Bing"]
    G --> H["Verifica que cada enlace responda<br/>descarta los caídos o usa la miniatura"]
    H --> R["Galería de opciones"]
    R --> S["El usuario elige una"]
    S --> T["Descarga segura por /api/image-proxy"]
    T --> U["POST /lan/images: guarda en pdn-lan-images<br/>máximo 2 MB"]
    U --> V["El producto guarda la ruta relativa<br/>/lan/images/archivo"]
    V --> W(["Todas las cajas ven la foto por la red local<br/>SmartImage muestra Foto caída si falla"])
```

---

## Mantener este documento

- Si cambias un flujo, actualiza su diagrama **en el mismo commit** ([Ley de documentación](../LEY-DOCUMENTACION.md)).
- Los diagramas se escribieron leyendo el código el 2026-11-30; **no se verificaron con clics en pantalla**.
- Para el estado de pruebas de cada flujo LAN (F-01 a F-25), ver [LAN-FLUJOS-Y-PRUEBAS.md](../LAN-FLUJOS-Y-PRUEBAS.md).

## Administración de equipos y empleados

Desde la selección de usuario, el dueño entra con su PIN. En Resumen puede actualizar las cajas. En Equipos puede reconectar una caja o vincular un equipo de consulta aun si alcanzó el límite de cajas. Antes de expulsar un equipo conviene reconectarlo, recibir sus movimientos y cerrar el turno. Si es irrecuperable, el dueño puede confirmar la excepción. En Empleados, la opción de desactivar está en Más opciones. La licencia y el acceso a los respaldos conservan sus restricciones.
