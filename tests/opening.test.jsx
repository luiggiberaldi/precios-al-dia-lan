// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import NubeSplash from '../src/nube/NubeSplash';

beforeEach(() => {
    localStorage.removeItem('pda_last_splash_date');
    vi.useFakeTimers();
});

afterEach(() => {
    cleanup();
    vi.useRealTimers();
});

const advance = ms => act(() => vi.advanceTimersByTime(ms));

it('muestra una sola apertura completa y luego la rápida, con el mismo tono en la D y las barras', () => {
    const first = render(<React.StrictMode><NubeSplash /></React.StrictMode>);
    advance(2400);
    expect(first.getAllByRole('status')).toHaveLength(1);
    const letter = first.container.querySelector('[data-part="letter"]');
    expect(first.container.querySelector('g > rect[clip-path]').getAttribute('fill')).toBe(letter.getAttribute('fill'));
    advance(550);
    expect(first.queryByRole('status')).toBeNull();
    first.unmount();
    const next = render(<NubeSplash />);
    advance(1000);
    expect(next.getByRole('status')).toBeTruthy();
    advance(350);
    expect(next.queryByRole('status')).toBeNull();
});

it('aplaza la salida mientras carga la cuenta y revela el contenido sin repetir la animación', () => {
    const view = render(<NubeSplash loading>Acceso</NubeSplash>);
    advance(3000);
    expect(view.container.querySelector('[data-part="track"]').style.opacity).toBe('1');
    view.rerender(<NubeSplash loading={false}>Acceso</NubeSplash>);
    advance(450);
    expect(view.queryByRole('status')).toBeNull();
    expect(view.getByText('Acceso')).toBeTruthy();
});

it('permite saltar con un toque o Escape incluso si sigue cargando', () => {
    const view = render(<NubeSplash loading />);
    fireEvent.click(view.getByRole('status'));
    expect(view.queryByRole('status')).toBeNull();
    view.unmount();
    const next = render(<NubeSplash loading />);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(next.queryByRole('status')).toBeNull();
});
