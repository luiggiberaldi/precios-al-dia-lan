import { useState, useEffect, useRef } from 'react';

/**
 * Contador numérico suave para stats del Dashboard.
 * Arranca directo en el valor inicial (sin parpadeo desde 0 al montar o cambiar de pestaña)
 * y solo interpola cuando el valor cambia en vivo.
 */
export default function AnimatedCounter({ value, prefix = '', suffix = '', duration = 350 }) {
    const numericValue = typeof value === 'number' ? value : parseFloat(String(value).replace(/[^0-9.-]/g, '')) || 0;
    const isDecimal = String(value).includes('.') || numericValue % 1 !== 0;
    const [display, setDisplay] = useState(numericValue);
    const prevValueRef = useRef(numericValue);

    useEffect(() => {
        const from = prevValueRef.current;
        prevValueRef.current = numericValue;
        if (from === numericValue) {
            setDisplay(numericValue);
            return undefined;
        }
        if (numericValue === 0) {
            setDisplay(0);
            return undefined;
        }

        const startTime = performance.now();
        let rafId;

        const animate = (now) => {
            const elapsed = now - startTime;
            if (elapsed >= duration) {
                setDisplay(numericValue);
                return;
            }
            const progress = elapsed / duration;
            const eased = 1 - Math.pow(2, -10 * progress);
            setDisplay(from + (numericValue - from) * eased);
            rafId = requestAnimationFrame(animate);
        };

        rafId = requestAnimationFrame(animate);
        return () => cancelAnimationFrame(rafId);
    }, [numericValue, duration]);

    const formatted = isDecimal ? display.toFixed(2) : Math.round(display).toLocaleString();

    return <>{prefix}{formatted}{suffix}</>;
}
