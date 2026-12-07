/**
 * Motor Canvas 2D de alta nitidez (Retina) para partículas estacionales:
 * - 'navidad': Copos de nieve estilo cozy vintage (6 puntas redondeadas con contorno blanco suave).
 * - 'ano_nuevo': Destellos de 4 puntas y burbujas champaña ascendentes.
 *
 * Optimizado para equipos de caja:
 * - < 40 partículas, DPR limitado a 2, pausa automática cuando la pestaña está oculta.
 * - Respeta prefers-reduced-motion (renderiza un único cuadro estático).
 */
import { useEffect, useRef } from 'react';

function isDarkMode() {
    if (typeof document === 'undefined') return false;
    return (
        document.documentElement.classList.contains('dark') ||
        document.documentElement.getAttribute('data-theme') === 'dark'
    );
}

/** Estrella fina de 4 puntas (usada en Año Nuevo). */
function drawFourPointStar(ctx, radius, color, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(0, -radius);
    ctx.quadraticCurveTo(0, 0, radius, 0);
    ctx.quadraticCurveTo(0, 0, 0, radius);
    ctx.quadraticCurveTo(0, 0, -radius, 0);
    ctx.quadraticCurveTo(0, 0, 0, -radius);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
}

/** Traza un copo de nieve de 6 brazos redondeados estilo sticker cozy. */
function traceCozySnowflake(ctx, radius) {
    for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -radius);
        const branchPos = -radius * 0.56;
        const branchLen = radius * 0.34;
        ctx.moveTo(0, branchPos);
        ctx.lineTo(branchLen * 0.75, branchPos - branchLen * 0.65);
        ctx.moveTo(0, branchPos);
        ctx.lineTo(-branchLen * 0.75, branchPos - branchLen * 0.65);
        ctx.stroke();
    }
}

/** Dibuja un copo de nieve cozy con halo/contorno blanco suave para destacar sobre fondo crema. */
function drawCozySnowflake(ctx, radius, color, alpha, dark) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (!dark) {
        // Contorno blanco sticker sutil para nitidez sobre crema claro
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.92)';
        ctx.lineWidth = Math.max(2.6, radius * 0.42);
        traceCozySnowflake(ctx, radius);
    }

    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.2, radius * 0.2);
    traceCozySnowflake(ctx, radius);

    // Núcleo suave
    ctx.beginPath();
    ctx.arc(0, 0, Math.max(1, radius * 0.18), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
}

/** Distribuye el eje X priorizando las franjas laterales (deja el centro limpio). */
function pickLateralX(width) {
    const r = Math.random();
    if (r < 0.44) return Math.random() * width * 0.27;
    if (r < 0.88) return width * (0.73 + Math.random() * 0.27);
    return width * (0.27 + Math.random() * 0.46);
}

/** Copos de nieve cozy vintage cayendo suavemente en 3 planos de profundidad. */
function createCozySnowParticles(width, height) {
    const count = width < 640 ? 18 : 36;
    const list = [];
    for (let i = 0; i < count; i++) {
        const isDot = i % 3 === 0;
        const x = pickLateralX(width);
        const inCenter = x > width * 0.28 && x < width * 0.72;
        list.push({
            kind: isDot ? 'dot' : 'flake',
            x,
            y: Math.random() * height,
            r: isDot ? 2.6 + Math.random() * 2.8 : 5 + Math.random() * 6.5,
            vy: isDot ? 0.22 + Math.random() * 0.24 : 0.30 + Math.random() * 0.38,
            vx: (Math.random() - 0.5) * 0.14,
            phase: Math.random() * Math.PI * 2,
            swayAmp: 0.24 + Math.random() * 0.42,
            rot: Math.random() * Math.PI * 2,
            vRot: (Math.random() - 0.5) * 0.008,
            tint: Math.random() < 0.65 ? 'warmCream' : 'softGold',
            alpha: (isDot ? 0.52 : 0.62) * (inCenter ? 0.36 : 1) * (0.68 + Math.random() * 0.32),
        });
    }
    return list;
}

function createNewYearParticles(width, height) {
    const count = width < 640 ? 16 : 34;
    const list = [];
    for (let i = 0; i < count; i++) {
        const x = pickLateralX(width);
        const inCenter = x > width * 0.28 && x < width * 0.72;
        const isStar = i % 2 === 0;
        list.push({
            kind: isStar ? 'star' : 'bubble',
            x,
            y: Math.random() * height,
            r: isStar ? 4 + Math.random() * 6 : 2 + Math.random() * 4,
            vy: -(0.18 + Math.random() * 0.28),
            phase: Math.random() * Math.PI * 2,
            alpha: (isStar ? 0.42 : 0.22) * (inCenter ? 0.4 : 1),
        });
    }
    return list;
}

export default function SeasonalSnowCanvas({ variant = 'navidad' }) {
    const canvasRef = useRef(null);

    useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return undefined;
        const ctx = canvas.getContext('2d');
        if (!ctx) return undefined;

        const reducedMotion =
            typeof window !== 'undefined' &&
            window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;

        let width = window.innerWidth;
        let height = window.innerHeight;
        let dpr = Math.min(window.devicePixelRatio || 1, 2);

        const resize = () => {
            width = window.innerWidth;
            height = window.innerHeight;
            dpr = Math.min(window.devicePixelRatio || 1, 2);
            canvas.width = Math.floor(width * dpr);
            canvas.height = Math.floor(height * dpr);
            canvas.style.width = `${width}px`;
            canvas.style.height = `${height}px`;
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        };
        resize();

        let particles =
            variant === 'ano_nuevo'
                ? createNewYearParticles(width, height)
                : createCozySnowParticles(width, height);

        let rafId = 0;
        let tick = 0;
        let paused = document.hidden;

        const renderFrame = (advance) => {
            ctx.clearRect(0, 0, width, height);
            const dark = isDarkMode();

            if (advance) tick += 0.014;

            for (const p of particles) {
                if (variant === 'ano_nuevo') {
                    if (advance) {
                        p.y += p.vy;
                        p.x += Math.sin(tick + p.phase) * 0.16;
                        if (p.y < -16) {
                            p.y = height + 16;
                            p.x = pickLateralX(width);
                        }
                    }
                    const pulse = 0.55 + 0.45 * Math.sin(tick * 2.2 + p.phase);
                    const goldColor = dark ? '#fcd34d' : '#c9932e';
                    if (p.kind === 'star') {
                        ctx.save();
                        ctx.translate(p.x, p.y);
                        drawFourPointStar(ctx, p.r, goldColor, p.alpha * pulse);
                        ctx.restore();
                    } else {
                        ctx.save();
                        ctx.globalAlpha = p.alpha * pulse;
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                        ctx.fillStyle = goldColor;
                        ctx.fill();
                        ctx.restore();
                    }
                } else {
                    if (advance) {
                        p.y += p.vy;
                        p.x += p.vx + Math.sin(tick + p.phase) * p.swayAmp;
                        p.rot += p.vRot;
                        if (p.y > height + 24) {
                            p.y = -24;
                            p.x = pickLateralX(width);
                        }
                        if (p.x < -24) p.x = width + 24;
                        if (p.x > width + 24) p.x = -24;
                    }

                    const color =
                        p.tint === 'softGold'
                            ? dark ? '#F7E3C6' : '#D4B07A'
                            : dark ? '#F2ECE4' : '#C9B396';

                    if (p.kind === 'dot') {
                        ctx.save();
                        ctx.globalAlpha = p.alpha;
                        ctx.beginPath();
                        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
                        if (!dark) {
                            ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
                            ctx.lineWidth = 1.6;
                            ctx.stroke();
                        }
                        ctx.fillStyle = color;
                        ctx.fill();
                        ctx.restore();
                    } else {
                        ctx.save();
                        ctx.translate(p.x, p.y);
                        ctx.rotate(p.rot);
                        drawCozySnowflake(ctx, p.r, color, p.alpha, dark);
                        ctx.restore();
                    }
                }
            }
        };

        if (reducedMotion) {
            renderFrame(false);
            const onReducedResize = () => {
                resize();
                renderFrame(false);
            };
            window.addEventListener('resize', onReducedResize);
            return () => window.removeEventListener('resize', onReducedResize);
        }

        const loop = () => {
            if (!paused) {
                renderFrame(true);
            }
            rafId = window.requestAnimationFrame(loop);
        };

        const onVisibility = () => {
            paused = document.hidden;
        };
        const onResize = () => {
            resize();
            particles =
                variant === 'ano_nuevo'
                    ? createNewYearParticles(width, height)
                    : createCozySnowParticles(width, height);
        };

        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('resize', onResize);
        rafId = window.requestAnimationFrame(loop);

        return () => {
            window.cancelAnimationFrame(rafId);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('resize', onResize);
        };
    }, [variant]);

    return (
        <canvas
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none select-none"
            aria-hidden="true"
        />
    );
}
