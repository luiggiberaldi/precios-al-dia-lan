/**
 * @vitest-environment jsdom
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import PaymentFooter from '../../src/components/Sales/CheckoutModalPOS/components/PaymentFooter';
import SaleSuccessOverlay from '../../src/components/Sales/SaleSuccessOverlay';
import {
    printHtmlSmart,
    setSilentPrintEnabled,
    setSavedPrinterName,
    setLanPrintEnabled,
} from '../../src/utils/printerUtils';

describe('PaymentFooter — PC IMPRIMIR [F10] vs Móvil', () => {
    afterEach(() => {
        cleanup();
    });

    it('en PC (placement="side") muestra IMPRIMIR [F10] y COBRAR con skipReceipt=true', () => {
        const onProcesar = vi.fn();
        render(
            <PaymentFooter
                placement="side"
                modo="contado"
                faltaPorPagar={0}
                clienteSeleccionado=""
                totalPagadoGlobalUSD={10}
                totalUsd={10}
                onProcesar={onProcesar}
            />,
        );

        const printBtn = screen.getByRole('button', { name: /IMPRIMIR/i });
        const payBtn = screen.getByRole('button', { name: /COBRAR \$10\.00/i });

        expect(printBtn).toBeTruthy();
        expect(payBtn).toBeTruthy();

        fireEvent.click(printBtn);
        expect(onProcesar).toHaveBeenCalledWith(true, { skipReceipt: true });

        fireEvent.click(payBtn);
        expect(onProcesar).toHaveBeenCalledWith(false, { skipReceipt: true });
    });

    it('en móvil (placement="bottom") NO muestra botón IMPRIMIR y mantiene skipReceipt=false', () => {
        const onProcesar = vi.fn();
        render(
            <PaymentFooter
                placement="bottom"
                modo="contado"
                faltaPorPagar={0}
                clienteSeleccionado=""
                totalPagadoGlobalUSD={10}
                totalUsd={10}
                onProcesar={onProcesar}
            />,
        );

        expect(screen.queryByRole('button', { name: /IMPRIMIR/i })).toBeNull();
        const payBtn = screen.getByRole('button', { name: /COBRAR \$10\.00/i });
        fireEvent.click(payBtn);
        expect(onProcesar).toHaveBeenCalledWith(false, { skipReceipt: false });
    });
});

describe('printHtmlSmart — cascada Electron silencioso', () => {
    const origElectron = window.electronAPI;

    beforeEach(() => {
        localStorage.clear();
        setLanPrintEnabled(false);
        setSilentPrintEnabled(true);
        setSavedPrinterName('POS-80');
    });

    afterEach(() => {
        window.electronAPI = origElectron;
        vi.restoreAllMocks();
    });

    it('usa electronAPI.printer.printSilent sin abrir diálogo cuando está en Electron', async () => {
        const printSilent = vi.fn().mockResolvedValue({ ok: true });
        window.electronAPI = {
            isElectron: true,
            printer: {
                list: vi.fn().mockResolvedValue([]),
                printSilent,
            },
        };

        const openSpy = vi.spyOn(window, 'open').mockReturnValue(null);
        const res = await printHtmlSmart('<html><body>Ticket</body></html>', { paperWidth: '80' });

        expect(res).toEqual({ ok: true, mode: 'electron' });
        expect(printSilent).toHaveBeenCalledWith({
            html: '<html><body>Ticket</body></html>',
            deviceName: 'POS-80',
            paperWidth: '80',
        });
        expect(openSpy).not.toHaveBeenCalled();
    });
});

describe('SaleSuccessOverlay — confirmación rápida PC', () => {
    afterEach(() => {
        cleanup();
        vi.useRealTimers();
    });

    it('muestra logo, VENTA EXITOSA, ticket y cierra con Enter o auto-cierre', () => {
        vi.useFakeTimers();
        const onClose = vi.fn();
        render(
            <SaleSuccessOverlay
                saleSuccess={{ id: 'sale_1', saleNumber: 42, autoPrint: true }}
                onClose={onClose}
            />,
        );

        expect(screen.getByRole('img', { name: 'Precios al Día' })).toBeTruthy();
        expect(screen.getByText(/TICKET #0000042/i)).toBeTruthy();
        expect(screen.getByText(/Imprimiendo/i)).toBeTruthy();

        fireEvent.keyDown(window, { key: 'Enter' });
        expect(onClose).toHaveBeenCalledTimes(1);

        vi.advanceTimersByTime(2000);
        expect(onClose).toHaveBeenCalledTimes(2);
    });
});
