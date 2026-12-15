/**
 * Datos y acciones del panel del dueño / Modo Supervisor (F7 + Supervisor Editable).
 *
 * Lee desde el servidor con RLS (solo la cuenta propia) y ejecuta cambios mediante las RPC
 * existentes (`push_records_v2`, `process_stock_movements`, `process_void`,
 * `push_customer_movements`, `resolve_discrepancy`). Compatible con el modo solo lectura
 * de `tests/nube/ownerDashboard.test.jsx`.
 */
import { safeUuid } from '../utils/safeUuid';
import { round2, round4 } from '../utils/dinero';
import { BODEGA_CATEGORIES } from '../config/categories';
import { RATE_KEY, unwrapRateRecord, wrapRateRecord } from './rateSync';

const PRIVATE_LAN_URL_RE = /^http:\/\/(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|localhost(?::|\/))/i;
const SAFE_DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|webp|gif|avif);base64,/i;
const MAX_DATA_IMAGE_LENGTH = 160_000;

/** Normaliza rutas de imagen de catálogo/LAN para evitar miniaturas rotas en web remota. */
export function normalizeSupervisorImage(raw, { isCloud = false } = {}) {
    if (typeof raw !== 'string') return null;
    const clean = raw.trim();
    if (!clean) return null;
    if (clean.startsWith('data:')) {
        if (!SAFE_DATA_IMAGE_RE.test(clean) || clean.length > MAX_DATA_IMAGE_LENGTH) {
            return null;
        }
        return clean;
    }
    if (clean.startsWith('./images/')) return clean.slice(1);
    if (isCloud && (clean.startsWith('/lan/images/') || PRIVATE_LAN_URL_RE.test(clean))) {
        return null;
    }
    return clean;
}

/** Combina categorías base, `my_categories_v1` del negocio y categorías usadas en catálogo. */
export function extractCategoriesList(categoriesRecord, products = []) {
    const rawVal = categoriesRecord?.data?.value ?? categoriesRecord?.data ?? categoriesRecord;
    const saved = Array.isArray(rawVal) ? rawVal : [];
    const byId = new Map();

    for (const c of BODEGA_CATEGORIES) {
        if (!c?.id || c.id === 'todos') continue;
        byId.set(String(c.id).toLowerCase(), { ...c });
    }
    for (const c of saved) {
        if (!c || typeof c !== 'object') continue;
        const id = String(c.id || c.label || '').trim();
        if (!id || id.toLowerCase() === 'todos') continue;
        byId.set(id.toLowerCase(), {
            id,
            label: String(c.label || id).trim(),
            icon: c.icon || '',
            color: c.color || 'slate',
        });
    }
    for (const p of (Array.isArray(products) ? products : [])) {
        const cat = String(p?.category || '').trim();
        if (!cat || cat.toLowerCase() === 'todos' || byId.has(cat.toLowerCase())) continue;
        byId.set(cat.toLowerCase(), {
            id: cat,
            label: cat.charAt(0).toUpperCase() + cat.slice(1),
            icon: '',
            color: 'slate',
        });
    }
    return [...byId.values()];
}

async function rows(promise, what) {
    const { data, error } = await promise;
    if (error) throw new Error(`No se pudo leer ${what}: ${error.message}`);
    return data ?? [];
}

async function callRpc(client, fn, args, what) {
    const { data, error } = await client.rpc(fn, args);
    if (error) throw new Error(error.message || `No se pudo ${what}`);
    return data;
}

export async function loadDaySummary(client, day = null) {
    const resolvedDay = typeof day === 'string' ? day : null;
    return rows(client.rpc('cash_day_summary', resolvedDay ? { p_day: resolvedDay } : {}), 'el resumen del día');
}

export async function loadRecentSales(client, limit = 200) {
    const resolvedLimit = typeof limit === 'number' && limit > 0 ? limit : 200;
    return rows(client.from('sales')
        .select('id, number, total_usd, total_bs, rate, payload, status, offline, device_at, server_at, device_id, sede_id, voided_offline, void_auth_method, void_reason')
        .order('server_at', { ascending: false })
        .limit(resolvedLimit), 'las ventas');
}

/** Nombres de productos o clientes sin bajar el registro completo. */
export async function loadNames(client, collection) {
    const list = await rows(client.from('account_records')
        .select('id, name:data->>name')
        .eq('collection', collection)
        .is('deleted_at', null), collection === 'products' ? 'los productos' : 'los clientes');
    return Object.fromEntries(list.map((r) => [r.id, r.name || r.id]));
}

export async function loadStock(client) {
    const [levels, names, sedes] = await Promise.all([
        rows(client.from('stock_levels').select('product_id, sede_id, qty').order('product_id'), 'el stock'),
        loadNames(client, 'products'),
        rows(client.from('sedes').select('id, name'), 'las sedes'),
    ]);
    const sedeName = Object.fromEntries(sedes.map((s) => [s.id, s.name]));
    const byProduct = new Map();
    for (const l of levels) {
        if (!Object.prototype.hasOwnProperty.call(names, l.product_id)) continue;
        if (!byProduct.has(l.product_id)) byProduct.set(l.product_id, { productId: l.product_id, name: names[l.product_id] || l.product_id, total: 0, sedes: {} });
        const p = byProduct.get(l.product_id);
        p.sedes[sedeName[l.sede_id] || l.sede_id] = Number(l.qty);
        p.total += Number(l.qty);
    }
    return { products: [...byProduct.values()].sort((a, b) => a.name.localeCompare(b.name)), sedes: sedes.map((s) => s.name) };
}

export async function loadCustomers(client) {
    const [balances, names] = await Promise.all([
        rows(client.from('customer_balances').select('customer_id, balance_usd'), 'los saldos'),
        loadNames(client, 'customers'),
    ]);
    return balances
        .filter((b) => Number(b.balance_usd) !== 0)
        .map((b) => ({ id: b.customer_id, name: names[b.customer_id] || b.customer_id, balance: Number(b.balance_usd) }))
        .sort((a, b) => a.balance - b.balance);
}

export async function loadDiscrepancies(client) {
    const [list, names] = await Promise.all([
        rows(client.from('stock_discrepancies').select('id, product_id, expected_qty, sold_qty, created_at').is('resolved_at', null).order('created_at'), 'las diferencias'),
        loadNames(client, 'products'),
    ]);
    return list.map((d) => ({ ...d, name: names[d.product_id] || d.product_id }));
}

// ─── Modo Supervisor: lecturas y mutaciones completas ────────────────────────

export async function loadSedes(client) {
    return rows(
        client.from('sedes').select('id, name').is('archived_at', null).order('created_at'),
        'las sedes',
    );
}

/** Catálogo completo de productos junto con niveles de stock por sede. */
export async function loadSupervisorProducts(client) {
    const cutoff30dIso = new Date(Date.now() - (30 * 24 * 60 * 60 * 1000)).toISOString();
    const [records, levels, sedes, catRecords, saleMovements] = await Promise.all([
        rows(
            client.from('account_records')
                .select('id, data, version, updated_at')
                .eq('collection', 'products')
                .is('deleted_at', null)
                .order('updated_at', { ascending: false }),
            'el catálogo de productos',
        ),
        rows(client.from('stock_levels').select('product_id, sede_id, qty'), 'el stock'),
        loadSedes(client),
        rows(
            client.from('account_records')
                .select('id, data')
                .eq('collection', 'settings')
                .eq('id', 'my_categories_v1')
                .is('deleted_at', null)
                .limit(1),
            'las categorías',
        ).catch(() => []),
        rows(
            client.from('stock_movements')
                .select('product_id, qty, reference')
                .eq('reason', 'VENTA')
                .gte('server_at', cutoff30dIso)
                .limit(2000),
            'la rotación de ventas',
        ).catch(() => []),
    ]);

    const rotationByProductId = {};
    for (const m of (Array.isArray(saleMovements) ? saleMovements : [])) {
        const pid = String(m?.product_id || '').trim();
        const qty = Math.abs(Number(m?.qty) || 0);
        if (!pid || qty <= 0) continue;
        if (!rotationByProductId[pid]) rotationByProductId[pid] = { sold30d: 0, salesCount: 0 };
        rotationByProductId[pid].sold30d += qty;
        rotationByProductId[pid].salesCount += 1;
    }

    const sedeMap = new Map(sedes.map((s) => [s.id, s.name]));
    const stockByProduct = new Map();
    for (const l of levels) {
        if (!stockByProduct.has(l.product_id)) {
            stockByProduct.set(l.product_id, { total: 0, bySedeId: {}, bySedeName: {} });
        }
        const entry = stockByProduct.get(l.product_id);
        const qty = Number(l.qty) || 0;
        entry.total += qty;
        entry.bySedeId[l.sede_id] = qty;
        entry.bySedeName[sedeMap.get(l.sede_id) || l.sede_id] = qty;
    }

    const products = records.map((rec) => {
        const d = rec.data || {};
        const name = d.name || rec.id;
        const barcode = d.barcode || '';
        const category = d.category || 'otros';
        const priceUsd = Number(d.priceUsdt ?? d.priceUsd ?? 0) || 0;
        const costUsd = Number(d.costUsd ?? 0) || 0;
        const stockInfo = stockByProduct.get(rec.id) || { total: 0, bySedeId: {}, bySedeName: {} };
        return {
            id: rec.id,
            name,
            barcode,
            priceUsd,
            costUsd,
            unit: d.unit || 'unidad',
            category,
            lowStockAlert: Number(d.lowStockAlert ?? d.minStock ?? 5),
            unitsPerPackage: Number(d.unitsPerPackage) || 1,
            image: normalizeSupervisorImage(d.image || d.imageUrl, { isCloud: Boolean(client?.isCloudSupervisor) }),
            version: rec.version,
            raw: d,
            searchText: `${name} ${barcode} ${category}`.toLowerCase(),
            totalStock: stockInfo.total,
            stockBySedeId: stockInfo.bySedeId,
            stockBySedeName: stockInfo.bySedeName,
        };
    }).sort((a, b) => a.name.localeCompare(b.name));

    const categories = extractCategoriesList(catRecords[0] || null, products);
    return { products, sedes, categories, rotationByProductId };
}

/** Lista todos los clientes (con o sin deuda) para poder registrar abonos. */
export async function loadSupervisorCustomers(client) {
    const [records, balances] = await Promise.all([
        rows(
            client.from('account_records')
                .select('id, data, version')
                .eq('collection', 'customers')
                .is('deleted_at', null),
            'los clientes',
        ),
        rows(client.from('customer_balances').select('customer_id, balance_usd'), 'los saldos'),
    ]);

    const balanceMap = new Map(balances.map((b) => [b.customer_id, Number(b.balance_usd) || 0]));
    const items = [];
    const seen = new Set();

    for (const r of records) {
        seen.add(r.id);
        const d = r.data || {};
        const name = d.name || r.id;
        const phone = d.phone || '';
        items.push({
            id: r.id,
            name,
            phone,
            searchText: `${name} ${phone}`.toLowerCase(),
            balance: balanceMap.get(r.id) ?? 0,
        });
    }
    for (const b of balances) {
        if (seen.has(b.customer_id)) continue;
        items.push({
            id: b.customer_id,
            name: b.customer_id,
            phone: '',
            searchText: String(b.customer_id).toLowerCase(),
            balance: Number(b.balance_usd) || 0,
        });
    }
    return items.sort((a, b) => a.balance - b.balance || a.name.localeCompare(b.name));
}

function normalizeClosurePaymentBreakdown(summary = {}, doc = {}) {
    const rawBreakdown = summary.paymentBreakdown || doc.paymentBreakdown;
    if (Array.isArray(rawBreakdown) && rawBreakdown.length > 0) {
        return rawBreakdown
            .map((entry) => {
                if (Array.isArray(entry) && entry.length >= 2) {
                    const [id, data] = entry;
                    return [String(id || 'otros'), {
                        label: data?.label || String(id || 'Otros'),
                        totalUsd: round2(Number(data?.totalUsd) || 0),
                        totalBs: round2(Number(data?.totalBs) || 0),
                        count: Number(data?.count) || 0,
                    }];
                }
                if (entry && typeof entry === 'object') {
                    const id = String(entry.methodId || entry.id || entry.label || 'otros');
                    return [id, {
                        label: entry.label || entry.methodLabel || id,
                        totalUsd: round2(Number(entry.totalUsd ?? entry.amountUsd ?? 0) || 0),
                        totalBs: round2(Number(entry.totalBs ?? entry.amountBs ?? 0) || 0),
                        count: Number(entry.count ?? 1) || 1,
                    }];
                }
                return null;
            })
            .filter(Boolean);
    }
    if (rawBreakdown && typeof rawBreakdown === 'object' && !Array.isArray(rawBreakdown)) {
        return Object.entries(rawBreakdown).map(([id, data]) => [id, {
            label: data?.label || id,
            totalUsd: round2(Number(data?.totalUsd) || 0),
            totalBs: round2(Number(data?.totalBs) || 0),
            count: Number(data?.count) || 0,
        }]);
    }
    const rawPayments = Array.isArray(summary.payments || doc.payments) ? (summary.payments || doc.payments) : [];
    if (!rawPayments.length) return [];
    const grouped = new Map();
    for (const p of rawPayments) {
        const id = String(p?.methodId || p?.id || p?.label || p?.methodLabel || 'otros');
        const cur = grouped.get(id) || {
            label: p?.label || p?.methodLabel || id,
            totalUsd: 0,
            totalBs: 0,
            count: 0,
        };
        cur.totalUsd = round2(cur.totalUsd + (Number(p?.totalUsd ?? p?.amountUsd ?? 0) || 0));
        cur.totalBs = round2(cur.totalBs + (Number(p?.totalBs ?? p?.amountBs ?? 0) || 0));
        cur.count += Number(p?.count ?? 1) || 1;
        grouped.set(id, cur);
    }
    return [...grouped.entries()].sort((a, b) => b[1].totalUsd - a[1].totalUsd);
}

export function normalizeClosureRecords(records = [], limit = 40) {
    return (Array.isArray(records) ? records : [])
        .filter((rec) => {
            const tipo = rec?.data?.tipo;
            return tipo === 'REGISTRO_CIERRE' || tipo === 'CIERRE_CAJA';
        })
        .slice(0, limit)
        .map((rec) => {
            const d = rec.data || {};
            const s = d.summary || {};
            const rawRecon = s.reconData || d.reconData || null;
            const totalUsd = Number(s.todayTotalUsd ?? s.totalUsd ?? d.totalUsd ?? 0) || 0;
            const totalBs = Number(s.todayTotalBs ?? s.totalBs ?? d.totalBs ?? 0) || 0;
            const reconData = rawRecon && typeof rawRecon === 'object'
                ? {
                    expectedUsd: rawRecon.expectedUsd != null ? Number(rawRecon.expectedUsd) : totalUsd,
                    expectedBs: rawRecon.expectedBs != null ? Number(rawRecon.expectedBs) : totalBs,
                    expectedCop: rawRecon.expectedCop != null ? Number(rawRecon.expectedCop) : 0,
                    cashUsd: rawRecon.cashUsd ?? rawRecon.declaredUsd ?? null,
                    cashBs: rawRecon.cashBs ?? rawRecon.declaredBs ?? null,
                    cashCop: rawRecon.cashCop ?? rawRecon.declaredCop ?? null,
                    diffUsd: rawRecon.diffUsd != null ? Number(rawRecon.diffUsd) : null,
                    diffBs: rawRecon.diffBs != null ? Number(rawRecon.diffBs) : null,
                }
                : null;
            if (reconData && reconData.cashUsd != null) reconData.cashUsd = Number(reconData.cashUsd);
            if (reconData && reconData.cashBs != null) reconData.cashBs = Number(reconData.cashBs);
            if (reconData && reconData.cashCop != null) reconData.cashCop = Number(reconData.cashCop);
            const cashierObj = s.cashier || d.cashier || null;
            const cashier = typeof cashierObj === 'string'
                ? cashierObj
                : (cashierObj?.nombre || cashierObj?.name || 'Cajero');
            const rawProfit = Number(s.todayProfit ?? d.profitUsd ?? 0) || 0;
            const impliedRate = totalUsd > 0 && totalBs > 0 ? totalBs / totalUsd : 0;
            // DashboardView guarda summary.todayProfit en Bs; si viene > totalUsd con tasa implícita, convertir a USD.
            const profitUsd = s.todayProfitUsd != null
                ? (Number(s.todayProfitUsd) || 0)
                : (s.todayProfit != null && impliedRate > 1.5 && rawProfit > totalUsd
                    ? round2(rawProfit / impliedRate)
                    : round2(rawProfit));
            return {
                id: rec.id || `cierre-${d.cierreId || d.timestamp || ''}`,
                cierreNumber: d.cierreNumber ?? null,
                timestamp: d.timestamp || rec.updated_at || null,
                totalUsd,
                totalBs,
                profitUsd,
                salesCount: Number(s.todayItemsSold ?? s.salesCount ?? d.salesCount ?? 0) || 0,
                cashier,
                deviceLabel: d.deviceLabel || d.caja || s.deviceLabel || '',
                payments: Array.isArray(s.payments || d.payments) ? (s.payments || d.payments) : [],
                paymentBreakdown: normalizeClosurePaymentBreakdown(s, d),
                reconData,
                diffUsd: reconData?.diffUsd ?? (reconData?.cashUsd != null ? round2(reconData.cashUsd - reconData.expectedUsd) : null),
                diffBs: reconData?.diffBs ?? (reconData?.cashBs != null ? round2(reconData.cashBs - reconData.expectedBs) : null),
                raw: d,
            };
        })
        .sort((a, b) => {
            const ta = a.timestamp ? Date.parse(a.timestamp) || 0 : 0;
            const tb = b.timestamp ? Date.parse(b.timestamp) || 0 : 0;
            if (tb !== ta) return tb - ta;
            return (Number(b.cierreNumber) || 0) - (Number(a.cierreNumber) || 0);
        });
}

export async function loadSupervisorClosures(client, limit = 40) {
    const resolvedLimit = typeof limit === 'number' && limit > 0 ? limit : 40;
    const records = await rows(
        client.from('account_records')
            .select('id, data, updated_at')
            .eq('collection', 'cash')
            .is('deleted_at', null)
            .order('updated_at', { ascending: false })
            .limit(resolvedLimit * 4),
        'los cierres de caja',
    );
    return normalizeClosureRecords(records, resolvedLimit);
}

export function normalizeSupplierOverview({ supplierRecords = [], balances = [], purchaseRecords = [] } = {}) {
    const debtMap = new Map((Array.isArray(balances) ? balances : []).map((b) => [b.supplier_id, Number(b.debt_usd) || 0]));
    const suppliers = [];
    const seen = new Set();

    for (const rec of (Array.isArray(supplierRecords) ? supplierRecords : [])) {
        seen.add(rec.id);
        const d = rec.data || {};
        const name = d.name || d.nombre || rec.id;
        const phone = d.phone || d.telefono || '';
        const rif = d.rif || '';
        const debtUsd = debtMap.has(rec.id) ? debtMap.get(rec.id) : (Number(d.deuda ?? d.debtUsd ?? 0) || 0);
        suppliers.push({
            id: rec.id,
            name,
            phone,
            rif,
            debtUsd: round2(debtUsd),
            searchText: `${name} ${phone} ${rif}`.toLowerCase(),
        });
    }
    for (const [supplierId, debtUsd] of debtMap.entries()) {
        if (seen.has(supplierId)) continue;
        suppliers.push({
            id: supplierId,
            name: supplierId,
            phone: '',
            rif: '',
            debtUsd: round2(debtUsd),
            searchText: String(supplierId).toLowerCase(),
        });
    }
    suppliers.sort((a, b) => b.debtUsd - a.debtUsd || a.name.localeCompare(b.name));

    const supplierNameById = new Map(suppliers.map((s) => [s.id, s.name]));
    const purchases = (Array.isArray(purchaseRecords) ? purchaseRecords : []).map((rec) => {
        const d = rec.data || {};
        const supplierId = d.supplierId || d.proveedorId || '';
        const supplierName = d.supplierName || d.proveedorNombre || supplierNameById.get(supplierId) || supplierId || 'Proveedor';
        return {
            id: rec.id,
            date: d.date || d.fecha || d.timestamp || rec.updated_at || null,
            supplierName,
            totalUsd: round2(Number(d.totalUsd ?? d.total ?? 0) || 0),
            itemsCount: Array.isArray(d.items) ? d.items.length : (Number(d.itemsCount) || 0),
            note: d.note || d.nota || '',
            searchText: `${supplierName} ${d.note || d.nota || ''}`.toLowerCase(),
        };
    });

    const totalDebtUsd = round2(suppliers.reduce((sum, s) => sum + (s.debtUsd > 0 ? s.debtUsd : 0), 0));
    return { suppliers, purchases, totalDebtUsd };
}

export async function loadSupervisorSuppliers(client) {
    const [supplierRecords, balances, purchaseRecords] = await Promise.all([
        rows(
            client.from('account_records')
                .select('id, data, version')
                .eq('collection', 'suppliers')
                .is('deleted_at', null),
            'los proveedores',
        ),
        rows(client.from('supplier_balances').select('supplier_id, debt_usd'), 'los saldos de proveedores'),
        rows(
            client.from('account_records')
                .select('id, data, updated_at')
                .eq('collection', 'purchases')
                .is('deleted_at', null)
                .order('updated_at', { ascending: false })
                .limit(50),
            'las compras',
        ),
    ]);
    return normalizeSupplierOverview({ supplierRecords, balances, purchaseRecords });
}

/** Lee la tasa compartida `pdn_rate_v1` desde settings de la cuenta. */
export async function loadCurrentRate(client) {
    const list = await rows(
        client.from('account_records')
            .select('id, data, version, updated_at')
            .eq('collection', 'settings')
            .eq('id', RATE_KEY)
            .is('deleted_at', null)
            .limit(1),
        'la tasa actual',
    );
    const rec = list[0];
    const d = unwrapRateRecord(rec?.data);
    return {
        rateMode: ['bcv', 'euro', 'usdt', 'manual'].includes(d.rateMode) ? d.rateMode : 'bcv',
        customRate: d.customRate ?? '',
        copEnabled: Boolean(d.copEnabled),
        autoCopEnabled: Boolean(d.autoCopEnabled),
        tasaCop: d.tasaCop ?? '',
        copPrimary: Boolean(d.copPrimary),
        version: rec?.version ?? null,
        updatedAt: rec?.updated_at ?? null,
        raw: d,
    };
}

/** Crea o edita un producto en `account_records` (sincroniza por SSE a todas las cajas). */
export async function saveSupervisorProduct(client, sessionToken, {
    id = null,
    name,
    priceUsd,
    costUsd = 0,
    barcode = '',
    unit = 'unidad',
    category = 'otros',
    lowStockAlert,
    unitsPerPackage,
    initialStock = 0,
    sedeId = null,
    fullPayload = null,
}) {
    const cleanName = String(name || '').trim();
    if (!cleanName) throw new Error('Escribe el nombre del producto.');
    const numPrice = round4(Number(priceUsd));
    if (!Number.isFinite(numPrice) || numPrice < 0) throw new Error('Precio USD inválido.');
    const numCost = round2(Number(costUsd) || 0);
    const isNew = !id;
    const productId = id || safeUuid();

    let baseData = {};
    let baseVersion = null;
    if (!isNew) {
        const existing = await rows(
            client.from('account_records')
                .select('id, data, version')
                .eq('collection', 'products')
                .eq('id', productId)
                .limit(1),
            'el producto',
        );
        if (existing[0]) {
            baseData = existing[0].data || {};
            baseVersion = existing[0].version;
        }
    }

    const extra = fullPayload && typeof fullPayload === 'object' ? fullPayload : {};
    const hasExplicitImage = Object.prototype.hasOwnProperty.call(extra, 'image');
    const resolvedImagePath = hasExplicitImage
        ? (extra.image && !String(extra.image).startsWith('data:') ? (extra.image_path ?? baseData.image_path ?? null) : null)
        : (baseData.image_path ?? null);
    const nextData = {
        ...baseData,
        ...extra,
        id: productId,
        name: cleanName,
        barcode: String(barcode ?? extra.barcode ?? '').trim(),
        priceUsdt: numPrice,
        priceUsd: numPrice,
        costUsd: numCost,
        image_path: resolvedImagePath,
        unit: String(unit || extra.unit || baseData.unit || 'unidad'),
        category: String(category || extra.category || baseData.category || 'otros'),
        lowStockAlert: Math.max(0, Number(lowStockAlert ?? extra.lowStockAlert ?? baseData.lowStockAlert ?? baseData.minStock ?? 5) || 0),
        unitsPerPackage: Math.max(1, Number(unitsPerPackage ?? extra.unitsPerPackage ?? baseData.unitsPerPackage ?? 1) || 1),
        updatedAt: new Date().toISOString(),
    };

    const record = {
        id: productId,
        data: nextData,
        ...(baseVersion != null ? { base_version: baseVersion } : {}),
    };

    await callRpc(client, 'push_records_v2', {
        p_session: sessionToken ?? null,
        p_collection: 'products',
        p_records: [record],
    }, 'guardar el producto');

    const numInitial = Number(initialStock);
    if (isNew && Number.isFinite(numInitial) && numInitial > 0) {
        await adjustSupervisorStock(client, sessionToken, {
            productId,
            reason: 'INICIAL',
            qty: numInitial,
            note: 'Stock inicial (Supervisor)',
            sedeId,
        });
    }

    return { id: productId, data: nextData };
}

/** Desactiva / borra suavemente un producto desde Supervisor. */
export async function deleteSupervisorProduct(client, sessionToken, { id, raw = {}, version = null }) {
    if (!id) throw new Error('Falta el id del producto.');
    await callRpc(client, 'push_records_v2', {
        p_session: sessionToken ?? null,
        p_collection: 'products',
        p_records: [{
            id,
            data: { ...raw, id },
            deleted: true,
            ...(version != null ? { base_version: version } : {}),
        }],
    }, 'eliminar el producto');
}

/** Registra compra, ajuste o conteo de inventario vía libro inmutable (`stock_movements`). */
export async function adjustSupervisorStock(client, sessionToken, {
    productId,
    reason = 'AJUSTE',
    qty,
    note = '',
    sedeId = null,
}) {
    const cleanReason = ['COMPRA', 'AJUSTE', 'CONTEO', 'INICIAL'].includes(reason) ? reason : 'AJUSTE';
    const numQty = round4(Number(qty));
    if (!productId) throw new Error('Selecciona un producto.');
    if (!Number.isFinite(numQty)) throw new Error('Cantidad inválida.');
    if (cleanReason === 'COMPRA' && numQty <= 0) throw new Error('La compra debe ser mayor a 0.');
    if (cleanReason === 'AJUSTE' && numQty === 0) throw new Error('El ajuste no puede ser 0.');

    return callRpc(client, 'process_stock_movements', {
        p_session: sessionToken ?? null,
        p_reason: cleanReason,
        p_movements: [{
            id: safeUuid(),
            product_id: productId,
            qty: numQty,
            note: String(note || '').trim() || `Movimiento desde Supervisor (${cleanReason})`,
        }],
        p_reference: 'supervisor',
        ...(sedeId ? { p_sede_id: sedeId } : {}),
    }, 'ajustar el inventario');
}

/** Aplica un lote atómico de ingresos o egresos de stock para múltiples productos. */
export async function adjustSupervisorStockBatch(client, sessionToken, {
    items = [],
    reason = 'COMPRA',
    note = '',
    sedeId = null,
}) {
    const cleanReason = ['COMPRA', 'AJUSTE', 'CONTEO', 'INICIAL'].includes(reason) ? reason : 'AJUSTE';
    const cleanNote = String(note || '').trim() || `Lote desde Supervisor (${cleanReason})`;
    const movements = (Array.isArray(items) ? items : [])
        .map((it) => {
            const numQty = round4(Number(it?.qty));
            if (!it?.productId || !Number.isFinite(numQty) || numQty === 0) return null;
            return {
                id: safeUuid(),
                product_id: it.productId,
                qty: numQty,
                note: String(it.note || '').trim() || cleanNote,
            };
        })
        .filter(Boolean);

    if (!movements.length) throw new Error('Agrega al menos un producto con cantidad válida.');

    return callRpc(client, 'process_stock_movements', {
        p_session: sessionToken ?? null,
        p_reason: cleanReason,
        p_movements: movements,
        p_reference: 'supervisor-lote',
        ...(sedeId ? { p_sede_id: sedeId } : {}),
    }, 'aplicar el lote de inventario');
}

/** Cambia la tasa del negocio (`pdn_rate_v1`) en `settings` para todas las cajas. */
export async function updateSupervisorRate(client, sessionToken, {
    rateMode,
    customRate = '',
    copEnabled = false,
    tasaCop = '',
}) {
    if (!['bcv', 'euro', 'usdt', 'manual'].includes(rateMode)) {
        throw new Error('Modo de tasa inválido.');
    }
    if (rateMode === 'manual') {
        const num = Number(customRate);
        if (!Number.isFinite(num) || num <= 0) {
            throw new Error('Ingresa una tasa manual mayor a 0.');
        }
    }

    const current = await loadCurrentRate(client);
    const nextData = {
        ...current.raw,
        rateMode,
        customRate: rateMode === 'manual' ? String(customRate).trim() : String(customRate || current.customRate || ''),
        copEnabled: Boolean(copEnabled),
        tasaCop: copEnabled ? String(tasaCop || current.tasaCop || '').trim() : String(current.tasaCop || ''),
        updatedAt: new Date().toISOString(),
    };

    await callRpc(client, 'push_records_v2', {
        p_session: sessionToken ?? null,
        p_collection: 'settings',
        p_records: [{
            id: RATE_KEY,
            data: wrapRateRecord(nextData),
            ...(current.version != null ? { base_version: current.version } : {}),
        }],
    }, 'actualizar la tasa');

    return nextData;
}

/** Anula una venta completada y devuelve el stock a su sede. */
export async function voidSupervisorSale(client, sessionToken, { saleId, reason = '' }) {
    if (!saleId) throw new Error('Selecciona la venta a anular.');
    const cleanReason = String(reason || '').trim();
    if (!cleanReason) throw new Error('Indica el motivo de la anulación.');
    return callRpc(client, 'process_void', {
        p_session: sessionToken ?? null,
        p_sale_id: saleId,
        p_reason: cleanReason,
    }, 'anular la venta');
}

/** Registra un abono de deuda de un cliente en su libro inmutable. */
export async function recordSupervisorCustomerPayment(client, sessionToken, { customerId, amountUsd, note = '' }) {
    if (!customerId) throw new Error('Selecciona el cliente.');
    const cleanAmount = round2(Number(amountUsd));
    if (!Number.isFinite(cleanAmount) || cleanAmount <= 0) {
        throw new Error('El monto del abono debe ser mayor a $0.00.');
    }
    return callRpc(client, 'push_customer_movements', {
        p_session: sessionToken ?? null,
        p_movements: [{
            id: safeUuid(),
            customer_id: customerId,
            type: 'ABONO_DEUDA',
            direction: 'CREDIT',
            amount_usd: cleanAmount,
            reason: String(note || '').trim() || 'Abono desde Modo Supervisor',
            device_at: new Date().toISOString(),
        }],
    }, 'registrar el abono');
}

/** Cierra una diferencia de stock pendiente con nota de auditoría. */
export async function resolveSupervisorDiscrepancy(client, sessionToken, { discrepancyId, note = '' }) {
    if (!discrepancyId) throw new Error('Diferencia inválida.');
    const cleanNote = String(note || '').trim() || 'Revisado desde Supervisor';
    return callRpc(client, 'resolve_discrepancy', {
        p_session: sessionToken ?? null,
        p_id: discrepancyId,
        p_note: cleanNote,
    }, 'resolver la diferencia');
}

/** Dispositivos vinculados, diferencias abiertas, conteos de mercancía y estado operativo para pestaña Control. */
export async function loadSupervisorControl(client) {
    const [devices, discrepancies, countRows] = await Promise.all([
        rows(
            client.from('account_devices')
                .select('id, label, role, caja_letter, sede_id, last_seen_at')
                .is('revoked_at', null)
                .order('created_at'),
            'los dispositivos vinculados',
        ),
        loadDiscrepancies(client),
        rows(
            client.from('account_records')
                .select('id, data, updated_at')
                .eq('collection', 'inventory_counts')
                .is('deleted_at', null)
                .order('updated_at', { ascending: false })
                .limit(30),
            'los conteos de mercancía',
        ).catch(() => []),
    ]);
    const inventoryCounts = (countRows || []).map((r) => ({
        ...(r.data && typeof r.data === 'object' ? r.data : {}),
        id: r.id,
        updatedAt: r.updated_at || r.data?.submittedAt || r.data?.createdAt || null,
    }));
    return {
        devices,
        discrepancies,
        inventoryCounts,
        recentCommands: [],
        pushedAt: null,
    };
}
