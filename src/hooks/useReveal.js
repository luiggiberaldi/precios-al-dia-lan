import { useRef } from 'react';

/**
 * useReveal — hook mantenido por compatibilidad de firma con las vistas.
 * En la aplicación de escritorio/POS no oculta ni desplaza elementos al montar o cambiar
 * de pestaña (evita parpadeos de `opacity: 0` y saltos de `translateY(20px)` en paneles con `display: none`).
 *
 * @returns {React.RefObject} Ref estable para el contenedor.
 */
export function useReveal() {
  return useRef(null);
}

export default useReveal;
