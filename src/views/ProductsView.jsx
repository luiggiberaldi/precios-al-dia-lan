import React, { useState, useRef, useEffect, useMemo, useCallback } from 'react';
// v1.2.0: useReveal hook para animaciones reveal-on-scroll (design system "Precios al Día")
import { useReveal } from '../hooks/useReveal';
import { storageService } from '../utils/storageService';
// Cierre FIX-VENTAS-STOCK-SUPERVISOR §4: todo escritor del catálogo pasa por
// pos_write_lock (merge 3-way) para no pisar ventas u órdenes del supervisor.
import { persistCatalogLocked } from '../utils/catalogLock';
import { withLock } from '../utils/withLock';
import { showToast } from '../components/Toast';
import { Package, Plus, Trash2, X, Store, Tag, Pencil, Banknote, Search, ChevronLeft, ChevronRight, AlertTriangle, Box, Clock, Percent, Printer, CheckSquare, History } from 'lucide-react';
import { Modal } from '../components/Modal';
import { ProductShareModal } from '../components/ProductShareModal';
import { usePermissions, PERMISSIONS, ROLES } from '../hooks/usePermissions';

import ShareInventoryModal from '../components/ShareInventoryModal';
import { formatBs, formatUsd, smartCashRounding, getCop, getUsd } from '../utils/calculatorUtils';
import { generarEtiquetas } from '../utils/ticketGenerator';
import { useWallet } from '../hooks/useWallet';
import { BODEGA_CATEGORIES, UNITS, CATEGORY_COLORS } from '../config/categories';
import ProductCard from '../components/Products/ProductCard';
import ProductsTable from '../components/Products/ProductsTable';
import ProductFormModal from '../components/Products/ProductFormModal';
import ProductsToolbar from '../components/Products/ProductsToolbar';
import ConfirmModal from '../components/ConfirmModal';
import CategoryManagerModal from '../components/Products/CategoryManagerModal';
import BulkPriceAdjustModal from '../components/Products/BulkPriceAdjustModal';
import StockBatchModal from '../components/Products/StockBatchModal';
import InventoryCountModal from '../components/Products/InventoryCountModal';
import InvoiceImportModal from '../components/Products/InvoiceImportModal';
import PlanLockModal from '../components/common/PlanLockModal';
import { usePlanFeatures } from '../hooks/usePlanFeatures';
import { getMemberCountMode, RBAC_UPDATED_EVENT } from '../security/rbacConfig';
import { COUNT_STATUS, computeApprovalAdjustments, readInventoryCounts } from '../services/inventoryCountService';
import { safeUuid } from '../utils/safeUuid';
import { round2, round3, mulR, sumR } from '../utils/dinero';
import { useOfflineQueue } from '../hooks/useOfflineQueue';
import ProductKardexModal from '../components/Products/ProductKardexModal';
import InventoryMovementsModal from '../components/Products/InventoryMovementsModal';
import { useProductContext } from '../context/ProductContext';
import EmptyState from '../components/EmptyState';
import Skeleton from '../components/Skeleton';
import SwipeableItem from '../components/SwipeableItem';
import { useInventoryVelocity } from '../hooks/useInventoryVelocity';
import { useProductFiltering } from '../hooks/useProductFiltering';
import { SMART_FILTER_EVENT, consumePendingSmartStockFilter } from '../utils/smartStockAlerts';
import { useProductForm } from '../hooks/useProductForm';
import {
    saveProductDraft,
    loadProductDraft,
    clearProductDraft,
    hasMeaningfulDraftContent,
    formatDraftAge,
} from '../utils/productDraftStorage';
import { findOtherProductWithCode, findProductByCode, DUPLICATE_CODE_FILTER } from '../utils/barcodeAssign';
import { findSimilarNameProduct, shouldCheckName } from '../utils/similarName';
import {
    validatePresentationCoherence,
    computeFactorToBase,
    reconcileCostCascade,
    projectLegacyFieldsFromPresentations,
    resolveProductPresentations,
} from '../utils/presentations';
import { isPackageProduct, packageFactor } from '../utils/inventoryValuation';
import DuplicateNameConfirm from '../components/Products/DuplicateNameConfirm';
import DuplicateMergeModal from '../components/Products/DuplicateMergeModal';
import StockZeroConfirmModal from '../components/Products/StockZeroConfirmModal';
import { useCart } from '../context/CartContext';
import { deriveCartFields } from '../utils/cartSync';
import {
    CHECK_DUPS_AFTER_IMPORT_KEY,
    buildMergedProduct,
    findDuplicateGroups,
    loadIgnoredDupSignatures,
    saveIgnoredDupSignatures,
} from '../utils/duplicateMerge';
import { isLikelyBarcode, normalizeBarcode } from '../utils/barcodeNormalizer';
import { useProductSorting } from '../hooks/useProductSorting';
import { buildProductPayload, applyProductFormEdit, derivePricingFromEdit, roundDerivedPrice, formatPriceUsdInput } from '../utils/productProcessor';
import { getGranelUnitMode, isGranelProduct, normalizeStockValue } from '../utils/granel'; // GRANEL-001 / GRANEL-DUAL
import {
    INVENTORY_STOCK_FILTERS,
    computeDaysRemaining,
    countInventoryStockBuckets,
} from '../utils/inventoryStockStatus';
import { uploadProductImage, migrateCatalogImagesOnce } from '../utils/imageUpload';
// useAuthStore removed - single-user app
import { useAudit } from '../hooks/useAudit';
import { flushNubeStockNow, isNubeSyncActive, submitNubeStockCount, submitNubeStockMovement } from '../nube/localWriteHook';
import { readMemberSession } from '../nube/memberSession';

export const ProductsView = ({ rates, triggerHaptic, onNavigate }) => {
    // v1.2.0: reveal-on-scroll para banners y secciones de cabecera (NO en grid paginado para evitar re-trigger).
    const revealRef = useReveal();

    // ─── STATE DEL HOOK ─────────────────────────────────────
    const {
        products, setProducts,
        categories, setCategories,
        isLoadingProducts,
        streetRate, setStreetRate,
        useAutoRate, setUseAutoRate,
        customRate, setCustomRate,
        effectiveRate,
        copEnabled,
        copPrimary,
        tasaCop,
        adjustStock: baseAdjustStock,
        setDirectStock: baseSetDirectStock
    } = useProductContext();
    const { can, role, usuarioActivo, requireLogin, canViewStock } = usePermissions();
    const canEditProducts = can(PERMISSIONS.PRODUCTS_EDIT);
    const canDeleteProducts = can(PERMISSIONS.PRODUCTS_DELETE);
    const canViewCost = can(PERMISSIONS.PRODUCTS_VIEW_COST);
    const canSellProducts = can(PERMISSIONS.SALES_CREATE);
    const canCountInventory = can(PERMISSIONS.INVENTORY_COUNT);
    const isCajero = !canEditProducts;
    const isCountBoss = useMemo(() => {
        if (!requireLogin) return true; // Modo abierto sin login obligatorio
        return role === ROLES.DUENO || (role === ROLES.ENCARGADO && can(PERMISSIONS.INVENTORY_ADJUST));
    }, [role, requireLogin, can]);
    const [countMode, setCountMode] = useState(() => getMemberCountMode(usuarioActivo));
    const [isInventoryCountOpen, setIsInventoryCountOpen] = useState(false);
    const planCaps = usePlanFeatures();
    const [showBlindCountLock, setShowBlindCountLock] = useState(false);
    const [pendingCountReview, setPendingCountReview] = useState(0);

    useEffect(() => {
        const refreshCountMode = () => setCountMode(getMemberCountMode(usuarioActivo));
        refreshCountMode();
        if (typeof window === 'undefined') return undefined;
        window.addEventListener(RBAC_UPDATED_EVENT, refreshCountMode);
        return () => window.removeEventListener(RBAC_UPDATED_EVENT, refreshCountMode);
    }, [usuarioActivo]);

    useEffect(() => {
        if (!canCountInventory) return;
        readInventoryCounts()
            .then((list) => setPendingCountReview(list.filter((c) => c.status === COUNT_STATUS.PENDING_REVIEW).length))
            .catch(() => {});
    }, [canCountInventory, isInventoryCountOpen]);

    const handleApplyApprovedCount = async (countRecord) => {
        const allowNegative = localStorage.getItem('allow_negative_stock') === 'true';
        const productsById = new Map((products || []).map((p) => [String(p.id), p]));
        const { adjustments } = computeApprovalAdjustments(countRecord, productsById, { allowNegative });
        for (const adj of adjustments) {
            await setDirectStock(adj.productId, adj.finalStock);
        }
        auditLog?.('INVENTARIO', 'CONTEO_APROBADO', `${countRecord.title} (${adjustments.length} artículos)`);
    };
    const { setCart } = useCart();
    const { log: auditLog } = useAudit();

    // Envolver adjustStock para incluir registro de movimiento + motivo + haptic
    const adjustStock = async (productId, delta, meta = null) => {
        triggerHaptic && triggerHaptic();
        if (isNubeSyncActive() && meta?.reason) {
            await submitNubeStockMovement(productId, delta, meta.reason, meta.note);
        }
        await baseAdjustStock(productId, delta);
        // Nube: el ajuste confirmado sube al servidor YA (las otras cajas lo ven por
        // Realtime). Sin la nube devuelve null y todo sigue como en Bodega.
        const nube = await flushNubeStockNow();
        if (nube && !nube.ok) {
            showToast(nube.message, nube.queued ? 'warning' : 'error');
            // Si el servidor rechazó definitivamente el ajuste (p. ej. sin permiso),
            // NO registrar un movimiento fantasma en el historial local (M2).
            if (!nube.queued) return;
        }

        // Registro silencioso del ajuste de inventario bajo pos_write_lock
        try {
            const product = products.find(p => p.id === productId);
            const record = {
                id: `adj_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                timestamp: new Date().toISOString(),
                tipo: delta > 0 ? 'AJUSTE_ENTRADA' : 'AJUSTE_SALIDA',
                reason: meta?.reason || 'AJUSTE',
                note: meta?.note || (delta > 0 ? 'Ajuste de entrada en inventario' : 'Ajuste de salida en inventario'),
                items: [{ id: productId, name: product?.name || 'Producto', qty: Math.abs(delta) }],
                totalUsd: 0,
                totalBs: 0,
                status: 'COMPLETADA',
            };
            await withLock('pos_write_lock', async () => {
                const sales = await storageService.getItem('bodega_sales_v1', []);
                await storageService.setItem('bodega_sales_v1', [...sales, record]);
            });
        } catch (e) { /* silencioso */ }
    };

    // En modo Nube/LAN, fijar stock directamente usa CONTEO físico objetivo en el servidor
    // para evitar carreras con ventas concurrentes de otra caja (T03).
    const setDirectStock = async (productId, newStockRaw) => {
        if (isNubeSyncActive()) {
            const product = products.find(p => p.id === productId);
            const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
            const normalized = normalizeStockValue(newStockRaw, product ? isGranelProduct(product) : false);
            const target = allowNeg ? normalized : Math.max(0, normalized);
            await submitNubeStockCount(productId, target, 'Conteo directo en inventario');
        }
        await baseSetDirectStock(productId, newStockRaw);
        if (isNubeSyncActive()) {
            const nube = await flushNubeStockNow();
            if (nube && !nube.ok) showToast(nube.message, nube.queued ? 'warning' : 'error');
        }
    };

    // ─── FASE 4: LIMPIEZA Y FUSIÓN DE DUPLICADOS ───────────────
    const [isDuplicateMergeOpen, setIsDuplicateMergeOpen] = useState(false);
    const [ignoredDupSignatures, setIgnoredDupSignatures] = useState(() => loadIgnoredDupSignatures());
    const [postImportDupsDismissed, setPostImportDupsDismissed] = useState(() => {
        try { return localStorage.getItem(CHECK_DUPS_AFTER_IMPORT_KEY) !== 'true'; } catch { return true; }
    });
    const dupSummary = useMemo(
        () => (isCajero ? { groups: [], barcodeGroups: [], nameGroups: [], ignoredGroups: [] } : findDuplicateGroups(products, { ignoredSignatures: ignoredDupSignatures })),
        [products, ignoredDupSignatures, isCajero],
    );
    const dismissPostImportDups = () => {
        setPostImportDupsDismissed(true);
        try { localStorage.removeItem(CHECK_DUPS_AFTER_IMPORT_KEY); } catch { /* sin almacenamiento */ }
    };
    const handleIgnoreDupGroup = (signature) => {
        const next = [...new Set([...ignoredDupSignatures, signature])];
        setIgnoredDupSignatures(next);
        saveIgnoredDupSignatures(next);
        showToast('Grupo marcado como artículos distintos', 'info');
    };
    const handleRestoreIgnoredDups = () => {
        setIgnoredDupSignatures([]);
        saveIgnoredDupSignatures([]);
    };
    const handleMergeDuplicateGroup = async (keepId, absorbedIds, { sumStock = true } = {}) => {
        const keep = products.find((p) => String(p.id) === String(keepId));
        if (!keep) return;
        const removeSet = new Set(absorbedIds.map(String));
        const absorbed = products.filter((p) => removeSet.has(String(p.id)));
        if (absorbed.length === 0) return;

        const built = buildMergedProduct(keep, absorbed, { sumStock });
        if (!built) return;
        const updatedProducts = products
            .filter((p) => !removeSet.has(String(p.id)))
            .map((p) => (String(p.id) === String(keepId) ? built.merged : p));

        const persistedProducts = await persistCatalogLocked({
            local: updatedProducts,
            base: products,
            storage: storageService,
        }).catch((err) => {
            console.error('[ProductsView] No se pudo fusionar duplicados:', err);
            return updatedProducts;
        });

        setProducts(persistedProducts);
        triggerHaptic && triggerHaptic();
        auditLog(
            'INVENTARIO',
            'DUPLICADOS_FUSIONADOS',
            `Fusionados ${absorbed.length} duplicado(s) en "${keep.name}" (stock: ${keep.stock ?? 0} → ${built.merged.stock ?? 0})`,
        );

        let clearedAbsorbed = false;
        if (isNubeSyncActive()) {
            for (const dup of absorbed) {
                if (Number(dup.stock || 0) !== 0) {
                    await submitNubeStockCount(dup.id, 0, `Duplicado fusionado en "${keep.name}"`);
                    clearedAbsorbed = true;
                }
            }
        }

        if (built.stockDelta !== 0 || clearedAbsorbed) {
            const nube = await flushNubeStockNow();
            if (nube && !nube.ok) {
                showToast(nube.message, nube.queued ? 'warning' : 'error');
                return;
            }
        }
        showToast(`Fusionado en «${keep.name}» (${absorbed.length} eliminado${absorbed.length > 1 ? 's' : ''})`, 'success');
    };

    // Modal UI States
    const [isCategoryManagerOpen, setIsCategoryManagerOpen] = useState(false);
    const [isModalOpen, setIsModalOpen] = useState(false);
    const [isSavingProduct, setIsSavingProduct] = useState(false);
    const savingProductRef = useRef(false);
    const [highPriceConfirm, setHighPriceConfirm] = useState(null); // { price, pendingData }
    const [nameDupConfirm, setNameDupConfirm] = useState(null); // { owner, pendingData }
    const [stockZeroConfirm, setStockZeroConfirm] = useState(null); // { pendingData }
    const sellAfterSaveRef = useRef(false);

    const [isShareOpen, setIsShareOpen] = useState(false);
    const [isBulkPriceOpen, setIsBulkPriceOpen] = useState(false);
    const [isStockBatchOpen, setIsStockBatchOpen] = useState(false);
    const [isInvoiceImportOpen, setIsInvoiceImportOpen] = useState(false);
    const [importSuppliers, setImportSuppliers] = useState([]);
    const { isOnline } = useOfflineQueue();

    useEffect(() => {
        if (!isInvoiceImportOpen) return undefined;
        let alive = true;
        storageService.getItem('bodega_suppliers_v1', []).then((list) => {
            if (alive) setImportSuppliers(Array.isArray(list) ? list : []);
        }).catch(() => {});
        return () => { alive = false; };
    }, [isInvoiceImportOpen]);

    const handleConfirmInvoiceImport = async ({ rows = [], supplierMeta = null, invoiceMeta = null } = {}) => {
        if (!Array.isArray(rows) || rows.length === 0) return;
        const nowIso = new Date().toISOString();
        const byId = new Map(products.map((p) => [String(p.id), p]));
        const updatedMap = new Map(products.map((p) => [String(p.id), p]));
        const createdProducts = [];
        const restockAdjustments = [];

        const invNum = String(invoiceMeta?.invoiceNumber || supplierMeta?.invoiceNumber || '').trim();
        const supName = String(invoiceMeta?.supplierName || '').trim();
        const invoiceRefParts = [];
        if (invNum) invoiceRefParts.push(`Factura #${invNum}`);
        if (supName) invoiceRefParts.push(supName);
        const invoiceRefPrefix = invoiceRefParts.length > 0 ? `Compra ${invoiceRefParts.join(' · ')}` : 'Compra por factura';

        for (const row of rows) {
            const isGranelRow = Boolean(row.isGranel);
            const qtyNum = Math.max(0, Number(row.qty) || 0);
            const uppNum = isGranelRow ? 1 : Math.max(1, Math.trunc(Number(row.unitsPerPackage) || 1));
            const addUnits = isGranelRow ? round3(qtyNum) : round2(mulR(qtyNum, uppNum));
            const unitCost = round2(Math.max(0, Number(row.unitCostUsd) || 0));
            const salePrice = round2(Math.max(0, Number(row.salePriceUsd) || 0));

            if (row.action === 'restock' && row.matchedProductId && byId.has(String(row.matchedProductId))) {
                const prev = updatedMap.get(String(row.matchedProductId));
                let updatedProduct;

                // ERR-055 / BULTOS-001: respetar semántica canónica de presentaciones multinivel y bultos
                if (Array.isArray(prev.presentations) && prev.presentations.length > 0) {
                    const baseLevels = resolveProductPresentations(prev).map((lvl) => {
                        if (lvl.id === 'unit') {
                            return {
                                ...lvl,
                                ...(unitCost > 0 ? { costUsd: unitCost } : {}),
                                ...(salePrice > 0 && lvl.sellable ? { priceUsd: salePrice } : {}),
                            };
                        }
                        return lvl;
                    });
                    const cascadedLevels = unitCost > 0
                        ? reconcileCostCascade(baseLevels, 'unit', unitCost)
                        : baseLevels;
                    const projected = projectLegacyFieldsFromPresentations(cascadedLevels, {
                        packagingMode: prev.packagingMode,
                        costSourceLevel: prev.costSourceLevel,
                        baseBarcode: prev.barcode,
                    });
                    updatedProduct = {
                        ...prev,
                        ...projected,
                        updatedAt: nowIso,
                    };
                } else if (isPackageProduct(prev)) {
                    const factor = Math.max(1, Number(packageFactor(prev)) || 1);
                    const nextPackCost = unitCost > 0 ? round2(mulR(unitCost, factor)) : prev.costUsd;
                    const nextUnitRetail = salePrice > 0 ? salePrice : prev.unitPriceUsd;
                    const nextPackRetail = (!prev.sellByUnit && salePrice > 0)
                        ? round2(mulR(salePrice, factor))
                        : prev.priceUsd;
                    updatedProduct = {
                        ...prev,
                        costUsd: nextPackCost,
                        ...(prev.sellByUnit ? { unitPriceUsd: nextUnitRetail } : { priceUsd: nextPackRetail, priceUsdt: nextPackRetail }),
                        updatedAt: nowIso,
                    };
                } else {
                    updatedProduct = {
                        ...prev,
                        costUsd: unitCost > 0 ? unitCost : prev.costUsd,
                        priceUsd: salePrice > 0 ? salePrice : prev.priceUsd,
                        updatedAt: nowIso,
                    };
                }

                // Actualizamos costo/precio aquí y delegamos el +stock a adjustStock con motivo COMPRA
                updatedMap.set(String(prev.id), updatedProduct);
                if (addUnits > 0) {
                    const qtySummary = isGranelRow
                        ? `${addUnits} ${row.unitLabel || 'kg'}`
                        : (uppNum > 1 ? `${qtyNum} bulto(s) x ${uppNum} = ${addUnits} unid.` : `${addUnits} unid.`);
                    restockAdjustments.push({
                        id: prev.id,
                        delta: addUnits,
                        note: `${invoiceRefPrefix} (${qtySummary})`,
                    });
                }
            } else {
                const basePrice = salePrice > 0 ? salePrice : unitCost;
                let presentationFields = {
                    packagingType: isGranelRow ? 'granel' : 'suelto',
                    unit: isGranelRow ? 'kg' : 'unidad',
                    costUsd: unitCost,
                    priceUsd: basePrice,
                };

                if (!isGranelRow && row.savePackPresentation && uppNum > 1) {
                    const rawLevels = computeFactorToBase([
                        { id: 'unit', level: 1, name: 'Unidad', containsQty: 1, sellable: true, costUsd: unitCost, priceUsd: basePrice },
                        { id: 'pack', level: 2, name: 'Bulto', containsQty: uppNum, sellable: false, costUsd: round2(mulR(unitCost, uppNum)) },
                    ]);
                    const cascaded = unitCost > 0 ? reconcileCostCascade(rawLevels, 'unit', unitCost) : rawLevels;
                    presentationFields = projectLegacyFieldsFromPresentations(cascaded, {
                        packagingMode: 'multilevel',
                        costSourceLevel: 'pack',
                        baseBarcode: String(row.barcode || '').trim(),
                    });
                }

                const newProd = {
                    id: safeUuid(),
                    name: String(row.name || '').trim(),
                    barcode: String(row.barcode || '').trim(),
                    category: String(row.category || 'Viveres').trim(),
                    stock: addUnits,
                    ...presentationFields,
                    image: row.autoImage || '',
                    createdAt: nowIso,
                    updatedAt: nowIso,
                };
                createdProducts.push(newProd);
            }
        }

        const nextProducts = [...createdProducts, ...Array.from(updatedMap.values())];
        const persistedProducts = await persistCatalogLocked({
            local: nextProducts,
            base: products,
            storage: storageService,
        });
        setProducts(persistedProducts);

        // Registrar las reposiciones vía adjustStock con motivo COMPRA para que queden en Movimientos (LAN/Nube y local)
        for (const adj of restockAdjustments) {
            try {
                await adjustStock(adj.id, adj.delta, { reason: 'COMPRA', note: adj.note });
            } catch (err) {
                console.error('Error aplicando ajuste de reposición por factura:', err);
            }
        }

        if (supplierMeta && supplierMeta.supplierId && supplierMeta.totalUsd > 0) {
            await withLock('bodega_supplier_invoices_v1', async () => {
                const currentInvoices = await storageService.getItem('bodega_supplier_invoices_v1', []);
                const list = Array.isArray(currentInvoices) ? currentInvoices : [];
                const todayDate = new Date();
                let dueDate = '';
                if (!supplierMeta.isPaid && supplierMeta.creditDays > 0) {
                    const dueObj = new Date(todayDate.getTime() + supplierMeta.creditDays * 24 * 60 * 60 * 1000);
                    dueDate = `${dueObj.getFullYear()}-${String(dueObj.getMonth() + 1).padStart(2, '0')}-${String(dueObj.getDate()).padStart(2, '0')}`;
                }
                const newInvoice = {
                    id: safeUuid(),
                    supplierId: supplierMeta.supplierId,
                    invoiceNumber: supplierMeta.invoiceNumber || '',
                    amountUsd: round2(supplierMeta.totalUsd),
                    date: nowIso,
                    timestamp: nowIso,
                    dueDate,
                    status: supplierMeta.isPaid ? 'PAGADA' : 'PENDIENTE',
                    notes: `Importada desde Inventario (${rows.length} artículos)`,
                };
                await storageService.setItem('bodega_supplier_invoices_v1', [newInvoice, ...list]);
            });
        }

        const parts = [];
        if (restockAdjustments.length > 0) parts.push(`${restockAdjustments.length} reposiciones`);
        if (createdProducts.length > 0) parts.push(`${createdProducts.length} nuevos`);
        showToast(`Mercancía ingresada: ${parts.join(' · ')}`, 'success');
    };
    const [deleteCategoryConfirmId, setDeleteCategoryConfirmId] = useState(null);

    // Share State
    const [shareProduct, setShareProduct] = useState(null);
    const { accounts } = useWallet();

    // Paginación, Búsqueda y Filtro por Categoría
    const [searchTerm, setSearchTerm] = useState('');
    const [activeCategory, setActiveCategory] = useState('todos');
    const [currentPage, setCurrentPage] = useState(1);
    const productsScrollRef = useRef(null);
    const prevPageRef = useRef(currentPage);

    useEffect(() => {
        if (prevPageRef.current === currentPage) return;
        prevPageRef.current = currentPage;
        productsScrollRef.current?.scrollTo({ top: 0 });
        if (revealRef && revealRef.current) {
            revealRef.current.scrollTo({ top: 0 });
        }
    }, [currentPage]);

    const { sortField, sortDir, setSortField, setSortDir } = useProductSorting();
    const [viewMode, setViewMode] = useState(() => {
        try {
            return localStorage.getItem('inventory_view_mode') === 'table' ? 'table' : 'grid';
        } catch {
            return 'grid';
        }
    });
    const handleChangeViewMode = (mode) => {
        const next = mode === 'table' ? 'table' : 'grid';
        setViewMode(next);
        try { localStorage.setItem('inventory_view_mode', next); } catch { /* sin almacenamiento */ }
        setCurrentPage(1);
    };
    const [mobileLayout, setMobileLayout] = useState(() => {
        try {
            return localStorage.getItem('inventory_mobile_layout') === 'grid' ? 'grid' : 'list';
        } catch {
            return 'list';
        }
    });
    const handleChangeMobileLayout = (layout) => {
        const next = layout === 'grid' ? 'grid' : 'list';
        setMobileLayout(next);
        try { localStorage.setItem('inventory_mobile_layout', next); } catch { /* sin almacenamiento */ }
    };
    const handleSortColumn = (field) => {
        if (sortField === field) {
            setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
        } else {
            setSortField(field);
            setSortDir('asc');
        }
        setCurrentPage(1);
    };
    const handleChangeSort = (value) => {
        if (!value) {
            setSortField('name');
            setSortDir('asc');
        } else {
            const [field, dir] = value.split(':');
            setSortField(field);
            setSortDir(dir || 'asc');
        }
        setCurrentPage(1);
    };
    const [itemsPerPage, setItemsPerPage] = useState(() => {
        const w = window.innerWidth;
        return w >= 1536 ? 30 : w >= 1280 ? 24 : w >= 1024 ? 20 : w >= 768 ? 12 : w >= 640 ? 9 : 8;
    });
    useEffect(() => {
        const handleResize = () => {
            const w = window.innerWidth;
            setItemsPerPage(w >= 1536 ? 30 : w >= 1280 ? 24 : w >= 1024 ? 20 : w >= 768 ? 12 : w >= 640 ? 9 : 8);
        };
        window.addEventListener('resize', handleResize);
        return () => window.removeEventListener('resize', handleResize);
    }, []);

    // ─── FASE 3 (Egress): migración única de imágenes base64 → Storage ───────
    // Las imágenes viejas viven como base64 dentro de bodega_products_v1 (el doc
    // que se sincroniza por Realtime). El barrido vive en migrateCatalogImagesOnce
    // (compartido con el arranque de useCloudSync): sube cada base64 a Storage,
    // lo reemplaza por URL y fija su flag solo si migró todo sin fallos. Guardado
    // por flag; solo online; en segundo plano; nunca pierde imágenes.
    useEffect(() => {
        let cancelled = false;
        const timer = setTimeout(async () => {
            try {
                const res = await migrateCatalogImagesOnce({
                    readProducts: async () => (await storageService.getItem('bodega_products_v1', [])) || [],
                    saveProducts: async (out, base) => {
                        // Cierre §4: la migración no pisa cambios concurrentes (ventas,
                        // órdenes del supervisor): merge 3-way bajo pos_write_lock.
                        const merged = await persistCatalogLocked({ local: out, base, storage: storageService });
                        if (!cancelled) setProducts(merged);
                    },
                });
                if (!cancelled && res.migrated > 0) {
                    showToast(`${res.migrated} imágenes movidas a la nube`, 'success');
                }
            } catch {
                // Silencioso: se reintenta en la próxima sesión.
            }
        }, 4000);

        return () => { cancelled = true; clearTimeout(timer); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Selección múltiple para etiquetas
    const [selectedIds, setSelectedIds] = useState(new Set());

    // ─── COP PRICE CORRECTION ─────────────────────────────────
    const [copCorrectionDismissed, setCopCorrectionDismissed] = useState(false);
    const suspectCopProducts = useMemo(() => {
        if (!copEnabled || !tasaCop || tasaCop <= 0) return [];
        // Products with priceUsdt >= 500 are likely COP values stored as USD
        return products.filter(p => p.priceUsdt >= 500);
    }, [products, copEnabled, tasaCop]);

    const handleFixCopPrices = () => {
        if (suspectCopProducts.length === 0 || !tasaCop || tasaCop <= 0) return;
        const idsToFix = new Set(suspectCopProducts.map(p => p.id));
        const nowIso = new Date().toISOString();
        setProducts(prev =>
            prev.map(p => {
                if (!idsToFix.has(p.id)) return p;
                const correctedUsd = parseFloat((p.priceUsdt / tasaCop).toFixed(4));
                // FIN-030: mantener el par de alias sincronizado (priceUsdt + priceUsd)
                const updated = { ...p, priceUsdt: correctedUsd, priceUsd: correctedUsd, updatedAt: nowIso };
                if (p.unitPriceUsd && p.unitPriceUsd > 0) {
                    updated.unitPriceUsd = parseFloat((p.unitPriceUsd / tasaCop).toFixed(4));
                }
                if (p.costUsd && p.costUsd >= 500) {
                    updated.costUsd = parseFloat((p.costUsd / tasaCop).toFixed(4));
                    updated.costBs = parseFloat((updated.costUsd * effectiveRate).toFixed(2));
                }
                return updated;
            })
        );
        showToast(`${suspectCopProducts.length} productos corregidos: pesos → USD`, 'success');
        auditLog('INVENTARIO', 'CORRECCION_COP_A_USD', `Corregidos ${suspectCopProducts.length} productos de COP a USD con tasa ${tasaCop}`);
        setCopCorrectionDismissed(true);
    };
    
    const handleToggleSelect = (id) => {
        const newSet = new Set(selectedIds);
        if (newSet.has(id)) newSet.delete(id);
        else newSet.add(id);
        setSelectedIds(newSet);
    };

    const handleSelectAll = (e) => {
        if (e.target.checked) {
            setSelectedIds(new Set(paginatedProducts.map(p => p.id)));
        } else {
            setSelectedIds(new Set());
        }
    };

    const handlePrintSelected = async () => {
        const toPrint = products.filter(p => selectedIds.has(p.id));
        if (toPrint.length === 0) return;
        setSelectedIds(new Set());
        const res = await generarEtiquetas(toPrint, effectiveRate, copEnabled, tasaCop);
        if (res?.mode === 'electron' || res?.mode === 'lan') {
            showToast(`${toPrint.length} etiquetas enviadas a la impresora`, 'success');
        } else {
            showToast(`Generando ${toPrint.length} etiquetas`, 'success');
        }
    };

    const handlePrintSingle = async (p) => {
        const res = await generarEtiquetas([p], effectiveRate, copEnabled, tasaCop);
        if (res?.mode === 'electron' || res?.mode === 'lan') {
            showToast(`Etiqueta de «${p.name}» enviada a la impresora`, 'success');
        }
    };

    // Form State (Product Edit/Create)
    const {
        editingId, setEditingId,
        name, setName,
        barcode, setBarcode,
        priceUsd, setPriceUsd,
        priceBs, setPriceBs,
        pricingMode, setPricingMode,
        priceBsUsdRef, setPriceBsUsdRef,
        costUsd, setCostUsd,
        costBs, setCostBs,
        costFactor, setCostFactor,
        stock, setStock,
        stockTouched,
        unit, setUnit,
        unitsPerPackage, setUnitsPerPackage,
        sellByUnit, setSellByUnit,
        unitPriceUsd, setUnitPriceUsd,
        category, setCategory,
        lowStockAlert, setLowStockAlert,
        image, setImage,
        packagingType, setPackagingType,
        packagingMode, setPackagingMode,
        presentations, setPresentations,
        costSourceLevel, setCostSourceLevel,
        stockByLevel, setStockByLevel,
        stockInLotes, setStockInLotes,
        granelUnit, setGranelUnit,
        ivaMode, setIvaMode,
        isFormShaking, setIsFormShaking,
        resetForm,
        populateForm,
        restoreFormDraft,
    } = useProductForm();
    const fileInputRef = useRef(null);
    const categoryScrollRef = useRef(null);

    // Form State (Category create)
    const [newCategoryName, setNewCategoryName] = useState('');
    const [newCategoryIcon, setNewCategoryIcon] = useState('📦');

    // Delete State
    const [deleteId, setDeleteId] = useState(null);
    const [isDeleteAllModalOpen, setIsDeleteAllModalOpen] = useState(false);
    const [deleteAllConfirmText, setDeleteAllConfirmText] = useState('');
    const [kardexProduct, setKardexProduct] = useState(null);
    const [isMovementsOpen, setIsMovementsOpen] = useState(false);

    // ─── SALES VELOCITY (Días de Inventario) ────────────────
    const { salesVelocityMap } = useInventoryVelocity(products.length);

    // ─── FILTERING & PAGINATION ─────────────────────────────
    const [smartStockFilter, setSmartStockFilter] = useState(() => consumePendingSmartStockFilter());

    useEffect(() => {
        const onSmartFilter = (e) => {
            const detail = e?.detail;
            if (!detail || !Array.isArray(detail.ids) || detail.ids.length === 0) return;
            // Limpiar el pending de sessionStorage para no re-aplicarlo si se remonta
            consumePendingSmartStockFilter();
            setSmartStockFilter(detail);
            setActiveCategory('todos');
            setSearchTerm('');
            setCurrentPage(1);
        };
        window.addEventListener(SMART_FILTER_EVENT, onSmartFilter);
        return () => window.removeEventListener(SMART_FILTER_EVENT, onSmartFilter);
    }, []);

    const { filteredProducts: baseFilteredProducts } = useProductFiltering(products, searchTerm, activeCategory, sortField, sortDir, effectiveRate, salesVelocityMap);

    const filteredProducts = useMemo(() => {
        if (!smartStockFilter || !Array.isArray(smartStockFilter.ids) || smartStockFilter.ids.length === 0) {
            return baseFilteredProducts;
        }
        const orderMap = new Map(smartStockFilter.ids.map((id, idx) => [String(id), idx]));
        return baseFilteredProducts
            .filter((p) => orderMap.has(String(p.id)))
            .sort((a, b) => (orderMap.get(String(a.id)) ?? 0) - (orderMap.get(String(b.id)) ?? 0));
    }, [baseFilteredProducts, smartStockFilter]);

    const effectiveItemsPerPage = viewMode === 'table' ? 50 : itemsPerPage;
    const totalPages = Math.ceil(filteredProducts.length / effectiveItemsPerPage);
    const paginatedProducts = filteredProducts.slice(
        (currentPage - 1) * effectiveItemsPerPage,
        currentPage * effectiveItemsPerPage
    );

    // Auto-reset page when filter changes
    // (Linter safe approach instead of an effect calling setState synchronously)
    const handleSetSearchTerm = (term) => {
        if (smartStockFilter) setSmartStockFilter(null);
        setSearchTerm(term);
        setCurrentPage(1);
    }

    const handleSetActiveCategory = (cat) => {
        if (smartStockFilter) setSmartStockFilter(null);
        setActiveCategory(cat);
        setCurrentPage(1);
    }

    // Conteos de estado de stock (negativo, agotado en 0, bajo stock)
    const { negativeCount, outOfStockCount, lowStockCount } = useMemo(
        () => countInventoryStockBuckets(products, salesVelocityMap),
        [products, salesVelocityMap],
    );

    // ─── IMAGE HANDLER ──────────────────────────────────────

    const handleImageUpload = (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.readAsDataURL(file);
        reader.onload = (event) => {
            const img = new Image();
            img.src = event.target.result;
            img.onload = () => {
                const canvas = document.createElement('canvas');
                const MAX_SIZE = 400;
                let width = img.width, height = img.height;
                if (width > height) { if (width > MAX_SIZE) { height *= MAX_SIZE / width; width = MAX_SIZE; } }
                else { if (height > MAX_SIZE) { width *= MAX_SIZE / height; height = MAX_SIZE; } }
                canvas.width = width;
                canvas.height = height;
                canvas.getContext('2d').drawImage(img, 0, 0, width, height);
                setImage(canvas.toDataURL('image/webp', 0.7));
            };
        };
    };

    // ─── HANDLERS BIMONEDA ──────────────────────────────────
    const [priceCop, setPriceCop] = useState('');
    const [unitPriceCop, setUnitPriceCop] = useState('');
    const [costCop, setCostCop] = useState('');

    // ─── BORRADOR AUTOMÁTICO (sobrevive cambio de pestaña / cierre / F5) ───
    const [savedDraft, setSavedDraft] = useState(() => loadProductDraft('pos'));
    const refreshSavedDraft = useCallback(() => {
        setSavedDraft(loadProductDraft('pos'));
    }, []);
    const posIsDirtyRef = useRef(false);
    const posSkipNextDirtyRef = useRef(false);
    const posResumingRef = useRef(false);
    const posInitialJsonRef = useRef('');
    const wasModalOpenRef = useRef(false);

    const posDraftSnapshot = useMemo(() => ({
        editingId,
        name,
        barcode,
        priceUsd,
        priceBs,
        priceCop,
        pricingMode,
        priceBsUsdRef,
        costUsd,
        costBs,
        costCop,
        costFactor,
        stock,
        stockTouched,
        unit,
        unitsPerPackage,
        sellByUnit,
        unitPriceUsd,
        unitPriceCop,
        category,
        lowStockAlert,
        image,
        packagingType,
        packagingMode,
        presentations,
        costSourceLevel,
        stockByLevel,
        stockInLotes,
        granelUnit,
        ivaMode,
    }), [
        editingId, name, barcode, priceUsd, priceBs, priceCop, pricingMode, priceBsUsdRef,
        costUsd, costBs, costCop, costFactor, stock, stockTouched, unit, unitsPerPackage,
        sellByUnit, unitPriceUsd, unitPriceCop, category, lowStockAlert, image, packagingType,
        packagingMode, presentations, costSourceLevel, stockByLevel, stockInLotes, granelUnit, ivaMode,
    ]);

    const latestPosSnapRef = useRef(posDraftSnapshot);
    latestPosSnapRef.current = posDraftSnapshot;
    const isModalOpenRef = useRef(isModalOpen);
    isModalOpenRef.current = isModalOpen;

    const flushPosDraftNow = useCallback(() => {
        if (!isModalOpenRef.current || !posIsDirtyRef.current) return;
        const snap = latestPosSnapRef.current;
        if (!hasMeaningfulDraftContent(snap)) return;
        saveProductDraft('pos', {
            mode: snap.editingId ? 'edit' : 'new',
            productId: snap.editingId || null,
            productName: snap.name || '',
            state: snap,
        });
        setSavedDraft(loadProductDraft('pos'));
    }, []);

    useEffect(() => {
        if (isModalOpen && !wasModalOpenRef.current) {
            wasModalOpenRef.current = true;
            if (posResumingRef.current) {
                posResumingRef.current = false;
                posIsDirtyRef.current = true;
                posSkipNextDirtyRef.current = false;
            } else {
                posIsDirtyRef.current = false;
                posSkipNextDirtyRef.current = true;
            }
        } else if (!isModalOpen && wasModalOpenRef.current) {
            wasModalOpenRef.current = false;
            posIsDirtyRef.current = false;
        }
    }, [isModalOpen]);

    useEffect(() => {
        if (!isModalOpen) return undefined;
        const currentJson = JSON.stringify(posDraftSnapshot);
        if (posSkipNextDirtyRef.current) {
            posSkipNextDirtyRef.current = false;
            posInitialJsonRef.current = currentJson;
            return undefined;
        }
        if (currentJson !== posInitialJsonRef.current) {
            posIsDirtyRef.current = true;
        }
        if (!posIsDirtyRef.current || !hasMeaningfulDraftContent(posDraftSnapshot)) return undefined;
        const timer = setTimeout(() => {
            flushPosDraftNow();
        }, 300);
        return () => clearTimeout(timer);
    }, [isModalOpen, posDraftSnapshot, flushPosDraftNow]);

    useEffect(() => {
        if (!isModalOpen || (typeof window === 'undefined' && typeof document === 'undefined')) return undefined;
        const handleVisibility = () => {
            if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
                flushPosDraftNow();
            }
        };
        const handleBeforeUnload = () => {
            flushPosDraftNow();
        };
        document?.addEventListener?.('visibilitychange', handleVisibility);
        window?.addEventListener?.('beforeunload', handleBeforeUnload);
        return () => {
            document?.removeEventListener?.('visibilitychange', handleVisibility);
            window?.removeEventListener?.('beforeunload', handleBeforeUnload);
        };
    }, [isModalOpen, flushPosDraftNow]);
    // Costo fijo: el % recalcula el precio y el precio recalcula el % (ver derivePricingFromEdit).
    const applyPricingRule = (editedField, cost, price, factor) => {
        const result = derivePricingFromEdit(editedField, { cost, price, factor });
        if (!result.field) return;

        if (result.field === 'factor') {
            setCostFactor(result.value.toFixed(3));
        } else if (result.field === 'price') {
            // El precio se guarda a centavos: se muestra el precio, los Bs y el margen REALES tras redondear.
            const { price: sellPrice, factor: realFactor } = roundDerivedPrice(result.value, cost, factor);
            setPriceUsd(formatPriceUsdInput(sellPrice));
            setPriceBs((sellPrice * effectiveRate).toFixed(2));
            if (realFactor !== null) setCostFactor(realFactor.toFixed(3));
            if (copEnabled && tasaCop > 0) setPriceCop(Math.round(sellPrice * tasaCop).toString());
        } else {
            setCostUsd(result.value.toFixed(2));
            setCostBs((result.value * effectiveRate).toFixed(2));
            if (copEnabled && tasaCop > 0) setCostCop(Math.round(result.value * tasaCop).toString());
        }
    };

    const handlePriceUsdChange = (val) => {
        setPriceUsd(val);
        const usd = parseFloat(val) || 0;
        if (!val || usd <= 0) { setPriceBs(''); setPriceCop(''); return; }
        setPriceBs((usd * effectiveRate).toFixed(2));
        if (copEnabled && tasaCop > 0) setPriceCop(Math.round(usd * tasaCop).toString());
        applyPricingRule('price', parseFloat(costUsd) || 0, usd, parseFloat(costFactor) || 0);
    };

    const handlePriceBsChange = (val) => {
        setPriceBs(val);
        const amountBs = parseFloat(val) || 0;
        if (!val || amountBs <= 0) { setPriceUsd(''); setPriceCop(''); return; }
        const usd = amountBs / effectiveRate;
        setPriceUsd(formatPriceUsdInput(usd));
        if (copEnabled && tasaCop > 0) setPriceCop(Math.round(usd * tasaCop).toString());
        applyPricingRule('price', parseFloat(costUsd) || 0, usd, parseFloat(costFactor) || 0);
    };

    const handlePriceCopChange = (val) => {
        setPriceCop(val);
        const amountCop = parseFloat(val) || 0;
        if (!val || amountCop <= 0) { setPriceUsd(''); setPriceBs(''); return; }
        if (tasaCop <= 0) return;
        const usd = amountCop / tasaCop;
        // Usar 4 decimales para que al reconvertir a COP dé el valor original
        setPriceUsd(usd.toFixed(4));
        setPriceBs((usd * effectiveRate).toFixed(2));
        applyPricingRule('price', parseFloat(costUsd) || 0, usd, parseFloat(costFactor) || 0);
    };

    const handleCostUsdChange = (val) => {
        setCostUsd(val);
        const usd = parseFloat(val) || 0;
        if (!val || usd <= 0) { setCostBs(''); setCostCop(''); return; }
        setCostBs((usd * effectiveRate).toFixed(2));
        if (copEnabled && tasaCop > 0) setCostCop(Math.round(usd * tasaCop).toString());
        applyPricingRule('cost', usd, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostBsChange = (val) => {
        setCostBs(val);
        const amountBs = parseFloat(val) || 0;
        if (!val || amountBs <= 0) { setCostUsd(''); setCostCop(''); return; }
        const usd = amountBs / effectiveRate;
        setCostUsd(usd.toFixed(2));
        if (copEnabled && tasaCop > 0) setCostCop(Math.round(usd * tasaCop).toString());
        applyPricingRule('cost', usd, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostCopChange = (val) => {
        setCostCop(val);
        const amountCop = parseFloat(val) || 0;
        if (!val || amountCop <= 0) { setCostUsd(''); setCostBs(''); return; }
        if (tasaCop <= 0) return;
        const usd = amountCop / tasaCop;
        setCostUsd(usd.toFixed(2));
        setCostBs((usd * effectiveRate).toFixed(2));
        applyPricingRule('cost', usd, parseFloat(priceUsd) || 0, parseFloat(costFactor) || 0);
    };

    const handleCostFactorChange = (val) => {
        setCostFactor(val);
        const factor = parseFloat(val) || 0;
        if (factor > 0) {
            applyPricingRule('factor', parseFloat(costUsd) || 0, parseFloat(priceUsd) || 0, factor);
        }
    };

    // ─── CRUD ───────────────────────────────────────────────

    const handleSave = (options = {}) => {
        triggerHaptic && triggerHaptic();
        sellAfterSaveRef.current = Boolean(options?.sellAfterSave);
        const hasValidPrice = packagingMode !== 'granel' && Array.isArray(presentations) && presentations.length > 0
            ? presentations.some((l) => l.sellable && ((Number(l.priceUsd) || 0) > 0 || (Number(l.priceCop) || 0) > 0))
            : Boolean(priceUsd || priceBs);
        if (!name || !hasValidPrice) {
            setIsFormShaking(true);
            setTimeout(() => setIsFormShaking(false), 500);
            return showToast('Nombre y precio requeridos', 'warning');
        }

        if (packagingMode !== 'granel') {
            const blocking = validatePresentationCoherence(presentations).find(
                (w) => w.type === 'duplicate_level_barcode' || w.type === 'no_sellable_level',
            );
            if (blocking) {
                setIsFormShaking(true);
                setTimeout(() => setIsFormShaking(false), 500);
                return showToast(blocking.message, 'warning');
            }
        }

        // Dos productos con el mismo código: al escanear, la caja agregaría el primero que encuentre.
        // Solo se revisa un código nuevo o cambiado: un repetido heredado de datos viejos no
        // debe impedir editar el precio o el stock del producto.
        const savedProd = editingId ? products.find(p => p.id === editingId) : null;
        const savedBarcode = savedProd ? String(savedProd.barcode ?? '').trim() : '';
        const savedPresCodes = new Set(
            Array.isArray(savedProd?.presentations)
                ? savedProd.presentations.map((l) => String(l?.barcode ?? '').trim()).filter(Boolean)
                : [],
        );
        const typedBarcode = String(barcode ?? '').trim();
        const candidateCodes = [
            ...(typedBarcode && typedBarcode !== savedBarcode ? [typedBarcode] : []),
            ...(packagingMode !== 'granel'
                ? presentations
                    .map((l) => String(l?.barcode ?? '').trim())
                    .filter((c) => c && c !== savedBarcode && !savedPresCodes.has(c))
                : []),
        ];
        for (const candidateCode of candidateCodes) {
            const owner = findOtherProductWithCode(products, candidateCode, editingId);
            if (owner) {
                setIsFormShaking(true);
                setTimeout(() => setIsFormShaking(false), 500);
                return showToast(`El código ${candidateCode} ya pertenece a «${owner.name}»`, 'warning');
            }
        }

        const productData = buildProductPayload({
            name, barcode, priceUsd, priceBs, pricingMode, priceBsUsdRef, priceCop, costUsd, costBs, costFactor, stock, stockInLotes,
            packagingType, unitsPerPackage, granelUnit, sellByUnit, unitPriceUsd, unitPriceCop,
            category, lowStockAlert, ivaMode,
            granelUnitMode: getGranelUnitMode(),
            lowStockAlertCanonical: true,
            packagingMode,
            presentations,
            costSourceLevel,
            stockByLevel,
            usePresentations: packagingMode !== 'granel',
        }, effectiveRate);

        // Nombre parecido a otro artículo: se avisa (no se bloquea) antes de crear el segundo.
        // Al editar solo se revisa si el nombre cambió.
        const nameFields = [];
        const savedProduct = editingId ? products.find(p => p.id === editingId) : null;
        const nameCandidate = { ...productData, name };
        const nameOwner = shouldCheckName(nameCandidate, savedProduct, nameFields)
            ? findSimilarNameProduct(products, nameCandidate, { exceptId: editingId, ignoreIds: [], fields: nameFields })
            : null;
        if (nameOwner) {
            setNameDupConfirm({ owner: nameOwner, pendingData: productData });
            return;
        }

        _confirmPriceThenCommit(productData);
    };

    // Tras el aviso de nombre parecido (o sin él): advertencia de precio alto, stock 0 y guardado.
    const _confirmPriceThenCommit = (productData) => {
        setNameDupConfirm(null);
        // Advertencia si el precio parece inusualmente alto
        const parsedPrice = parseFloat(priceUsd) || 0;
        if (parsedPrice > 500 && !highPriceConfirm) {
            setHighPriceConfirm({ price: parsedPrice, pendingData: productData });
            return;
        }

        _confirmStockThenCommit(productData);
    };

    const _confirmStockThenCommit = (productData) => {
        setHighPriceConfirm(null);
        const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
        const stockNum = parseFloat(productData?.stock) || 0;
        if (!editingId && !allowNeg && stockNum <= 0) {
            setStockZeroConfirm({ pendingData: productData });
            return;
        }
        _commitSave(productData);
    };

    const _commitSave = async (productData) => {
        if (savingProductRef.current) return;
        savingProductRef.current = true;
        setIsSavingProduct(true);
        setHighPriceConfirm(null);
        setStockZeroConfirm(null);

        try {
            const productId = editingId || crypto.randomUUID();

            // FASE 3 (Egress): si la imagen es base64, subirla a Storage y guardar la
            // URL en vez del data URI, para que no viaje dentro del doc de sync.
            // Si falla (offline/límite), uploadProductImage devuelve null y se conserva
            // el base64 — nunca se pierde la imagen. Las imágenes ya en URL o "" pasan
            // tal cual (no se re-suben).
            let finalImage = image;
            if (typeof image === 'string' && image.startsWith('data:')) {
                const url = await uploadProductImage(image, { id: productId });
                if (url) finalImage = url;
            }

            let createdProduct = null;
            let updatedProducts;
            if (editingId) {
                updatedProducts = products.map(p =>
                    // FIX-IMAGE-001 + C2 (T03): si el usuario NO tocó el campo de stock,
                    // applyProductFormEdit omite `stock`/`stockInLotes` para que mergeProduct3Way
                    // preserve cualquier venta concurrente aplicada por otra caja.
                    p.id === editingId ? applyProductFormEdit(p, productData, { stockTouched, finalImage }) : p
                );
                auditLog('INVENTARIO', 'PRODUCTO_EDITADO', `Producto "${name}" editado`);
            } else {
                const nowIso = new Date().toISOString();
                createdProduct = {
                    id: productId,
                    ...productData,
                    image: finalImage,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                };
                updatedProducts = [createdProduct, ...products];
                auditLog('INVENTARIO', 'PRODUCTO_CREADO', `Producto "${name}" creado - $${priceUsd || '0'}`);
            }

            // FIX-SAVE-001: Persistir INMEDIATAMENTE antes de cerrar el modal.
            // El debounce del useEffect en ProductContext puede ser cancelado por el
            // clearTimeout cuando handleClose() dispara un re-render antes de que el
            // timer de 1s se ejecute, haciendo que el guardado se pierda silenciosamente.
            // Cierre §4: bajo pos_write_lock + merge 3-way — lo que el formulario NO
            // tocó se toma del catálogo fresco (una venta u orden concurrente sobrevive).
            const persistedProducts = await persistCatalogLocked({
                local: updatedProducts,
                base: products,
                storage: storageService,
            }).catch(err => {
                console.error('[ProductsView] No se pudo guardar el catálogo:', err);
                return updatedProducts;
            });

            setProducts(persistedProducts);
            const shouldSell = sellAfterSaveRef.current && createdProduct && canSellProducts;
            sellAfterSaveRef.current = false;
            posIsDirtyRef.current = false;
            clearProductDraft('pos');
            refreshSavedDraft();
            handleClose();

            if (shouldSell) {
                const allowNeg = localStorage.getItem('allow_negative_stock') === 'true';
                const hasStock = (parseFloat(createdProduct.stock) || 0) > 0;
                if (hasStock || allowNeg) {
                    const targetMode = Array.isArray(createdProduct.presentations) && createdProduct.presentations.length > 0 && !isGranelProduct(createdProduct)
                        ? (createdProduct.presentations.find((l) => l.sellable)?.id || 'unit')
                        : 'package';
                    const derived = deriveCartFields(createdProduct, targetMode, createdProduct.unitsPerPackage, { tasaCop, effectiveRate });
                    setCart((prev) => [
                        ...prev,
                        {
                            id: createdProduct.id,
                            productId: createdProduct.id,
                            name: createdProduct.name,
                            priceUsd: derived.priceUsd,
                            priceBs: derived.priceBs,
                            priceCop: derived.priceCop,
                            costUsd: derived.costUsd,
                            costBs: derived.costBs,
                            qty: 1,
                            isWeight: isGranelProduct(createdProduct),
                            unit: createdProduct.unit || 'unidad',
                            _presentationId: derived._presentationId,
                            _presentationFactor: derived._presentationFactor,
                            _presentationLabel: derived._presentationLabel,
                            pricingMode: createdProduct.pricingMode,
                            priceBsUsdRef: createdProduct.priceBsUsdRef,
                            ivaMode: createdProduct.ivaMode,
                        },
                    ]);
                    showToast(`«${createdProduct.name}» guardado y agregado al carrito`, 'success');
                    onNavigate?.('ventas');
                } else {
                    showToast(`«${createdProduct.name}» guardado con stock 0`, 'info');
                }
            }
        } finally {
            savingProductRef.current = false;
            setIsSavingProduct(false);
        }
    };


    const handleEdit = async (product) => {
        triggerHaptic && triggerHaptic();
        populateForm(product, effectiveRate);
        // Set COP price for editing: use stored priceCop if available, otherwise derive
        if (copEnabled && tasaCop > 0) {
            if (product.priceCop != null && product.priceCop > 0) {
                setPriceCop(product.priceCop.toString());
                // Recalculate USD and Bs from COP at current rate
                const usd = product.priceCop / tasaCop;
                setPriceUsd(usd.toFixed(4));
                setPriceBs((usd * effectiveRate).toFixed(2));
            } else if (product.priceUsdt > 0) {
                setPriceCop(Math.round(product.priceUsdt * tasaCop).toString());
            } else {
                setPriceCop('');
            }
        } else {
            setPriceCop('');
        }
        // Set COP unit price for editing
        if (copEnabled && tasaCop > 0) {
            if (product.unitPriceCop != null && product.unitPriceCop > 0) {
                setUnitPriceCop(product.unitPriceCop.toString());
            } else if (product.unitPriceUsd > 0) {
                setUnitPriceCop(Math.round(product.unitPriceUsd * tasaCop).toString());
            } else {
                setUnitPriceCop('');
            }
        } else {
            setUnitPriceCop('');
        }
        // Set COP cost for editing
        if (copEnabled && tasaCop > 0 && product.costUsd > 0) {
            setCostCop(Math.round(product.costUsd * tasaCop).toString());
        } else {
            setCostCop('');
        }

        setIsModalOpen(true);
    };

    const handleDelete = (id) => { triggerHaptic && triggerHaptic(); setDeleteId(id); };
    const confirmDelete = async () => {
        if (deleteId) {
            const p = products.find(x => x.id === deleteId);
            auditLog('INVENTARIO', 'PRODUCTO_ELIMINADO', `Producto "${p?.name || '?'}" eliminado`);
            const updatedProducts = products.filter(prod => prod.id !== deleteId);
            // Cierre §4: merge 3-way bajo pos_write_lock — el borrado se aplica sin
            // pisar cambios concurrentes en los demás productos.
            const persistedProducts = await persistCatalogLocked({
                local: updatedProducts,
                base: products,
                storage: storageService,
            }).catch(err => {
                console.error('[ProductsView] No se pudo guardar el catálogo:', err);
                return updatedProducts;
            });
            setProducts(persistedProducts);
            if (isNubeSyncActive() && Number(p?.stock || 0) !== 0) {
                await submitNubeStockCount(deleteId, 0, `Producto "${p?.name || deleteId}" eliminado`);
                await flushNubeStockNow();
            }
            setDeleteId(null);
            triggerHaptic && triggerHaptic();
        }
    };

    // Escanear primero: un código en la búsqueda (Enter) abre el producto que lo tiene o, si no
    // existe, abre un producto nuevo con el código ya cargado. Devuelve true si lo trató como código.
    const handleScanCode = (raw) => {
        const text = String(raw || '').trim();
        if (!text || !isLikelyBarcode(text)) return false;
        const code = normalizeBarcode(text, products);
        const found = findProductByCode(products, code, text);
        // Un número corto («500») es una búsqueda, no un código: solo se actúa sobre códigos de
        // 8+ dígitos (EAN/UPC) o sobre uno que ya pertenece a un producto.
        if (!found && !/^\d{8,24}$/.test(code)) return false;
        if (found) {
            handleEdit(found);
        } else {
            resetForm();
            setBarcode(code);
            setIsModalOpen(true);
        }
        handleSetSearchTerm('');
        return true;
    };

    const handleClose = () => {
        flushPosDraftNow();
        resetForm();
        setPriceCop('');
        setUnitPriceCop('');
        setCostCop('');
        setIsModalOpen(false);
        refreshSavedDraft();
    };

    // Gestionar Categorias
    const handleAddCategory = () => {
        if (!newCategoryName.trim()) return;
        const newCat = {
            id: newCategoryName.trim().toLowerCase().replace(/\s+/g, '_'),
            label: newCategoryName.trim(),
            icon: newCategoryIcon,
            color: 'slate'
        };

        // Evitar duplicados
        if (categories.find(c => c.id === newCat.id)) {
            showToast('Esta categoría ya existe', 'warning');
            return;
        }

        setCategories([...categories, newCat]);
        setNewCategoryName('');
        setNewCategoryIcon('📦');
        triggerHaptic && triggerHaptic();
    };

    const handleDeleteCategory = (categoryId) => {
        if (categoryId === 'todos' || categoryId === 'otros') {
            showToast('No puedes eliminar una categoría del sistema', 'warning');
            return;
        }

        const hasProducts = products.some(p => p.category === categoryId);
        if (hasProducts) {
            showToast('No puedes borrar esta categoría porque tiene productos. Cámbialos primero.', 'warning');
            return;
        }

        setDeleteCategoryConfirmId(categoryId);
    };

    const confirmDeleteCategory = () => {
        const categoryId = deleteCategoryConfirmId;
        if (!categoryId) return;
        const newCats = categories.filter(c => c.id !== categoryId);
        setCategories(newCats);
        if (activeCategory === categoryId) handleSetActiveCategory('todos');
        triggerHaptic && triggerHaptic();
        setDeleteCategoryConfirmId(null);
    };

    // ─── RENDER ─────────────────────────────────────────────

    return (
        <div ref={revealRef} className="flex flex-col flex-1 min-h-0 h-full bg-surface-50 dark:bg-surface-950 p-3 sm:p-6 pb-0 lg:pb-6 overflow-hidden">

            {/* Header — Toolbar */}
            <ProductsToolbar
                products={products}
                categories={categories}
                activeCategory={activeCategory}
                searchTerm={searchTerm}
                selectedIds={selectedIds}
                negativeCount={negativeCount}
                outOfStockCount={outOfStockCount}
                lowStockCount={lowStockCount}
                sortField={sortField}
                sortDir={sortDir}
                onChangeSort={handleChangeSort}
                viewMode={viewMode}
                onChangeViewMode={handleChangeViewMode}
                mobileLayout={mobileLayout}
                onChangeMobileLayout={handleChangeMobileLayout}
                isCajero={isCajero}
                canViewCost={canViewCost}
                canViewStock={canViewStock}
                categoryScrollRef={categoryScrollRef}
                handleSetSearchTerm={handleSetSearchTerm}
                onScanCode={handleScanCode}
                handleSetActiveCategory={handleSetActiveCategory}
                setSelectedIds={setSelectedIds}
                setIsModalOpen={setIsModalOpen}
                setIsBulkPriceOpen={setIsBulkPriceOpen}
                setIsDeleteAllModalOpen={setIsDeleteAllModalOpen}
                setIsCategoryManagerOpen={setIsCategoryManagerOpen}
                setIsStockBatchOpen={setIsStockBatchOpen}
                onOpenInvoiceImport={() => setIsInvoiceImportOpen(true)}
                onOpenMovements={canViewStock ? () => setIsMovementsOpen(true) : undefined}
                canCountInventory={canCountInventory}
                pendingCountReview={isCountBoss ? pendingCountReview : 0}
                onOpenInventoryCount={() => {
                    if (countMode === 'blind' && !planCaps.canBlindCount) {
                        setShowBlindCountLock(true);
                        return;
                    }
                    setIsInventoryCountOpen(true);
                }}
                duplicateGroupCount={dupSummary.groups.length}
                onOpenDuplicateMerge={() => { dismissPostImportDups(); setIsDuplicateMergeOpen(true); }}
                triggerHaptic={triggerHaptic}
                onSelectAllToast={() => showToast('Todo el inventario seleccionado', 'success')}
            />

            {/* ─── BORRADOR PENDIENTE ─── */}
            {savedDraft && !isModalOpen && canEditProducts && (
                <div
                    role="region"
                    aria-label="Borrador pendiente"
                    data-testid="pos-draft-banner"
                    className="bg-brand-light/70 dark:bg-surface-900 border border-brand/30 px-3.5 py-2.5 rounded-2xl mb-3 shrink-0 flex flex-wrap items-center justify-between gap-2.5"
                >
                    <div className="flex items-center gap-2 min-w-0">
                        <History size={16} className="text-brand shrink-0" aria-hidden="true" />
                        <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-black text-surface-800 dark:text-white truncate">
                                Borrador pendiente · «{savedDraft.productName || (savedDraft.mode === 'edit' ? 'Producto en edición' : 'Nuevo producto')}»
                            </p>
                            <p className="text-[11px] font-semibold text-surface-500 dark:text-surface-400">
                                {savedDraft.mode === 'edit' ? 'Edición sin guardar' : 'Producto nuevo sin guardar'} · {formatDraftAge(savedDraft.savedAt)}
                            </p>
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                        <button
                            type="button"
                            data-testid="pos-resume-draft"
                            onClick={() => {
                                triggerHaptic && triggerHaptic();
                                posResumingRef.current = true;
                                posIsDirtyRef.current = true;
                                restoreFormDraft(savedDraft.state);
                                setPriceCop(savedDraft.state?.priceCop ?? '');
                                setUnitPriceCop(savedDraft.state?.unitPriceCop ?? '');
                                setCostCop(savedDraft.state?.costCop ?? '');
                                setIsModalOpen(true);
                            }}
                            className="px-3 py-1.5 rounded-xl bg-brand hover:bg-brand-dark text-white text-xs font-black transition-colors cursor-pointer"
                        >
                            Continuar borrador
                        </button>
                        <button
                            type="button"
                            data-testid="pos-discard-draft"
                            onClick={() => {
                                clearProductDraft('pos');
                                refreshSavedDraft();
                            }}
                            className="px-2.5 py-1.5 rounded-xl border border-surface-200 dark:border-surface-700 bg-white dark:bg-surface-800 text-surface-600 dark:text-surface-300 text-xs font-bold hover:bg-surface-100 cursor-pointer"
                        >
                            Descartar
                        </button>
                    </div>
                </div>
            )}

            {/* ─── COP PRICE CORRECTION BANNER ─── */}
            {copEnabled && suspectCopProducts.length > 0 && !copCorrectionDismissed && (
                <div className="bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 p-3 rounded-xl mb-3 shrink-0 animate-in slide-in-from-top-2">
                    <div className="flex items-start gap-2">
                        <AlertTriangle size={20} className="text-red-500 shrink-0 mt-0.5" aria-hidden="true" />
                        <div className="flex-1 min-w-0">
                            <p className="text-sm font-bold text-red-700 dark:text-red-400">
                                {suspectCopProducts.length} producto{suspectCopProducts.length > 1 ? 's' : ''} con precios que parecen ser pesos colombianos
                            </p>
                            <p className="text-xs text-red-600/70 dark:text-red-400/70 mt-0.5">
                                Ej: {suspectCopProducts.slice(0, 2).map(p => `${p.name} ($${p.priceUsdt.toLocaleString()})`).join(', ')}
                                {suspectCopProducts.length > 2 ? ` y ${suspectCopProducts.length - 2} más` : ''}
                            </p>
                            <div className="flex gap-2 mt-2">
                                {/* v1.2.0: touch targets ≥ 48px (a11y WCAG AA) */}
                                <button
                                    onClick={handleFixCopPrices}
                                    className="px-4 py-2.5 min-h-[48px] flex items-center bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg shadow-sm transition-all"
                                >
                                    Corregir: convertir de COP a USD (tasa: {tasaCop?.toLocaleString()})
                                </button>
                                <button
                                    onClick={() => setCopCorrectionDismissed(true)}
                                    className="px-3 py-2.5 min-h-[48px] flex items-center text-xs font-bold text-red-500 hover:text-red-700 dark:text-red-400"
                                >
                                    Ignorar
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* --- ACTION BAR SELECCION --- */}
            {selectedIds.size > 0 && (
                <div className="flex items-center justify-between gap-2 p-2 px-3 bg-brand/10 border border-brand/20 rounded-xl mb-3 shrink-0 animate-in slide-in-from-top-2">
                    <span className="text-sm font-bold text-brand flex items-center gap-1">
                        <CheckSquare size={16} aria-hidden="true" /> {selectedIds.size} seleccionados
                    </span>
                    <div className="flex gap-2">
                        {/* v1.2.0: touch targets ≥ 48px (a11y WCAG AA) */}
                        <button onClick={() => setSelectedIds(new Set())} className="px-3 py-2.5 min-h-[48px] flex items-center text-xs font-bold text-surface-500 hover:text-surface-700 dark:text-surface-400 dark:hover:text-surface-300">
                            Cancelar
                        </button>
                        <button onClick={handlePrintSelected} className="px-4 py-2.5 min-h-[48px] flex items-center bg-brand text-white text-xs font-bold rounded-lg shadow-sm hover:bg-brand-dark transition-all gap-1">
                            <Printer size={14} aria-hidden="true" /> <span className="hidden sm:inline">Imprimir Etiquetas</span><span className="sm:hidden">Imprimir</span>
                        </button>
                    </div>
                </div>
            )}

            {/* Product Grid */}
            {isLoadingProducts ? (
                <div className="flex-1 overflow-y-auto pb-28 sm:pb-32 lg:pb-0 scrollbar-hide">
                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-3">
                        {[1,2,3,4,5,6,7,8,9,10].map(i => (
                            // v1.2.0: skeleton cards usan surface tokens (warm cream) en vez de white/slate.
                            <div key={i} className="bg-surface dark:bg-surface-900 rounded-2xl border border-surface-200 dark:border-surface-800 p-3 h-56 flex flex-col justify-between">
                                <div>
                                    <Skeleton className="w-12 h-12 rounded-xl mb-3" />
                                    <Skeleton className="w-3/4 h-4 rounded mb-2" />
                                    <Skeleton className="w-1/2 h-3 rounded" />
                                </div>
                                <div>
                                    <Skeleton className="w-full h-8 rounded-lg mb-2" />
                                    <div className="flex justify-between">
                                        <Skeleton className="w-1/3 h-6 rounded-lg" />
                                        <Skeleton className="w-1/3 h-6 rounded-lg" />
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            ) : products.length === 0 ? (
                <div className="flex-1 flex flex-col justify-center max-w-lg mx-auto w-full">
                    <EmptyState
                        icon={Package}
                        title="Inventario Vacío"
                        description="Aún no tienes productos registrados. Empieza a llenar tus anaqueles para poder vender."
                        actionLabel="NUEVO PRODUCTO"
                        onAction={() => { triggerHaptic && triggerHaptic(); setIsModalOpen(true); }}
                    />
                </div>
            ) : filteredProducts.length === 0 ? (
                <div className="flex-1 flex flex-col justify-center max-w-lg mx-auto w-full">
                    <EmptyState
                        icon={Search}
                        title="Sin resultados"
                        description={`No encontramos productos para "${searchTerm || activeCategory}".`}
                        secondaryActionLabel="Limpiar Filtros"
                        onSecondaryAction={() => { handleSetSearchTerm(''); handleSetActiveCategory('todos'); triggerHaptic && triggerHaptic(); }}
                    />
                </div>
            ) : (
                <>
                    {/* Banner post-importación: duplicados detectados tras restaurar respaldo o compartir inventario */}
                    {!isCajero && !postImportDupsDismissed && dupSummary.groups.length > 0 && (
                        <div data-testid="post-import-dups-banner" className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/40 px-3 py-2.5 rounded-xl mb-3 shrink-0">
                            <span className="text-xs font-bold text-amber-800 dark:text-amber-300">
                                Se detectaron {dupSummary.groups.length} posible(s) grupo(s) de artículos duplicados tras importar.
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                                <button
                                    type="button"
                                    onClick={() => { dismissPostImportDups(); setIsDuplicateMergeOpen(true); }}
                                    className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-black transition-colors"
                                >
                                    Revisar y fusionar
                                </button>
                                <button
                                    type="button"
                                    onClick={dismissPostImportDups}
                                    className="px-2.5 py-1.5 text-xs font-bold text-amber-700 dark:text-amber-400 hover:underline"
                                >
                                    Más tarde
                                </button>
                            </div>
                        </div>
                    )}
                    {/* Banner: revisión de códigos repetidos */}
                    {activeCategory === DUPLICATE_CODE_FILTER && (
                        <div className="flex flex-wrap items-center justify-between gap-2 bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800/30 px-3 py-2 rounded-xl mb-3 shrink-0">
                            <span className="text-xs font-bold text-rose-600 dark:text-rose-400">
                                Estos artículos comparten código de barras (van agrupados). Cámbiale el código al que esté mal o fusiónalos.
                            </span>
                            <div className="flex items-center gap-2 shrink-0">
                                {!isCajero && (
                                    <button
                                        type="button"
                                        onClick={() => setIsDuplicateMergeOpen(true)}
                                        className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-black transition-colors"
                                    >
                                        Fusionar duplicados
                                    </button>
                                )}
                                <button onClick={() => handleSetActiveCategory('todos')} className="px-3 py-2 min-h-[40px] flex items-center text-xs font-bold text-rose-500 hover:text-rose-700 transition-colors gap-1 shrink-0">
                                    × Ver todos
                                </button>
                            </div>
                        </div>
                    )}
                    {/* Smart Stock Filter banner (desde Inicio: Reponer / Ver) */}
                    {smartStockFilter && (
                        <div
                            data-testid="smart-stock-filter-banner"
                            className={`flex items-center justify-between px-3.5 py-2 rounded-xl mb-3 shrink-0 border ${
                                smartStockFilter.mode === 'out'
                                    ? 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/40'
                                    : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/40'
                            }`}
                        >
                            <span className={`text-xs font-bold ${
                                smartStockFilter.mode === 'out'
                                    ? 'text-red-600 dark:text-red-400'
                                    : 'text-amber-700 dark:text-amber-400'
                            }`}>
                                {smartStockFilter.mode === 'out'
                                    ? `Reponiendo ${filteredProducts.length} productos activos sin existencia (ordenados por más vendidos)`
                                    : `Mostrando ${filteredProducts.length} productos activos con existencia baja o ≤ 3 días de cobertura`}
                            </span>
                            <button
                                type="button"
                                onClick={() => { setSmartStockFilter(null); setCurrentPage(1); }}
                                className={`px-3 py-1.5 min-h-[36px] flex items-center text-xs font-bold transition-colors gap-1 shrink-0 ${
                                    smartStockFilter.mode === 'out'
                                        ? 'text-red-600 hover:text-red-800 dark:text-red-400'
                                        : 'text-amber-700 hover:text-amber-900 dark:text-amber-400'
                                }`}
                            >
                                × Ver todos
                            </button>
                        </div>
                    )}
                    {/* Existencia negativa banner */}
                    {activeCategory === INVENTORY_STOCK_FILTERS.NEGATIVE && (
                        <div className="reveal flex items-center justify-between bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800/30 px-3 py-2 rounded-xl mb-3 shrink-0">
                            <span className="text-xs font-bold text-red-600 dark:text-red-400">Mostrando productos con existencia negativa (revisar conteo)</span>
                            <button onClick={() => handleSetActiveCategory('todos')} className="px-3 py-2 min-h-[40px] flex items-center text-xs font-bold text-red-500 hover:text-red-700 transition-colors gap-1">
                                × Ver todos
                            </button>
                        </div>
                    )}
                    {/* Agotados (0) banner */}
                    {activeCategory === INVENTORY_STOCK_FILTERS.OUT && (
                        <div className="reveal flex items-center justify-between bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800/30 px-3 py-2 rounded-xl mb-3 shrink-0">
                            <span className="text-xs font-bold text-rose-600 dark:text-rose-400">Mostrando productos agotados (existencia en 0)</span>
                            <button onClick={() => handleSetActiveCategory('todos')} className="px-3 py-2 min-h-[40px] flex items-center text-xs font-bold text-rose-500 hover:text-rose-700 transition-colors gap-1">
                                × Ver todos
                            </button>
                        </div>
                    )}
                    {/* Existencia baja banner */}
                    {activeCategory === INVENTORY_STOCK_FILTERS.LOW && (
                        // v1.2.0: reveal-on-scroll + border-surface-300 (warm border).
                        <div className="reveal flex items-center justify-between bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800/30 px-3 py-2 rounded-xl mb-3 shrink-0">
                            <span className="text-xs font-bold text-amber-600 dark:text-amber-400">Mostrando productos con existencia baja</span>
                            {/* v1.2.0: touch target ≥ 48px (a11y WCAG AA) */}
                            <button onClick={() => handleSetActiveCategory('todos')} className="px-3 py-2 min-h-[40px] flex items-center text-xs font-bold text-amber-500 hover:text-amber-700 transition-colors gap-1">
                                × Ver todos
                            </button>
                        </div>
                    )}
                    <div ref={productsScrollRef} className="flex-1 overflow-y-auto scroll-pane-stable pb-28 sm:pb-32 lg:pb-0 scrollbar-hide">
                        {viewMode === 'table' ? (
                            <ProductsTable
                                products={paginatedProducts}
                                categories={categories}
                                effectiveRate={effectiveRate}
                                copEnabled={copEnabled}
                                copPrimary={copPrimary}
                                tasaCop={tasaCop}
                                salesVelocityMap={salesVelocityMap}
                                selectedIds={selectedIds}
                                onToggleSelect={handleToggleSelect}
                                onToggleSelectPage={(pageItems, allSelected) => {
                                    setSelectedIds((prev) => {
                                        const next = new Set(prev);
                                        for (const item of pageItems) {
                                            if (allSelected) next.delete(item.id);
                                            else next.add(item.id);
                                        }
                                        return next;
                                    });
                                }}
                                onAdjustStock={adjustStock}
                                onSetDirectStock={setDirectStock}
                                onPrint={handlePrintSingle}
                                onEdit={canEditProducts ? handleEdit : undefined}
                                onDelete={canDeleteProducts ? handleDelete : undefined}
                                readOnly={!canEditProducts}
                                canViewCost={canViewCost}
                                canViewStock={canViewStock}
                                sortField={sortField}
                                sortDir={sortDir}
                                onSortColumn={handleSortColumn}
                            />
                        ) : (
                            <div className={`grid ${mobileLayout === 'list' ? 'grid-cols-1' : 'grid-cols-2'} sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6 gap-2 sm:gap-3 items-start sm:items-stretch`}>
                                {paginatedProducts.map(p => (
                                    <div key={p.id} className="h-full">
                                    <SwipeableItem
                                        onEdit={canEditProducts ? () => handleEdit(p) : undefined}
                                        onDelete={canDeleteProducts ? () => handleDelete(p.id) : undefined}
                                        triggerHaptic={triggerHaptic}
                                    >
                                        <ProductCard
                                            product={p}
                                            effectiveRate={effectiveRate}
                                            streetRate={streetRate}
                                            categories={categories}
                                            copEnabled={copEnabled}
                                            copPrimary={copPrimary}
                                            tasaCop={tasaCop}
                                            onAdjustStock={adjustStock}
                                            onSetDirectStock={setDirectStock}
                                            onShare={setShareProduct}
                                            onOpenKardex={canViewStock ? () => { triggerHaptic && triggerHaptic(); setKardexProduct(p); } : undefined}
                                            onEdit={canEditProducts ? handleEdit : undefined}
                                            onDelete={canDeleteProducts ? handleDelete : undefined}
                                            readOnly={!canEditProducts}
                                            canViewStock={canViewStock}
                                            daysRemaining={computeDaysRemaining(p, salesVelocityMap)}
                                            isSelected={selectedIds.has(p.id)}
                                            onToggleSelect={() => handleToggleSelect(p.id)}
                                            onPrint={() => handlePrintSingle(p)}
                                            mobileLayout={mobileLayout}
                                        />
                                    </SwipeableItem>
                                    </div>
                                ))}
                            </div>
                        )}

                        {/* Pagination */}
                        {totalPages > 1 && (
                            <div className="flex justify-center items-center gap-4 py-4 pb-12 sm:pb-10 lg:pb-2 shrink-0">
                                {/* v1.2.0: touch targets ≥ 48px (a11y WCAG AA) + surface tokens */}
                                <button onClick={() => { triggerHaptic && triggerHaptic(); setCurrentPage(prev => Math.max(prev - 1, 1)); }} disabled={currentPage === 1}
                                    className="p-2.5 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl bg-surface dark:bg-surface-900 border border-surface-200 dark:border-surface-800 disabled:opacity-50 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors shadow-2xs">
                                    <ChevronLeft size={20} className="text-surface-600 dark:text-surface-400" aria-hidden="true" />
                                </button>
                                <span className="text-sm font-bold text-surface-500 dark:text-surface-400">Página {currentPage} de {totalPages}</span>
                                <button onClick={() => { triggerHaptic && triggerHaptic(); setCurrentPage(prev => Math.min(prev + 1, totalPages)); }} disabled={currentPage === totalPages}
                                    className="p-2.5 min-h-[48px] min-w-[48px] flex items-center justify-center rounded-xl bg-surface dark:bg-surface-900 border border-surface-200 dark:border-surface-800 disabled:opacity-50 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors shadow-2xs">
                                    <ChevronRight size={20} className="text-surface-600 dark:text-surface-400" aria-hidden="true" />
                                </button>
                            </div>
                        )}
                    </div>
                </>
            )}

            {/* ─── Modal Añadir / Editar ───────────────────────── */}
            <ProductFormModal
                isOpen={isModalOpen} onClose={handleClose} isEditing={!!editingId} editingId={editingId}
                image={image} setImage={setImage}
                name={name} setName={setName}
                barcode={barcode} setBarcode={setBarcode}
                category={category} setCategory={setCategory}
                unit={unit} setUnit={setUnit}
                priceUsd={priceUsd} handlePriceUsdChange={handlePriceUsdChange}
                priceBs={priceBs} handlePriceBsChange={handlePriceBsChange}
                pricingMode={pricingMode} setPricingMode={setPricingMode}
                priceBsUsdRef={priceBsUsdRef} setPriceBsUsdRef={setPriceBsUsdRef}
                handlePriceCopChange={handlePriceCopChange}
                priceCop={priceCop}
                costUsd={costUsd} handleCostUsdChange={handleCostUsdChange}
                costBs={costBs} handleCostBsChange={handleCostBsChange}
                costCop={costCop} handleCostCopChange={handleCostCopChange}
                costFactor={costFactor} handleCostFactorChange={handleCostFactorChange}
                stock={stock} setStock={setStock}
                lowStockAlert={lowStockAlert} setLowStockAlert={setLowStockAlert}
                unitsPerPackage={unitsPerPackage} setUnitsPerPackage={setUnitsPerPackage}
                sellByUnit={sellByUnit} setSellByUnit={setSellByUnit}
                unitPriceUsd={unitPriceUsd} setUnitPriceUsd={setUnitPriceUsd}
                unitPriceCop={unitPriceCop} setUnitPriceCop={setUnitPriceCop}
                packagingType={packagingType} setPackagingType={setPackagingType}
                packagingMode={packagingMode} setPackagingMode={setPackagingMode}
                presentations={presentations} setPresentations={setPresentations}
                costSourceLevel={costSourceLevel} setCostSourceLevel={setCostSourceLevel}
                stockByLevel={stockByLevel} setStockByLevel={setStockByLevel}
                ivaMode={ivaMode} setIvaMode={setIvaMode}
                stockInLotes={stockInLotes} setStockInLotes={setStockInLotes}
                granelUnit={granelUnit} setGranelUnit={setGranelUnit}
                effectiveRate={effectiveRate}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                tasaCop={tasaCop}
                isFormShaking={isFormShaking}
                isSaving={isSavingProduct}
                handleImageUpload={handleImageUpload}
                handleSave={handleSave}
                onSaveAndSell={!editingId && canSellProducts && onNavigate ? () => handleSave({ sellAfterSave: true }) : null}
                categories={categories}
            />

            {/* Kardex por Producto */}
            <ProductKardexModal
                product={kardexProduct}
                onClose={() => setKardexProduct(null)}
            />

            {/* Ventana de Movimientos de Inventario (Kardex General) */}
            <InventoryMovementsModal
                isOpen={isMovementsOpen}
                onClose={() => setIsMovementsOpen(false)}
                products={products}
                triggerHaptic={triggerHaptic}
            />

            {/* Conteo de Mercancía (ciego o visible + revisión del jefe) */}
            <InventoryCountModal
                isOpen={isInventoryCountOpen}
                onClose={() => setIsInventoryCountOpen(false)}
                products={products}
                categories={categories}
                currentUser={usuarioActivo}
                isBoss={isCountBoss}
                countMode={countMode}
                onApplyApprovedCount={handleApplyApprovedCount}
                onCountsChanged={(list) => setPendingCountReview(list.filter((c) => c.status === COUNT_STATUS.PENDING_REVIEW).length)}
                triggerHaptic={triggerHaptic}
            />
            <PlanLockModal
                isOpen={showBlindCountLock}
                onClose={() => setShowBlindCountLock(false)}
                featureLabel="Conteo Ciego de Inventario"
                requiredTier="comercial"
                currentTier={planCaps.tier}
                accountId={planCaps.license?.account_id ?? null}
            />

            {/* Ajuste por Lotes */}
            <StockBatchModal
                isOpen={isStockBatchOpen}
                onClose={() => setIsStockBatchOpen(false)}
                products={products}
                categories={categories}
                adjustStock={adjustStock}
                setProducts={setProducts}
                triggerHaptic={triggerHaptic}
                copEnabled={copEnabled}
                tasaCop={tasaCop}
                copPrimary={copPrimary}
            />

            {/* Función Estrella: Cargar por Foto (IA) o Excel */}
            <InvoiceImportModal
                isOpen={isInvoiceImportOpen}
                onClose={() => setIsInvoiceImportOpen(false)}
                products={products}
                suppliers={importSuppliers}
                effectiveRate={effectiveRate}
                isOnline={isOnline}
                onConfirmImport={handleConfirmInvoiceImport}
                triggerHaptic={triggerHaptic}
            />

            {/* Aviso: nombre parecido a otro artículo */}
            <DuplicateNameConfirm
                owner={nameDupConfirm?.owner}
                onCancel={() => setNameDupConfirm(null)}
                onViewExisting={() => { const owner = nameDupConfirm.owner; setNameDupConfirm(null); handleEdit(owner); }}
                onConfirm={() => _confirmPriceThenCommit(nameDupConfirm.pendingData)}
            />

            {/* Fase 4: Limpiador y fusión de duplicados */}
            <DuplicateMergeModal
                isOpen={isDuplicateMergeOpen}
                onClose={() => setIsDuplicateMergeOpen(false)}
                products={products}
                onMergeGroup={handleMergeDuplicateGroup}
                onEditProduct={(p) => { setIsDuplicateMergeOpen(false); handleEdit(p); }}
                ignoredSignatures={ignoredDupSignatures}
                onIgnoreGroup={handleIgnoreDupGroup}
                onRestoreIgnored={handleRestoreIgnoredDups}
            />

            {/* Confirmación precio alto */}
            {highPriceConfirm && (
                // v1.2.0: surface tokens + shadow-tone-lg (warm shadow).
                <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm px-4">
                    <div className="bg-surface dark:bg-surface-900 rounded-2xl p-6 max-w-sm w-full shadow-tone-lg">
                        <div className="flex flex-col items-center text-center space-y-3">
                            <div className="w-14 h-14 bg-amber-50 dark:bg-amber-900/20 rounded-full flex items-center justify-center">
                                <AlertTriangle size={28} className="text-amber-500" aria-hidden="true" />
                            </div>
                            <h4 className="text-base font-black text-surface-700 dark:text-white">Precio inusualmente alto</h4>
                            <p className="text-sm text-surface-500 dark:text-surface-400">
                                El precio <span className="font-black text-amber-600">${highPriceConfirm.price.toLocaleString('es-VE', { minimumFractionDigits: 2 })}</span> parece muy elevado. ¿Es correcto o fue un error de tipeo?
                            </p>
                            <div className="flex gap-2 w-full pt-1">
                                {/* v1.2.0: touch targets ≥ 48px */}
                                <button
                                    onClick={() => setHighPriceConfirm(null)}
                                    className="flex-1 py-2.5 min-h-[48px] rounded-xl border border-surface-200 dark:border-surface-700 text-sm font-bold text-surface-600 dark:text-surface-300 hover:bg-surface-100 dark:hover:bg-surface-800 transition-colors"
                                >
                                    Corregir
                                </button>
                                <button
                                    disabled={isSavingProduct}
                                    onClick={() => _confirmStockThenCommit(highPriceConfirm.pendingData)}
                                    className="flex-1 py-2.5 min-h-[48px] rounded-xl bg-amber-500 text-white text-sm font-bold hover:bg-amber-600 disabled:opacity-60 transition-colors"
                                >
                                    {isSavingProduct ? 'Guardando...' : 'Sí, es correcto'}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* Confirmación suave: producto nuevo con stock 0 */}
            <StockZeroConfirmModal
                isOpen={!!stockZeroConfirm}
                productName={stockZeroConfirm?.pendingData?.name || name}
                isGranel={packagingMode === 'granel'}
                isSaving={isSavingProduct}
                onCancel={() => { sellAfterSaveRef.current = false; setStockZeroConfirm(null); }}
                onConfirmZero={() => _commitSave(stockZeroConfirm.pendingData)}
                onConfirmWithStock={(qty) => {
                    const nextData = {
                        ...stockZeroConfirm.pendingData,
                        stock: normalizeStockValue(qty, packagingMode === 'granel'),
                    };
                    setStock(String(qty));
                    _commitSave(nextData);
                }}
            />

            {/* Share Modal */}
            <ProductShareModal
                isOpen={!!shareProduct} onClose={() => setShareProduct(null)}
                product={shareProduct} accounts={accounts} streetRate={streetRate}
                rates={{ ...rates, bcv: { ...rates.bcv, price: effectiveRate } }}
            />

            {/* Delete Modal */}
            <Modal isOpen={!!deleteId} onClose={() => setDeleteId(null)} title="Eliminar Producto">
                <div className="flex flex-col items-center text-center space-y-4 py-4">
                    <div className="w-16 h-16 bg-red-50 dark:bg-red-900/20 rounded-full flex items-center justify-center mb-2">
                        <Trash2 size={32} className="text-red-500" aria-hidden="true" />
                    </div>
                    <div>
                        {/* v1.2.0: text tokens surface-* en vez de slate-* */}
                        <h4 className="text-lg font-bold text-surface-700 dark:text-white">¿Estás seguro?</h4>
                        <p className="text-sm text-surface-500 dark:text-surface-400 mt-1 px-4">Esta acción eliminará el producto permanentemente.</p>
                    </div>
                    <div className="flex gap-3 w-full pt-2">
                        {/* v1.2.0: touch targets ≥ 48px (a11y WCAG AA) */}
                        <button onClick={() => setDeleteId(null)} className="flex-1 py-3 min-h-[48px] text-sm font-bold text-surface-500 hover:bg-surface-100 dark:hover:bg-surface-800 rounded-xl transition-colors">Cancelar</button>
                        <button onClick={confirmDelete} className="flex-1 py-3 min-h-[48px] text-sm font-bold text-white bg-red-500 hover:bg-red-600 rounded-xl shadow-lg shadow-red-500/30 active:scale-95 transition-all">¡Sí, eliminar!</button>
                    </div>
                </div>
            </Modal>

            {/* Modal de Confirmación Borrado Total */}
            <Modal isOpen={isDeleteAllModalOpen} onClose={() => { setIsDeleteAllModalOpen(false); setDeleteAllConfirmText(''); }} title="⚠️ Borrado de Inventario">
                {(() => {
                    const syncActive = isNubeSyncActive();
                    const canBulkDeleteInSync = !syncActive || ['dueno', 'administrador'].includes(readMemberSession()?.role);
                    return (
                        <>
                            <div className="p-4 flex flex-col items-center text-center">
                                <div className="w-16 h-16 bg-red-100 dark:bg-red-900/40 text-red-500 rounded-full flex items-center justify-center mb-4">
                                    <Trash2 size={32} aria-hidden="true" />
                                </div>
                                {/* v1.2.0: text tokens surface-* en vez de slate-* */}
                                <h3 className="text-xl font-black text-surface-700 dark:text-white mb-2">¿Estás absolutamente seguro?</h3>
                                <p className="text-sm text-surface-500 dark:text-surface-400 mb-4 px-2">
                                    {syncActive ? (
                                        <>
                                            Esta acción borrará <strong className="text-red-500">{products.length} productos</strong> en <strong>todas las cajas conectadas</strong> y no se puede deshacer. (No afectará tus ventas, clientes ni cierres de caja).
                                        </>
                                    ) : (
                                        <>
                                            Esta acción borrará <strong className="text-red-500">{products.length} productos</strong> y no se puede deshacer. (No afectará tu historial de ventas).
                                        </>
                                    )}
                                </p>
                                {!canBulkDeleteInSync ? (
                                    <div className="w-full bg-amber-50 dark:bg-amber-900/20 p-4 rounded-xl border border-amber-200 dark:border-amber-800/40 mb-6">
                                        <p className="text-xs font-bold text-amber-800 dark:text-amber-300">
                                            Solo el dueño o un administrador puede vaciar todo el inventario cuando la sincronización multi-caja está activa.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="w-full bg-surface-100 dark:bg-surface-800 p-4 rounded-xl border border-surface-200 dark:border-surface-700 mb-6">
                                        <p className="text-xs font-bold text-surface-700 dark:text-surface-300 mb-2 uppercase tracking-wide">Para confirmar, escribe "BORRAR":</p>
                                        <input
                                            type="text"
                                            value={deleteAllConfirmText}
                                            onChange={(e) => setDeleteAllConfirmText(e.target.value)}
                                            placeholder="BORRAR"
                                            className="w-full form-input bg-surface dark:bg-surface-900 border border-surface-300 dark:border-surface-600 rounded-xl px-4 py-3 min-h-[48px] text-center font-black text-red-500 uppercase tracking-widest focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-all outline-none"
                                        />
                                    </div>
                                )}
                            </div>
                            <div className="p-4 border-t border-surface-100 dark:border-surface-800 bg-surface-100 dark:bg-surface-800/50 flex gap-3">
                                {/* v1.2.0: touch targets ≥ 48px + surface tokens */}
                                <button
                                    onClick={() => {
                                        triggerHaptic && triggerHaptic();
                                        setIsDeleteAllModalOpen(false);
                                        setDeleteAllConfirmText('');
                                    }}
                                    className="flex-1 py-3.5 min-h-[48px] bg-surface dark:bg-surface-800 border-2 border-surface-200 dark:border-surface-700 text-surface-700 dark:text-white font-bold rounded-xl active:scale-[0.98] transition-all"
                                >
                                    Cancelar
                                </button>
                                <button
                                    onClick={async () => {
                                        triggerHaptic && triggerHaptic();
                                        if (!canBulkDeleteInSync) return;
                                        if (deleteAllConfirmText.trim().toUpperCase() === 'BORRAR') {
                                            const deletedCount = products.length;
                                            setIsDeleteAllModalOpen(false);
                                            setDeleteAllConfirmText('');
                                            localStorage.setItem('confirm_bulk_delete_catalog_flag', 'true');
                                            if (syncActive) {
                                                // En multi-caja: escribir [] pasando por storageService para crear copia
                                                // de sombra y encolar las bajas en recordSync hacia todas las cajas.
                                                try {
                                                    await withLock('pos_write_lock', () => storageService.setItem('bodega_products_v1', []));
                                                    setProducts([]);
                                                    auditLog('INVENTARIO', 'CATALOGO_VACIADO', `Se eliminaron ${deletedCount} productos del inventario (multi-caja)`);
                                                    showToast(`Se eliminaron ${deletedCount} productos. Sincronizando con las demás cajas…`, 'success', 4500);
                                                } catch (err) {
                                                    localStorage.removeItem('confirm_bulk_delete_catalog_flag');
                                                    console.error('[ProductsView] No se pudo vaciar el catálogo:', err);
                                                    showToast('No se pudo vaciar el inventario. Intenta de nuevo.', 'error', 4500);
                                                }
                                            } else {
                                                setProducts([]);
                                                // Cierre §4: el borrado masivo también se turna por el candado.
                                                withLock('pos_write_lock', () => storageService.removeItem('bodega_products_v1'))
                                                    .then(() => {
                                                        auditLog('INVENTARIO', 'CATALOGO_VACIADO', `Se eliminaron ${deletedCount} productos del inventario`);
                                                        showToast(`Se eliminaron ${deletedCount} productos del inventario.`, 'success');
                                                    })
                                                    .catch(err => console.error('[ProductsView] No se pudo vaciar el catálogo:', err));
                                            }
                                        }
                                    }}
                                    disabled={!canBulkDeleteInSync || deleteAllConfirmText.trim().toUpperCase() !== 'BORRAR'}
                                    className="flex-1 py-3.5 min-h-[48px] bg-red-500 disabled:bg-surface-300 dark:disabled:bg-surface-700 text-white font-bold rounded-xl active:scale-[0.98] transition-all flex justify-center items-center gap-2"
                                >
                                    <Trash2 size={18} aria-hidden="true" /> Borrar Todo
                                </button>
                            </div>
                        </>
                    );
                })()}
            </Modal>



            <ShareInventoryModal
                isOpen={isShareOpen}
                onClose={() => setIsShareOpen(false)}
            />
            <BulkPriceAdjustModal
                isOpen={isBulkPriceOpen}
                onClose={() => setIsBulkPriceOpen(false)}
                products={products}
                setProducts={setProducts}
                categories={categories}
                activeCategory={activeCategory}
                effectiveRate={effectiveRate}
                triggerHaptic={triggerHaptic}
                showToast={showToast}
                copEnabled={copEnabled}
                copPrimary={copPrimary}
                tasaCop={tasaCop}
                selectedIds={selectedIds}
                onClearSelection={() => setSelectedIds(new Set())}
            />

            <CategoryManagerModal
                isOpen={isCategoryManagerOpen}
                onClose={() => setIsCategoryManagerOpen(false)}
                categories={categories}
                onAddCategory={handleAddCategory}
                onDeleteCategory={handleDeleteCategory}
                newCategoryIcon={newCategoryIcon}
                setNewCategoryIcon={setNewCategoryIcon}
                newCategoryName={newCategoryName}
                setNewCategoryName={setNewCategoryName}
            />

            {/* Modal Confirmación: Borrar Categoría */}
            <ConfirmModal
                isOpen={!!deleteCategoryConfirmId}
                onClose={() => setDeleteCategoryConfirmId(null)}
                onConfirm={confirmDeleteCategory}
                title="Eliminar categoría"
                message="¿Seguro que deseas borrar esta categoría? Los productos no se eliminarán, pero quedarán sin categoría asignada."
                confirmText="Sí, eliminar"
                variant="warning"
            />
        </div>
    );
};

export default ProductsView;
