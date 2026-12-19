export function rowForDevice(rows, device) {
    return rows?.find(r => r.device_id ? r.device_id === device.id
        : device.caja_letter && r.caja_letter === device.caja_letter);
}

export async function readTeamActivity(client, lanMode, devices) {
    const [result, live] = await Promise.allSettled([
        Promise.resolve().then(() => client.rpc('cash_day_summary', {})),
        Promise.resolve().then(() => lanMode ? client.lan?.getLiveDevices?.() : null),
    ]);
    const ids = live.value?.liveDeviceIds;
    const liveDeviceIds = Array.isArray(ids) ? ids : null;
    const rows = result.value?.data;
    if (result.value?.error || !Array.isArray(rows) ||
        devices.some(d => d.role === 'caja' && !rowForDevice(rows, d))) {
        return { stale: true, liveDeviceIds, summary: null, updatedAt: null };
    }
    let openings = [];
    if (rows.some(row => row.caja_abierta)) {
        // En una Principal anterior puede faltar esta consulta. No inferir la fecha con la última venta.
        try {
            const response = await client.rpc('cash_shift_openings', {});
            if (Array.isArray(response?.data)) openings = response.data;
        } catch { /* se conserva el turno sin fecha conocida */ }
    }
    const summary = rows.map(row => ({
        ...row, apertura_turno: row.apertura_turno ?? openings.find(o => o.device_id === row.device_id)?.apertura_turno,
    }));
    return { summary, liveDeviceIds, stale: false, updatedAt: Date.now() };
}

export function mergeActivity(previous, next) {
    if (!next.stale) return next;
    return { ...next, summary: previous?.summary ?? null, updatedAt: previous?.updatedAt ?? null };
}

export function removalWarning(device, { summary, stale, liveDeviceIds }) {
    const row = rowForDevice(summary, device);
    const risks = [];
    if (!liveDeviceIds) risks.push('No se pudo verificar la conexión.');
    else if (!liveDeviceIds.includes(device.id)) risks.push('Este equipo está sin señal.');
    if (device.role === 'caja') {
        if (stale || !row || typeof row.caja_abierta !== 'boolean') risks.push('No se pudo comprobar el turno.');
        else if (row.caja_abierta) risks.push('Tiene un turno abierto.');
    }
    return risks.join(' ');
}
