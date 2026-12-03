import { describe, it, expect, afterEach, vi } from 'vitest';
import { createLanServer } from '../../desktop/server/lanServer.mjs';

describe('LAN server print endpoints (/lan/printers y /lan/print)', () => {
    let srv = null;

    afterEach(async () => {
        if (srv) {
            await srv.close();
            srv = null;
        }
    });

    it('rechaza peticiones sin sesión LAN (401) y permite imprimir/listar con sesión válida', async () => {
        const listPrinters = vi.fn().mockResolvedValue([
            { name: 'POS-58', displayName: 'POS-58', isDefault: true, status: 0 },
        ]);
        const printHtmlSilent = vi.fn().mockResolvedValue({ ok: true });

        srv = await createLanServer({
            port: 0,
            enableDiscovery: false,
            listPrinters,
            printHtmlSilent,
        });

        // Sin token -> 401
        const unauthRes = await fetch(`${srv.baseUrl}/lan/printers`);
        expect(unauthRes.status).toBe(401);

        // Obtener sesión de dispositivo LAN
        const authRes = await fetch(`${srv.baseUrl}/lan/auth/device`, { method: 'POST' });
        expect(authRes.status).toBe(200);
        const session = await authRes.json();
        const headers = {
            Authorization: `Bearer ${session.token}`,
            'Content-Type': 'application/json',
        };

        // Listar impresoras
        const listRes = await fetch(`${srv.baseUrl}/lan/printers`, { headers });
        expect(listRes.status).toBe(200);
        const listData = await listRes.json();
        expect(listData.supported).toBe(true);
        expect(listData.printers).toHaveLength(1);
        expect(listData.printers[0].name).toBe('POS-58');

        // Imprimir silencioso
        const printRes = await fetch(`${srv.baseUrl}/lan/print`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
                html: '<html><body>Ticket LAN</body></html>',
                deviceName: 'POS-58',
                paperWidth: '58',
            }),
        });
        expect(printRes.status).toBe(200);
        const printData = await printRes.json();
        expect(printData.ok).toBe(true);
        expect(printHtmlSilent).toHaveBeenCalledWith({
            html: '<html><body>Ticket LAN</body></html>',
            deviceName: 'POS-58',
            paperWidth: '58',
        });
    }, 20_000);
});
