// @vitest-environment jsdom
/**
 * Regresión de la tanda de debugging integral (Tandas 1-3):
 * - Bloqueo de doble clic en CierreCajaWizard, TransactionModal, ProductFormModal y ConfirmModal
 * - LanUpdateBanner mantiene installing=true cuando installNow inicia reinicio ({ ok: true })
 * - cloudBridge conserva snapshotDirty si ocurre una mutación mientras el push anterior está en vuelo
 */
import React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CierreCajaWizard from '../src/components/Dashboard/CierreCajaWizard';
import TransactionModal from '../src/components/Customers/TransactionModal';
import ConfirmModal from '../src/components/ConfirmModal';
import LanUpdateBanner from '../src/lan/LanUpdateBanner';
import ProductFormModal from '../src/components/Products/ProductFormModal';
import { createCloudBridge } from '../desktop/server/cloudBridge.mjs';

const mockUpdater = {
    getState: vi.fn(),
    onStateChange: vi.fn(() => () => {}),
    checkNow: vi.fn(),
    installNow: vi.fn(),
};

vi.mock('../src/lan/lanConfig', () => ({
    getElectronUpdaterApi: () => mockUpdater,
    LAN_MANUAL_UPDATE_EVENT: 'pdn-lan-manual-update',
}));

vi.mock('../src/context/ProductContext', () => ({
    useProductContext: () => ({
        products: [],
        categories: [{ id: 'otros', label: 'Otros', icon: '◆', color: 'emerald' }],
        setCategories: vi.fn(),
        granelUnitMode: 'kg_lt',
    }),
}));

vi.mock('../src/components/Toast', () => ({ showToast: vi.fn() }));

let host;
let root;

beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    vi.clearAllMocks();
});

afterEach(async () => {
    await act(async () => {
        root.unmount();
    });
    host.remove();
});

describe('Tanda debugging · bloqueos de doble clic y actualización', () => {
    it('CierreCajaWizard bloquea doble clic y espera onConfirm antes de reiniciar paso', async () => {
        let resolveConfirm;
        const onConfirm = vi.fn(() => new Promise((r) => { resolveConfirm = r; }));

        await act(async () => {
            root.render(
                <CierreCajaWizard
                    isOpen={true}
                    onClose={vi.fn()}
                    onConfirm={onConfirm}
                    blindClose={true}
                />,
            );
        });

        const step1Btn = Array.from(host.querySelectorAll('button')).find((b) => /Continuar al Conteo/i.test(b.textContent || ''));
        await act(async () => { step1Btn.click(); });

        const step2Btn = Array.from(host.querySelectorAll('button')).find((b) => /Calcular/i.test(b.textContent || ''));
        await act(async () => { step2Btn.click(); });

        const confirmBtn = Array.from(host.querySelectorAll('button')).find((b) => /Confirmar Cierre/i.test(b.textContent || ''));
        expect(confirmBtn).toBeTruthy();

        await act(async () => {
            confirmBtn.click();
            confirmBtn.click();
        });

        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(host.textContent).toContain('Cerrando caja...');
        expect(confirmBtn.disabled).toBe(true);

        await act(async () => {
            resolveConfirm();
        });
    });

    it('TransactionModal evita doble abono mientras handleTransaction está en vuelo', async () => {
        let resolveTx;
        const handleTransaction = vi.fn(() => new Promise((r) => { resolveTx = r; }));

        await act(async () => {
            root.render(
                <TransactionModal
                    transactionModal={{ isOpen: true, type: 'ABONO', customer: { id: 'c1', name: 'Ana', deuda: 10, favor: 0 } }}
                    setTransactionModal={vi.fn()}
                    transactionAmount="5"
                    setTransactionAmount={vi.fn()}
                    currencyMode="USD"
                    setCurrencyMode={vi.fn()}
                    paymentMethod="efectivo_usd"
                    setPaymentMethod={vi.fn()}
                    activePaymentMethods={[{ id: 'efectivo_usd', label: 'Efectivo $', currency: 'USD' }]}
                    bcvRate={50}
                    tasaCop={0}
                    copEnabled={false}
                    copPrimary={false}
                    handleTransaction={handleTransaction}
                />,
            );
        });

        const submitBtn = Array.from(host.querySelectorAll('button')).find((b) => /Abonar/i.test(b.textContent || ''));
        expect(submitBtn).toBeTruthy();

        await act(async () => {
            submitBtn.click();
            submitBtn.click();
        });

        expect(handleTransaction).toHaveBeenCalledTimes(1);
        expect(submitBtn.disabled).toBe(true);
        expect(host.textContent).toContain('Guardando...');

        await act(async () => {
            resolveTx();
        });
    });

    it('ProductFormModal bloquea el botón Guardar cuando isSaving=true', async () => {
        const handleSave = vi.fn();
        await act(async () => {
            root.render(
                <ProductFormModal
                    isOpen={true}
                    onClose={vi.fn()}
                    isEditing={false}
                    isSaving={true}
                    image=""
                    setImage={vi.fn()}
                    name="Harina PAN"
                    setName={vi.fn()}
                    barcode=""
                    setBarcode={vi.fn()}
                    category="otros"
                    setCategory={vi.fn()}
                    unit="unidad"
                    setUnit={vi.fn()}
                    priceUsd="1.20"
                    handlePriceUsdChange={vi.fn()}
                    priceBs="60"
                    handlePriceBsChange={vi.fn()}
                    pricingMode="usd"
                    setPricingMode={vi.fn()}
                    priceBsUsdRef="1.20"
                    setPriceBsUsdRef={vi.fn()}
                    handlePriceCopChange={vi.fn()}
                    priceCop=""
                    costUsd="0.90"
                    handleCostUsdChange={vi.fn()}
                    costBs=""
                    handleCostBsChange={vi.fn()}
                    costCop=""
                    handleCostCopChange={vi.fn()}
                    costFactor=""
                    handleCostFactorChange={vi.fn()}
                    stock="10"
                    setStock={vi.fn()}
                    lowStockAlert="2"
                    setLowStockAlert={vi.fn()}
                    unitsPerPackage="1"
                    setUnitsPerPackage={vi.fn()}
                    sellByUnit={false}
                    setSellByUnit={vi.fn()}
                    unitPriceUsd=""
                    setUnitPriceUsd={vi.fn()}
                    unitPriceCop=""
                    setUnitPriceCop={vi.fn()}
                    packagingType="unidad"
                    setPackagingType={vi.fn()}
                    packagingMode="simple"
                    setPackagingMode={vi.fn()}
                    presentations={[]}
                    setPresentations={vi.fn()}
                    costSourceLevel={1}
                    setCostSourceLevel={vi.fn()}
                    stockByLevel={{}}
                    setStockByLevel={vi.fn()}
                    ivaMode="exento"
                    setIvaMode={vi.fn()}
                    stockInLotes={false}
                    setStockInLotes={vi.fn()}
                    granelUnit="kg"
                    setGranelUnit={vi.fn()}
                    effectiveRate={50}
                    copEnabled={false}
                    copPrimary={false}
                    tasaCop={0}
                    isFormShaking={false}
                    handleImageUpload={vi.fn()}
                    handleSave={handleSave}
                    categories={[{ id: 'otros', label: 'Otros', icon: '◆', color: 'emerald' }]}
                />,
            );
        });

        const saveButtons = Array.from(host.querySelectorAll('button')).filter((b) => /Guardando\.\.\./i.test(b.textContent || ''));
        expect(saveButtons.length).toBeGreaterThan(0);
        for (const btn of saveButtons) {
            expect(btn.disabled).toBe(true);
            await act(async () => { btn.click(); });
        }
        expect(handleSave).not.toHaveBeenCalled();
    });

    it('ConfirmModal espera confirmación async antes de cerrar y previene doble clic', async () => {
        let resolveConfirm;
        const onConfirm = vi.fn(() => new Promise((r) => { resolveConfirm = r; }));
        const onClose = vi.fn();

        await act(async () => {
            root.render(
                <ConfirmModal
                    isOpen={true}
                    onClose={onClose}
                    onConfirm={onConfirm}
                    title="Eliminar"
                    confirmText="Sí, eliminar"
                />,
            );
        });

        const btn = Array.from(host.querySelectorAll('button')).find((b) => /Sí, eliminar/i.test(b.textContent || ''));
        await act(async () => {
            btn.click();
            btn.click();
        });

        expect(onConfirm).toHaveBeenCalledTimes(1);
        expect(onClose).not.toHaveBeenCalled();
        expect(btn.disabled).toBe(true);

        await act(async () => {
            resolveConfirm();
        });
        expect(onClose).toHaveBeenCalledTimes(1);
    });

    it('LanUpdateBanner mantiene el botón deshabilitado cuando installNow retorna ok:true', async () => {
        mockUpdater.getState.mockResolvedValue({
            supported: true,
            currentVersion: '1.7.2',
            status: 'downloaded',
            availableVersion: '1.7.3',
            downloaded: true,
        });
        mockUpdater.installNow.mockResolvedValue({ ok: true });

        await act(async () => {
            root.render(<LanUpdateBanner />);
        });

        const btn = host.querySelector('[data-testid="lan-update-install-btn"]');
        expect(btn).toBeTruthy();

        await act(async () => {
            btn.click();
        });
        expect(btn.disabled).toBe(true);
    });
});

describe('Tanda debugging · cloudBridge dirtyEpoch en pushSnapshotNow', () => {
    it('reprograma subida si ocurre una mutación mientras el push anterior está en vuelo', async () => {
        let releasePush;
        let pushCalls = 0;
        const bridge = createCloudBridge({
            lanDb: {
                getMeta: async () => ({
                    enabled: true,
                    cloudUrl: 'https://cloud.test',
                    cloudAnonKey: 'anon',
                    accountId: 'acc-1',
                    masterSecret: 'sec-1',
                }),
                setMeta: async () => {},
                buildSupervisorSnapshot: async () => ({ rev: pushCalls + 1 }),
            },
            rpcCaller: async (fn) => {
                if (fn === 'lan_bridge_push_snapshot') {
                    pushCalls += 1;
                    if (pushCalls === 1) {
                        await new Promise((r) => { releasePush = r; });
                    }
                    return { ok: true };
                }
                return [];
            },
        });

        await bridge.initFromDb();
        const firstPush = bridge.pushSnapshotNow();
        // Esperar a que la lectura de snapshot termine y el RPC quede en vuelo
        await new Promise((r) => setTimeout(r, 10));
        expect(typeof releasePush).toBe('function');
        // Mutación mientras el RPC anterior sigue en vuelo
        bridge.scheduleSnapshotPush(20);
        releasePush();
        await firstPush;

        // armPushDebounce reprograma a 400ms para asegurar que la mutación en vuelo suba
        await new Promise((r) => setTimeout(r, 480));
        expect(pushCalls).toBeGreaterThanOrEqual(2);
        bridge.stop();
    });
});
