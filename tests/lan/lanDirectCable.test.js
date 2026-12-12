import { describe, expect, it, vi } from 'vitest';
import { getLanBroadcastAddresses, getLanIpv4Addresses } from '../../desktop/server/lanServer.mjs';
import { tryRediscoverSameAccountServer } from '../../src/lan/lanAutoReconnect';

describe('Cable LAN directo PC-a-PC (169.254.x.x) y auto-reconexión', () => {
    it('incluye 169.254.x.x de Ethernet físico sin router e ignora 169.254.x.x de interfaces virtuales', () => {
        const ifaces = {
            Ethernet: [
                { family: 'IPv4', internal: false, address: '169.254.42.10', netmask: '255.255.0.0', mac: 'aa:bb:cc:11:22:33' },
            ],
            'vEthernet (WSL)': [
                { family: 'IPv4', internal: false, address: '169.254.99.1', netmask: '255.255.0.0', mac: '00:15:5d:01:02:03' },
            ],
            Loopback: [
                { family: 'IPv4', internal: true, address: '127.0.0.1', netmask: '255.0.0.0', mac: '00:00:00:00:00:00' },
            ],
        };

        expect(getLanIpv4Addresses(ifaces)).toEqual(['169.254.42.10']);
        expect(getLanBroadcastAddresses(ifaces)).toEqual(['169.254.255.255']);
    });

    it('mantiene limpia la IP del router en QR pero conserva broadcast 169.254.255.255 para descubrir por cable directo', () => {
        const ifaces = {
            Ethernet: [
                { family: 'IPv4', internal: false, address: '169.254.42.10', netmask: '255.255.0.0', mac: 'aa:bb:cc:11:22:33' },
            ],
            'Wi-Fi': [
                { family: 'IPv4', internal: false, address: '192.168.1.50', netmask: '255.255.255.0', mac: 'aa:bb:cc:44:55:66' },
            ],
        };

        expect(getLanIpv4Addresses(ifaces)).toEqual(['192.168.1.50']);
        expect(getLanBroadcastAddresses(ifaces)).toEqual(['192.168.1.255', '169.254.255.255']);
    });

    it('tryRediscoverSameAccountServer cambia a la nueva IP solo si coincide el accountId del negocio', async () => {
        const discoverServers = vi.fn(async () => [
            { lanId: 'otro', accountId: 'acc-otro', businessName: 'Otro Local', hasAccount: true, url: 'http://169.254.10.2:47800' },
            { lanId: 'mio', accountId: 'acc-mio', businessName: 'Mi Bodega', hasAccount: true, url: 'http://169.254.88.14:47800' },
        ]);

        const found = await tryRediscoverSameAccountServer({
            currentUrl: 'http://169.254.42.10:47800',
            expectedAccountId: 'acc-mio',
            discoverServers,
        });

        expect(found).toEqual({
            url: 'http://169.254.88.14:47800',
            accountId: 'acc-mio',
            businessName: 'Mi Bodega',
        });

        // Si no hay servidor de nuestra cuenta, no cambia nada
        const none = await tryRediscoverSameAccountServer({
            currentUrl: 'http://169.254.42.10:47800',
            expectedAccountId: 'acc-desconocida',
            discoverServers,
        });
        expect(none).toBeNull();

        // Si la URL descubierta es la misma, no dispara cambio innecesario
        const same = await tryRediscoverSameAccountServer({
            currentUrl: 'http://169.254.88.14:47800/',
            expectedAccountId: 'acc-mio',
            discoverServers,
        });
        expect(same).toBeNull();
    });
});
