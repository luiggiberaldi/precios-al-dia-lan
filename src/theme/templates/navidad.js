import { defineSeasonalTemplate } from './schema.js';

/**
 * Plantilla estándar: Navidad Cozy Vintage / Sticker Gouache (1 dic – 6 ene).
 * - Paleta cálida ilustrada: burdeos (#A22B29), verde oliva (#3C632E), miel (#D99B38) y crema (#F7E3C6).
 * - Esquinas superiores: pino, acebo, lazo rojo y campana en estilo sticker gouache con borde blanco.
 * - Adornos colgantes: esfera roja rayada, campana con lazo, esfera verde ondulada y estrella 8 puntas.
 * - Base inferior PC: colina de nieve suave + arbolito (izq) + vela encendida, botica y bastón (der).
 * - Accesorio en login: Gorrito de Navidad estilo sticker con borde blanco en esquina superior derecha.
 * - Animación de carga: Splash navideño cozy al recargar o abrir la app.
 */
export const navidadTemplate = defineSeasonalTemplate({
    id: 'navidad',
    name: 'Navidad',
    subtitle: '1 dic – 6 ene · Estilo vintage cozy ilustrado',
    greeting: '¡Feliz Navidad!',
    priority: 10,
    swatches: ['#a22b29', '#3c632e', '#d99b38'],
    matchesDate(month, day) {
        return month === 12 || (month === 1 && day <= 6);
    },
    glows: [
        { className: '-top-[26%] -left-[12%] w-[580px] h-[580px] blur-[135px] bg-orange-300/18 dark:bg-amber-600/12' },
        { className: '-bottom-[28%] -right-[12%] w-[600px] h-[600px] blur-[135px] bg-amber-300/18 dark:bg-amber-500/10' },
        { className: 'top-[14%] left-[50%] -translate-x-1/2 w-[500px] h-[250px] blur-[125px] bg-orange-200/20 dark:bg-amber-300/6' },
    ],
    cornerArt: {
        file: 'seasonal/christmas-corner.webp',
        mirrorRight: true,
        // Ligeramente bajado en desktop para despejar la píldora de versión/hora e "Instalar App"
        leftClass: 'top-8 sm:top-9 -left-2 w-[160px] sm:w-[225px] md:w-[265px] lg:w-[295px] opacity-95 dark:opacity-80 drop-shadow-[0_6px_14px_rgba(90,50,25,0.08)]',
        rightClass: 'top-8 sm:top-9 -right-2 w-[195px] md:w-[240px] lg:w-[265px] opacity-90 dark:opacity-75 drop-shadow-[0_6px_14px_rgba(90,50,25,0.08)]',
    },
    bottomHill: {
        fillClass: 'text-white/90 dark:text-slate-900/75',
        accentClass: 'text-[#F3E6D3]/60 dark:text-slate-800/50',
    },
    bottomArt: [
        {
            svgVariant: 'cozy-tree',
            className: 'hidden md:block bottom-3 left-5 lg:left-10 w-[148px] lg:w-[178px] opacity-95 dark:opacity-90 drop-shadow-[0_8px_16px_rgba(70,40,20,0.12)]',
        },
        {
            svgVariant: 'cozy-candle-stocking',
            className: 'hidden md:block bottom-3 right-5 lg:right-10 w-[154px] lg:w-[186px] opacity-95 dark:opacity-90 drop-shadow-[0_8px_16px_rgba(70,40,20,0.12)]',
        },
    ],
    particles: {
        variant: 'navidad',
    },
    ornaments: [
        { positionClass: 'hidden md:block left-[20%] lg:left-[22%]', cordHeight: 86, size: 42, variant: 'cozy-red-bauble', duration: '7.4s', delay: '0.2s' },
        { positionClass: 'hidden lg:block left-[27.5%]', cordHeight: 56, size: 38, variant: 'cozy-bell', duration: '6.6s', delay: '1.1s' },
        { positionClass: 'hidden md:block right-[20%] lg:right-[22%]', cordHeight: 78, size: 42, variant: 'cozy-green-bauble', duration: '8.4s', delay: '0.7s' },
        { positionClass: 'hidden lg:block right-[27.5%]', cordHeight: 104, size: 38, variant: 'cozy-star8', duration: '7.0s', delay: '1.5s' },
    ],
    avatarAccessory: 'santa-hat',
    countdown: {
        month: 12,
        day: 25,
        label: 'para Navidad',
        tomorrowText: '¡Mañana es Navidad!',
        eveText: '¡Feliz Nochebuena!',
        dayText: '¡Hoy es Navidad!',
    },
    splash: {
        variant: 'navidad-cozy',
        bgClass: 'bg-[#fbfaf7] dark:bg-[#1a1917]',
        greeting: '¡Feliz Navidad!',
    },
    greetingStyle: {
        lineGradientLeft: 'from-transparent via-[#d99b38]/45 to-[#a22b29]/45 dark:via-amber-300/40 dark:to-amber-300/60',
        lineGradientRight: 'from-transparent via-[#d99b38]/45 to-[#a22b29]/45 dark:via-amber-300/40 dark:to-amber-300/60',
        starClass: 'text-[#d99b38] dark:text-amber-300',
        textClass: 'text-[#7c2925] dark:text-amber-100/95',
    },
});
