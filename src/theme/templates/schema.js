/**
 * Contrato estándar para todas las plantillas estacionales de Precios al Día.
 *
 * Toda plantilla (Navidad, Año Nuevo, Halloween, San Valentín, Madres, Black Friday…)
 * se crea llamando a `defineSeasonalTemplate({...})` con estos mismos parámetros,
 * garantizando consistencia visual, rendimiento y cero cambios en los componentes UI.
 *
 * Parámetros estándar:
 * - id: identificador único ('navidad', 'ano_nuevo', 'halloween', …)
 * - name: nombre visible en el selector del dueño
 * - subtitle: rango de fechas y resumen corto
 * - greeting: saludo editorial en Instrument Serif cursiva
 * - priority: número (mayor prioridad gana si se solapan fechas)
 * - swatches: arreglo de 2–3 colores hex para el selector
 * - matchesDate(month, day): función pura (month 1–12, day 1–31) => boolean
 * - glows: arreglo de halos ambientales de fondo ({ className })
 * - cornerArt: arte botánico/ilustrativo de esquinas ({ file, mirrorRight, leftClass, rightClass }) | null
 * - particles: configuración del Canvas 2D ({ variant }) | null
 * - ornaments: adornos colgantes laterales ({ positionClass, cordHeight, size, variant, duration, delay })
 * - avatarAccessory: accesorio SVG para la esquina superior derecha de los recuadros del login ('santa-hat' | null)
 * - greetingStyle: clases opcionales para personalizar líneas/estrellas/texto del saludo
 */

const DEFAULT_GREETING_STYLE = {
    lineGradientLeft: 'from-transparent via-amber-600/45 to-amber-600/60 dark:via-amber-300/40 dark:to-amber-300/60',
    lineGradientRight: 'from-transparent via-amber-600/45 to-amber-600/60 dark:via-amber-300/40 dark:to-amber-300/60',
    starClass: 'text-amber-600/80 dark:text-amber-300/80',
    textClass: 'text-slate-700 dark:text-amber-100/95',
};

export function defineSeasonalTemplate(config) {
    if (!config?.id || !config?.name || typeof config?.matchesDate !== 'function') {
        throw new Error(`[SeasonalTemplate] Plantilla inválida: falta id, name o matchesDate.`);
    }

    return Object.freeze({
        id: config.id,
        name: config.name,
        subtitle: config.subtitle || '',
        greeting: config.greeting || config.name,
        priority: Number(config.priority) || 10,
        swatches: Array.isArray(config.swatches) ? config.swatches : [],
        matchesDate: config.matchesDate,
        glows: Array.isArray(config.glows) ? config.glows : [],
        cornerArt: config.cornerArt || null,
        bottomArt: Array.isArray(config.bottomArt) ? config.bottomArt : [],
        bottomHill: config.bottomHill || null,
        particles: config.particles || null,
        ornaments: Array.isArray(config.ornaments) ? config.ornaments : [],
        avatarAccessory: config.avatarAccessory || null,
        countdown: config.countdown || null,
        splash: config.splash || null,
        greetingStyle: {
            ...DEFAULT_GREETING_STYLE,
            ...(config.greetingStyle || {}),
        },
    });
}
