/**
 * Capas visuales 100% data-driven para las plantillas estacionales de Precios al Día.
 *
 * Lee cualquier plantilla creada con `defineSeasonalTemplate(...)` en `src/theme/templates/`:
 * - Halos ambientales (`glows`)
 * - Partículas Canvas 2D (`particles`)
 * - Arte de esquinas (`cornerArt`)
 * - Adornos colgantes en SVG 1:1 con balanceo pendular (`ornaments`)
 * - Accesorio en esquina superior derecha del recuadro de login (`avatarAccessory`)
 * - Saludo editorial en Instrument Serif (`greeting` + `greetingStyle`)
 */
import { useId } from 'react';
import { Sparkles, Calendar, Ban, Check } from 'lucide-react';
import { SEASONAL_THEMES, SEASONAL_THEMES_ENABLED, useSeasonalTheme } from '../../theme/seasonalThemes';
import SeasonalSnowCanvas from './SeasonalSnowCanvas';

const resolvePublicAsset = (file) => {
    if (!file) return null;
    const base = import.meta.env.BASE_URL || '/';
    return `${base}${String(file).replace(/^\/+/, '')}`;
};

/** Accesorio genérico de avatar según `theme.avatarAccessory` ('santa-hat' | null | futuros). */
export function AvatarSeasonalAccessory({ accessory, className = '' }) {
    if (!accessory) return null;
    if (accessory === 'santa-hat') return <SantaHatOverlay className={className} />;
    return null;
}

/** Gorrito de Navidad estilo cozy vintage sticker (borde blanco die-cut) para los avatares del login. */
export function SantaHatOverlay({ className = '' }) {
    const uid = useId().replace(/:/g, '');
    return (
        <span
            className={`pointer-events-none select-none absolute -top-5 -right-3.5 z-30 rotate-[16deg] drop-shadow-[0_4px_8px_rgba(70,35,20,0.18)] ${className}`}
            aria-hidden="true"
            data-testid="seasonal-santa-hat"
        >
            <svg width="50" height="44" viewBox="0 0 64 56" fill="none" className="overflow-visible">
                <defs>
                    {/* Contorno blanco grueso estilo die-cut sticker */}
                    <filter id={`${uid}-sticker`} x="-20%" y="-20%" width="140%" height="140%">
                        <feMorphology in="SourceAlpha" result="DILATED" operator="dilate" radius="2.8" />
                        <feFlood floodColor="#ffffff" floodOpacity="1" result="WHITE" />
                        <feComposite in="WHITE" in2="DILATED" operator="in" result="OUTLINE" />
                        <feMerge>
                            <feMergeNode in="OUTLINE" />
                            <feMergeNode in="SourceGraphic" />
                        </feMerge>
                    </filter>
                </defs>

                <g filter={`url(#${uid}-sticker)`} transform="translate(4, 4)">
                    {/* Cuerpo rojo burdeos mate estilo gouache */}
                    <path
                        d="M11 33 C12 18, 22 7, 35 9 C42 10, 47 16, 48 22 C43 19, 38 19, 36 22 C35 24, 37 29, 39 33 Z"
                        fill="#A22B29"
                    />
                    {/* Toque de calidez artesanal en el pliegue */}
                    <path
                        d="M16 29 C18 19, 25 12, 34 12.5"
                        stroke="#C4453E"
                        strokeOpacity="0.6"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                    />
                    {/* Sombra mate bajo el ribete */}
                    <path
                        d="M10 33.5 C19 30.5, 31 30.5, 40 33.5"
                        stroke="#7D1E1C"
                        strokeOpacity="0.45"
                        strokeWidth="2.4"
                        strokeLinecap="round"
                    />
                    {/* Ribete crema mantequilla */}
                    <rect
                        x="7"
                        y="30.5"
                        width="36"
                        height="9.5"
                        rx="4.75"
                        fill="#F7E3C6"
                        stroke="#E3C7A1"
                        strokeWidth="0.9"
                    />
                    {/* Puntitos sutiles de textura vintage */}
                    <circle cx="14" cy="35.2" r="1" fill="#D9B991" />
                    <circle cx="25" cy="34.8" r="1" fill="#D9B991" />
                    <circle cx="35" cy="35.5" r="1" fill="#D9B991" />
                    {/* Pompón crema redondeado */}
                    <circle cx="48.5" cy="22.5" r="5.6" fill="#F7E3C6" stroke="#E3C7A1" strokeWidth="0.9" />
                </g>
            </svg>
        </span>
    );
}

/** Adorno colgante en SVG 1:1 con balanceo pendular suave (cero deformación). */
function HangingOrnament({
    className = '',
    cordHeight = 68,
    variant = 'gold',
    size = 28,
    duration = '7.8s',
    delay = '0s',
}) {
    const uid = useId().replace(/:/g, '');
    const isCozy = String(variant).startsWith('cozy-');
    const boxW = variant === 'cuatro' ? 32 : size + 20;
    const cx = boxW / 2;
    const boxH = cordHeight + (variant === 'cuatro' ? 48 : size + 24);

    return (
        <div
            className={`seasonal-pendulum pointer-events-none select-none ${className}`}
            style={{ animationDuration: duration, animationDelay: delay }}
            aria-hidden="true"
        >
            <svg
                width={boxW}
                height={boxH}
                viewBox={`0 0 ${boxW} ${boxH}`}
                className="overflow-visible drop-shadow-[0_6px_12px_rgba(75,45,25,0.12)]"
            >
                <defs>
                    {isCozy && (
                        <filter id={`${uid}-sticker`} x="-25%" y="-25%" width="150%" height="150%">
                            <feMorphology in="SourceAlpha" result="DILATED" operator="dilate" radius="2.4" />
                            <feFlood floodColor="#ffffff" floodOpacity="0.98" result="WHITE" />
                            <feComposite in="WHITE" in2="DILATED" operator="in" result="OUTLINE" />
                            <feMerge>
                                <feMergeNode in="OUTLINE" />
                                <feMergeNode in="SourceGraphic" />
                            </feMerge>
                        </filter>
                    )}
                    <radialGradient id={`${uid}-gold`} cx="35%" cy="30%" r="70%">
                        <stop offset="0%" stopColor="#fef3c7" />
                        <stop offset="38%" stopColor="#d9a54c" />
                        <stop offset="82%" stopColor="#9c6c1e" />
                        <stop offset="100%" stopColor="#734c10" />
                    </radialGradient>
                    <linearGradient id={`${uid}-brass`} x1="0%" y1="0%" x2="100%" y2="100%">
                        <stop offset="0%" stopColor="#f8e3a1" />
                        <stop offset="48%" stopColor="#c99a3b" />
                        <stop offset="100%" stopColor="#8a5f17" />
                    </linearGradient>
                </defs>

                {/* Hilo fino dorado/cordón */}
                <line
                    x1={cx}
                    y1={0}
                    x2={cx}
                    y2={cordHeight}
                    stroke={isCozy ? '#C9965B' : '#c99a3b'}
                    strokeOpacity="0.62"
                    strokeWidth="1.15"
                    strokeDasharray={isCozy ? '2 2' : undefined}
                />

                {variant === 'cozy-red-bauble' ? (
                    /* Esfera roja rayada estilo sticker vintage */
                    <g filter={`url(#${uid}-sticker)`} transform={`translate(${cx}, ${cordHeight + size / 2 + 5})`}>
                        {/* Argolla + casquillo mostaza */}
                        <ellipse cx="0" cy={-size / 2 - 4} rx="2.4" ry="3.2" fill="none" stroke="#B67B2C" strokeWidth="1.6" />
                        <rect x="-4" y={-size / 2 - 2.2} width="8" height="4" rx="1.4" fill="#D99B38" />
                        {/* Esfera burdeos mate */}
                        <circle cx="0" cy="0" r={size / 2} fill="#9E2A27" />
                        {/* Franja crema central */}
                        <path
                            d={`M ${-size * 0.49} -3.5 Q 0 -1.5 ${size * 0.49} -3.5 L ${size * 0.49} 3.5 Q 0 5.5 ${-size * 0.49} 3.5 Z`}
                            fill="#F7E3C6"
                        />
                        {/* Detalles vintage en la banda (crucecita y puntitos) */}
                        <path d="M -2.2 -1.8 L 2.2 2.2 M 2.2 -1.8 L -2.2 2.2" stroke="#9E2A27" strokeWidth="1.4" strokeLinecap="round" />
                        <circle cx="-8" cy="0.2" r="1.4" fill="#9E2A27" />
                        <circle cx="8" cy="0.2" r="1.4" fill="#9E2A27" />
                        {/* Líneas doradas arriba/abajo de la banda */}
                        <path d={`M ${-size * 0.43} -6.2 Q 0 -4.5 ${size * 0.43} -6.2`} stroke="#D99B38" strokeWidth="1.3" fill="none" strokeLinecap="round" />
                        <path d={`M ${-size * 0.43} 6.6 Q 0 8.3 ${size * 0.43} 6.6`} stroke="#D99B38" strokeWidth="1.3" fill="none" strokeLinecap="round" />
                    </g>
                ) : variant === 'cozy-green-bauble' ? (
                    /* Esfera verde oliva con onda crema estilo sticker vintage */
                    <g filter={`url(#${uid}-sticker)`} transform={`translate(${cx}, ${cordHeight + size / 2 + 5})`}>
                        <ellipse cx="0" cy={-size / 2 - 4} rx="2.4" ry="3.2" fill="none" stroke="#B67B2C" strokeWidth="1.6" />
                        <rect x="-4" y={-size / 2 - 2.2} width="8" height="4" rx="1.4" fill="#D99B38" />
                        <circle cx="0" cy="0" r={size / 2} fill="#3C632E" />
                        {/* Banda ondulada crema */}
                        <path
                            d={`M ${-size * 0.48} 0 Q ${-size * 0.24} -4.5 0 0 T ${size * 0.48} 0`}
                            stroke="#F7E3C6"
                            strokeWidth="2.1"
                            fill="none"
                            strokeLinecap="round"
                        />
                        <path d={`M ${-size * 0.44} -5.5 Q 0 -7.5 ${size * 0.44} -5.5`} stroke="#5C8546" strokeWidth="1.8" fill="none" />
                        <circle cx="-6" cy="5.5" r="1.4" fill="#E4B354" />
                        <circle cx="0" cy="6.8" r="1.4" fill="#F7E3C6" />
                        <circle cx="6" cy="5.5" r="1.4" fill="#E4B354" />
                    </g>
                ) : variant === 'cozy-bell' ? (
                    /* Campana dorada con lazo rojo estilo sticker vintage */
                    <g filter={`url(#${uid}-sticker)`} transform={`translate(${cx}, ${cordHeight + 16})`}>
                        {/* Lazo rojo burdeos */}
                        <path d="M 0 -5 C -8 -12, -13 -4, -3 -2 Z" fill="#A22B29" />
                        <path d="M 0 -5 C 8 -12, 13 -4, 3 -2 Z" fill="#A22B29" />
                        <path d="M -2 -3 L -8 6 M 2 -3 L 8 6" stroke="#A22B29" strokeWidth="2.4" strokeLinecap="round" />
                        <circle cx="0" cy="-3.5" r="2.3" fill="#821E1C" />
                        {/* Campana miel/dorada */}
                        <path
                            d="M -7 -1 C -7 -6, 7 -6, 7 -1 L 10.5 11 C 11 13, 9 14, 7 14 L -7 14 C -9 14, -11 13, -10.5 11 Z"
                            fill="#D99B38"
                        />
                        <path d="M -7.5 10.5 L 7.5 10.5" stroke="#B67B2C" strokeWidth="1.4" strokeLinecap="round" />
                        <ellipse cx="0" cy="14" rx="8.5" ry="2.2" fill="#9E6922" />
                        <circle cx="0" cy="14.2" r="2.4" fill="#593518" />
                    </g>
                ) : variant === 'cozy-star8' ? (
                    /* Estrella de 8 puntas facetada en dos tonos de miel estilo sticker */
                    <g filter={`url(#${uid}-sticker)`} transform={`translate(${cx}, ${cordHeight + size / 2 + 5})`}>
                        <ellipse cx="0" cy={-size / 2 - 3.5} rx="2.2" ry="3" fill="none" stroke="#B67B2C" strokeWidth="1.5" />
                        <path
                            d={`M 0 ${-size * 0.56} L ${size * 0.16} ${-size * 0.18} L ${size * 0.42} ${-size * 0.42} L ${size * 0.18} ${-size * 0.16} L ${size * 0.56} 0 L ${size * 0.18} ${size * 0.16} L ${size * 0.42} ${size * 0.42} L ${size * 0.16} ${size * 0.18} L 0 ${size * 0.56} L ${-size * 0.16} ${size * 0.18} L ${-size * 0.42} ${size * 0.42} L ${-size * 0.18} ${size * 0.16} L ${-size * 0.56} 0 L ${-size * 0.18} ${-size * 0.16} L ${-size * 0.42} ${-size * 0.42} L ${-size * 0.16} ${-size * 0.18} Z`}
                            fill="#E4B354"
                        />
                        {/* Facetas sombreadas */}
                        <path
                            d={`M 0 0 L 0 ${-size * 0.56} L ${size * 0.16} ${-size * 0.18} Z M 0 0 L ${size * 0.56} 0 L ${size * 0.18} ${size * 0.16} Z M 0 0 L 0 ${size * 0.56} L ${-size * 0.16} ${size * 0.18} Z M 0 0 L ${-size * 0.56} 0 L ${-size * 0.18} ${-size * 0.16} Z`}
                            fill="#C48428"
                            fillOpacity="0.65"
                        />
                    </g>
                ) : variant === 'bethlehem' ? (
                    /* Estrella de Belén de 8 puntas en latón dorado (usada en Año Nuevo) */
                    <g transform={`translate(${cx}, ${cordHeight + size / 2 + 2})`}>
                        <path
                            d={`M 0 ${-size * 0.62} L ${size * 0.12} ${-size * 0.12} L ${size * 0.62} 0 L ${size * 0.12} ${size * 0.12} L 0 ${size * 0.62} L ${-size * 0.12} ${size * 0.12} L ${-size * 0.62} 0 L ${-size * 0.12} ${-size * 0.12} Z`}
                            fill={`url(#${uid}-brass)`}
                        />
                        <circle cx="0" cy="0" r={size * 0.11} fill="#fffbeb" />
                    </g>
                ) : variant === 'star' ? (
                    <g transform={`translate(${cx}, ${cordHeight + size / 2})`}>
                        <path
                            d={`M 0 ${-size * 0.56} Q 0 0 ${size * 0.56} 0 Q 0 0 0 ${size * 0.56} Q 0 0 ${-size * 0.56} 0 Q 0 0 0 ${-size * 0.56} Z`}
                            fill={`url(#${uid}-gold)`}
                        />
                        <circle cx="0" cy="0" r={size * 0.12} fill="#fffbeb" fillOpacity="0.9" />
                    </g>
                ) : (
                    <g transform={`translate(${cx}, ${cordHeight + size / 2 + 2})`}>
                        <rect x={-3.5} y={-size / 2 - 4} width={7} height={4.5} rx={1.2} fill="#c99a3b" />
                        <circle cx={0} cy={-size / 2 - 5.2} r={2} fill="none" stroke="#c99a3b" strokeWidth="1" />
                        <circle cx={0} cy={0} r={size / 2} fill={`url(#${uid}-gold)`} />
                        <ellipse
                            cx={-size * 0.16}
                            cy={-size * 0.18}
                            rx={size * 0.14}
                            ry={size * 0.08}
                            transform="rotate(-32)"
                            fill="#ffffff"
                            fillOpacity="0.55"
                        />
                    </g>
                )}
            </svg>
        </div>
    );
}

/** Arbolito de Navidad + regalito estilo cozy vintage sticker (SVG original con borde blanco die-cut). */
function CozyChristmasTreeSticker() {
    const uid = useId().replace(/:/g, '');
    return (
        <svg viewBox="0 0 180 200" fill="none" className="w-full h-auto overflow-visible" aria-hidden="true">
            <defs>
                <filter id={`${uid}-tree-sticker`} x="-15%" y="-15%" width="130%" height="130%">
                    <feMorphology in="SourceAlpha" result="DILATED" operator="dilate" radius="4.2" />
                    <feFlood floodColor="#ffffff" floodOpacity="0.99" result="WHITE" />
                    <feComposite in="WHITE" in2="DILATED" operator="in" result="OUTLINE" />
                    <feMerge>
                        <feMergeNode in="OUTLINE" />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
            </defs>

            <g filter={`url(#${uid}-tree-sticker)`} transform="translate(8, 8)">
                {/* Tronco marrón cálido */}
                <rect x="66" y="150" width="24" height="24" rx="5" fill="#5C3A21" />
                <rect x="70" y="152" width="6" height="20" rx="2.5" fill="#734A2B" fillOpacity="0.6" />

                {/* Nivel 4 (base) */}
                <path
                    d="M78 106 C50 116, 26 132, 18 148 C15 154, 24 159, 36 156 C48 159, 64 160, 78 158 C92 160, 108 159, 120 156 C132 159, 141 154, 138 148 C130 132, 106 116, 78 106 Z"
                    fill="#345827"
                />
                {/* Nivel 3 */}
                <path
                    d="M78 76 C54 88, 34 104, 28 120 C25 126, 34 130, 46 127 C58 130, 68 131, 78 129 C88 131, 98 130, 110 127 C122 130, 131 126, 128 120 C122 104, 102 88, 78 76 Z"
                    fill="#3C632E"
                />
                {/* Nivel 2 */}
                <path
                    d="M78 50 C58 62, 44 76, 39 90 C37 96, 45 100, 56 97 C65 99, 72 100, 78 99 C84 100, 91 99, 100 97 C111 100, 119 96, 117 90 C112 76, 98 62, 78 50 Z"
                    fill="#467035"
                />
                {/* Nivel 1 (punta) */}
                <path
                    d="M78 26 C66 38, 56 50, 52 62 C50 67, 57 70, 66 68 C71 69, 75 70, 78 69 C81 70, 85 69, 90 68 C99 70, 106 67, 104 62 C100 50, 90 38, 78 26 Z"
                    fill="#4F7B3C"
                />

                {/* Guirnaldas suaves crema punteadas */}
                <path d="M58 60 Q78 68 98 59" stroke="#F7E3C6" strokeWidth="2.4" strokeLinecap="round" strokeDasharray="1 6" fill="none" />
                <path d="M46 89 Q78 99 110 88" stroke="#F7E3C6" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="1 7" fill="none" />
                <path d="M35 120 Q78 133 121 119" stroke="#F7E3C6" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="1 7.5" fill="none" />
                <path d="M26 147 Q78 160 130 146" stroke="#F7E3C6" strokeWidth="2.6" strokeLinecap="round" strokeDasharray="1 8" fill="none" />

                {/* Esferitas vintage burdeos, miel y crema */}
                <circle cx="71" cy="54" r="4" fill="#A22B29" />
                <circle cx="88" cy="64" r="3.6" fill="#E4B354" />
                <circle cx="62" cy="82" r="4.2" fill="#F7E3C6" />
                <circle cx="83" cy="86" r="4.5" fill="#A22B29" />
                <circle cx="101" cy="79" r="3.8" fill="#E4B354" />
                <circle cx="52" cy="112" r="4.5" fill="#A22B29" />
                <circle cx="75" cy="116" r="4.2" fill="#E4B354" />
                <circle cx="98" cy="111" r="4.5" fill="#F7E3C6" />
                <circle cx="114" cy="121" r="3.8" fill="#A22B29" />
                <circle cx="42" cy="142" r="4.6" fill="#E4B354" />
                <circle cx="66" cy="144" r="4.8" fill="#A22B29" />
                <circle cx="92" cy="146" r="4.4" fill="#F7E3C6" />
                <circle cx="116" cy="140" r="4.5" fill="#E4B354" />

                {/* Estrella miel dorada arriba */}
                <path
                    d="M78 5 L82.6 15.2 L93.8 16.4 L85.4 23.8 L87.8 34.8 L78 29.2 L68.2 34.8 L70.6 23.8 L62.2 16.4 L73.4 15.2 Z"
                    fill="#E4B354"
                    stroke="#C98D2E"
                    strokeWidth="1"
                    strokeLinejoin="round"
                />
                <circle cx="78" cy="21" r="2.4" fill="#F7E3C6" fillOpacity="0.85" />

                {/* Regalito acogedor al pie derecho del árbol */}
                <g transform="translate(106, 144)">
                    <rect x="0" y="6" width="34" height="24" rx="4.5" fill="#467035" />
                    <rect x="-2" y="3" width="38" height="7" rx="3" fill="#548242" />
                    {/* Puntitos crema en el papel de regalo */}
                    <circle cx="7" cy="16" r="1.5" fill="#F7E3C6" fillOpacity="0.85" />
                    <circle cx="27" cy="16" r="1.5" fill="#F7E3C6" fillOpacity="0.85" />
                    <circle cx="7" cy="24" r="1.5" fill="#F7E3C6" fillOpacity="0.85" />
                    <circle cx="27" cy="24" r="1.5" fill="#F7E3C6" fillOpacity="0.85" />
                    {/* Cinta roja burdeos */}
                    <rect x="14" y="3" width="6" height="27" fill="#A22B29" />
                    {/* Moño arriba del regalo */}
                    <path d="M17 4 C10 -4, 4 0, 12 4 Z" fill="#A22B29" />
                    <path d="M17 4 C24 -4, 30 0, 22 4 Z" fill="#A22B29" />
                    <circle cx="17" cy="3.5" r="2.4" fill="#821E1C" />
                </g>
            </g>
        </svg>
    );
}

/** Vela encendida + botica navideña + bastón de caramelo en estilo cozy vintage sticker (esquina inferior derecha). */
function CozyCandleStockingSticker() {
    const uid = useId().replace(/:/g, '');
    return (
        <svg viewBox="0 0 190 175" fill="none" className="w-full h-auto overflow-visible" aria-hidden="true">
            <defs>
                <filter id={`${uid}-right-sticker`} x="-15%" y="-15%" width="130%" height="130%">
                    <feMorphology in="SourceAlpha" result="DILATED" operator="dilate" radius="4.2" />
                    <feFlood floodColor="#ffffff" floodOpacity="0.99" result="WHITE" />
                    <feComposite in="WHITE" in2="DILATED" operator="in" result="OUTLINE" />
                    <feMerge>
                        <feMergeNode in="OUTLINE" />
                        <feMergeNode in="SourceGraphic" />
                    </feMerge>
                </filter>
            </defs>

            <g filter={`url(#${uid}-right-sticker)`} transform="translate(8, 10)">
                {/* Bastón de caramelo asomando detrás a la derecha */}
                <g transform="translate(122, 30) rotate(12)">
                    <path
                        d="M16 105 L16 28 C16 10, 38 10, 38 26"
                        stroke="#F7E3C6"
                        strokeWidth="13"
                        strokeLinecap="round"
                        fill="none"
                    />
                    <path
                        d="M16 105 L16 28 C16 10, 38 10, 38 26"
                        stroke="#A22B29"
                        strokeWidth="13"
                        strokeLinecap="round"
                        strokeDasharray="8 10"
                        fill="none"
                    />
                    {/* Lacito verde oliva en el bastón */}
                    <path d="M16 48 C6 42, 4 53, 14 53 Z" fill="#3C632E" />
                    <path d="M16 48 C26 42, 28 53, 18 53 Z" fill="#3C632E" />
                    <circle cx="16" cy="50" r="2.6" fill="#2D4C22" />
                </g>

                {/* Botica navideña roja al centro-izquierda */}
                <g transform="translate(14, 52) rotate(-7)">
                    {/* Cuerpo principal rojo */}
                    <path
                        d="M18 14 L52 14 L52 56 C52 72, 42 84, 24 88 C10 91, 2 83, 4 72 C6 62, 16 58, 18 50 Z"
                        fill="#A22B29"
                    />
                    {/* Talón y punta crema */}
                    <path d="M4 72 C6 63, 14 59, 20 64 C23 73, 19 86, 10 88 C4 86, 2 79, 4 72 Z" fill="#F7E3C6" />
                    {/* Puño de felpa crema */}
                    <rect x="13" y="4" width="44" height="17" rx="7" fill="#F7E3C6" stroke="#E3C7A1" strokeWidth="1" />
                    {/* Hojita de acebo + bayas en la bota */}
                    <path d="M35 38 C28 33, 25 40, 32 45 Z" fill="#3C632E" />
                    <path d="M36 38 C43 33, 46 40, 39 45 Z" fill="#4D773B" />
                    <circle cx="35.5" cy="41.5" r="2.2" fill="#E4B354" />
                    <circle cx="33" cy="44" r="2" fill="#F7E3C6" />
                </g>

                {/* Vela navideña cálida en primer plano a la derecha */}
                <g transform="translate(74, 20)">
                    {/* Halo suave de la llama */}
                    <circle cx="28" cy="18" r="16" fill="#F6C453" fillOpacity="0.22" />
                    {/* Llama animada */}
                    <g className="seasonal-flame" style={{ transformOrigin: '28px 28px' }}>
                        <path
                            d="M28 4 C34 13, 35 23, 28 28 C21 23, 22 13, 28 4 Z"
                            fill="#E89A32"
                        />
                        <path
                            d="M28 11 C31.5 16.5, 32 22.5, 28 26 C24 22.5, 24.5 16.5, 28 11 Z"
                            fill="#FCE29C"
                        />
                    </g>
                    {/* Mecha */}
                    <line x1="28" y1="27" x2="28" y2="33" stroke="#5C3A21" strokeWidth="2" strokeLinecap="round" />
                    {/* Cuerpo de cera crema */}
                    <rect x="10" y="33" width="36" height="68" rx="8" fill="#F7E3C6" />
                    <ellipse cx="28" cy="36" rx="18" ry="4.5" fill="#EED2AA" />
                    {/* Detalle de acebo en la vela */}
                    <path d="M28 66 C20 59, 16 68, 25 73 Z" fill="#3C632E" />
                    <path d="M28 66 C36 59, 40 68, 31 73 Z" fill="#4D773B" />
                    <circle cx="28" cy="69" r="2.6" fill="#A22B29" />
                    <circle cx="24.5" cy="72" r="2.2" fill="#A22B29" />
                    <circle cx="31.5" cy="72" r="2.2" fill="#A22B29" />
                    {/* Candelabro de madera marrón */}
                    <rect x="2" y="99" width="52" height="9" rx="4.5" fill="#6E4427" />
                    <path d="M20 108 L36 108 L42 122 L14 122 Z" fill="#5C3A21" />
                    <rect x="8" y="120" width="40" height="8" rx="4" fill="#6E4427" />
                </g>
            </g>
        </svg>
    );
}

/** Fondo estacional 100% data-driven: renderiza cualquier plantilla que cumpla `defineSeasonalTemplate`. */
export function SeasonalBackground({ theme }) {
    if (!theme) {
        return (
            <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
                <div className="absolute -top-[30%] -left-[15%] w-[520px] h-[520px] bg-brand/8 rounded-full blur-[110px]" />
                <div className="absolute -bottom-[30%] -right-[15%] w-[520px] h-[520px] bg-brand/8 rounded-full blur-[110px]" />
            </div>
        );
    }

    const cornerSrc = resolvePublicAsset(theme.cornerArt?.file);

    return (
        <div
            className="absolute inset-0 pointer-events-none overflow-hidden"
            aria-hidden="true"
            data-seasonal-theme={theme.id}
        >
            {/* 1. Halos ambientales */}
            {theme.glows?.map((g, idx) => (
                <div key={idx} className={`absolute rounded-full ${g.className}`} />
            ))}

            {/* 2. Motor de partículas Canvas 2D */}
            {theme.particles?.variant && <SeasonalSnowCanvas variant={theme.particles.variant} />}

            {/* 3. Arte ilustrativo / botánico de esquinas superiores */}
            {cornerSrc && (
                <>
                    <div
                        className={`seasonal-botanical-sway absolute select-none ${
                            theme.cornerArt.leftClass || '-top-2 -left-2 w-[175px] sm:w-[250px] md:w-[300px] lg:w-[335px] opacity-90 dark:opacity-60'
                        }`}
                    >
                        <img src={cornerSrc} alt="" draggable={false} decoding="async" className="w-full h-auto block" />
                    </div>
                    {theme.cornerArt.mirrorRight !== false && (
                        <div
                            className={`hidden sm:block absolute select-none ${
                                theme.cornerArt.rightClass || '-top-2 -right-2 w-[215px] md:w-[260px] lg:w-[290px] opacity-85 dark:opacity-50'
                            }`}
                        >
                            <img src={cornerSrc} alt="" draggable={false} decoding="async" className="w-full h-auto block -scale-x-100" />
                        </div>
                    )}
                </>
            )}

            {/* 4. Adornos colgantes en zonas seguras laterales */}
            {theme.ornaments?.map((orn, idx) => (
                <div key={idx} className={`absolute top-0 ${orn.positionClass || ''}`}>
                    <HangingOrnament
                        cordHeight={orn.cordHeight}
                        size={orn.size}
                        variant={orn.variant}
                        duration={orn.duration}
                        delay={orn.delay}
                    />
                </div>
            ))}

            {/* 5. Colina suave de nieve en el borde inferior (ancla visual para el arte inferior en PC) */}
            {theme.bottomHill && (
                <div className="hidden md:block absolute bottom-0 inset-x-0 h-16 lg:h-20 pointer-events-none select-none overflow-hidden">
                    <svg viewBox="0 0 1440 120" preserveAspectRatio="none" className="w-full h-full">
                        <path
                            d="M0,76 C240,26 480,98 760,64 C1040,30 1260,82 1440,54 L1440,120 L0,120 Z"
                            className={theme.bottomHill.accentClass || 'text-[#F3E6D3]/60 dark:text-slate-800/50'}
                            fill="currentColor"
                        />
                        <path
                            d="M0,58 C210,18 420,96 720,74 C1020,52 1230,22 1440,60 L1440,120 L0,120 Z"
                            className={theme.bottomHill.fillClass || 'text-white/90 dark:text-slate-900/75'}
                            fill="currentColor"
                        />
                    </svg>
                </div>
            )}

            {/* 6. Arte inferior opcional en zonas seguras laterales (ej. arbolito y vela/bota) */}
            {theme.bottomArt?.map((item, idx) => {
                if (item.svgVariant === 'cozy-tree') {
                    return (
                        <div key={idx} className={`absolute select-none ${item.className || 'hidden md:block bottom-3 left-5 w-[150px]'}`}>
                            <CozyChristmasTreeSticker />
                        </div>
                    );
                }
                if (item.svgVariant === 'cozy-candle-stocking') {
                    return (
                        <div key={idx} className={`absolute select-none ${item.className || 'hidden md:block bottom-3 right-5 w-[155px]'}`}>
                            <CozyCandleStockingSticker />
                        </div>
                    );
                }
                const src = resolvePublicAsset(item.file);
                if (!src) return null;
                return (
                    <div key={idx} className={`absolute select-none ${item.className || 'hidden md:block bottom-3 left-5 w-[150px]'}`}>
                        <img
                            src={src}
                            alt=""
                            draggable={false}
                            decoding="async"
                            className={`w-full h-auto block ${item.mirror ? '-scale-x-100' : ''}`}
                        />
                    </div>
                );
            })}
        </div>
    );
}

/** Calcula el texto discreto de cuenta regresiva si la plantilla define `countdown`. */
function getCountdownText(countdown, now = new Date()) {
    if (!countdown?.month || !countdown?.day) return null;
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const target = new Date(now.getFullYear(), countdown.month - 1, countdown.day);
    const diffDays = Math.round((target.getTime() - today.getTime()) / 86_400_000);
    if (diffDays < 0 || diffDays > 31) return null;
    if (diffDays === 0) return countdown.dayText || null;
    if (diffDays === 1) return countdown.eveText || countdown.tomorrowText || `Falta 1 día ${countdown.label || ''}`.trim();
    return `Faltan ${diffDays} días ${countdown.label || ''}`.trim();
}

/** Ornamento tipográfico editorial en Instrument Serif cursiva + cuenta regresiva opcional. */
export function SeasonalGreetingPill({ theme }) {
    if (!theme) return null;
    const style = theme.greetingStyle || {};
    const countdownText = getCountdownText(theme.countdown);

    return (
        <div
            className="mb-3 flex flex-col items-center justify-center gap-1 select-none"
            data-testid="seasonal-greeting-pill"
        >
            <div className="flex items-center justify-center gap-3">
                <span
                    className={`h-px w-8 sm:w-12 bg-gradient-to-r ${style.lineGradientLeft || 'from-transparent via-amber-600/45 to-amber-600/60 dark:via-amber-300/40 dark:to-amber-300/60'}`}
                    aria-hidden="true"
                />
                <span className="inline-flex items-center gap-2">
                    <svg width="11" height="11" viewBox="0 0 16 16" className={`${style.starClass || 'text-amber-600/80 dark:text-amber-300/80'} shrink-0`} aria-hidden="true">
                        <path d="M8 0 Q8 8 16 8 Q8 8 8 16 Q8 8 0 8 Q8 8 8 0 Z" fill="currentColor" />
                    </svg>
                    <span
                        className={`italic text-[17px] sm:text-[19px] leading-none tracking-[0.04em] ${style.textClass || 'text-slate-700 dark:text-amber-100/95'}`}
                        style={{ fontFamily: 'var(--font-display), Georgia, serif' }}
                    >
                        {theme.greeting}
                    </span>
                    <svg width="11" height="11" viewBox="0 0 16 16" className={`${style.starClass || 'text-amber-600/80 dark:text-amber-300/80'} shrink-0`} aria-hidden="true">
                        <path d="M8 0 Q8 8 16 8 Q8 8 8 16 Q8 8 0 8 Q8 8 8 0 Z" fill="currentColor" />
                    </svg>
                </span>
                <span
                    className={`h-px w-8 sm:w-12 bg-gradient-to-l ${style.lineGradientRight || 'from-transparent via-amber-600/45 to-amber-600/60 dark:via-amber-300/40 dark:to-amber-300/60'}`}
                    aria-hidden="true"
                />
            </div>
            {countdownText && (
                <span
                    className="text-[11px] font-semibold tracking-wider text-slate-500/85 dark:text-amber-200/70"
                    data-testid="seasonal-countdown"
                >
                    {countdownText}
                </span>
            )}
        </div>
    );
}

/** Selector manual para el dueño dentro de «Equipos y empleados». */
export function SeasonalThemeSelector() {
    const { mode, autoTheme, setSeasonalMode } = useSeasonalTheme();
    if (!SEASONAL_THEMES_ENABLED) return null;
    const enabled = mode !== 'none';

    const handleToggleEnabled = () => {
        if (enabled) {
            setSeasonalMode('none');
        } else {
            setSeasonalMode('auto');
        }
    };

    const options = [
        {
            id: 'auto',
            label: 'Automático',
            hint: autoTheme ? `Hoy: ${autoTheme.name}` : 'Hoy: Clásico',
            icon: Calendar,
            swatches: autoTheme?.swatches || null,
        },
        ...SEASONAL_THEMES.map((t) => ({
            id: t.id,
            label: t.name,
            hint: t.subtitle,
            icon: Sparkles,
            swatches: t.swatches,
        })),
        {
            id: 'none',
            label: 'Clásico',
            hint: 'Sin adornos temporales',
            icon: Ban,
            swatches: null,
        },
    ];

    return (
        <section
            className="mt-5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/55 dark:bg-slate-950/40 p-4"
            data-testid="seasonal-theme-selector"
        >
            <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2.5 min-w-0">
                    <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        enabled
                            ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                            : 'bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                    }`}>
                        <Sparkles size={16} />
                    </div>
                    <div className="min-w-0">
                        <h2 className="text-xs font-black uppercase tracking-wider text-slate-700 dark:text-slate-200">
                            Plantilla de pantalla de inicio
                        </h2>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
                            Decora la pantalla «¿Quién está operando?» en fechas especiales de este equipo.
                        </p>
                    </div>
                </div>

                <button
                    type="button"
                    data-testid="seasonal-toggle-btn"
                    aria-pressed={enabled}
                    onClick={handleToggleEnabled}
                    className={`shrink-0 inline-flex items-center gap-2 px-3 py-1.5 min-h-[34px] rounded-xl text-xs font-black transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                        enabled
                            ? 'bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                            : 'bg-brand hover:bg-brand-dark text-white shadow-xs'
                    }`}
                >
                    <span className={`w-2 h-2 rounded-full ${enabled ? 'bg-emerald-500' : 'bg-white/80'}`} aria-hidden="true" />
                    <span>{enabled ? 'Quitar plantillas' : 'Activar plantillas'}</span>
                </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {options.map((opt) => {
                    const active = mode === opt.id;
                    const Icon = opt.icon;
                    return (
                        <button
                            key={opt.id}
                            type="button"
                            data-testid={`seasonal-opt-${opt.id}`}
                            aria-pressed={active}
                            onClick={() => setSeasonalMode(opt.id)}
                            className={`flex items-center justify-between gap-2.5 text-left rounded-xl border px-3 py-2.5 transition-all cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 ${
                                active
                                    ? 'bg-white dark:bg-slate-900 border-brand ring-1 ring-brand/25 shadow-xs'
                                    : 'bg-white/70 dark:bg-slate-900/60 border-slate-200/75 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                            }`}
                        >
                            <div className="flex items-center gap-2.5 min-w-0">
                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                    active
                                        ? 'bg-brand/10 text-brand'
                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                }`}>
                                    <Icon size={15} />
                                </div>
                                <div className="min-w-0">
                                    <div className="flex items-center gap-1.5">
                                        <span className="text-xs font-black text-slate-800 dark:text-white truncate">{opt.label}</span>
                                        {opt.swatches && (
                                            <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
                                                {opt.swatches.map((hex) => (
                                                    <span
                                                        key={hex}
                                                        className="w-2 h-2 rounded-full border border-black/10"
                                                        style={{ backgroundColor: hex }}
                                                    />
                                                ))}
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{opt.hint}</p>
                                </div>
                            </div>
                            {active && (
                                <span className="w-5 h-5 rounded-full bg-brand text-white flex items-center justify-center shrink-0" aria-hidden="true">
                                    <Check size={12} strokeWidth={3} />
                                </span>
                            )}
                        </button>
                    );
                })}
            </div>
        </section>
    );
}
