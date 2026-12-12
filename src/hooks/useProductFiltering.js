import { useMemo, useDeferredValue } from 'react';
import {
    INVENTORY_STOCK_FILTERS,
    getInventoryStockStatus,
    computeDaysRemaining,
} from '../utils/inventoryStockStatus';
import { matchesSearch as matchesSearchFields, compareProductsByName } from '../utils/searchMatch';
import { marginOverPricePercent } from '../utils/productCostFactor';
import { DUPLICATE_CODE_FILTER, findDuplicateCodeIndex } from '../utils/barcodeAssign';

export function useProductFiltering(products, searchTerm, activeCategory, sortField, sortDir, effectiveRate, salesVelocityMap = null) {
    const deferredSearchTerm = useDeferredValue(searchTerm);

    const filteredProducts = useMemo(() => {
        // Revisión de códigos repetidos: solo los artículos que comparten código, agrupados.
        const dupIndex = activeCategory === DUPLICATE_CODE_FILTER ? findDuplicateCodeIndex(products) : null;
        let result = products.filter(p => {
            const matchesSearch = matchesSearchFields([p.name, p.barcode], deferredSearchTerm);
            if (dupIndex) return matchesSearch && dupIndex.has(String(p.id));
            if (activeCategory === INVENTORY_STOCK_FILTERS.NEGATIVE) {
                return matchesSearch && getInventoryStockStatus(p, computeDaysRemaining(p, salesVelocityMap)) === 'negative';
            }
            if (activeCategory === INVENTORY_STOCK_FILTERS.OUT) {
                return matchesSearch && getInventoryStockStatus(p, computeDaysRemaining(p, salesVelocityMap)) === 'out';
            }
            if (activeCategory === INVENTORY_STOCK_FILTERS.LOW) {
                return matchesSearch && getInventoryStockStatus(p, computeDaysRemaining(p, salesVelocityMap)) === 'low';
            }
            const matchesCategory = activeCategory === 'todos' || p.category === activeCategory;
            return matchesSearch && matchesCategory;
        });

        if (dupIndex && !sortField) {
            result = [...result].sort((a, b) => dupIndex.get(String(a.id)).localeCompare(dupIndex.get(String(b.id))));
        }

        // Apply sort if active
        if (sortField) {
            result = [...result].sort((a, b) => {
                if (sortField === 'name') {
                    const cmp = compareProductsByName(a, b);
                    return sortDir === 'asc' ? cmp : -cmp;
                }
                let valA, valB;
                switch (sortField) {
                    case 'updatedAt':
                        valA = Date.parse(a.updatedAt || a.createdAt || '') || 0;
                        valB = Date.parse(b.updatedAt || b.createdAt || '') || 0;
                        break;
                    case 'createdAt':
                        valA = Date.parse(a.createdAt || a.updatedAt || '') || 0;
                        valB = Date.parse(b.createdAt || b.updatedAt || '') || 0;
                        break;
                    case 'price': valA = a.priceUsdt || 0; valB = b.priceUsdt || 0; break;
                    case 'stock': valA = a.stock ?? 0; valB = b.stock ?? 0; break;
                    case 'margin': {
                        const costA = a.costUsd || (a.costBs && effectiveRate > 0 ? a.costBs / effectiveRate : 0);
                        const costB = b.costUsd || (b.costBs && effectiveRate > 0 ? b.costBs / effectiveRate : 0);
                        valA = marginOverPricePercent(a.priceUsdt, costA) ?? -999;
                        valB = marginOverPricePercent(b.priceUsdt, costB) ?? -999;
                        break;
                    }
                    default: valA = 0; valB = 0;
                }
                if (valA < valB) return sortDir === 'asc' ? -1 : 1;
                if (valA > valB) return sortDir === 'asc' ? 1 : -1;
                return compareProductsByName(a, b);
            });
        }
        return result;
    }, [products, deferredSearchTerm, activeCategory, sortField, sortDir, effectiveRate, salesVelocityMap]);

    return { filteredProducts };
}
