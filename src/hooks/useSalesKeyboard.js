import { useEffect } from 'react';
import { isGranelProduct } from '../utils/granel'; // GRANEL-001

export function useSalesKeyboard({
    isActive = true,
    todayAperturaData,
    showCheckout,
    showReceipt,
    hierarchyPending,
    weightPending,
    showClearCartConfirm,
    showCustomAmountModal,
    showRateConfig,
    showKeyboardHelp,
    showDiscountModal,
    showHoldsModal = false,
    showCashAdvanceModal = false,
    showEmployeeGoodsModal = false,
    showQuickCreateModal = false,
    searchInputRef,
    setCartSelectedIndex,
    setShowClearCartConfirm,
    cartRef,
    setShowCheckout,
    cartSelectedIndex,
    updateQty,
    removeFromCart,
    onOpenCustomAmount = null,
    onOpenDiscount = null,
    onHoldCart = null,
    onOpenHolds = null,
    onOpenLastReceipt = null,
    onToggleKeyboardHelp = null,
}) {
    useEffect(() => {
        if (isActive === false) return undefined;
        const handleGlobalKeys = (e) => {
            if (!todayAperturaData) return; // Block all shortcuts if box is closed

            // Permitir cerrar el modal de ayuda con Esc o '?'
            if (showKeyboardHelp) {
                if (e.key === 'Escape') {
                    e.preventDefault();
                    onToggleKeyboardHelp?.(false);
                }
                return;
            }

            // Block shortcuts if any modal is open
            if (
                showCheckout || showReceipt || hierarchyPending || weightPending
                || showClearCartConfirm || showCustomAmountModal || showRateConfig
                || showDiscountModal || showHoldsModal || showCashAdvanceModal
                || showEmployeeGoodsModal || showQuickCreateModal
            ) {
                return;
            }

            const activeEl = document.activeElement;
            const tag = activeEl?.tagName;
            const isTyping = activeEl === searchInputRef?.current
                || tag === 'INPUT'
                || tag === 'TEXTAREA'
                || tag === 'SELECT'
                || Boolean(activeEl?.isContentEditable);

            // '?' (cuando no escribe): abrir ayuda de atajos
            if (e.key === '?' && !isTyping && onToggleKeyboardHelp) {
                e.preventDefault();
                onToggleKeyboardHelp(true);
                return;
            }

            // F2 or Enter (when not typing): Focus Search
            if (e.key === 'F2' || (e.key === 'Enter' && !isTyping)) {
                e.preventDefault();
                searchInputRef?.current?.focus();
                searchInputRef?.current?.select();
                setCartSelectedIndex(-1); // Resets cart focus
                return;
            }

            // F3: Monto Libre
            if (e.key === 'F3' && onOpenCustomAmount) {
                e.preventDefault();
                onOpenCustomAmount();
                return;
            }

            // F4: Clear Cart
            if (e.key === 'F4') {
                e.preventDefault();
                if (cartRef.current.length > 0) setShowClearCartConfirm(true);
                return;
            }

            // F6: Aplicar Descuento
            if (e.key === 'F6' && onOpenDiscount) {
                e.preventDefault();
                if (cartRef.current.length > 0) onOpenDiscount();
                return;
            }

            // F7: Estacionar venta actual
            if (e.key === 'F7' && onHoldCart) {
                e.preventDefault();
                if (cartRef.current.length > 0) onHoldCart();
                return;
            }

            // F8: Ver ventas en espera
            if (e.key === 'F8' && onOpenHolds) {
                e.preventDefault();
                onOpenHolds();
                return;
            }

            // F9: Process Checkout
            if (e.key === 'F9') {
                e.preventDefault();
                if (cartRef.current.length > 0) setShowCheckout(true);
                return;
            }

            // F10: Abrir / reimprimir último ticket
            if (e.key === 'F10' && onOpenLastReceipt) {
                e.preventDefault();
                onOpenLastReceipt();
                return;
            }

            // --- Cart Navigation and Modification ---
            if (!isTyping && cartRef.current.length > 0) {
                const currentCartIndices = cartRef.current.length - 1;
                const activeIdx = cartSelectedIndex === -1 ? currentCartIndices : cartSelectedIndex; // Default to last item if none selected

                const item = cartRef.current[activeIdx];
                if (!item) return;

                if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setCartSelectedIndex(Math.max(0, activeIdx - 1));
                    return;
                }

                if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setCartSelectedIndex(Math.min(currentCartIndices, activeIdx + 1));
                    return;
                }

                if (e.key === '+' || e.key === 'Add') {
                    e.preventDefault();
                    updateQty(item.id, isGranelProduct(item) ? 0.1 : 1);
                    setCartSelectedIndex(activeIdx); // Ensure selection is active
                    return;
                }

                if (e.key === '-' || e.key === 'Subtract') {
                    e.preventDefault();
                    updateQty(item.id, isGranelProduct(item) ? -0.1 : -1);
                    setCartSelectedIndex(activeIdx);
                    return;
                }

                if (e.key === 'Delete' || e.key === 'Backspace') {
                    e.preventDefault();
                    removeFromCart(item.id);
                    if (cartRef.current.length <= 1) { // Will be 0 after update
                        setCartSelectedIndex(-1);
                        searchInputRef?.current?.focus();
                    } else {
                        setCartSelectedIndex(Math.max(0, activeIdx - 1));
                    }
                    return;
                }

                if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    setCartSelectedIndex(-1);
                    searchInputRef?.current?.focus();
                    searchInputRef?.current?.select();
                    return;
                }
            }
        };

        window.addEventListener('keydown', handleGlobalKeys);
        return () => window.removeEventListener('keydown', handleGlobalKeys);
    }, [
        isActive, todayAperturaData, showCheckout, showReceipt, hierarchyPending, weightPending,
        showClearCartConfirm, showCustomAmountModal, showRateConfig, showKeyboardHelp,
        showDiscountModal, showHoldsModal, showCashAdvanceModal, showEmployeeGoodsModal, showQuickCreateModal,
        searchInputRef, setCartSelectedIndex, setShowClearCartConfirm,
        cartRef, setShowCheckout, cartSelectedIndex, updateQty, removeFromCart,
        onOpenCustomAmount, onOpenDiscount, onHoldCart, onOpenHolds, onOpenLastReceipt,
        onToggleKeyboardHelp,
    ]);
}
