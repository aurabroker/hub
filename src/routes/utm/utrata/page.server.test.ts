import { beforeEach, describe, expect, it, vi } from 'vitest';
import { UTRATA_LINKS } from '$lib/utm-brand-set';
import type { BrandSetView } from '$lib/utm-brand-view';

/**
 * Akcja `createMissing` z atrapą klienta Supabase (wzór: src/routes/utm/page.server.test.ts).
 * Sprawdzamy: tworzy tylko brakujące, nie odtwarza zarchiwizowanych, nie losuje
 * slugów i przy kolizji pomija pozycję.
 */

type Result = { data?: unknown; error?: unknown };

type Filter = [op: string, ...args: unknown[]];

const db = vi.hoisted(() => ({
	inserts: [] as Record<string, unknown>[],
	insertResults: new Map<string, Result>(),
	existing: [] as Record<string, unknown>[],
	destinations: [] as unknown[],
	links: [] as unknown[],
	stats: [] as unknown[],
	/** Błąd zwracany przez zapytania danej tabeli (do testów błędów load). */
	errors: new Map<string, { message: string }>(),
	/** Każde zapytanie: tabela, kolumny i nałożone filtry — żeby sprawdzić warunki, nie tylko wynik. */
	queries: [] as { table: string; columns: string; filters: Filter[] }[]
}));

/** Zapytanie o slugi zestawu (akcja i load) w odróżnieniu od listy linków serwisu. */
const isSlugQuery = (columns: string) => columns.startsWith('slug, archived');

function query(table: string) {
	const entry = { table, columns: '', filters: [] as Filter[] };
	db.queries.push(entry);
	const result = (): Result => {
		const error = db.errors.get(table) ?? null;
		if (error) return { data: null, error };
		if (table === 'utm_destinations') return { data: db.destinations, error: null };
		if (table === 'utm_links') return { data: isSlugQuery(entry.columns) ? db.existing : db.links, error: null };
		if (table === 'utm_link_stats') return { data: db.stats, error: null };
		return { data: null, error: null };
	};
	const filter =
		(op: string) =>
		(...args: unknown[]) => {
			entry.filters.push([op, ...args]);
			return q;
		};
	const q: Record<string, unknown> = {
		select: (cols = '*') => {
			entry.columns = cols;
			return q;
		},
		in: filter('in'),
		eq: filter('eq'),
		or: filter('or'),
		order: () => q,
		limit: () => q,
		maybeSingle: () => Promise.resolve(result()),
		insert: (row: Record<string, unknown>) => {
			db.inserts.push(row);
			return Promise.resolve(db.insertResults.get(row.slug as string) ?? { error: null });
		},
		then: (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
			Promise.resolve(result()).then(resolve, reject)
	};
	return q;
}

vi.mock('$lib/server/supabase', () => ({ adminClient: () => ({ from: query }) }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { actions, load } = await import('./+page.server');

type ActionResult = { status?: number; data?: { error?: string }; success?: string; warning?: string };

async function createMissing(): Promise<ActionResult> {
	const request = new Request('https://hub.auraexpert.pl/utm/utrata?/createMissing', { method: 'POST' });
	const event = { request, locals: { user: { id: 'user-1' } } } as unknown as Parameters<
		typeof actions.createMissing
	>[0];
	return (await actions.createMissing(event)) as ActionResult;
}

const SET_SLUGS = UTRATA_LINKS.map((d) => d.slug);

const DEST_UD = { id: 'dest-ud', code: 'utratadochodu', name: 'Utrata Dochodu', base_url: 'https://utratadochodu.pl', short_base: 'https://hub.utratadochodu.pl' };
const DEST_RW = { id: 'dest-rw', code: 'rozwod', name: 'Rozwód Warszawa', base_url: 'https://rozwod.waw.pl', short_base: null };

/** Istniejący aktywny link serwisu o danym slugu (tak zwraca go zapytanie akcji). */
const ours = (slug: string) => ({ slug, archived: false, destination_id: 'dest-ud', base_url: 'https://utratadochodu.pl' });

beforeEach(() => {
	db.inserts.length = 0;
	db.insertResults.clear();
	db.existing = [];
	db.destinations = [DEST_UD, DEST_RW];
	db.links = [];
	db.stats = [];
	db.errors.clear();
	db.queries.length = 0;
});

describe('akcja createMissing', () => {
	it('pusta baza → 13 wierszy dokładnie jak z generatora', async () => {
		const result = await createMissing();

		expect(result.success).toBe(`Utworzono 13 linków z zestawu: ${SET_SLUGS.join(', ')}`);
		expect(result.warning).toBeUndefined();
		expect(db.inserts.map((r) => r.slug)).toEqual(SET_SLUGS);
		expect(db.inserts[5]).toEqual({
			label: 'UD — Facebook: Post',
			destination_id: 'dest-ud',
			base_url: 'https://utratadochodu.pl',
			utm_source: 'facebook',
			utm_medium: 'social',
			utm_campaign: 'post',
			utm_content: null,
			utm_term: null,
			extra_params: {},
			final_url: 'https://utratadochodu.pl/?utm_source=facebook&utm_medium=social&utm_campaign=post',
			category_id: null,
			notes: 'Zestaw linków marki (/utm/utrata)',
			created_by: 'user-1',
			slug: 'fb-post'
		});
	});

	it('istniejące pomija, zarchiwizowanych nie odtwarza i zgłasza je', async () => {
		db.existing = [
			...SET_SLUGS.filter((s) => !['fb-dm', 'li-dm', 'ulotka'].includes(s)).map(ours),
			{ ...ours('fb-dm'), archived: true }
		];
		const result = await createMissing();

		expect(db.inserts.map((r) => r.slug)).toEqual(['li-dm', 'ulotka']);
		expect(result.success).toBe('Utworzono 2 linki z zestawu: li-dm, ulotka');
		expect(result.warning).toContain('fb-dm');
		expect(result.warning).toContain('zarchiwizowany');
	});

	it('komplet w bazie → nic nie zapisuje', async () => {
		db.existing = SET_SLUGS.map(ours);
		const result = await createMissing();

		expect(db.inserts).toHaveLength(0);
		expect(result.success).toBe('Nie było czego tworzyć — wszystkie linki z zestawu już są');
		expect(result.warning).toBeUndefined();
	});

	it('slug zajęty przez aktywny link innego serwisu → zgłoszony, nie „wszystkie już są”', async () => {
		db.existing = [
			...SET_SLUGS.filter((s) => s !== 'ulotka' && s !== 'li-bio').map(ours),
			// Ręczny link bez destination_id, ale na hoście kancelarii — też cudzy.
			{ slug: 'ulotka', archived: false, destination_id: null, base_url: 'https://www.rozwod.waw.pl/' },
			{ slug: 'li-bio', archived: false, destination_id: 'dest-rw', base_url: 'https://rozwod.waw.pl' }
		];
		const result = await createMissing();

		expect(db.inserts).toHaveLength(0);
		expect(result.success).toBe('Nie utworzono żadnego linku — powód niżej');
		expect(result.warning).toContain('li-bio, ulotka — końcówkę zajmuje inny link');
	});

	it('ręczny link serwisu (bez destination_id, host utratadochodu.pl) liczy się jako istniejący', async () => {
		db.existing = SET_SLUGS.map((slug) =>
			slug === 'ig-bio' ? { slug, archived: false, destination_id: null, base_url: 'https://www.utratadochodu.pl/' } : ours(slug)
		);
		const result = await createMissing();

		expect(db.inserts).toHaveLength(0);
		expect(result.warning).toBeUndefined();
	});

	it('kolizja sluga (23505) → pozycja pominięta, bez losowania innego', async () => {
		db.existing = SET_SLUGS.filter((s) => s !== 'ig-dm' && s !== 'tt-bio').map(ours);
		db.insertResults.set('ig-dm', {
			error: { code: '23505', message: 'duplicate key value violates unique constraint "utm_links_slug_key"' }
		});
		const result = await createMissing();

		expect(db.inserts.map((r) => r.slug)).toEqual(['ig-dm', 'tt-bio']);
		expect(result.success).toBe('Utworzono 1 link z zestawu: tt-bio');
		expect(result.warning).toContain('ig-dm — końcówkę zajmuje inny link');
	});

	it('ten sam komplet utm_* u innego linku → pominięte z wyjaśnieniem', async () => {
		db.existing = SET_SLUGS.filter((s) => s !== 'li-post').map(ours);
		db.insertResults.set('li-post', {
			error: { code: '23505', message: 'duplicate key value violates unique constraint "utm_links_params_uniq"' }
		});
		const result = await createMissing();

		expect(result.success).toBe('Nie utworzono żadnego linku — powód niżej');
		expect(result.warning).toContain('li-post — taki komplet parametrów UTM ma już inny link');
	});

	it('błąd zapisu bez żadnego sukcesu → 500', async () => {
		db.existing = SET_SLUGS.filter((s) => s !== 'ulotka').map(ours);
		db.insertResults.set('ulotka', { error: { code: '42501', message: 'permission denied' } });
		const result = await createMissing();

		expect(result.status).toBe(500);
		expect(result.data?.error).toContain('ulotka (permission denied)');
	});

	it('brak serwisu w słownikach → 500 i zero zapisów', async () => {
		db.destinations = [DEST_RW];
		const result = await createMissing();

		expect(result.status).toBe(500);
		expect(result.data?.error).toContain('utratadochodu');
		expect(db.inserts).toHaveLength(0);
	});
});

describe('load', () => {
	function link(slug: string, extra: Record<string, unknown> = {}) {
		return {
			id: `id-${slug}`,
			slug,
			label: slug,
			final_url: `https://utratadochodu.pl/?utm_source=facebook&utm_medium=social&utm_campaign=${slug}`,
			destination_id: 'dest-ud',
			base_url: 'https://utratadochodu.pl',
			short_url_external: null,
			utm_source: 'facebook',
			utm_medium: 'social',
			utm_campaign: slug,
			utm_content: null,
			created_at: '2026-12-16T10:00:00.000Z',
			...extra
		};
	}

	async function runLoad() {
		const event = { url: new URL('https://hub.auraexpert.pl/utm/utrata') } as unknown as Parameters<typeof load>[0];
		return (await load(event)) as BrandSetView & {
			destination: { short_base: string | null } | null;
			shortBase: string;
		};
	}

	it('linki serwisu: po destination_id i ręczne po hoście; obce odpadają; adres marki i kliknięcia', async () => {
		db.destinations = [
			DEST_UD,
			{ id: 'dest-gp', code: 'grupowe', name: 'Grupowe', base_url: 'https://grupowe.pro', short_base: null }
		];
		db.links = [
			link('fb-post'),
			link('reczny1', { destination_id: null, base_url: 'https://www.utratadochodu.pl/kalkulator/', created_at: '2026-12-10T10:00:00.000Z' }),
			link('obcy123', { destination_id: null, base_url: 'https://grupowe.pro/' })
		];
		db.existing = [{ slug: 'fb-post', archived: false }, { slug: 'fb-dm', archived: true }];
		db.stats = [{ link_id: 'id-fb-post', clicks_total: 9, clicks_7d: 2 }];

		const data = await runLoad();
		const fb = data.groups.find((g) => g.name === 'Facebook')!;
		const post = fb.items.find((i) => i.def.slug === 'fb-post')!;
		expect(post.status).toBe('ok');
		expect(post.link?.copy_short).toBe('https://hub.utratadochodu.pl/l/fb-post');
		expect(post.link?.clicks_7d).toBe(2);
		expect(post.link?.clicks_total).toBe(9);
		expect(fb.items.find((i) => i.def.slug === 'fb-dm')?.status).toBe('archived');
		expect(data.otherLinks.map((l) => l.slug)).toEqual(['reczny1']);
		expect(data.otherLinks[0].copy_short).toBe('https://hub.utratadochodu.pl/l/reczny1');
		expect(data.missingCount).toBe(11);
	});

	it('lista linków: tylko niezarchiwizowane, przypisane do serwisu albo bez serwisu', async () => {
		db.destinations = [DEST_UD];
		await runLoad();

		const list = db.queries.find((q) => q.table === 'utm_links' && !isSlugQuery(q.columns))!;
		expect(list.filters).toContainEqual(['eq', 'archived', false]);
		expect(list.filters).toContainEqual(['or', 'destination_id.eq.dest-ud,destination_id.is.null']);
		// Zapytanie o slugi zestawu celowo bez filtra archiwum — zarchiwizowane też blokują slug.
		const slugs = db.queries.find((q) => q.table === 'utm_links' && isSlugQuery(q.columns))!;
		expect(slugs.filters).toEqual([['in', 'slug', SET_SLUGS]]);
	});

	it('błąd bazy → 500 zamiast pustej listy udającej „końcówka zajęta”', async () => {
		db.destinations = [DEST_UD];
		db.existing = SET_SLUGS.map((slug) => ({ slug, archived: false }));
		db.errors.set('utm_link_stats', { message: 'timeout' });
		db.links = [link('fb-post')];
		await expect(runLoad()).rejects.toMatchObject({ status: 500 });

		db.errors.clear();
		db.errors.set('utm_links', { message: 'timeout' });
		await expect(runLoad()).rejects.toMatchObject({ status: 500 });
	});

	it('serwis bez short_base → adresy HUB, zakładka działa', async () => {
		db.destinations = [{ id: 'dest-ud', code: 'utratadochodu', name: 'Utrata Dochodu', base_url: 'https://utratadochodu.pl' }];
		db.links = [link('ig-bio')];
		const data = await runLoad();

		expect(data.destination?.short_base).toBeNull();
		expect(data.shortBase).toBe('https://hub.auraexpert.pl');
		expect(data.groups[0].items[0].link?.copy_short).toBe('https://hub.auraexpert.pl/l/ig-bio');
	});
});
