import { describe, it, expect, afterEach } from 'vitest';
import { isAutomatedBrowser } from '../src/security/botDetection';

describe('isAutomatedBrowser', () => {
    const originalNavigator = globalThis.navigator;

    afterEach(() => {
        Object.defineProperty(globalThis, 'navigator', {
            value: originalNavigator,
            configurable: true,
        });
    });

    it('returns false for a standard desktop Chrome browser', () => {
        Object.defineProperty(globalThis, 'navigator', {
            value: {
                webdriver: false,
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36',
            },
            configurable: true,
        });
        expect(isAutomatedBrowser()).toBe(false);
    });

    it('returns true when navigator.webdriver is true', () => {
        Object.defineProperty(globalThis, 'navigator', {
            value: {
                webdriver: true,
                userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/158.0.0.0',
            },
            configurable: true,
        });
        expect(isAutomatedBrowser()).toBe(true);
    });

    it('returns true for HeadlessChrome and Foregenix scanners', () => {
        for (const ua of [
            'Mozilla/5.0 (X11; Linux x86_64) HeadlessChrome/158.0.8127.0 Safari/537.36',
            'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko, Foregenix) Chrome/155.0.0.0 Safari/537.36',
        ]) {
            Object.defineProperty(globalThis, 'navigator', {
                value: { webdriver: false, userAgent: ua },
                configurable: true,
            });
            expect(isAutomatedBrowser()).toBe(true);
        }
    });
});
