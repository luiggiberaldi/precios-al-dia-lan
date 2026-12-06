/**
 * Identidad de Precios al Día Nube: un solo lugar para el nombre visible.
 * Los archivos heredados de Bodega importan de aquí en vez de escribir el texto.
 */
import { isLanModeEnabled } from '../lan/lanConfig';

const lan = isLanModeEnabled();

export const NUBE_BRAND = Object.freeze({
    name: 'Precios al Día',
    shortName: 'PreciosAlDía',
    wordmark: 'Precios al Día',
    tagline: 'Actualizado donde vayas',
    edition: lan ? 'LAN' : 'Nube',
    themeColor: '#01696f',
    appId: lan ? 'com.preciosaldia.lan' : 'com.preciosaldia.nube',
    deviceIdPrefix: lan ? 'PDL-' : 'PDN-',
    licenseProduct: lan ? 'lan' : 'nube',
});
