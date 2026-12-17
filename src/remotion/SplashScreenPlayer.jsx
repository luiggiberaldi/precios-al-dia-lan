import React, { useId, useLayoutEffect, useRef } from 'react';
import '@fontsource/outfit/latin-500.css';
import './SplashScreenPlayer.css';

const clamp = n => Math.min(1, Math.max(0, n));
const ease = n => 1 - (1 - clamp(n)) ** 3;
const smooth = n => clamp(n) ** 2 * (3 - 2 * clamp(n));

export default function SplashScreenPlayer({ onComplete, loop = false, mode = 'full', loading = false }) {
    const root = useRef(null);
    const current = useRef({ loading, onComplete });
    const prefix = useId().replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = name => `pda-${prefix}-${name}`;
    const url = name => `url(#${id(name)})`;

    useLayoutEffect(() => {
        current.current = { loading, onComplete };
    }, [loading, onComplete]);

    useLayoutEffect(() => {
        const player = root.current;
        const part = name => player.querySelector(`[data-part="${name}"]`);
        const light = part('light');
        const letter = part('letter');
        const pen = part('pen');
        const corner = part('corner');
        const bars = Array.from(part('rise').children);
        const labels = [part('title'), part('subtitle')];
        const beam = part('beam');
        const track = part('track');
        const runner = part('runner');
        const fast = mode === 'express';
        const holdAt = fast ? 1050 : 2500;
        const fadeDuration = fast ? 250 : 400;
        let start = performance.now();
        let fadeAt = null;
        let waiting = false;
        let frame;

        function drawLogo(t) {
            light.style.opacity = smooth(t / 410);
            const d = fast ? 1 : smooth((t - 110) / 730);
            letter.style.opacity = smooth((t - 110) / 170);
            pen.setAttribute('stroke-dashoffset', 1 - d);
            corner.setAttribute('width', 160 * smooth((d - .24) / .23));
            bars.forEach((bar, i) => {
                const amount = ease((t - 500 - i * 114) / 420);
                bar.setAttribute('transform', `translate(0 ${390 * (1 - amount)}) scale(1 ${amount})`);
            });
            labels.forEach((label, i) => {
                const amount = ease((t - 925 - i * 220) / 445);
                label.style.opacity = amount;
                label.style.transform = `translateY(${(1 - amount) * 14}px)`;
            });
            beam.setAttribute('transform', `translate(${-70 + 710 * clamp((t - 1430) / 470)} 0) skewX(-19)`);
        }

        function tick(now) {
            const ms = now - start;
            drawLogo(fast ? ms * 1900 / 900 : ms);
            if (ms >= holdAt && fadeAt === null) {
                if (current.current.loading) waiting = true;
                else fadeAt = waiting ? ms : holdAt;
            }
            track.style.opacity = waiting ? smooth((ms - holdAt) / 180) : 0;
            if (waiting) runner.style.transform = `translateX(${75 - 75 * Math.cos(ms / 250)}%)`;
            const fade = fadeAt === null ? 0 : smooth((ms - fadeAt) / fadeDuration);
            player.style.opacity = 1 - fade;
            if (fade === 1) {
                if (!loop) {
                    current.current.onComplete?.();
                    return;
                }
                start = now;
                fadeAt = null;
                waiting = false;
            }
            frame = requestAnimationFrame(tick);
        }
        tick(start);
        return () => cancelAnimationFrame(frame);
    }, [mode, loop]);

    return (
        <div ref={root} className="pda-opening">
            <div data-part="light" />
            <div data-part="brand">
                <svg viewBox="80 60 360 380" aria-hidden="true">
                    <defs>
                        <linearGradient id={id('tone')} gradientUnits="userSpaceOnUse" x1="90" y1="70" x2="352" y2="430">
                            <stop stopColor="var(--opening-top)" />
                            <stop offset="1" stopColor="var(--opening-bottom)" />
                        </linearGradient>
                        <linearGradient id={id('shine')}>
                            <stop stopColor="white" stopOpacity="0" />
                            <stop offset=".5" stopColor="white" stopOpacity=".36" />
                            <stop offset="1" stopColor="white" stopOpacity="0" />
                        </linearGradient>
                        <mask id={id('trace')}>
                            <path data-part="pen" d="M110 410V90H250A160 160 0 0 1 250 410H110" fill="none" pathLength="1" strokeDasharray="1" stroke="white" strokeWidth="44" strokeLinecap="square" />
                            <rect data-part="corner" x="90" y="70" width="160" height="360" fill="white" />
                        </mask>
                        <clipPath id={id('inside')}><circle cx="250" cy="250" r="142" /></clipPath>
                        <path id={id('outline')} fillRule="evenodd" d="M90 70H250A180 180 0 0 1 250 430H90ZM250 390A140 140 0 1 0 250 110A140 140 0 0 0 250 390Z" />
                        <mask id={id('surface')}><use href={'#' + id('outline')} fill="white" /></mask>
                        <clipPath id={id('rise')} data-part="rise">
                            <rect x="168" y="325" width="36" height="65" rx="3" />
                            <rect x="228" y="249" width="36" height="141" rx="3" />
                            <path d="M306 152L352 229H324V390H288V229H260Z" />
                        </clipPath>
                    </defs>
                    <g clipPath={url('inside')}>
                        <rect x="110" y="110" width="280" height="280" fill={url('tone')} clipPath={url('rise')} />
                    </g>
                    <use data-part="letter" href={'#' + id('outline')} fill={url('tone')} mask={url('trace')} />
                    <g mask={url('surface')}><rect data-part="beam" width="98" height="500" fill={url('shine')} /></g>
                </svg>
                <div data-part="title">PRECIOS AL DÍA</div>
                <div data-part="subtitle">PUNTO DE VENTA &amp; INVENTARIO</div>
                <div data-part="track"><div data-part="runner" /></div>
            </div>
        </div>
    );
}
