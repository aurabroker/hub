import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Akcja `create` z atrapą klienta Supabase. Sprawdzamy to, czego nie widać
 * w testach funkcji pomocniczych: zajęta własna końcówka kończy się 400 bez
 * losowania zastępczego, a wartość spoza słownika daje ostrzeżenie po zapisie.
 */

type Result = { data?: unknown; error?: unknown };

const db = vi.hoisted(() => ({
	inserts: [] as Record<string, unknown>[],
	insertResults: [] as Result[],
	presets: { data: [], error: null } as Result,
	/** Wiersze tabel dla `load` (utm_links, utm_clicks, utm_destinations, utm_link_stats). */
	tables: {} as Record<string, Record<string, unknown>[]>,
	errors: new Map<string, { message: string }>(),
	queries: [] as { table: string; columns: string; filters: unknown[][] }[]
}));

/** Zapytanie PostgREST w miniaturze: każda metoda zwraca siebie, await daje wynik tabeli. */
function query(table: string) {
	const entry = { table, columns: '*', filters: [] as unknown[][] };
	db.queries.push(entry);
	let range: [number, number] | null = null;
	const result = (): Result => {
		if (table === 'utm_presets') return db.presets;
		const error = db.errors.get(table);
		if (error) return { data: null, error };
		const rows = db.tables[table];
		if (!rows) return { data: null, error: null };
		const filtered = rows.filter((row) =>
			entry.filters.every(([op, column, value]) => {
				if (op === 'eq') return row[column as string] === value;
				if (op === 'gte') return String(row[column as string]) >= String(value);
				return true;
			})
		);
		return { data: range ? filtered.slice(range[0], range[1] + 1) : filtered, error: null };
	};
	const q: Record<string, unknown> = {
		select: (columns = '*') => ((entry.columns = columns), q),
		in: () => q,
		eq: (...args: unknown[]) => (entry.filters.push(['eq', ...args]), q),
		gte: (...args: unknown[]) => (entry.filters.push(['gte', ...args]), q),
		or: () => q,
		not: () => q,
		limit: () => q,
		range: (from: number, to: number) => ((range = [from, to]), q),
		order: () => q,
		maybeSingle: () => Promise.resolve(result()),
		insert: (row: Record<string, unknown>) => {
			db.inserts.push(row);
			return Promise.resolve(db.insertResults.shift() ?? { error: null });
		},
		then: (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
			Promise.resolve(result()).then(resolve, reject)
	};
	return q;
}

vi.mock('$lib/server/supabase', async (importActual) => ({
	...(await importActual<typeof import('$lib/server/supabase')>()),
	adminClient: () => ({ from: query })
}));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { actions, load } = await import('./+page.server');

const PRESETS = [
	{ kind: 'source', value: 'facebook', active: true },
	{ kind: 'source', value: 'instagram', active: true },
	{ kind: 'medium', value: 'social', active: true }
];

const SLUG_TAKEN = {
	code: '23505',
	message: 'duplicate key value violates unique constraint "utm_links_slug_key"'
};

/** Wynik akcji: sukces albo ActionFailure (status + data). */
type CreateResult = { status?: number; data?: { error?: string }; success?: string; warning?: string };

async function create(fields: Record<string, string>): Promise<CreateResult> {
	const body = new FormData();
	const all = { base_url: 'https://utratadochodu.pl/', utm_campaign: 'bio-grudzien', ...fields };
	for (const [key, value] of Object.entries(all)) body.set(key, value);
	const request = new Request('https://hub.auraexpert.pl/utm?/create', { method: 'POST', body });
	const event = { request, locals: { user: null } } as unknown as Parameters<typeof actions.create>[0];
	return (await actions.create(event)) as CreateResult;
}

beforeEach(() => {
	db.inserts.length = 0;
	db.insertResults.length = 0;
	db.presets = { data: PRESETS, error: null };
	db.tables = {};
	db.errors.clear();
	db.queries.length = 0;
});

describe('akcja create — własna końcówka', () => {
	it('zajęta końcówka → 400 „Ta końcówka jest już zajęta", jedna próba, bez losowania', async () => {
		db.insertResults.push({ error: SLUG_TAKEN });
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'IG' });

		expect(result.status).toBe(400);
		expect(result.data?.error).toBe('Ta końcówka jest już zajęta');
		expect(db.inserts).toHaveLength(1);
		expect(db.inserts[0].slug).toBe('ig');
	});

	it('wolna końcówka trafia do bazy dokładnie w podanej postaci', async () => {
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'Tatuażysta' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(db.inserts.map((r) => r.slug)).toEqual(['tatuazysta']);
	});

	it('zła końcówka → 400 przed zapisem', async () => {
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'a' });

		expect(result.status).toBe(400);
		expect(db.inserts).toHaveLength(0);
	});

	it('bez końcówki kolizja losowego sluga → kolejne losowanie', async () => {
		db.insertResults.push({ error: SLUG_TAKEN });
		const result = await create({ utm_source: 'instagram', utm_medium: 'social' });

		expect(result.success).toBeDefined();
		expect(db.inserts).toHaveLength(2);
		expect(db.inserts[0].slug).not.toBe(db.inserts[1].slug);
	});
});

describe('akcja create — ostrzeżenie słownikowe po zapisie', () => {
	it('fbpage → link powstaje, ostrzeżenie w osobnym polu', async () => {
		const result = await create({ utm_source: 'fbpage', utm_medium: 'social' });

		expect(db.inserts).toHaveLength(1);
		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBe(
			'Link zapisano ze źródłem „fbpage” — w raportach wyląduje osobno obok „facebook”. Jeśli to pomyłka, zarchiwizuj go i utwórz ponownie z wartością ze słownika.'
		);
	});

	it('wartości ze słownika → bez ostrzeżenia', async () => {
		const result = await create({ utm_source: 'Facebook', utm_medium: 'social' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBeUndefined();
	});

	it('nieudany odczyt słownika → bez ostrzeżenia, a nie „wszystko spoza słownika"', async () => {
		db.presets = { data: null, error: { message: 'timeout' } };
		const result = await create({ utm_source: 'facebook', utm_medium: 'social' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBeUndefined();
	});
});

describe('load — sparkline kliknięć w nagłówkach grup', () => {
	const NOW = Date.parse('2026-12-16T12:00:00Z');
	const DESTINATIONS = [
		{ id: 'd-ud', code: 'utratadochodu', name: 'Utrata dochodu', base_url: 'https://utratadochodu.pl', sort_order: 30, active: true },
		{ id: 'd-rw', code: 'rozwod', name: 'Rozwód Warszawa', base_url: 'https://rozwod.waw.pl', sort_order: 60, active: true }
	];
	const link = (id: string, extra: Record<string, unknown>) => ({
		id,
		label: id,
		destination_id: null,
		base_url: 'https://utratadochodu.pl',
		utm_source: 'instagram',
		utm_medium: 'social',
		utm_campaign: id,
		archived: false,
		created_at: '2026-12-01T10:00:00Z',
		...extra
	});
	const click = (link_id: string, clicked_at: string) => ({ link_id, clicked_at });

	type Group = { key: string; clicks30: number | null; spark: number[] | null; color: string };
	type LoadData = { linkGroups: Group[]; sparkMax: number; sparkError: string | null; statsError: string | null };

	async function runLoad(query = '') {
		const event = { url: new URL(`https://hub.auraexpert.pl/utm${query}`), locals: { user: null } };
		return (await load(event as unknown as Parameters<typeof load>[0])) as unknown as LoadData;
	}

	beforeEach(() => {
		vi.useFakeTimers({ toFake: ['Date'] });
		vi.setSystemTime(NOW);
		db.tables = {
			utm_destinations: DESTINATIONS,
			utm_links: [
				link('ud1', { destination_id: 'd-ud' }),
				// Ręczny link na hoście kancelarii — serwis po hoście.
				link('rw1', { base_url: 'https://www.rozwod.waw.pl/' }),
				link('arch', { destination_id: 'd-ud', archived: true })
			],
			utm_link_stats: [],
			email_categories: [],
			utm_clicks: [
				click('ud1', '2026-12-16T08:00:00Z'),
				click('ud1', '2026-12-15T23:30:00Z'),
				click('ud1', '2026-12-10T10:00:00Z'),
				click('rw1', '2026-12-10T10:00:00Z'),
				click('arch', '2026-12-16T09:00:00Z'),
				click('arch', '2026-12-16T09:00:00Z')
			]
		};
	});

	afterEach(() => {
		vi.useRealTimers();
	});

	it('kliknięcia z 30 dni po serwisie linku, bez archiwum; wspólna skala = najwięcej w jednym dniu', async () => {
		const data = await runLoad();
		const byKey = Object.fromEntries(data.linkGroups.map((g) => [g.key, g]));
		expect(byKey['d-ud'].clicks30).toBe(3);
		expect(byKey['d-ud'].spark?.at(-1)).toBe(2);
		expect(byKey['d-rw'].clicks30).toBe(1);
		expect(byKey['d-ud'].color).toBe('var(--svc-utratadochodu)');
		expect(data.sparkMax).toBe(2);
		expect(data.sparkError).toBeNull();
	});

	it('serwis bez kliknięć: zero i płaska linia, a nie brak wykresu', async () => {
		db.tables.utm_clicks = [click('ud1', '2026-12-16T08:00:00Z')];
		const data = await runLoad();
		const rw = data.linkGroups.find((g) => g.key === 'd-rw')!;
		expect(rw.clicks30).toBe(0);
		expect(rw.spark).toHaveLength(30);
		expect(rw.spark?.every((v) => v === 0)).toBe(true);
	});

	it('zapytanie o kliknięcia od północy pierwszego z 30 dni (Warszawa)', async () => {
		await runLoad();
		const clicks = db.queries.find((q) => q.table === 'utm_clicks')!;
		expect(clicks.filters).toEqual([['gte', 'clicked_at', '2026-11-16T23:00:00.000Z']]);
	});

	it('błąd odczytu kliknięć → null zamiast „0 kliknięć" i komunikat; lista działa', async () => {
		db.errors.set('utm_clicks', { message: 'timeout' });
		const data = await runLoad();
		expect(data.linkGroups.map((g) => g.clicks30)).toEqual([null, null]);
		expect(data.linkGroups.map((g) => g.spark)).toEqual([null, null]);
		expect(data.sparkError).toContain('timeout');
	});

	it('archiwum: bez wykresów i bez zapytania o kliknięcia', async () => {
		const data = await runLoad('?archived=1');
		expect(data.linkGroups.map((g) => g.clicks30)).toEqual([null]);
		expect(db.queries.some((q) => q.table === 'utm_clicks')).toBe(false);
	});

	it('błąd statystyk linków jest widoczny, a nie zamienia się po cichu w zera', async () => {
		db.errors.set('utm_link_stats', { message: 'Too many subrequests' });
		const data = await runLoad();
		expect(data.statsError).toBe('Nie udało się wczytać liczby kliknięć linków: Too many subrequests');
	});
});
