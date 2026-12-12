import { useState, useEffect } from 'react';

const SORT_PREF_KEY = 'inventory_sort_pref';
const VALID_FIELDS = new Set(['name', 'price', 'stock', 'margin', 'updatedAt', 'createdAt']);

function readSavedSortPref() {
    try {
        const raw = localStorage.getItem(SORT_PREF_KEY);
        if (!raw) return { field: 'name', dir: 'asc' };
        const parsed = JSON.parse(raw);
        const field = VALID_FIELDS.has(parsed?.field) ? parsed.field : 'name';
        const dir = parsed?.dir === 'desc' ? 'desc' : 'asc';
        return { field, dir };
    } catch {
        return { field: 'name', dir: 'asc' };
    }
}

export function useProductSorting() {
    const [initial] = useState(readSavedSortPref);
    const [sortField, setSortField] = useState(initial.field);
    const [sortDir, setSortDir] = useState(initial.dir);

    useEffect(() => {
        try {
            localStorage.setItem(SORT_PREF_KEY, JSON.stringify({ field: sortField, dir: sortDir }));
        } catch {
            // Almacenamiento bloqueado o lleno: mantener preferencia en memoria.
        }
    }, [sortField, sortDir]);

    const handleSort = (field, setCurrentPage) => {
        if (sortField === field) {
            setSortDir(prev => prev === 'asc' ? 'desc' : 'asc');
        } else {
            setSortField(field);
            setSortDir(field === 'updatedAt' || field === 'createdAt' ? 'desc' : 'asc');
        }
        setCurrentPage(1);
    };

    return {
        sortField, setSortField,
        sortDir, setSortDir,
        handleSort,
    };
}
