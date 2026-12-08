// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../src/services/imageBlobCache', () => ({
    getMemoryCachedImage: vi.fn(() => null),
    getCachedImage: vi.fn(async () => null),
    saveImageToCache: vi.fn(async () => {}),
}));

const { default: SmartImage } = await import('../src/components/SmartImage.jsx');

describe('SmartImage · render síncrono sin parpadeo al fallback', () => {
    let container;
    let root;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.appendChild(container);
        root = createRoot(container);
    });

    afterEach(() => {
        act(() => root?.unmount());
        container?.remove();
        vi.restoreAllMocks();
    });

    it('renderiza fotos data:image/webp en el primer frame sin pasar por fallbackIcon', () => {
        const dataUri = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
        act(() => {
            root.render(
                <SmartImage
                    src={dataUri}
                    alt="Harina"
                    fallbackIcon={<span data-testid="fallback">HP</span>}
                />
            );
        });
        expect(container.querySelector('[data-testid="fallback"]')).toBeNull();
        const img = container.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toBe(dataUri);
    });

    it('renderiza rutas /lan/images/ en el primer frame sin pasar por fallbackIcon', () => {
        act(() => {
            root.render(
                <SmartImage
                    src="/lan/images/foto-prueba.webp"
                    alt="Café"
                    fallbackIcon={<span data-testid="fallback">CF</span>}
                />
            );
        });
        expect(container.querySelector('[data-testid="fallback"]')).toBeNull();
        const img = container.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.getAttribute('src')).toContain('/lan/images/foto-prueba.webp');
    });

    it('reutiliza la resolución en caché al montar una nueva ficha sin volver a consultar ni mostrar fallback', async () => {
        const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
            ok: true,
            headers: new Headers({ 'content-type': 'image/webp' }),
        });

        await act(async () => {
            root.render(
                <SmartImage
                    src="/images/catalog/arroz-test-cache.webp"
                    alt="Arroz"
                    fallbackIcon={<span data-testid="fallback">AR</span>}
                />
            );
            await Promise.resolve();
            await Promise.resolve();
        });

        const firstImg = container.querySelector('img');
        expect(firstImg?.getAttribute('src')).toBe('/images/catalog/arroz-test-cache.webp');
        act(() => {
            firstImg.dispatchEvent(new Event('load'));
        });
        const callsAfterFirst = fetchMock.mock.calls.length;
        expect(callsAfterFirst).toBeGreaterThanOrEqual(1);

        // Montar otra ficha nueva (como al cambiar de página o añadir al carrito)
        const container2 = document.createElement('div');
        document.body.appendChild(container2);
        const root2 = createRoot(container2);
        act(() => {
            root2.render(
                <SmartImage
                    src="/images/catalog/arroz-test-cache.webp"
                    alt="Arroz 2"
                    fallbackIcon={<span data-testid="fallback">AR</span>}
                />
            );
        });
        expect(container2.querySelector('[data-testid="fallback"]')).toBeNull();
        expect(container2.querySelector('img')?.getAttribute('src')).toBe('/images/catalog/arroz-test-cache.webp');
        expect(container2.querySelector('img')?.style.opacity).toBe('');
        expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);

        act(() => root2.unmount());
        container2.remove();
    });

    it('oculta la imagen (opacity 0 + color transparent) antes de onLoad para evitar destello de alt/icono roto', () => {
        act(() => {
            root.render(
                <SmartImage
                    src="/lan/images/margarina-primera-carga.webp"
                    alt="Margarina Nelly 500gr"
                    fallbackIcon={<span data-testid="fallback">MN</span>}
                />
            );
        });

        const img = container.querySelector('img');
        expect(img).not.toBeNull();
        expect(img.style.opacity).toBe('0');
        expect(img.style.color).toBe('transparent');

        act(() => {
            img.dispatchEvent(new Event('load'));
        });

        expect(img.style.opacity).toBe('');
        expect(img.style.color).toBe('transparent');
    });
});
