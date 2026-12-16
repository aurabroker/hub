import { render } from 'svelte/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OTHER_GROUP_KEY } from '$lib/utm';
import { lastWarsawDays, warsawDayStartIso } from '$lib/warsaw';
import type { PageServerData } from './$types';

/**
 * Raport UTM przez prawdziwy `load` — z atrapą PostgREST (zapisuje filtry,
 * sortowanie i zakresy stron) i atrapą Analytics Engine — a potem render strony
 * z tego, co `load` zwrócił. Dzięki temu test łapie zmiany w składaniu danych
 * (seria „Inne adresy", resolver.link, reguła archiwum), a nie tylko w widoku.
 */

type Row = Record<string, unknown>;
type Query = { table: string; columns: string; filters: unknown[][]; orders: string[]; ranges: [number, number][] };

const db = vi.hoisted(() => ({
	tables: {} as Record<string, Row[]>,
	errors: new Map<string, { message: string }>(),
	queries: [] as Query[],
	entries: [] as unknown[] | Error
}));

function from(table: string) {
	const query: Query = { table, columns: '*', filters: [], orders: [], ranges: [] };
	db.queries.push(query);
	let limit = Infinity;
	const result = () => {
		const error = db.errors.get(table);
		if (error) return { data: null, error };
		let rows = (db.tables[table] ?? []).filter((row) =>
			query.filters.every(([op, column, value]) => {
				const v = row[column as string];
				if (op === 'eq') return v === value;
				if (op === 'gte') return String(v) >= String(value);
				return true;
			})
		);
		const range = query.ranges.at(-1);
		if (range) rows = rows.slice(range[0], range[1] + 1);
		return { data: rows.slice(0, limit), error: null };
	};
	const q: Record<string, unknown> = {
		select: (columns: string) => ((query.columns = columns), q),
		eq: (...args: unknown[]) => (query.filters.push(['eq', ...args]), q),
		gte: (...args: unknown[]) => (query.filters.push(['gte', ...args]), q),
		order: (column: string) => (query.orders.push(column), q),
		range: (a: number, b: number) => (query.ranges.push([a, b]), q),
		limit: (n: number) => ((limit = n), q),
		then: (resolve: (r: unknown) => unknown, reject: (e: unknown) => unknown) =>
			Promise.resolve(result()).then(resolve, reject)
	};
	return q;
}

vi.mock('$lib/server/supabase', async (importActual) => ({
	...(await importActual<typeof import('$lib/server/supabase')>()),
	adminClient: () => ({ from })
}));
vi.mock('$lib/server/analytics', () => ({
	AnalyticsConfigError: class extends Error {},
	windows: () => ({ current: {}, previous: {} }),
	loadCampaignEntriesByHost: async () => {
		if (db.entries instanceof Error) throw db.entries;
		return db.entries;
	}
}));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { load } = await import('./+page.server');
const { default: Page } = await import('./+page.svelte');

const NOW = Date.parse('2026-12-16T12:00:00Z');

const DESTINATIONS = [
	{ id: 'd-ud', code: 'utratadochodu', name: 'Utrata dochodu', base_url: 'https://utratadochodu.pl', sort_order: 30 },
	{ id: 'd-rw', code: 'rozwod', name: 'Rozwód Warszawa', base_url: 'https://rozwod.waw.pl', sort_order: 60 }
];

const link = (id: string, over: Row) => ({
	id,
	destination_id: null,
	base_url: null,
	utm_source: 'instagram',
	utm_medium: 'social',
	utm_campaign: 'bio',
	bitly_clicks: 0,
	archived: false,
	...over
});

const LINKS = [
	link('l1', { destination_id: 'd-ud', base_url: 'https://utratadochodu.pl' }),
	link('l2', { destination_id: 'd-ud', base_url: 'https://utratadochodu.pl', utm_source: 'facebook', utm_campaign: 'post', bitly_clicks: 4 }),
	// Ręczny link bez destination_id na hoście kancelarii — serwis po hoście (resolver.link).
	link('l3', { base_url: 'https://www.rozwod.waw.pl/kontakt', utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'rozwod-ads' }),
	// Ulotka z archiwum, wciąż skanowana: ani w tabelach, ani na wykresie.
	link('arch', { destination_id: 'd-ud', base_url: 'https://utratadochodu.pl', utm_source: 'qr', utm_medium: 'print', utm_campaign: 'ulotka', archived: true }),
	// Link spoza serwisów → „Inne adresy".
	link('x1', { base_url: 'https://blog-partnera.pl/artykul', utm_source: 'partner', utm_medium: 'referral', utm_campaign: 'polecenia' })
];

const click = (link_id: string, clicked_at: string) => ({ id: Math.random(), link_id, clicked_at });

const CLICKS = [
	click('l1', '2026-12-16T08:00:00Z'),
	// 23:30 UTC to już 16 grudnia w Warszawie.
	click('l1', '2026-12-15T23:30:00Z'),
	click('l3', '2026-12-10T10:00:00Z'),
	click('x1', '2026-12-12T10:00:00Z'),
	...Array.from({ length: 5 }, () => click('arch', '2026-12-14T10:00:00Z')),
	// Sprzed okna — odpada już w zapytaniu (gte).
	click('l1', '2026-11-01T10:00:00Z')
];

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
	db.errors.clear();
	db.queries.length = 0;
	db.entries = [{ host: 'utratadochodu.pl', source: 'instagram', medium: 'social', campaign: 'bio', value: 20 }];
	db.tables = {
		utm_destinations: DESTINATIONS,
		utm_links: LINKS,
		utm_link_stats: [
			{ link_id: 'l1', clicks_total: 40, last_click_at: '2026-12-16T08:00:00Z' },
			{ link_id: 'l2', clicks_total: 10 },
			{ link_id: 'l3', clicks_total: 5 },
			{ link_id: 'arch', clicks_total: 500 },
			{ link_id: 'x1', clicks_total: 1 }
		],
		utm_attributions: [],
		utm_clicks: CLICKS
	};
});

afterEach(() => {
	vi.useRealTimers();
});

type LoadData = PageServerData;

async function runLoad(): Promise<LoadData> {
	const data = await load({} as never);
	if (!data) throw new Error('load nic nie zwrócił');
	return data as LoadData;
}

const renderPage = (data: LoadData) => render(Page, { props: { data } as never }).body;

const text = (html: string) =>
	html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/[ \t\n]+/g, ' ');

describe('raport UTM — load', () => {
	it('kliknięcia z 30 dni: jedno zapytanie od północy pierwszego dnia (Warszawa), stronicowane po id', async () => {
		await runLoad();
		const clicks = db.queries.filter((q) => q.table === 'utm_clicks');
		expect(clicks).toHaveLength(1);
		expect(clicks[0].columns).toBe('link_id, clicked_at');
		expect(clicks[0].filters).toEqual([['gte', 'clicked_at', warsawDayStartIso(lastWarsawDays(30, NOW)[0])]]);
		expect(clicks[0].filters[0][2]).toBe('2026-11-16T23:00:00.000Z');
		expect(clicks[0].orders).toEqual(['id']);
		expect(clicks[0].ranges).toEqual([[0, 999]]);
	});

	it('wykres: serwis kliknięcia przez resolver.link (także po hoście), seria „Inne adresy", bez archiwum', async () => {
		const data = await runLoad();
		expect(data.dailyError).toBeNull();
		expect(data.daily?.series.map((s) => [s.key, s.total])).toEqual([
			['d-ud', 2],
			['d-rw', 1],
			[OTHER_GROUP_KEY, 1]
		]);
		expect(data.daily?.total).toBe(4);
		expect(data.daily?.days.at(-1)).toBe('2026-12-16');
		expect(data.daily?.series[0].values.at(-1)).toBe(2);
	});

	it('wiersze kampanii: kliknięcia z 30 dni obok wejść z 30 dni, archiwum nie liczy się nigdzie', async () => {
		const data = await runLoad();
		const ud = data.groups.find((g) => g.key === 'd-ud')!;
		expect(ud.items.find((r) => r.utm_campaign === 'bio')).toMatchObject({ clicks_total: 40, clicks_30d: 2, entries: 20 });
		expect(ud.items.some((r) => r.utm_campaign === 'ulotka')).toBe(false);
		expect(ud.totals).toMatchObject({ clicks: 54, clicks_30d: 2 });
		// Suma z wykresu dla serwisu = suma kliknięć z 30 dni w jego tabeli.
		for (const group of data.groups) {
			const series = data.daily?.series.find((s) => s.key === group.key);
			expect(group.totals.clicks_30d, group.name).toBe(series?.total ?? 0);
		}
	});

	it('błąd odczytu kliknięć → bez wykresu i z komunikatem, tabele zostają', async () => {
		db.errors.set('utm_clicks', { message: 'timeout' });
		const data = await runLoad();
		expect(data.daily).toBeNull();
		expect(data.dailyError).toBe('Nie udało się wczytać kliknięć do wykresu. utm_clicks: timeout');
		expect(data.groups.map((g) => g.key)).toEqual(['d-ud', 'd-rw', OTHER_GROUP_KEY]);
	});
});

describe('raport UTM — strona', () => {
	it('wykres dzienny: tytuł, suma, opis dla czytnika i odcinki w kolorach serwisów', async () => {
		const html = renderPage(await runLoad());
		const plain = text(html);
		expect(plain).toContain('Kliknięcia dziennie — ostatnie 30 dni');
		expect(plain).toContain('4 kliknięcia');
		expect(html).toMatch(
			/aria-label="Kliknięcia dziennie w podziale na serwisy, ostatnie 30 dni: razem 4 kliknięcia, najwięcej 2 — [^"]*16 grudnia\."/
		);
		expect(html).toContain('fill: var(--svc-utratadochodu)');
		expect(html).toContain('fill: var(--svc-rozwod)');
		expect(html).toContain('fill: var(--svc-inne)');
		// Podpowiedź słupka z liczbami każdej serii — kolor nie jest jedynym nośnikiem.
		expect(plain).toMatch(/16 grudnia — 2 kliknięcia: Utrata dochodu 2/);
		expect(plain).toContain('Bitly podaje same sumy, bez podziału na dni');
	});

	it('legenda = skróty do tabel, w kolejności słupka (najwięcej kliknięć pierwsze)', async () => {
		db.tables.utm_clicks = [...CLICKS, click('l3', '2026-12-11T10:00:00Z'), click('l3', '2026-12-12T10:00:00Z')];
		const html = renderPage(await runLoad());
		expect(html).toMatch(/<a class="legend-item" href="#serwis-utratadochodu" style="--svc: var\(--svc-utratadochodu\)">/);
		expect(text(html)).toMatch(/Rozwód Warszawa 3 .*Utrata dochodu 2 .*Inne adresy 1/);
	});

	it('tabela serwisu: kliknięcia od początku, pasek kliknięcia → wejścia z 30 dni w jednej skali strony', async () => {
		const html = renderPage(await runLoad());
		const plain = text(html);
		expect(html).toContain('id="serwis-utratadochodu" style="--svc: var(--svc-utratadochodu)"');
		expect(html).toMatch(/class="flow[ "]/);
		expect(plain).toContain('kliknięcia od początku 54');
		expect(plain).toContain('własne 10 · Bitly 4');
		// bio: 20 wejść to maksimum całej strony, 2 kliknięcia z 30 dni to 10%.
		expect(html).toContain('aria-label="W 30 dni: kliknięcia własne 2, wejścia 20"');
		expect(html).toContain('style="width: max(3px, 10.0%)"');
		expect(html).toContain('style="width: max(3px, 100.0%)"');
		// Zero — pusty pasek, a nie trzypikselowa kreska.
		expect(html).toContain('style="width: 0%"');
	});

	it('liczby i procenty po polsku', async () => {
		db.tables.utm_attributions = [
			{ utm_source: 'instagram', utm_medium: 'social', utm_campaign: 'bio', landing_url: 'https://utratadochodu.pl/', link_id: 'l1' }
		];
		const plain = text(renderPage(await runLoad()));
		// 1 lead na 40 kliknięć.
		expect(plain).toContain('2,5%');
		expect(plain).not.toMatch(/\d\.\d%/);
	});

	it('brak kliknięć w 30 dniach → spokojny komunikat zamiast pustych osi', async () => {
		db.tables.utm_clicks = [];
		const html = renderPage(await runLoad());
		expect(text(html)).toContain('Brak kliknięć w ostatnich 30 dniach');
		expect(html).not.toContain('class="sb-svg');
	});

	it('błąd odczytu kliknięć → ostrzeżenie; legenda bez liczb (zero byłoby nieprawdą), tabele zostają', async () => {
		db.errors.set('utm_clicks', { message: 'timeout' });
		const html = renderPage(await runLoad());
		const plain = text(html);
		expect(plain).toContain('Nie udało się wczytać kliknięć do wykresu.');
		expect(plain).toContain('Rozwód Warszawa');
		expect(html).not.toContain('legend-num');
		expect(html).not.toContain('is-zero');
		expect(html).not.toMatch(/class="flow[ "]/);
	});
});
