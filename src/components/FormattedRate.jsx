import React from 'react';
import { formatRate } from '../utils/calculatorUtils';

/**
 * Muestra la tasa de cambio en estilo casa de cambio:
 * los 2 primeros decimales en tamaño principal y los decimales 3 y 4 más pequeños y suaves
 * (ej. "947,40" grande + "28" pequeño). Conserva los 4 decimales reales para el cálculo y
 * mantiene el texto completo "947,4028" para accesibilidad y lectura exacta.
 */
export default function FormattedRate({ value, extraClassName = 'text-[0.68em] opacity-60 font-bold' }) {
    const formatted = formatRate(value);
    const sepIdx = formatted.lastIndexOf(',');
    if (sepIdx === -1) return formatted;

    const intPart = formatted.slice(0, sepIdx);
    const decPart = formatted.slice(sepIdx + 1);
    const mainDec = decPart.slice(0, 2);
    const extraDec = decPart.slice(2);

    return (
        <>
            {intPart},{mainDec}
            {extraDec && <span className={extraClassName}>{extraDec}</span>}
        </>
    );
}
