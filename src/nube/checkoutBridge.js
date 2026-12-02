/**
 * Enganche entre el cobro heredado (checkoutProcessor) y el cobro en el servidor (F3).
 * Sin la nube activa no hace nada y el cobro de Bodega sigue igual (baranda G9).
 */
import { saleItemsFromCart, toServerSale } from './stockService';
import { computeVoidProof } from './badgeAuth';

let submitter = null;
let voider = null;

/** Anulación en el servidor: fn(saleId, reason, token?) → { ok, message, network }. */
export function setNubeVoider(fn) {
    voider = typeof fn === 'function' ? fn : null;
}

export function setNubeSaleSubmitter(s) {
    submitter = s || null;
}

export function isNubeCheckoutActive() {
    return submitter !== null;
}

function newId() {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
    });
}

/**
 * Llamar justo antes de guardar la venta en el equipo.
 * Devuelve null (nube apagada), { rejected: true, message } o { nube: {...} } para
 * guardar dentro de la venta (id de servidor, número #A-00001 o «pendiente de subir»).
 */
export async function nubeCommitSale({ sale, cart }) {
    if (!submitter) return null;
    const items = saleItemsFromCart(cart);
    if (!items.length) return null; // servicios sin inventario: nada que descontar
    const nubeId = sale.nubeId || newId();
    const result = await submitter.submit(toServerSale({ ...sale, nubeId }, items));
    if (!result.ok) return { rejected: true, message: result.message };
    return {
        nube: {
            saleId: nubeId,
            number: result.number ?? null,
            pending: Boolean(result.queued),
            shortages: result.shortages?.length ? result.shortages : undefined,
        },
    };
}

/**
 * Llamar antes de anular localmente (dentro del candado de la caja).
 *
 * `auth` dice quién autoriza (CASO-011):
 *   · undefined: el empleado conectado tiene permiso y anula con su propia sesión.
 *   · { method: 'session', token, memberId, name }: un encargado autorizó con su PIN EN LÍNEA
 *     (sesión temporal suya).
 *   · { method: 'badge' | 'pin', memberId, name, proofKey }: carnet, o PIN comprobado con el
 *     pasaporte. La llave solo vive en memoria: aquí se usa para firmar y se descarta.
 *
 * Devuelve:
 *   null                                      nube apagada, o anulada en el servidor
 *   { local: true }                           la venta seguía en la cola: se sacó (fase 1)
 *   { queued: true }                          sin conexión: quedó en la cola de anulaciones
 *   { needsAuth: true, message }              sin conexión y sin firma: pide carnet o PIN
 *   { rejected: true, message }               el servidor no la aceptó
 */
export async function nubeVoidSale(sale, reason, auth) {
    if (!voider || !sale?.nube?.saleId) return null;
    const saleId = String(sale.nube.saleId);
    // C5: Si la venta fue rechazada definitivamente por el servidor (nunca entró a `sales`),
    // descartarla de la lista de rechazadas y permitir la anulación local sin bloquearse en P0002.
    if (submitter && typeof submitter.rejected === 'function') {
        const rejectedList = await submitter.rejected().catch(() => []);
        if (rejectedList.some((r) => String(r?.sale?.id) === saleId)) {
            await submitter.discardRejected?.(saleId);
            return null;
        }
    }

    // Fase 1: la venta todavía no subió. Se saca de la cola: el servidor nunca la supo.
    if (sale.nube.pending && submitter?.cancelQueued && await submitter.cancelQueued(saleId)) {
        return { local: true };
    }
    if (sale.nube.pending && submitter) {
        // Justo se está subiendo: esperar ese intento (como máximo el tope de la llamada).
        await submitter.replay();
    }

    // Carnet o PIN comprobado en la caja: firma y va por la vía autorizada (en línea o a la cola).
    if (auth && (auth.method === 'badge' || auth.method === 'pin') && auth.proofKey && submitter?.voidAuthorized) {
        const id = newId();
        const entry = {
            id,
            saleId,
            reason: reason || null,
            at: new Date().toISOString(),
            auth: { method: auth.method, member_id: auth.memberId, proof: computeVoidProof(auth.proofKey, id, saleId) },
            authorizedByName: auth.name || null,
        };
        const res = await submitter.voidAuthorized(entry);
        if (!res.ok) return { rejected: true, message: res.message || 'No se pudo anular en el servidor' };
        return res.queued ? { queued: true } : null;
    }

    const res = await voider(saleId, reason, auth?.method === 'session' ? auth.token : undefined);
    if (res?.ok) return null;
    if (sale.nube.pending && (res?.code === 'P0002' || /Venta no encontrada/i.test(res?.message || ''))) {
        await submitter?.discardRejected?.(saleId);
        return null;
    }
    if (res?.network) {
        return { needsAuth: true, message: 'Sin conexión con la Caja Principal: confirma con un carnet o el PIN de un encargado para anular.' };
    }
    return { rejected: true, message: res?.message || 'No se pudo anular en el servidor' };
}
