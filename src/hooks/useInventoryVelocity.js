import { useState, useEffect } from 'react';
import { storageService } from '../utils/storageService';
import { calculateItemStockDeduction } from '../utils/granel'; // BULTOS-001

// Último mapa calculado en sesión para evitar que las fichas de Inventario salten
// al aparecer ~50 ms después el badge "~X días de stock".
let cachedVelocityMap = {};
let inflightVelocityPromise = null;

export async function prefetchInventoryVelocity() {
    if (inflightVelocityPromise) return inflightVelocityPromise;
    inflightVelocityPromise = (async () => {
        try {
            const allSales = await storageService.getItem('bodega_sales_v1', []);
            if (!allSales.length) return cachedVelocityMap;

            // Últimos 14 días
            const now = new Date();
            const fourteenDaysAgo = new Date(now);
            fourteenDaysAgo.setDate(fourteenDaysAgo.getDate() - 14);

            const recentSales = allSales.filter(s =>
                s.timestamp && new Date(s.timestamp) >= fourteenDaysAgo &&
                s.tipo !== 'COBRO_DEUDA' && s.tipo !== 'COBRO_CASHEA' && s.status !== 'ANULADA'
            );

            // Contar ventas por producto
            const velocityMap = {};
            recentSales.forEach(sale => {
                (sale.items || []).forEach(item => {
                    // BULTOS-001: clave por producto real (los items de unidad suelta
                    // llevan el sufijo '_unit' en el id o guardan _originalId) y
                    // cantidad en unidades canónicas — `qty` en modo bulto son bultos,
                    // no unidades, y stock está en unidades.
                    const key = String(item._originalId || item.id || item.name || '').replace(/_unit$/, '');
                    if (!velocityMap[key]) velocityMap[key] = 0;
                    velocityMap[key] += calculateItemStockDeduction(item);
                });
            });

            // Dividir entre 14 para obtener promedio diario
            Object.keys(velocityMap).forEach(k => {
                velocityMap[k] = velocityMap[k] / 14;
            });

            if (JSON.stringify(cachedVelocityMap) !== JSON.stringify(velocityMap)) {
                cachedVelocityMap = velocityMap;
            }
            return cachedVelocityMap;
        } catch (e) {
            // HOOK-022: no silenciar completamente; loguear en dev.
            console.warn('[useInventoryVelocity] Error computing sales velocity:', e);
            return cachedVelocityMap;
        } finally {
            inflightVelocityPromise = null;
        }
    })();
    return inflightVelocityPromise;
}

export function useInventoryVelocity(productsTrigger) {
    const [salesVelocityMap, setSalesVelocityMap] = useState(cachedVelocityMap);

    // HOOK-030: Extraer un primitivo estable del trigger para que el `useEffect`
    // no se re-corra por cambios de referencia del objeto/array original.
    // Si el caller pasa un array de productos, usamos su `length` como primitivo
    // (suficiente para detectar "cambió el catálogo" en este contexto). Si pasa
    // un número/string/boolean, lo usamos directamente.
    const productsPrimitive = typeof productsTrigger === 'object' && productsTrigger !== null
        ? (Array.isArray(productsTrigger) ? productsTrigger.length : Object.keys(productsTrigger).length)
        : productsTrigger;

    useEffect(() => {
        let active = true;
        prefetchInventoryVelocity().then((nextMap) => {
            if (!active) return;
            setSalesVelocityMap((prev) => (prev === nextMap ? prev : nextMap));
        });
        return () => { active = false; };
        // HOOK-030: dep primitiva — el efecto solo se re-corre cuando cambia el
        // valor numérico/string, no en cada render del caller.
    }, [productsPrimitive]);

    return { salesVelocityMap };
}
