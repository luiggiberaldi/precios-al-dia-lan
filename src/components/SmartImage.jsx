import { useMemo, useState, useEffect, useLayoutEffect, useRef } from 'react';
import { extractLanImagePath, getProductImageCandidates } from '../utils/imageFallback';
import { getCachedImage, getMemoryCachedImage, saveImageToCache } from '../services/imageBlobCache';

const isLocalCatalogCandidate = (value) => (
    typeof value === 'string' && value.startsWith('/images/catalog/')
);

// Caché en memoria a nivel de módulo para que al paginar, buscar o agregar al carrito
// una foto ya validada aparezca en el primer render (0 ms) sin parpadear al fallback.
const resolvedSrcCache = new Map();
const loadedUrlCache = new Set();
const failedKeySet = new Set();
const headProbeCache = new Map();

function probeLocalCandidate(candidate) {
    if (headProbeCache.has(candidate)) {
        return headProbeCache.get(candidate);
    }
    const req = fetch(candidate, {
        method: 'HEAD',
        cache: 'force-cache',
        credentials: 'same-origin',
    })
        .then((res) => {
            if (!res?.ok) return false;
            const ct = res.headers?.get('content-type') || '';
            // Evita falsos positivos cuando el servidor SPA devuelve index.html (200 text/html)
            if (ct && !ct.toLowerCase().startsWith('image/')) return false;
            return true;
        })
        .catch(() => false);
    headProbeCache.set(candidate, req);
    return req;
}

async function findLoadableCandidate(candidates, startIndex = 0) {
    for (let index = startIndex; index < candidates.length; index += 1) {
        const candidate = candidates[index];
        if (candidate.startsWith('data:')) return { index, url: candidate };

        // Si es una URL remota (http/https) o blob o archivo relativo, la entregamos directamente
        // a <img> y su onError manejará fallos sin bloquear por CORS.
        if (!isLocalCatalogCandidate(candidate)) {
            return { index, url: candidate };
        }

        // Validar antes de asignar `src` evita que un 404 local llegue al elemento
        // <img> y ensucie la consola con errores repetidos.
        const ok = await probeLocalCandidate(candidate);
        if (ok) return { index, url: candidate };
    }
    return null;
}

/**
 * SmartImage — Componente de imagen resiliente con resolución síncrona para fotos
 * ya en memoria/locales y doble capa de caché (IndexedDB + SW + Fallbacks).
 */
export default function SmartImage({
    src,
    alt = '',
    className = 'w-full h-full object-contain',
    fallbackIcon = null,
    product = null,
    onLoadStateChange = null,
}) {
    const rawSrc = src || product?.image || '';
    const productImagePath = product?.image_path || '';
    const cacheKey = rawSrc ? `${rawSrc}|${productImagePath}` : '';

    const candidates = useMemo(
        () => getProductImageCandidates({ image: rawSrc, image_path: productImagePath }),
        [rawSrc, productImagePath]
    );

    // Resolución síncrona instantánea: evita el parpadeo fallback -> foto al cambiar
    // de página, filtrar en el buscador, cambiar categoría o abrir la cesta.
    const syncSource = useMemo(() => {
        if (!rawSrc || candidates.length === 0) return null;
        if (rawSrc.startsWith('data:')) return rawSrc;
        const mem = getMemoryCachedImage(rawSrc);
        if (mem) return mem;
        if (cacheKey && resolvedSrcCache.has(cacheKey)) {
            return resolvedSrcCache.get(cacheKey);
        }
        if (extractLanImagePath(rawSrc) && !failedKeySet.has(cacheKey)) {
            return candidates[0] || rawSrc;
        }
        return null;
    }, [rawSrc, cacheKey, candidates]);

    const [asyncState, setAsyncState] = useState({ key: '', url: null, candidateIndex: 0, failed: false });

    useEffect(() => {
        if (!rawSrc || syncSource || failedKeySet.has(cacheKey) || candidates.length === 0) {
            return undefined;
        }
        let isMounted = true;

        (async () => {
            const localDataUrl = await getCachedImage(rawSrc);
            if (!isMounted) return;
            if (localDataUrl) {
                resolvedSrcCache.set(cacheKey, localDataUrl);
                setAsyncState({ key: cacheKey, url: localDataUrl, candidateIndex: 0, failed: false });
                return;
            }

            const match = await findLoadableCandidate(candidates, 0);
            if (!isMounted) return;
            if (match) {
                setAsyncState({ key: cacheKey, url: match.url, candidateIndex: match.index, failed: false });
            } else {
                failedKeySet.add(cacheKey);
                setAsyncState({ key: cacheKey, url: null, candidateIndex: 0, failed: true });
            }
        })();

        return () => { isMounted = false; };
    }, [rawSrc, cacheKey, candidates, syncSource]);

    const currentForKey = asyncState.key === cacheKey ? asyncState : null;
    const isKnownFailed = Boolean(cacheKey && failedKeySet.has(cacheKey)) || Boolean(currentForKey?.failed);
    const currentSource = isKnownFailed
        ? null
        : ((currentForKey ? currentForKey.url : syncSource) || null);
    const activeIndex = currentForKey?.candidateIndex ?? 0;

    const imgRef = useRef(null);
    const [loadedUrl, setLoadedUrl] = useState(null);

    const isLoaded = Boolean(
        currentSource && (
            loadedUrl === currentSource
            || loadedUrlCache.has(currentSource)
            || currentSource.startsWith('data:')
        )
    );

    // Si el navegador ya tiene la foto decodificada en su caché HTTP/memoria
    // antes del paint, la revelamos de inmediato sin esperar otro frame.
    useLayoutEffect(() => {
        const img = imgRef.current;
        if (currentSource && img && img.complete && img.naturalWidth > 0) {
            loadedUrlCache.add(currentSource);
            setLoadedUrl((prev) => (prev === currentSource ? prev : currentSource));
        }
    }, [currentSource]);

    const handleLoadSuccess = () => {
        if (currentSource) {
            loadedUrlCache.add(currentSource);
            setLoadedUrl(currentSource);
        }
        if (cacheKey && currentSource) {
            resolvedSrcCache.set(cacheKey, currentSource);
        }
        const sourceToCache = currentSource || rawSrc;
        if (navigator.onLine && sourceToCache && !sourceToCache.startsWith('data:')) {
            saveImageToCache(sourceToCache);
        }
    };

    const handleError = async () => {
        if (cacheKey) resolvedSrcCache.delete(cacheKey);
        if (currentSource) loadedUrlCache.delete(currentSource);
        const startIndex = activeIndex + 1;
        // Ocultar de inmediato el <img> roto mientras se prueba el siguiente candidato
        setAsyncState({ key: cacheKey, url: null, candidateIndex: startIndex, failed: true });
        const match = await findLoadableCandidate(candidates, startIndex);
        if (match) {
            setAsyncState({ key: cacheKey, url: match.url, candidateIndex: match.index, failed: false });
        } else {
            if (cacheKey) failedKeySet.add(cacheKey);
            setAsyncState({ key: cacheKey, url: null, candidateIndex: startIndex, failed: true });
        }
    };

    const hasVisibleImage = Boolean(currentSource && !isKnownFailed && candidates.length > 0 && isLoaded);
    useEffect(() => {
        onLoadStateChange?.(hasVisibleImage);
    }, [hasVisibleImage, onLoadStateChange]);

    if (!currentSource || isKnownFailed || candidates.length === 0) {
        return fallbackIcon;
    }

    const isInstantLocal = currentSource.startsWith('data:') || currentSource.startsWith('/');

    return (
        <img
            ref={imgRef}
            src={currentSource}
            alt={alt}
            className={className}
            style={isLoaded ? { color: 'transparent' } : { opacity: 0, color: 'transparent' }}
            onLoad={handleLoadSuccess}
            onError={handleError}
            loading={isInstantLocal ? 'eager' : 'lazy'}
            decoding={currentSource.startsWith('data:') ? 'sync' : 'async'}
        />
    );
}
