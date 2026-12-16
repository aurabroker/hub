import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RESERVE_COLOR_COUNT, SERVICE_COLOR_CODES } from './utm';

/**
 * Strażnik zasady „kolor = serwis" (README, „Zasady wyglądu panelu", pkt 12).
 *
 * Każdy serwis z migracji ma własną barwę w obu motywach, barwy zapasowe są
 * odcięte od barw serwisów, a każda barwa ma kontrast do tła co najmniej 3:1.
 * Bez tego testu serwis dopisany w słownikach dostawał kolor z pozycji na
 * liście — i trafiał dokładnie w barwę innego serwisu.
 */

const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');

/** Zmienne --svc-* z jednego bloku motywu (`:root {` albo `:root[data-theme='dark'] {`). */
function themeTokens(selector: string): Map<string, string> {
	const start = css.indexOf(`${selector} {`);
	expect(start, `brak bloku ${selector} w app.css`).toBeGreaterThanOrEqual(0);
	const body = css.slice(start, css.indexOf('\n}', start));
	return new Map([...body.matchAll(/--svc-([a-z0-9-]+):\s*(#[0-9a-f]{6});/gi)].map((m) => [m[1], m[2].toLowerCase()]));
}

const THEMES = {
	jasny: { tokens: themeTokens(':root'), background: '#ffffff' },
	ciemny: { tokens: themeTokens(":root[data-theme='dark']"), background: '#0f172a' }
};

/** Kody serwisów wstawiane przez migracje (insert into public.utm_destinations). */
function seededCodes(): string[] {
	const dir = new URL('../../supabase/migrations/', import.meta.url);
	const codes = new Set<string>();
	for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql'))) {
		const sql = readFileSync(new URL(file, dir), 'utf8');
		for (const insert of sql.matchAll(/insert into (?:public\.)?utm_destinations\s*\(code[^)]*\)\s*values([\s\S]*?);/gi)) {
			for (const row of insert[1].matchAll(/\(\s*'([a-z0-9-]+)'/g)) codes.add(row[1]);
		}
	}
	return [...codes];
}

// --- Barwy: kontrast WCAG i CIEDE2000 ---------------------------------------

const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const linear = (hex: string) => [1, 3, 5].map((i) => channel(parseInt(hex.slice(i, i + 2), 16) / 255));

function luminance(hex: string): number {
	const [r, g, b] = linear(hex);
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
	const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

function lab(hex: string): [number, number, number] {
	const [r, g, b] = linear(hex);
	const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
	const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
	const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b);
	const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
	return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}

function deltaE2000(p: string, q: string): number {
	const [L1, a1, b1] = lab(p);
	const [L2, a2, b2] = lab(q);
	const rad = Math.PI / 180;
	const Cb = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2;
	const G = 0.5 * (1 - Math.sqrt(Cb ** 7 / (Cb ** 7 + 25 ** 7)));
	const a1p = a1 * (1 + G);
	const a2p = a2 * (1 + G);
	const C1 = Math.hypot(a1p, b1);
	const C2 = Math.hypot(a2p, b2);
	const hue = (b: number, a: number) => ((Math.atan2(b, a) / rad) % 360 + 360) % 360;
	const h1 = hue(b1, a1p);
	const h2 = hue(b2, a2p);
	let dh = C1 * C2 === 0 ? 0 : h2 - h1;
	if (dh > 180) dh -= 360;
	else if (dh < -180) dh += 360;
	const dL = L2 - L1;
	const dC = C2 - C1;
	const dH = 2 * Math.sqrt(C1 * C2) * Math.sin((dh / 2) * rad);
	const Lb = (L1 + L2) / 2;
	const Cbp = (C1 + C2) / 2;
	let hb = h1 + h2;
	if (C1 * C2 !== 0) {
		if (Math.abs(h1 - h2) > 180) hb += h1 + h2 < 360 ? 360 : -360;
		hb /= 2;
	}
	const T =
		1 -
		0.17 * Math.cos((hb - 30) * rad) +
		0.24 * Math.cos(2 * hb * rad) +
		0.32 * Math.cos((3 * hb + 6) * rad) -
		0.2 * Math.cos((4 * hb - 63) * rad);
	const SL = 1 + (0.015 * (Lb - 50) ** 2) / Math.sqrt(20 + (Lb - 50) ** 2);
	const SC = 1 + 0.045 * Cbp;
	const SH = 1 + 0.015 * Cbp * T;
	const RT = -Math.sin(2 * 30 * Math.exp(-(((hb - 275) / 25) ** 2)) * rad) * 2 * Math.sqrt(Cbp ** 7 / (Cbp ** 7 + 25 ** 7));
	return Math.sqrt((dL / SL) ** 2 + (dC / SC) ** 2 + (dH / SH) ** 2 + RT * (dC / SC) * (dH / SH));
}

const RESERVE = Array.from({ length: RESERVE_COLOR_COUNT }, (_, i) => `reserve-${i + 1}`);
const ALL = [...SERVICE_COLOR_CODES, 'inne', ...RESERVE];

describe('barwy serwisów (src/app.css)', () => {
	it('każdy serwis z migracji ma własną barwę (jest na liście SERVICE_COLOR_CODES)', () => {
		const codes = seededCodes();
		expect(codes.length).toBeGreaterThan(0);
		for (const code of codes) expect(SERVICE_COLOR_CODES, code).toContain(code);
	});

	for (const [name, { tokens, background }] of Object.entries(THEMES)) {
		describe(`motyw ${name}`, () => {
			it('każdy serwis, „Inne" i każda barwa zapasowa mają zmienną --svc-*', () => {
				for (const key of ALL) expect(tokens.get(key), `--svc-${key}`).toMatch(/^#[0-9a-f]{6}$/);
			});

			it('kontrast do tła co najmniej 3:1 (pasek, słupek, obrys)', () => {
				for (const key of ALL) {
					expect(contrast(tokens.get(key)!, background), `--svc-${key}`).toBeGreaterThanOrEqual(3);
				}
			});

			it('dwie barwy nigdy nie są tą samą barwą: CIEDE2000 co najmniej 15 między każdą parą', () => {
				for (let i = 0; i < ALL.length; i++) {
					for (let j = i + 1; j < ALL.length; j++) {
						const d = deltaE2000(tokens.get(ALL[i])!, tokens.get(ALL[j])!);
						expect(d, `--svc-${ALL[i]} ↔ --svc-${ALL[j]}`).toBeGreaterThanOrEqual(15);
					}
				}
			});
		});
	}
});
