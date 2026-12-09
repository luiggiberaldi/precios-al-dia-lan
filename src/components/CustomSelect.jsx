import React, { useState, useRef, useEffect, useMemo } from 'react';
import { ChevronDown, Check, Search } from 'lucide-react';

function normalizeOptionFilter(text) {
    return String(text || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
}

export default function CustomSelect({
    value,
    onChange,
    options = [],
    className = '',
    buttonClassName = '',
    menuClassName = '',
    menuAlign = 'left',
    placeholder = 'Seleccionar...',
    selectedLabel,
    openUp = false,
    disabled = false,
    searchable = false,
    searchPlaceholder = 'Buscar producto...',
    id,
    ariaLabel,
    icon,
    // Opcional: `data-testid` del botón; cada opción lleva `${testId}-option-${value}`.
    testId,
}) {
    const [isOpen, setIsOpen] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const containerRef = useRef(null);
    const searchInputRef = useRef(null);

    const selectedOption = options.find(opt => opt.value === value);

    useEffect(() => {
        if (!isOpen) {
            setSearchQuery('');
            return;
        }
        if (searchable) {
            requestAnimationFrame(() => searchInputRef.current?.focus());
        }
    }, [isOpen, searchable]);

    const visibleOptions = useMemo(() => {
        if (!searchable || !searchQuery.trim()) return options;
        const needle = normalizeOptionFilter(searchQuery.trim());
        return options.filter((opt) => (
            opt.keepOnSearch || normalizeOptionFilter(opt.label).includes(needle)
        ));
    }, [options, searchable, searchQuery]);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (containerRef.current && !containerRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };
        const handleKeyDown = (event) => {
            if (event.key === 'Escape') {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        document.addEventListener('keydown', handleKeyDown);
        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('keydown', handleKeyDown);
        };
    }, []);

    const displayLabel = selectedLabel !== undefined
        ? selectedLabel
        : (selectedOption ? selectedOption.label : placeholder);

    const alignClasses = menuAlign === 'right'
        ? 'right-0 min-w-full'
        : 'left-0 min-w-full';

    return (
        <div ref={containerRef} className={`relative ${className}`}>
            <button
                id={id}
                type="button"
                disabled={disabled}
                data-testid={testId}
                data-value={value}
                aria-label={ariaLabel}
                aria-haspopup="listbox"
                aria-expanded={isOpen}
                onClick={() => !disabled && setIsOpen(!isOpen)}
                className={`w-full bg-slate-50 dark:bg-slate-800 p-3.5 rounded-2xl font-bold text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-brand/30 text-sm flex items-center justify-between gap-2 text-left border border-transparent shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${buttonClassName}`}
            >
                <span className="flex items-center gap-2 truncate min-w-0">
                    {(icon || selectedOption?.icon) && (
                        <span className="flex items-center justify-center shrink-0">
                            {selectedOption?.icon || icon}
                        </span>
                    )}
                    <span className="truncate">{displayLabel}</span>
                </span>
                <ChevronDown size={15} className={`text-slate-400 shrink-0 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
            </button>
            {isOpen && !disabled && (
                <div
                    role="listbox"
                    aria-label={ariaLabel}
                    className={`absolute ${alignClasses} max-h-72 overflow-hidden flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-[70] animate-in fade-in zoom-in-95 duration-100 ${
                        openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                    } ${menuClassName}`}
                >
                    {searchable && (
                        <div className="p-1.5 border-b border-slate-100 dark:border-slate-800 shrink-0">
                            <div className="relative">
                                <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                                <input
                                    ref={searchInputRef}
                                    type="text"
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    onKeyDown={(e) => e.stopPropagation()}
                                    placeholder={searchPlaceholder}
                                    className="w-full pl-8 pr-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-white placeholder:text-slate-400 outline-none focus:ring-2 focus:ring-brand/30"
                                />
                            </div>
                        </div>
                    )}
                    <div className="overflow-y-auto p-1.5 space-y-0.5 scrollbar-hide">
                        {visibleOptions.length === 0 ? (
                            <div className="px-3 py-2 text-xs font-semibold text-slate-400 text-center">
                                Sin coincidencias
                            </div>
                        ) : (
                            visibleOptions.map((opt) => (
                                <button
                                    key={String(opt.value)}
                                    type="button"
                                    role="option"
                                    aria-selected={opt.value === value}
                                    disabled={opt.disabled}
                                    data-testid={testId ? `${testId}-option-${opt.value}` : undefined}
                                    onClick={() => {
                                        if (opt.disabled) return;
                                        onChange(opt.value);
                                        setIsOpen(false);
                                    }}
                                    className={`w-full px-3 py-2 text-xs sm:text-sm font-bold text-left rounded-xl transition-colors flex items-center justify-between gap-2 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                        opt.value === value
                                            ? 'bg-brand/10 dark:bg-brand/20 text-brand dark:text-[#1ce2ee] font-black'
                                            : opt.highlight
                                                ? 'bg-emerald-50/70 dark:bg-emerald-950/30 text-slate-800 dark:text-slate-200 hover:bg-emerald-100/70 dark:hover:bg-emerald-900/40'
                                                : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                                    }`}
                                >
                                    <span className="flex items-center gap-2.5 truncate min-w-0">
                                        {opt.icon && <span className="flex items-center justify-center shrink-0">{opt.icon}</span>}
                                        <span className="truncate">{opt.label}</span>
                                    </span>
                                    <span className="flex items-center gap-1.5 shrink-0">
                                        {opt.badge && (
                                            <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300">
                                                {opt.badge}
                                            </span>
                                        )}
                                        {opt.value === value && (
                                            <Check size={14} className="text-brand dark:text-[#1ce2ee]" />
                                        )}
                                    </span>
                                </button>
                            ))
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
