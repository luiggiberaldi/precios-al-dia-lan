# Auditoría UX y Operativa — Ajustes › Licencia (2026-12-18)

- **Calificación inicial:** `7.2 / 10` *(capturas reales en monitor de caja `1366×768`)*
- **Estado tras correcciones (ítems 1–8 aplicados):** `9.3 / 10` *(todos los hallazgos de la auditoría aplicados)*
- **Relacionado:** [AUDITORIA-PLANES-2026-12-18.md](AUDITORIA-PLANES-2026-12-18.md)

## En resumen

Auditoría visual y de flujo de la pestaña **Ajustes › Licencia** a partir de 2 capturas reales de tienda (`1366×768`). Se corrigieron el riesgo de permisos/cajas secundarias, la competencia de 5 botones apilados, la oferta accidental de *Plan Bodega (1 caja)* a negocios con 3 cajas, el desperdicio del 60% del lado derecho en PC, los textos técnicos/abreviados, los tamaños táctiles menores a `44px`, la recarga completa innecesaria al aplicar licencia y el `maxCajas` por defecto.

## Mapa de cobertura

- `src/components/Settings/tabs/SettingsTabLicencia.jsx` *(Captura real + código)*
- `src/views/SettingsView.jsx` *(Solo en código)*
- `src/lan/LanPairingModal.jsx` *(Solo en código)*
- `src/config/planFeatures.js` *(Solo en código)*
- `src/components/security/LicenseExpiryBanner.jsx` *(Solo en código)*

## Ítems aplicados hoy (1–8)

1. **Permisos y Caja Principal:** `SettingsView.jsx` pasa `isAdmin` a `SettingsTabLicencia.jsx`; cajeros y cajas secundarias ven una vista informativa de solo lectura sin precios, código ni botón de gestionar licencia.
2. **Jerarquía de botones clara:** 1 botón primario sólido (*Gestionar licencia*), secundario con borde al lado (*Comprobar en línea*), aviso *«Tu licencia ya está al día.»* como línea sutil con check (ya no parece un botón ancho) y botón de WhatsApp en `emerald-600` (mejor contraste).
3. **Plan equivalente y sin bajar de cajas:** en licencias permanentes anteriores sin `tier`, se deduce el paquete equivalente por `maxCajas` (`1 → Bodega`, `3 → Comercial`, `5 → Dueño Total`) y los planes menores muestran *«Incluido en tu licencia»* en vez de botón de compra.
4. **Español venezolano sin jerga:** *«(ren. $35/año)»* → *«Soporte y respaldo: $35/año»*, *«Consulta ilimitada»* → *«Supervisión desde tu celular»*, eliminado el título duplicado *«CÓDIGO DEL NEGOCIO»*, eliminada la sigla `LAN` en el WhatsApp de `LanPairingModal.jsx` e incluido `business_phone` en `buildPlanUpgradeWhatsappUrl`.
5. **Tamaños táctiles `≥ 44px`:** botones *Consultar Plan X* (`36px → 44px`) y botón de copiar código (`40px → 44px`).
6. **Comparativa de paquetes a ancho completo:** 3 columnas lado a lado en escritorio (`grid-cols-1 md:grid-cols-3`) debajo de las 2 tarjetas superiores, aprovechando el ancho real del monitor `1366×768`.
7. **Sin recarga brusca:** `onLicenseApplied` actualiza el estado de la licencia en memoria y muestra confirmación en lugar de `window.location.reload()`.
8. **Fallback `maxCajas` coherente:** cambiado `?? 2` por `1` (coincidiendo con los paquetes reales de `1`, `3` y `5` cajas).
