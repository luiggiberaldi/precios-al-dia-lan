import { describe, expect, it } from 'vitest';
import { getLanBroadcastAddresses, getLanIpv4Addresses } from '../../desktop/server/lanServer.mjs';

describe('getLanIpv4Addresses', () => {
    it('descarta adaptadores virtuales Hyper-V/WSL y prioriza Ethernet real en Windows', () => {
        const interfaces = {
            'vEthernet (Default Switch)': [
                {
                    address: 'fe80::b182:b135:504b:b01e',
                    family: 'IPv6',
                    mac: '00:15:5d:5f:78:c3',
                    internal: false,
                },
                {
                    address: '172.17.16.1',
                    family: 'IPv4',
                    mac: '00:15:5d:5f:78:c3',
                    internal: false,
                },
            ],
            'vEthernet (WSL)': [
                {
                    address: '172.21.0.1',
                    family: 'IPv4',
                    mac: '00:15:5d:7e:bf:1b',
                    internal: false,
                },
            ],
            Ethernet: [
                {
                    address: '192.168.1.7',
                    family: 'IPv4',
                    mac: '10:ff:e0:c3:c1:89',
                    internal: false,
                },
            ],
            'Loopback Pseudo-Interface 1': [
                {
                    address: '127.0.0.1',
                    family: 'IPv4',
                    mac: '00:00:00:00:00:00',
                    internal: true,
                },
            ],
        };

        expect(getLanIpv4Addresses(interfaces)).toEqual(['192.168.1.7']);
    });

    it('excluye Docker, VMware, VirtualBox, Tailscale y direcciones APIPA', () => {
        const interfaces = {
            docker0: [{ address: '172.17.0.1', family: 'IPv4', mac: '02:42:ac:11:00:01', internal: false }],
            'br-a1b2c3': [{ address: '172.18.0.1', family: 'IPv4', mac: '02:42:ac:12:00:01', internal: false }],
            'VMware Network Adapter VMnet8': [{ address: '192.168.145.1', family: 'IPv4', mac: '00:50:56:c0:00:08', internal: false }],
            'VirtualBox Host-Only Network': [{ address: '192.168.56.1', family: 'IPv4', mac: '08:00:27:00:00:00', internal: false }],
            Tailscale: [{ address: '100.100.1.2', family: 'IPv4', mac: '00:00:00:00:00:00', internal: false }],
            'Ethernet 2': [{ address: '169.254.10.20', family: 'IPv4', mac: '10:ff:e0:c3:c1:90', internal: false }],
            'Wi-Fi': [{ address: '192.168.1.25', family: 'IPv4', mac: 'a4:5e:60:11:22:33', internal: false }],
        };

        expect(getLanIpv4Addresses(interfaces)).toEqual(['192.168.1.25']);
    });

    it('ordena múltiples adaptadores físicos priorizando 192.168.x.x > 10.x.x.x > 172.16-31.x.x', () => {
        const interfaces = {
            'Ethernet 2': [{ address: '172.16.0.5', family: 'IPv4', mac: '10:11:22:33:44:55', internal: false }],
            'Wi-Fi': [{ address: '10.0.0.15', family: 'IPv4', mac: '10:11:22:33:44:66', internal: false }],
            Ethernet: [{ address: '192.168.1.7', family: 'IPv4', mac: '10:11:22:33:44:77', internal: false }],
        };

        expect(getLanIpv4Addresses(interfaces)).toEqual(['192.168.1.7', '10.0.0.15', '172.16.0.5']);
    });

    it('usa adaptadores virtuales como respaldo cuando no hay ninguna interfaz física', () => {
        const interfaces = {
            docker0: [{ address: '172.17.0.1', family: 'IPv4', mac: '02:42:ac:11:00:01', internal: false }],
            'vEthernet (WSL)': [{ address: '172.21.0.1', family: 'IPv4', mac: '00:15:5d:7e:bf:1b', internal: false }],
        };

        const result = getLanIpv4Addresses(interfaces);
        expect(result.length).toBe(2);
        expect(result).toContain('172.17.0.1');
        expect(result).toContain('172.21.0.1');
    });
});

describe('getLanBroadcastAddresses', () => {
    it('calcula broadcast dirigido por subred y filtra interfaces virtuales y loopback', () => {
        const interfaces = {
            'vEthernet (WSL)': [
                { address: '172.21.0.1', netmask: '255.255.240.0', family: 'IPv4', mac: '00:15:5d:7e:bf:1b', internal: false },
            ],
            Ethernet: [
                { address: '192.168.1.7', netmask: '255.255.255.0', family: 'IPv4', mac: '10:ff:e0:c3:c1:89', internal: false },
            ],
            'Loopback Pseudo-Interface 1': [
                { address: '127.0.0.1', netmask: '255.0.0.0', family: 'IPv4', mac: '00:00:00:00:00:00', internal: true },
            ],
        };

        expect(getLanBroadcastAddresses(interfaces)).toEqual(['192.168.1.255']);
    });
});
