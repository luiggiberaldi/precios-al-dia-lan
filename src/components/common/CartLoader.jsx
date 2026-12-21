/*
 * From Uiverse.io by abhinav_7137 - https://uiverse.io/abhinav_7137/kind-earwig-98
 * MIT License, Copyright (c) abhinav_7137 (Abhinav)
 * Adapted with supermarket product icons for Precios al Día.
 */

import './CartLoader.css';

export default function CartLoader({ label = 'Cargando', scale, className = '' }) {
    const cleanLabel = String(label || 'Cargando').replace(/[.…]+$/, '');
    const customStyle = scale ? { '--pad-loader-scale': scale } : undefined;

    return (
        <div
            className={`pad-cart-loader ${className}`.trim()}
            style={customStyle}
            role="status"
            aria-live="polite"
        >
            <div className="pad-cart-items" aria-hidden="true">
                {/* 1. Cartón de leche */}
                <div className="pad-cart-item pad-cart-item-milk">
                    <svg viewBox="0 0 28 38" className="w-full h-full">
                        <polygon points="5,10 14,3 23,10" fill="#93c5fd" />
                        <rect x="11" y="1" width="6" height="3" rx="1" fill="#2563eb" />
                        <rect x="4" y="10" width="20" height="26" rx="2.5" fill="#eff6ff" stroke="#3b82f6" strokeWidth="2" />
                        <rect x="5" y="17" width="18" height="10" fill="#3b82f6" />
                        <circle cx="14" cy="22" r="3" fill="#eff6ff" />
                    </svg>
                </div>

                {/* 2. Pan / Baguette */}
                <div className="pad-cart-item pad-cart-item-bread">
                    <svg viewBox="0 0 40 24" className="w-full h-full">
                        <rect x="2" y="4" width="36" height="16" rx="8" fill="#f59e0b" stroke="#b45309" strokeWidth="2" />
                        <path d="M11 6 L15 14 M19 6 L23 14 M27 6 L31 14" stroke="#fef3c7" strokeWidth="2.2" strokeLinecap="round" />
                    </svg>
                </div>

                {/* 3. Manzana roja */}
                <div className="pad-cart-item pad-cart-item-apple">
                    <svg viewBox="0 0 32 34" className="w-full h-full">
                        <path d="M16 9 C16 5, 19 3, 22 3" fill="none" stroke="#78350f" strokeWidth="2.2" strokeLinecap="round" />
                        <ellipse cx="21" cy="7" rx="4.5" ry="2.4" transform="rotate(-22 21 7)" fill="#22c55e" />
                        <path d="M16 10 C11 7, 4 11, 5 19 C6 27, 12 31, 16 29 C20 31, 26 27, 27 19 C28 11, 21 7, 16 10 Z" fill="#ef4444" />
                        <path d="M10 14 C9 16, 9 19, 10 21" fill="none" stroke="#fecaca" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                </div>

                {/* 4. Cuña de queso */}
                <div className="pad-cart-item pad-cart-item-cheese">
                    <svg viewBox="0 0 36 28" className="w-full h-full">
                        <polygon points="3,22 33,22 33,9 14,4" fill="#facc15" stroke="#ca8a04" strokeWidth="2" strokeLinejoin="round" />
                        <circle cx="15" cy="16" r="2.6" fill="#ca8a04" />
                        <circle cx="24" cy="13" r="2" fill="#ca8a04" />
                        <circle cx="27" cy="18.5" r="1.7" fill="#ca8a04" />
                    </svg>
                </div>

                {/* 5. Botella verde (aceite / gaseosa) */}
                <div className="pad-cart-item pad-cart-item-bottle">
                    <svg viewBox="0 0 24 38" className="w-full h-full">
                        <rect x="8.5" y="1.5" width="7" height="4" rx="1.5" fill="#065f46" />
                        <path d="M9 5.5 L15 5.5 L15 11 L19 15 L19 34 C19 35.5, 17.8 36.5, 16.5 36.5 L7.5 36.5 C6.2 36.5, 5 35.5, 5 34 L5 15 L9 11 Z" fill="#10b981" stroke="#047857" strokeWidth="1.8" strokeLinejoin="round" />
                        <rect x="6" y="19" width="12" height="9" rx="1" fill="#ecfdf5" />
                        <line x1="8.5" y1="23.5" x2="15.5" y2="23.5" stroke="#10b981" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                </div>
            </div>

            <div className="pad-cart-icon text-slate-700 dark:text-slate-200" aria-hidden="true">
                <svg viewBox="0 0 140 120" width="140" height="120" xmlns="http://www.w3.org/2000/svg">
                    <g fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round">
                        <line x1="35" y1="90" x2="110" y2="90" />
                        <line x1="40" y1="90" x2="50" y2="70" />
                        <polyline points="10,15 25,15 40,30" />
                        <line x1="40" y1="30" x2="50" y2="70" />
                        <line x1="68" y1="30" x2="71" y2="70" />
                        <line x1="96" y1="30" x2="93" y2="70" />
                        <line x1="125" y1="30" x2="115" y2="70" />
                        <line x1="40" y1="30" x2="125" y2="30" />
                        <line x1="43" y1="43" x2="122" y2="43" />
                        <line x1="47" y1="57" x2="118" y2="57" />
                        <line x1="50" y1="70" x2="115" y2="70" />
                        <circle cx="45" cy="105" r="8" />
                        <circle cx="105" cy="105" r="8" />
                    </g>
                </svg>
            </div>

            <div className="pad-cart-text text-slate-800 dark:text-slate-100">
                {cleanLabel}
                <span className="pad-cart-dot">.</span>
                <span className="pad-cart-dot">.</span>
                <span className="pad-cart-dot">.</span>
            </div>
        </div>
    );
}
