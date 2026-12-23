import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AURACONSULTING_LINKS } from '$lib/utm-brand-set';
import type { PageLink, PageRowsResult } from '$lib/utm-brand-pages';
import type { BrandSetView } from '$lib/utm-brand-view';

/**
 * Zakładka /utm/auraconsulting z atrapą klienta Supabase (wzór:
 * src/routes/utm/utrata/page.server.test.ts). Atrapa nakłada filtry
 * zapytań (eq, in, is, or) i pilnuje obu unikalnych więzów utm_links
 * (slug, komplet parametrów aktywnych linków), więc akcja createPageLink
 * działa na niej jak na bazie.
 */

type Row = Record<string, unknown>;
type Result = { data?: unknown; error?: unknown };
type Filter = [op: string, ...args: unknown[]];

const db = vi.hoisted(() => ({
	inserts: [] as Row[],
	/** Wymuszony wynik zapisu dla sluga (jednorazowo) i wiersze, które pojawiają się razem z nim — wyścig. */
	forced: new Map<string, { error: unknown; appear?: Row[] }>(),
	destinations: [] as Row[],
	/** Wszystkie wiersze utm_links, także zarchiwizowane i innych serwisów. */
	links: [] as Row[],
	stats: [] as Row[],
	clicks: [] as { link_id: string; clicked_at: string }[],
	errors: new Map<string, { message: string }>(),
	queries: [] as { table: string; columns: string; filters: Filter[] }[]
}));

/** Warunek `or` PostgREST w postaci używanej przez kod: `kol.eq.x,kol.is.null`. */
function matchesOr(row: Row, expr: string): boolean {
	return expr.split(',').some((part) => {
		const [col, op, ...rest] = part.split('.');
		const value = rest.join('.');
		if (op === 'eq') return String(row[col] ?? '') === value;
		if (op === 'is' && value === 'null') return row[col] == null;
		throw new Error(`atrapa nie zna warunku ${part}`);
	});
}

function applyFilters(rows: Row[], filters: Filter[]): Row[] {
	return rows.filter((row) =>
		filters.every(([op, col, value]) => {
			if (op === 'eq') return (row[col as string] ?? null) === value;
			if (op === 'in') return (value as unknown[]).includes(row[col as string]);
			if (op === 'is') return (row[col as string] ?? null) === value;
			if (op === 'gte') return String(row[col as string]) >= String(value);
			if (op === 'or') return matchesOr(row, col as string);
			throw new Error(`atrapa nie zna filtra ${op}`);
		})
	);
}

const SLUG_TAKEN = { code: '23505', message: 'duplicate key value violates unique constraint "utm_links_slug_key"' };
const PARAMS_TAKEN = { code: '23505', message: 'duplicate key value violates unique constraint "utm_links_params_uniq"' };

/** Więz utm_links_params_uniq: (destination_id, źródło, medium, kampania, content, term) wśród aktywnych. */
function sameParams(a: Row, b: Row): boolean {
	return (
		a.destination_id != null &&
		a.destination_id === b.destination_id &&
		a.utm_source === b.utm_source &&
		a.utm_medium === b.utm_medium &&
		a.utm_campaign === b.utm_campaign &&
		(a.utm_content ?? '') === (b.utm_content ?? '') &&
		(a.utm_term ?? '') === (b.utm_term ?? '')
	);
}

function insertRow(row: Row): Result {
	db.inserts.push(row);
	const forced = db.forced.get(row.slug as string);
	if (forced) {
		db.forced.delete(row.slug as string);
		db.links.push(...(forced.appear ?? []));
		return { error: forced.error };
	}
	if (db.links.some((l) => l.slug === row.slug)) return { error: SLUG_TAKEN };
	if (db.links.some((l) => !l.archived && sameParams(l, row))) return { error: PARAMS_TAKEN };
	db.links.push({ id: `new-${row.slug}`, archived: false, short_url_external: null, created_at: '2026-12-22T12:00:00.000Z', ...row });
	return { error: null };
}

function query(table: string) {
	const entry = { table, columns: '', filters: [] as Filter[] };
	db.queries.push(entry);
	const result = (): Result => {
		const error = db.errors.get(table) ?? null;
		if (error) return { data: null, error };
		if (table === 'utm_destinations') return { data: db.destinations, error: null };
		if (table === 'utm_links') return { data: applyFilters(db.links, entry.filters), error: null };
		if (table === 'utm_link_stats') return { data: applyFilters(db.stats, entry.filters), error: null };
		if (table === 'utm_clicks') return { data: applyFilters(db.clicks, entry.filters), error: null };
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
		is: filter('is'),
		or: filter('or'),
		gte: filter('gte'),
		order: () => q,
		limit: () => q,
		range: () => q,
		maybeSingle: () => Promise.resolve(result()),
		insert: (row: Row) => Promise.resolve(insertRow(row)),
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

const SITE = 'https://www.auraconsulting.pl';
const DEST_AC = { id: 'dest-ac', code: 'auraconsulting', name: 'Aura Consulting', base_url: 'https://auraconsulting.pl', short_base: 'https://hub.auraconsulting.pl' };
const DEST_UD = { id: 'dest-ud', code: 'utratadochodu', name: 'Utrata Dochodu', base_url: 'https://utratadochodu.pl', short_base: 'https://hub.utratadochodu.pl' };

/** Link w bazie (pełny wiersz utm_links). */
function link(slug: string, extra: Row = {}): Row {
	return {
		id: `id-${slug}`,
		slug,
		label: slug,
		final_url: `${SITE}/?utm_source=linkedin&utm_medium=social&utm_campaign=x`,
		destination_id: 'dest-ac',
		base_url: `${SITE}/`,
		short_url_external: null,
		utm_source: 'linkedin',
		utm_medium: 'social',
		utm_campaign: 'x',
		utm_content: null,
		utm_term: null,
		archived: false,
		created_at: '2026-12-16T10:00:00.000Z',
		...extra
	};
}

/** Link strony w kanale, jak tworzy go createPageLink. */
function pageLink(slug: string, path: string, extra: Row = {}): Row {
	const content = path.split('/').filter(Boolean).pop();
	return link(slug, {
		base_url: `${SITE}${path}`,
		utm_campaign: 'wiedza',
		utm_content: content,
		final_url: `${SITE}${path}?utm_source=linkedin&utm_medium=social&utm_campaign=wiedza&utm_content=${content}`,
		...extra
	});
}

/** Link utworzony ręcznie 22.12 — nowy kod ma go rozpoznać jako LinkedIn strony /wiedza/oc-programisty-b2b/. */
const MANUAL_OC = link('ac-li-oc-programisty-b2b', {
	id: 'id-manual',
	label: 'AC — LinkedIn: OC programisty B2B',
	base_url: `${SITE}/wiedza/oc-programisty-b2b/`,
	utm_source: 'linkedin',
	utm_medium: 'social',
	utm_campaign: 'wiedza',
	utm_content: 'oc-programisty-b2b',
	final_url: `${SITE}/wiedza/oc-programisty-b2b/?utm_source=linkedin&utm_medium=social&utm_campaign=wiedza&utm_content=oc-programisty-b2b`,
	notes: 'Artykuł z /wiedza/ (/utm/auraconsulting)',
	created_at: '2026-12-22T09:00:00.000Z'
});

beforeEach(() => {
	db.inserts.length = 0;
	db.forced.clear();
	db.destinations = [DEST_AC, DEST_UD];
	db.links = [];
	db.stats = [];
	db.clicks = [];
	db.errors.clear();
	db.queries.length = 0;
});

type ActionResult = {
	status?: number;
	data?: { error?: string };
	success?: string;
	warning?: string;
	pageLink?: { url: string; channel: string; short: string; slug: string; created: boolean };
};

async function runAction(name: 'createMissing' | 'createPageLink', fields: Record<string, string> = {}): Promise<ActionResult> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request(`https://hub.auraexpert.pl/utm/auraconsulting?/${name}`, { method: 'POST', body });
	const event = {
		request,
		url: new URL('https://hub.auraexpert.pl/utm/auraconsulting'),
		locals: { user: { id: 'user-1' } }
	} as unknown as Parameters<(typeof actions)['createPageLink']>[0];
	return (await actions[name]!(event)) as ActionResult;
}

const createPageLink = (url: string, channel: string, title = '') => runAction('createPageLink', { url, channel, title });

describe('akcja createMissing — zestaw Aura Consulting', () => {
	it('pusta baza → osiem linków ac-…, adres na www, prefiks AC i własna notatka', async () => {
		const result = await runAction('createMissing');
		const slugs = AURACONSULTING_LINKS.map((d) => d.slug);
		expect(result.success).toBe(`Utworzono 8 linków z zestawu: ${slugs.join(', ')}`);
		expect(db.inserts.map((r) => r.slug)).toEqual(slugs);
		expect(db.inserts[0]).toEqual({
			label: 'AC — LinkedIn: Link na profilu',
			destination_id: 'dest-ac',
			base_url: 'https://www.auraconsulting.pl/',
			utm_source: 'linkedin',
			utm_medium: 'social',
			utm_campaign: 'bio',
			utm_content: null,
			utm_term: null,
			extra_params: {},
			final_url: 'https://www.auraconsulting.pl/?utm_source=linkedin&utm_medium=social&utm_campaign=bio',
			category_id: null,
			notes: 'Zestaw linków marki (/utm/auraconsulting)',
			created_by: 'user-1',
			slug: 'ac-li-bio'
		});
		expect(db.inserts.find((r) => r.slug === 'ac-email-podpis')).toMatchObject({
			label: 'AC — E-mail: Podpis w mailu',
			utm_source: 'email',
			utm_medium: 'email',
			utm_campaign: 'podpis'
		});
		expect(db.inserts.find((r) => r.slug === 'ac-wizytowka')).toMatchObject({
			label: 'AC — Druk: Wizytówka / ulotka — kod QR',
			utm_source: 'qr',
			utm_medium: 'print',
			utm_campaign: 'wizytowka'
		});
	});

	it('brak serwisu w słownikach → 500 z kodem serwisu', async () => {
		db.destinations = [DEST_UD];
		const result = await runAction('createMissing');
		expect(result.status).toBe(500);
		expect(result.data?.error).toContain('auraconsulting');
		expect(db.inserts).toHaveLength(0);
	});
});

describe('load', () => {
	const ROUTES: Record<string, string> = {
		[`${SITE}/sitemap.xml`]:
			'<urlset>' +
			`<url><loc>${SITE}/</loc><lastmod>2026-11-02</lastmod></url>` +
			`<url><loc>${SITE}/polityka-prywatnosci/</loc><lastmod>2026-12-16</lastmod></url>` +
			`<url><loc>${SITE}/kontakt/</loc><lastmod>2026-12-16</lastmod></url>` +
			`<url><loc>${SITE}/wiedza/llmjacking/</loc><lastmod>2026-11-07</lastmod></url>` +
			`<url><loc>${SITE}/wiedza/oc-programisty-b2b/</loc><lastmod>2026-12-22</lastmod></url>` +
			'</urlset>',
		[`${SITE}/llms.txt`]:
			`- [Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić](${SITE}/wiedza/oc-programisty-b2b/) ([md](${SITE}/wiedza/oc-programisty-b2b.md)): Opis.`
	};
	let fetchMock: (url: string) => Promise<Response> = async (url) =>
		ROUTES[url] ? new Response(ROUTES[url]) : new Response('', { status: 404 });

	async function runLoad() {
		const event = {
			url: new URL('https://hub.auraexpert.pl/utm/auraconsulting'),
			fetch: (input: RequestInfo | URL) => fetchMock(String(input))
		} as unknown as Parameters<typeof load>[0];
		return (await load(event)) as unknown as BrandSetView & {
			destination: { short_base: string | null } | null;
			shortBase: string;
			color: string;
			pageLinks: PageLink[];
			pages: Promise<PageRowsResult>;
		};
	}

	afterEach(() => {
		fetchMock = async (url) => (ROUTES[url] ? new Response(ROUTES[url]) : new Response('', { status: 404 }));
	});

	it('kształt danych: zestaw AC, adresy hub.auraconsulting.pl, kolor serwisu, lista stron strumieniem', async () => {
		db.links = [link('ac-li-bio', { utm_campaign: 'bio' })];
		const data = await runLoad();
		expect(data.color).toBe('var(--svc-auraconsulting)');
		expect(data.destination?.short_base).toBe('https://hub.auraconsulting.pl');
		expect(data.shortBase).toBe('https://hub.auraconsulting.pl');
		expect(data.groups.map((g) => [g.name, g.items.length])).toEqual([
			['LinkedIn', 6],
			['E-mail', 1],
			['Druk', 1]
		]);
		const bio = data.groups[0].items[0];
		expect(bio.status).toBe('ok');
		expect(bio.link?.copy_short).toBe('https://hub.auraconsulting.pl/l/ac-li-bio');
		expect(data.missingCount).toBe(7);
		expect(data.pages).toBeInstanceOf(Promise);
		const pages = await data.pages;
		expect(pages.error).toBeNull();
		// Bez strony głównej i polityki prywatności; po działach.
		expect(pages.rows.map((r) => r.path)).toEqual(['/wiedza/oc-programisty-b2b/', '/wiedza/llmjacking/', '/kontakt/']);
	});

	it('ręczny link ac-li-oc-programisty-b2b: przypięty do strony /wiedza/oc-programisty-b2b/ (LinkedIn), nie w pozostałych', async () => {
		db.links = [
			MANUAL_OC,
			link('ac-ads', { utm_source: 'google', utm_medium: 'cpc', utm_campaign: 'oc-it', created_at: '2026-12-20T10:00:00.000Z' }),
			// Kampania wiedza, ale strona główna (spoza listy) — zostaje w pozostałych.
			link('ac-li-glowna', { utm_campaign: 'wiedza', base_url: `${SITE}/` }),
			// Link Utraty — cudzy serwis.
			link('ud-li', { destination_id: 'dest-ud', base_url: 'https://utratadochodu.pl/', utm_campaign: 'wiedza' })
		];
		db.stats = [{ link_id: 'id-manual', clicks_total: 4, clicks_7d: 3 }];
		const data = await runLoad();

		expect(data.pageLinks).toHaveLength(1);
		expect(data.pageLinks[0]).toMatchObject({
			path: '/wiedza/oc-programisty-b2b/',
			channel: 'li',
			link: { slug: 'ac-li-oc-programisty-b2b', copy_short: 'https://hub.auraconsulting.pl/l/ac-li-oc-programisty-b2b', clicks_7d: 3 }
		});
		expect(data.otherLinks.map((l) => l.slug)).toEqual(['ac-ads', 'ac-li-glowna']);

		const { rows } = await data.pages;
		const row = rows.find((r) => r.path === '/wiedza/oc-programisty-b2b/')!;
		expect(row.title).toBe('Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić');
		expect(row.links.li?.slug).toBe('ac-li-oc-programisty-b2b');
		expect(row.links.em).toBeNull();
	});

	it('kilka linków strony w kanale: najnowszy w wierszu, starszy w older (do sumy kliknięć), żaden w pozostałych; bez www i bez ukośnika też pasuje', async () => {
		db.links = [
			pageLink('ac-li-llmjacking-stary', '/wiedza/llmjacking/', {
				utm_content: 'llmjacking-v1',
				created_at: '2026-12-01T10:00:00.000Z'
			}),
			pageLink('ac-li-llmjacking', '/wiedza/llmjacking/', {
				base_url: 'https://auraconsulting.pl/wiedza/llmjacking',
				utm_content: 'llmjacking-2',
				created_at: '2026-12-10T10:00:00.000Z'
			}),
			pageLink('ac-em-kontakt', '/kontakt/', { utm_source: 'email', utm_medium: 'email' }),
			// Strona spoza mapy z linkiem — dostaje wiersz, link nie znika.
			pageLink('ac-li-stary-artykul', '/wiedza/stary-artykul/')
		];
		const data = await runLoad();
		expect(data.pageLinks.map((p) => [p.path, p.channel, p.link.slug]).sort()).toEqual([
			['/kontakt/', 'em', 'ac-em-kontakt'],
			['/wiedza/llmjacking/', 'li', 'ac-li-llmjacking'],
			['/wiedza/stary-artykul/', 'li', 'ac-li-stary-artykul']
		]);
		const llm = data.pageLinks.find((p) => p.path === '/wiedza/llmjacking/')!;
		expect(llm.older?.map((l) => l.slug)).toEqual(['ac-li-llmjacking-stary']);
		expect(data.pageLinks.find((p) => p.path === '/kontakt/')?.older).toEqual([]);
		expect(data.otherLinks).toEqual([]);
		const { rows } = await data.pages;
		expect(rows.find((r) => r.path === '/wiedza/llmjacking/')?.links.li?.slug).toBe('ac-li-llmjacking');
		expect(rows.find((r) => r.path === '/kontakt/')?.links.em?.slug).toBe('ac-em-kontakt');
		expect(rows.find((r) => r.path === '/wiedza/stary-artykul/')).toMatchObject({ listed: false, section: 'Wiedza' });
	});

	it('mapa strony nie odpowiada → komunikat, ale strony z linkami mają wiersze; zakładka działa', async () => {
		fetchMock = () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
		db.links = [MANUAL_OC];
		const data = await runLoad();
		const pages = await data.pages;
		expect(pages.error).toContain('Nie udało się pobrać listy stron z auraconsulting.pl');
		expect(pages.rows.map((r) => r.path)).toEqual(['/wiedza/oc-programisty-b2b/']);
		expect(data.groups[0].items[0].status).toBe('missing');
	});
});

describe('akcja createPageLink', () => {
	it('nowy link: slug ac-em-{końcówka}, adres na www, UTM, nazwa z tytułem, notatka', async () => {
		const result = await createPageLink(
			'https://www.auraconsulting.pl/wiedza/llmjacking/',
			'em',
			'LLMjacking: kradzież kluczy API i rachunek za tokeny'
		);
		expect(result.pageLink).toEqual({
			url: `${SITE}/wiedza/llmjacking/`,
			channel: 'em',
			short: 'https://hub.auraconsulting.pl/l/ac-em-llmjacking',
			slug: 'ac-em-llmjacking',
			created: true
		});
		expect(db.inserts).toEqual([
			{
				label: 'AC — E-mail: LLMjacking: kradzież kluczy API i rachunek za tokeny',
				destination_id: 'dest-ac',
				base_url: `${SITE}/wiedza/llmjacking/`,
				utm_source: 'email',
				utm_medium: 'email',
				utm_campaign: 'wiedza',
				utm_content: 'llmjacking',
				utm_term: null,
				extra_params: {},
				final_url: `${SITE}/wiedza/llmjacking/?utm_source=email&utm_medium=email&utm_campaign=wiedza&utm_content=llmjacking`,
				category_id: null,
				notes: 'Strona z mapy (/utm/auraconsulting)',
				created_by: 'user-1',
				slug: 'ac-em-llmjacking'
			}
		]);
	});

	it('adres bez www i bez ukośnika → kanoniczny; bez tytułu — tytuł z adresu; tytuł bez znaków sterujących', async () => {
		await createPageLink('https://auraconsulting.pl/regulacje/ai-act', 'li');
		expect(db.inserts[0]).toMatchObject({
			base_url: `${SITE}/regulacje/ai-act/`,
			label: 'AC — LinkedIn: Ai act',
			slug: 'ac-li-ai-act'
		});
		await createPageLink(`${SITE}/kontakt/`, 'li', `Kontakt\u0000\n${'x'.repeat(200)}`);
		expect(db.inserts[1].label).toBe(`AC — LinkedIn: Kontakt ${'x'.repeat(112)}`);
	});

	it('istniejący link (ręczny ac-li-oc-programisty-b2b) zwracany bez zapisu', async () => {
		db.links = [MANUAL_OC];
		const result = await createPageLink('https://auraconsulting.pl/wiedza/oc-programisty-b2b', 'li');
		expect(result.pageLink).toEqual({
			url: `${SITE}/wiedza/oc-programisty-b2b/`,
			channel: 'li',
			short: 'https://hub.auraconsulting.pl/l/ac-li-oc-programisty-b2b',
			slug: 'ac-li-oc-programisty-b2b',
			created: false
		});
		expect(db.inserts).toHaveLength(0);
		// Inny kanał tej samej strony — nowy link.
		const email = await createPageLink(`${SITE}/wiedza/oc-programisty-b2b/`, 'em');
		expect(email.pageLink?.slug).toBe('ac-em-oc-programisty-b2b');
	});

	it('slug zajęty (np. przez link innego serwisu albo zarchiwizowany) → sufiks -2', async () => {
		db.links = [link('ac-li-llmjacking', { destination_id: 'dest-ud', base_url: 'https://utratadochodu.pl/' })];
		const result = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(result.pageLink?.slug).toBe('ac-li-llmjacking-2');
		expect(db.inserts.map((r) => r.slug)).toEqual(['ac-li-llmjacking-2']);
		expect(db.inserts[0].utm_content).toBe('llmjacking');
	});

	it('końcówka pozycji zestawu (ac-li-post) jest zarezerwowana, choć jej linku jeszcze nie ma → -2; zestaw potem powstaje w całości', async () => {
		const result = await createPageLink(`${SITE}/wiedza/post/`, 'li');
		expect(result.pageLink).toMatchObject({ slug: 'ac-li-post-2', created: true });
		expect(db.inserts[0]).toMatchObject({ slug: 'ac-li-post-2', utm_campaign: 'wiedza', utm_content: 'post' });

		db.inserts.length = 0;
		const missing = await runAction('createMissing');
		expect(missing.success).toContain('Utworzono 8 linków');
		expect(db.inserts.find((r) => r.slug === 'ac-li-post')).toMatchObject({
			utm_campaign: 'post',
			base_url: `${SITE}/`
		});

		// Wiersz strony dostaje swój link, a pozycja „Post” zestawu — swój.
		const data = (await load({
			url: new URL('https://hub.auraexpert.pl/utm/auraconsulting'),
			fetch: async () => new Response('', { status: 404 })
		} as unknown as Parameters<typeof load>[0])) as unknown as BrandSetView & { pageLinks: PageLink[] };
		expect(data.pageLinks.map((p) => [p.path, p.link.slug])).toEqual([['/wiedza/post/', 'ac-li-post-2']]);
		const post = data.groups[0].items.find((i) => i.def.slug === 'ac-li-post')!;
		expect(post.link?.utm_campaign).toBe('post');
	});

	it('kolizja slugu w trakcie zapisu (23505 utm_links_slug_key) → następny kandydat', async () => {
		db.forced.set('ac-li-ransomware-2-0', { error: SLUG_TAKEN });
		const result = await createPageLink(`${SITE}/wiedza/ransomware-2-0/`, 'li');
		expect(db.inserts.map((r) => r.slug)).toEqual(['ac-li-ransomware-2-0', 'ac-li-ransomware-2-0-2']);
		expect(result.pageLink).toMatchObject({ slug: 'ac-li-ransomware-2-0-2', created: true });
	});

	it('wszystkie sufiksy zajęte → 409 z wyjaśnieniem', async () => {
		db.links = ['', '-2', '-3', '-4', '-5', '-6', '-7', '-8', '-9'].map((s) =>
			link(`ac-li-kontakt${s}`, { destination_id: 'dest-ud', base_url: 'https://utratadochodu.pl/' })
		);
		const result = await createPageLink(`${SITE}/kontakt/`, 'li');
		expect(result.status).toBe(409);
		expect(result.data?.error).toContain('zajęte');
		expect(db.inserts).toHaveLength(0);
	});

	it('23505 utm_links_params_uniq (link powstał w międzyczasie) → zwraca istniejący', async () => {
		db.forced.set('ac-li-llmjacking', {
			error: PARAMS_TAKEN,
			appear: [pageLink('ac-li-llm-inny', '/wiedza/llmjacking/')]
		});
		const result = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(result.pageLink).toEqual({
			url: `${SITE}/wiedza/llmjacking/`,
			channel: 'li',
			short: 'https://hub.auraconsulting.pl/l/ac-li-llm-inny',
			slug: 'ac-li-llm-inny',
			created: false
		});
	});

	it('ta końcówka ma już link do innej strony → content z całej ścieżki', async () => {
		// Ręczny link z content „oc-zawodowe” prowadzi na stronę ofertową.
		db.links = [pageLink('ac-li-oc-zawodowe', '/oc-zawodowe/')];
		const result = await createPageLink(`${SITE}/wiedza/oc-zawodowe/`, 'li');
		expect(result.pageLink?.slug).toBe('ac-li-wiedza-oc-zawodowe');
		expect(db.inserts[0]).toMatchObject({
			utm_content: 'wiedza-oc-zawodowe',
			final_url: `${SITE}/wiedza/oc-zawodowe/?utm_source=linkedin&utm_medium=social&utm_campaign=wiedza&utm_content=wiedza-oc-zawodowe`
		});

		// To samo, gdy o innej stronie dowiadujemy się dopiero z więzu (wyścig).
		db.inserts.length = 0;
		db.forced.set('ac-li-llmjacking', {
			error: PARAMS_TAKEN,
			appear: [pageLink('ac-li-llm-obcy', '/ubezpieczenia/llmjacking/', { utm_content: 'llmjacking' })]
		});
		const raced = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(db.inserts.map((r) => r.slug)).toEqual(['ac-li-llmjacking', 'ac-li-wiedza-llmjacking']);
		expect(raced.pageLink).toMatchObject({ slug: 'ac-li-wiedza-llmjacking', created: true });
	});

	it('zarchiwizowany link tej strony w tym kanale → komunikat, bez zapisu', async () => {
		db.links = [pageLink('ac-li-llmjacking', '/wiedza/llmjacking/', { archived: true })];
		const result = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(result.status).toBe(409);
		expect(result.data?.error).toContain('zarchiwizowany');
		expect(result.data?.error).toContain('przywróć go w archiwum generatora');
		expect(db.inserts).toHaveLength(0);
	});

	it.each([
		['http://www.auraconsulting.pl/wiedza/llmjacking/', 'li'],
		['https://evil.example/wiedza/llmjacking/', 'li'],
		['https://www.auraconsulting.pl:8443/wiedza/llmjacking/', 'li'],
		['https://www.auraconsulting.pl/wiedza/llmjacking/?utm_source=x', 'li'],
		['https://www.auraconsulting.pl/', 'li'],
		['https://www.auraconsulting.pl/polityka-prywatnosci/', 'li'],
		['https://www.auraconsulting.pl/wiedza/%C5%BCycie/', 'li'],
		['https://www.auraconsulting.pl/-/', 'li'],
		['https://www.auraconsulting.pl/wiedza/-/', 'li'],
		['', 'li'],
		['https://www.auraconsulting.pl/wiedza/llmjacking/', 'fb'],
		['https://www.auraconsulting.pl/wiedza/llmjacking/', '']
	])('zły adres albo kanał → 400 bez zapytań do bazy: %s [%s]', async (url, channel) => {
		const result = await createPageLink(url, channel);
		expect(result.status).toBe(400);
		expect(result.data?.error).toBeTruthy();
		expect(db.queries).toHaveLength(0);
		expect(db.inserts).toHaveLength(0);
	});

	it('brak serwisu w słownikach → 500; błąd bazy → 500 z treścią', async () => {
		db.destinations = [DEST_UD];
		const missing = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(missing.status).toBe(500);
		expect(missing.data?.error).toContain('auraconsulting');

		db.destinations = [DEST_AC];
		db.errors.set('utm_links', { message: 'timeout' });
		const failed = await createPageLink(`${SITE}/wiedza/llmjacking/`, 'li');
		expect(failed).toMatchObject({ status: 500, data: { error: 'timeout' } });
		expect(db.inserts).toHaveLength(0);
	});
});
