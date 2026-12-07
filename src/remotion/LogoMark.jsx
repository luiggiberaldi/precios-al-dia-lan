import React, { useId } from 'react';

/**
 * LogoMark — Componente Vectorial Unificado del Logo de Precios al Día.
 *
 * Consumido por:
 * 1. LogoAnimation (Remotion Studio / Video Render)
 * 2. StandaloneLogoAnimation (Reproductor Web / PWA a 60-120 Hz)
 */
export const LogoMark = ({
    primaryColor = '#01696f',
    secondaryColor = '#004D53',
    backgroundColor = '#FFFFFF',
    subtitleColor,
    title = 'PRECIOS AL DÍA',
    subtitle = 'PUNTO DE VENTA & INVENTARIO',
    compact = false,
    seasonalVariant = null, // 'navidad' | 'ano-nuevo' | null
    // Progreso de animación (0 a 1 para cada capa)
    progressD = 1,
    progressBar1 = 1,
    progressBar2 = 1,
    progressArrow = 1,
    progressTitle = 1,
    progressSub = 1,
    progressPulse = 0,
    fontFamily = "'Outfit', 'Plus Jakarta Sans', system-ui, sans-serif",
}) => {
    const rawId = useId();
    // Sombra del color de marca (acepta #rrggbb).
    const shadow = (alpha) => {
        const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(primaryColor);
        return m ? `rgba(${parseInt(m[1], 16)}, ${parseInt(m[2], 16)}, ${parseInt(m[3], 16)}, ${alpha})` : `rgba(1, 105, 113, ${alpha})`;
    };
    // Sanitizar ID para evitar caracteres especiales en selectores SVG
    const safeId = rawId.replace(/[^a-zA-Z0-9_-]/g, '_');
    const tealGradId = `tealGrad_${safeId}`;
    const bar1GradId = `bar1Grad_${safeId}`;
    const bar2GradId = `bar2Grad_${safeId}`;
    const goldGradId = `goldGrad_${safeId}`;
    const maskDId = `maskD_${safeId}`;

    const isChristmas = seasonalVariant === 'navidad';
    const isNewYear = seasonalVariant === 'ano-nuevo';
    const isDark = typeof document !== 'undefined' && document.documentElement.classList.contains('dark');
    const computedBg = backgroundColor === '#FFFFFF' && isDark ? '#1a1917' : backgroundColor;
    const computedSubColor = subtitleColor ?? (isDark ? '#94a3b8' : '#475569');

    const effectivePrimary = isChristmas
        ? (isDark ? '#e0524f' : '#a22b29')
        : isNewYear
            ? (isDark ? '#f2c14e' : '#b8860b')
            : primaryColor;
    const effectiveSecondary = isChristmas
        ? (isDark ? '#a22b29' : '#6e1918')
        : isNewYear
            ? (isDark ? '#d99b38' : '#7c5a10')
            : secondaryColor;

    // Curvas suavizadas de transformación
    const easeOutCubic = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
    const easeOutQuart = (t) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 4);

    const easedD = easeOutCubic(progressD);
    const outerOpacity = 0.4 + easedD * 0.6;
    const outerScale = 0.95 + easedD * 0.05;

    const bar1ScaleY = easeOutQuart(progressBar1);
    const bar2ScaleY = easeOutQuart(progressBar2);
    const arrowScaleY = easeOutQuart(progressArrow);
    const arrowOpacity = easeOutCubic(progressArrow);

    const titleOpacity = easeOutCubic(progressTitle);
    const titleTranslateY = (1 - titleOpacity) * 18;
    const titleBlur = (1 - titleOpacity) * 8;
    const titleTracking = 0.14 + (1 - titleOpacity) * 0.08;

    const subOpacity = easeOutCubic(progressSub);
    const subTranslateY = (1 - subOpacity) * 12;
    const subBlur = (1 - subOpacity) * 5;
    const subTracking = 0.28 + (1 - subOpacity) * 0.1;

    const pulseScale = 1 + Math.sin(progressPulse * Math.PI) * 0.025;
    const glowOpacity = Math.sin(progressPulse * Math.PI) * 0.18;

    return (
        <div
            style={{
                backgroundColor: computedBg,
                width: '100%',
                height: '100%',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily,
                position: 'relative',
                overflow: compact ? 'visible' : 'hidden',
                padding: compact ? '0px' : '16px',
                boxSizing: 'border-box',
            }}
        >
            {/* Resplandor Teal */}
            <div
                style={{
                    position: 'absolute',
                    width: compact ? '180px' : '75%',
                    height: compact ? '180px' : '75%',
                    borderRadius: '50%',
                    background: `radial-gradient(circle, ${effectivePrimary} 0%, transparent 70%)`,
                    opacity: glowOpacity,
                    transform: `scale(${pulseScale})`,
                    pointerEvents: 'none',
                }}
            />

            {/* Logo Vectorial Responsivo */}
            <div
                style={{
                    transform: `scale(${outerScale * pulseScale})`,
                    filter: `drop-shadow(0px 8px 16px ${shadow(0.15)})`,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: '100%',
                    maxWidth: compact ? '104px' : 'min(320px, 62vw)',
                    maxHeight: compact ? '104px' : '45vh',
                }}
            >
                <svg
                    style={{
                        width: '100%',
                        height: 'auto',
                        maxHeight: compact ? '104px' : '45vh',
                    }}
                    viewBox="0 0 500 500"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                >
                    <defs>
                        <linearGradient id={tealGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor={effectivePrimary} />
                            <stop offset="100%" stopColor={effectiveSecondary} />
                        </linearGradient>

                        <linearGradient id={bar1GradId} x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor={isChristmas ? (isDark ? '#5a9447' : '#497a38') : effectivePrimary} />
                            <stop offset="100%" stopColor={isChristmas ? (isDark ? '#3c632e' : '#2d4d22') : effectiveSecondary} />
                        </linearGradient>

                        <linearGradient id={bar2GradId} x1="0%" y1="0%" x2="0%" y2="100%">
                            <stop offset="0%" stopColor={isChristmas ? '#ecc060' : effectivePrimary} />
                            <stop offset="100%" stopColor={isChristmas ? '#c48625' : effectiveSecondary} />
                        </linearGradient>

                        <linearGradient id={goldGradId} x1="0%" y1="0%" x2="100%" y2="100%">
                            <stop offset="0%" stopColor="#fde68a" />
                            <stop offset="50%" stopColor="#e5a93c" />
                            <stop offset="100%" stopColor="#b97a19" />
                        </linearGradient>

                        <mask id={maskDId}>
                            <path
                                d="M 90 70 H 250 A 180 180 0 0 1 250 430 H 90 V 70 Z"
                                fill="none"
                                stroke="#FFFFFF"
                                strokeWidth="450"
                                pathLength="1"
                                strokeDasharray="1"
                                strokeDashoffset={1 - easedD}
                            />
                        </mask>
                    </defs>

                    {/* CAPA 1: Silueta "D" */}
                    <g opacity={outerOpacity}>
                        <path
                            d="M 90 70
                               H 250
                               A 180 180 0 0 1 250 430
                               H 90
                               V 70 Z
                               M 250 390
                               A 140 140 0 1 0 250 110
                               A 140 140 0 0 0 250 390 Z"
                            fill={`url(#${tealGradId})`}
                            fillRule="evenodd"
                            mask={`url(#${maskDId})`}
                        />
                    </g>

                    {/* CAPA 2: Barra 1 (Izquierda) */}
                    <g
                        style={{
                            transformOrigin: '186px 390px',
                            transform: `scaleY(${bar1ScaleY})`,
                        }}
                    >
                        <rect x="168" y="305" width="36" height="85" rx="3" fill={`url(#${isChristmas ? bar1GradId : tealGradId})`} />
                    </g>

                    {/* CAPA 3: Barra 2 (Centro) */}
                    <g
                        style={{
                            transformOrigin: '246px 390px',
                            transform: `scaleY(${bar2ScaleY})`,
                        }}
                    >
                        <rect x="228" y="225" width="36" height="165" rx="3" fill={`url(#${isChristmas ? bar2GradId : tealGradId})`} />
                    </g>

                    {/* CAPA 4: Flecha Principal (Derecha) */}
                    <g
                        style={{
                            transformOrigin: '306px 390px',
                            transform: `scaleY(${arrowScaleY})`,
                            opacity: arrowOpacity,
                        }}
                    >
                        <rect x="288" y="195" width="36" height="195" rx="3" fill={`url(#${tealGradId})`} />
                        <path d="M 306 128 L 352 205 H 260 Z" fill={`url(#${tealGradId})`} />
                    </g>

                    {/* Detalles estacionales integrados sobre el trazo original */}
                    {(isChristmas || isNewYear) && (
                        <g
                            style={{
                                transformOrigin: '306px 116px',
                                opacity: arrowOpacity,
                                transform: `scale(${0.6 + arrowOpacity * 0.4 + Math.sin(progressPulse * Math.PI) * 0.14})`,
                            }}
                        >
                            {/* Estrella dorada de 4 puntas coronando la punta de la flecha */}
                            <path
                                d="M 306 86 Q 306 116 336 116 Q 306 116 306 146 Q 306 116 276 116 Q 306 116 306 86 Z"
                                fill={`url(#${goldGradId})`}
                            />
                            <circle cx="306" cy="116" r="4.5" fill="#fffbeb" />
                        </g>
                    )}

                    {isChristmas && (
                        <g
                            style={{
                                transformOrigin: '132px 72px',
                                opacity: easedD,
                                transform: `translateY(${(1 - easedD) * -18}px) rotate(${-14 + (1 - easedD) * -10}deg) scale(${0.82 + easedD * 0.18})`,
                            }}
                        >
                            {/* Gorrito de Navidad posado en la esquina superior izquierda de la D */}
                            <path
                                d="M 78 72 C 92 22, 148 16, 186 58 C 166 52, 152 62, 148 76 Z"
                                fill="#b52b27"
                                stroke="#fffaf0"
                                strokeWidth="5"
                                strokeLinejoin="round"
                            />
                            <rect
                                x="68"
                                y="64"
                                width="90"
                                height="22"
                                rx="11"
                                fill="#fffaf0"
                                stroke="#e6d6bd"
                                strokeWidth="3"
                            />
                            <circle
                                cx="190"
                                cy="58"
                                r="14"
                                fill="#fffaf0"
                                stroke="#e6d6bd"
                                strokeWidth="3"
                            />
                        </g>
                    )}
                </svg>
            </div>

            {/* Texto Institucional (Clamp + whiteSpace nowrap) */}
            <div
                style={{
                    marginTop: compact ? '8px' : 'clamp(12px, 3vh, 24px)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: compact ? '3px' : '6px',
                    width: '100%',
                    textAlign: 'center',
                }}
            >
                <h1
                    style={{
                        margin: 0,
                        fontSize: compact ? '18px' : 'clamp(20px, 7.2vw, 36px)',
                        fontWeight: 900,
                        whiteSpace: 'nowrap',
                        letterSpacing: `${titleTracking}em`,
                        background: `linear-gradient(135deg, ${effectivePrimary} 0%, ${effectiveSecondary} 100%)`,
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                        textTransform: 'uppercase',
                        opacity: titleOpacity,
                        transform: `translateY(${titleTranslateY}px) scale(${0.93 + titleOpacity * 0.07})`,
                        filter: `blur(${titleBlur}px) drop-shadow(0px 3px 10px ${shadow(0.22)})`,
                        lineHeight: 1.1,
                    }}
                >
                    {title}
                </h1>
                <p
                    style={{
                        margin: 0,
                        fontSize: compact ? '9.5px' : 'clamp(9px, 2.8vw, 13px)',
                        fontWeight: 800,
                        whiteSpace: 'nowrap',
                        letterSpacing: `${compact ? subTracking * 0.78 : subTracking}em`,
                        color: computedSubColor,
                        textTransform: 'uppercase',
                        opacity: subOpacity,
                        transform: `translateY(${subTranslateY}px)`,
                        filter: `blur(${subBlur}px)`,
                    }}
                >
                    {subtitle}
                </p>
            </div>
        </div>
    );
};
