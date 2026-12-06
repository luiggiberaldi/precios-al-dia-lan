import React, { useState, useRef, useEffect } from 'react';
import { ChevronDown, Check } from 'lucide-react';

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
    id,
    ariaLabel,
    icon,
    // Opcional: `data-testid` del botón; cada opción lleva `${testId}-option-${value}`.
    testId,
}) {
    const [isOpen, setIsOpen] = useState(false);
    const containerRef = useRef(null);

    const selectedOption = options.find(opt => opt.value === value);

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
                className={`w-full bg-slate-50 dark:bg-slate-800 p-3.5 rounded-xl font-bold text-slate-700 dark:text-white outline-none focus:ring-2 focus:ring-emerald-500/50 text-sm flex items-center justify-between gap-2 text-left border border-transparent shadow-sm transition-all disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer ${buttonClassName}`}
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
                    className={`absolute ${alignClasses} max-h-60 overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl z-[70] p-1.5 space-y-0.5 scrollbar-hide animate-in fade-in zoom-in-95 duration-100 ${
                        openUp ? 'bottom-full mb-1.5' : 'top-full mt-1.5'
                    } ${menuClassName}`}
                >
                    {options.map((opt) => (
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
                            className={`w-full px-3 py-2 text-xs sm:text-sm font-bold text-left rounded-xl transition-colors flex items-center justify-between cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                                opt.value === value
                                    ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 font-black'
                                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                        >
                            <span className="flex items-center gap-2.5 truncate">
                                {opt.icon && <span className="flex items-center justify-center shrink-0">{opt.icon}</span>}
                                <span className="truncate">{opt.label}</span>
                            </span>
                            {opt.value === value && (
                                <Check size={14} className="text-emerald-600 dark:text-emerald-400 shrink-0 ml-2" />
                            )}
                        </button>
                    ))}
                </div>
            )}
        </div>
    );
}
