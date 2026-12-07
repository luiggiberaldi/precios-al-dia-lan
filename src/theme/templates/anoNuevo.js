import { defineSeasonalTemplate } from './schema.js';

/**
 * Plantilla estándar: Año Nuevo (31 dic – 2 ene).
 * Toma prioridad automática sobre Navidad durante cambio de año (priority: 20).
 */
export const anoNuevoTemplate = defineSeasonalTemplate({
    id: 'ano_nuevo',
    name: 'Año Nuevo',
    subtitle: '31 dic – 2 ene · Destellos dorados',
    greeting: '¡Feliz Año Nuevo!',
    priority: 20,
    swatches: ['#b45309', '#f59e0b'],
    matchesDate(month, day) {
        return (month === 12 && day === 31) || (month === 1 && day <= 2);
    },
    glows: [
        { className: '-top-[28%] -left-[14%] w-[560px] h-[560px] blur-[125px] bg-amber-500/14 dark:bg-amber-400/15' },
        { className: '-bottom-[28%] -right-[14%] w-[560px] h-[560px] blur-[125px] bg-brand/10 dark:bg-amber-500/12' },
    ],
    cornerArt: null,
    particles: {
        variant: 'ano_nuevo',
    },
    ornaments: [
        { positionClass: 'hidden md:block left-[15%]', cordHeight: 64, size: 20, variant: 'bethlehem', duration: '6.8s', delay: '0s' },
        { positionClass: 'hidden lg:block left-[21%]', cordHeight: 94, size: 14, variant: 'gold', duration: '8.2s', delay: '0.9s' },
        { positionClass: 'hidden md:block right-[15%]', cordHeight: 74, size: 18, variant: 'star', duration: '7.4s', delay: '0.5s' },
        { positionClass: 'hidden lg:block right-[21%]', cordHeight: 52, size: 14, variant: 'gold', duration: '6.4s', delay: '1.3s' },
    ],
    avatarAccessory: null,
});
