import { NUBE_BRAND } from './brand';
import SafeImg, { APP_ICON_SRC } from '../components/SafeImg';

const LOGO_LIGHT = './logo.png';
const LOGO_DARK = './logodark.png';

/**
 * Logo oficial de Precios al Día (turquesa petróleo · «Actualizado donde vayas»).
 */
export default function NubeLogo({ className = 'h-12', onDark = false }) {
    return (
        <SafeImg
            src={onDark ? LOGO_DARK : LOGO_LIGHT}
            alt={NUBE_BRAND.name}
            className={`${className} w-auto object-contain select-none`}
            fallback={<img src={APP_ICON_SRC} alt={NUBE_BRAND.name} className="h-12 w-12 rounded-xl object-contain select-none" />}
            draggable={false}
        />
    );
}
