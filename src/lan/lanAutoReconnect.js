/**
 * Auto-reconexión de cajas secundarias LAN cuando cambia la IP de la Caja Principal
 * (típico en cable directo PC-a-PC con 169.254.x.x o routers DHCP tras reiniciar).
 *
 * Por seguridad, SOLO cambia la URL automáticamente si el servidor descubierto
 * pertenece exactamente al mismo negocio (`accountId`).
 */

function normalizeUrl(url) {
    return String(url || '').trim().replace(/\/+$/, '');
}

export async function tryRediscoverSameAccountServer({
    currentUrl = '',
    expectedAccountId = null,
    discoverServers,
} = {}) {
    if (!expectedAccountId || typeof discoverServers !== 'function') return null;

    let servers;
    try {
        servers = await discoverServers();
    } catch {
        return null;
    }
    if (!Array.isArray(servers) || servers.length === 0) return null;

    const currentNorm = normalizeUrl(currentUrl);
    const match = servers.find((srv) => (
        srv
        && srv.hasAccount !== false
        && srv.accountId
        && String(srv.accountId) === String(expectedAccountId)
        && normalizeUrl(srv.url)
    ));
    if (!match) return null;

    const nextUrl = normalizeUrl(match.url);
    if (!nextUrl || nextUrl === currentNorm) return null;
    return {
        url: nextUrl,
        accountId: match.accountId,
        businessName: match.businessName || 'Caja Principal',
    };
}
