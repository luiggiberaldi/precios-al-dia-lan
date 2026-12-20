// @vitest-environment jsdom
import React from 'react';
import { describe, expect, it } from 'vitest';
import { formatFriendlyReleaseNotes } from '../../src/lan/LanUpdateBanner';

describe('formatFriendlyReleaseNotes', () => {
    it('limpia prefijos técnicos, une líneas partidas con ... y separa en viñetas claras', () => {
        const raw = 'release: v2.3.68 — Nuevo Inicio con color, comparacion vs ayer, Top 3...\n... hoy y Reporte semanal';
        const lines = formatFriendlyReleaseNotes(raw);
        expect(lines).toEqual([
            'Nuevo Inicio con color',
            'Comparacion vs ayer',
            'Top 3 hoy',
            'Reporte semanal',
        ]);
    });

    it('limpia HTML y viñetas de GitHub Releases', () => {
        const raw = '<ul><li>- feat(pos): Fondo blanco en fotos</li><li>- fix: Atajos protegidos</li></ul>';
        const lines = formatFriendlyReleaseNotes(raw);
        expect(lines).toEqual([
            'Fondo blanco en fotos',
            'Atajos protegidos',
        ]);
    });

    it('devuelve lista vacía si no hay notas', () => {
        expect(formatFriendlyReleaseNotes('')).toEqual([]);
        expect(formatFriendlyReleaseNotes(null)).toEqual([]);
    });
});
