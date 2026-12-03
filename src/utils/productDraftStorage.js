export const DRAFT_KEYS = {
    supervisor: 'pad_product_draft_supervisor_v1',
    pos: 'pad_product_draft_pos_v1',
};

export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function hasMeaningfulDraftContent(state) {
    if (!state || typeof state !== 'object') return false;
    if (String(state.name || '').trim().length > 0) return true;
    if (String(state.barcode || '').trim().length > 0) return true;
    if (Number(state.priceUsd) > 0) return true;
    if (Number(state.costUsd) > 0) return true;
    if (state.packagingMode && state.packagingMode !== 'simple') return true;
    if (Array.isArray(state.presentations) && state.presentations.length > 1) return true;
    return false;
}

export function saveProductDraft(scope, draft) {
    const key = DRAFT_KEYS[scope];
    if (!key || typeof localStorage === 'undefined' || !draft || typeof draft !== 'object') return false;

    const payload = {
        version: 1,
        savedAt: Date.now(),
        mode: draft.mode === 'edit' ? 'edit' : 'new',
        productId: draft.productId || null,
        productName: String(draft.productName || '').trim(),
        sedeId: draft.sedeId || '',
        state: draft.state && typeof draft.state === 'object' ? draft.state : {},
    };

    try {
        localStorage.setItem(key, JSON.stringify(payload));
        return true;
    } catch {
        try {
            const withoutImage = {
                ...payload,
                state: { ...payload.state, image: null },
            };
            localStorage.setItem(key, JSON.stringify(withoutImage));
            return true;
        } catch {
            return false;
        }
    }
}

export function loadProductDraft(scope) {
    const key = DRAFT_KEYS[scope];
    if (!key || typeof localStorage === 'undefined') return null;

    try {
        const raw = localStorage.getItem(key);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || parsed.version !== 1 || !parsed.state || typeof parsed.state !== 'object') {
            localStorage.removeItem(key);
            return null;
        }
        const savedAt = Number(parsed.savedAt);
        if (!Number.isFinite(savedAt) || Date.now() - savedAt > DRAFT_MAX_AGE_MS) {
            localStorage.removeItem(key);
            return null;
        }
        return parsed;
    } catch {
        try {
            localStorage.removeItem(key);
        } catch {
            // ignore
        }
        return null;
    }
}

export function clearProductDraft(scope) {
    const key = DRAFT_KEYS[scope];
    if (!key || typeof localStorage === 'undefined') return;
    try {
        localStorage.removeItem(key);
    } catch {
        // ignore
    }
}

export function formatDraftAge(savedAt) {
    const ts = Number(savedAt);
    if (!Number.isFinite(ts) || ts <= 0) return 'reciente';
    const diffMs = Math.max(0, Date.now() - ts);
    const diffMin = Math.trunc(diffMs / 60000);
    if (diffMin < 1) return 'hace unos segundos';
    if (diffMin < 60) return `hace ${diffMin} min`;
    const diffHours = Math.trunc(diffMin / 60);
    if (diffHours < 24) return `hace ${diffHours} h`;
    const diffDays = Math.trunc(diffHours / 24);
    return diffDays === 1 ? 'hace 1 día' : `hace ${diffDays} días`;
}
