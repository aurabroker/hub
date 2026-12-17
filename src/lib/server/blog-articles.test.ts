import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	FETCH_TIMEOUT_MS,
	MAX_CHILD_SITEMAPS,
	MAX_RESPONSE_BYTES,
	blogArticlePath,
	buildArticles,
	humanizeSlug,
	loadBlogArticles,
	parseLlmsTitles,
	parseSitemap,
	readCapped
} from './blog-articles';

// --- Przycięte kopie prawdziwych plików utratadochodu.pl (stan 2026-12-17) ---

const INDEX_XML =
	'<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
	'<sitemap><loc>https://utratadochodu.pl/sitemap-0.xml</loc><lastmod>2026-12-15T21:31:00.000Z</lastmod></sitemap>' +
	'</sitemapindex>';

const URLSET_XML =
	'<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
	'<url><loc>https://utratadochodu.pl/</loc><changefreq>weekly</changefreq><priority>1.0</priority></url>' +
	'<url><loc>https://utratadochodu.pl/adwokat/</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>' +
	'<url><loc>https://utratadochodu.pl/blog/</loc><lastmod>2026-12-15T21:31:00.000Z</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>' +
	'<url><loc>https://utratadochodu.pl/blog/7-rzeczy-ktore-wykluczaja-wyplate-owu/</loc><lastmod>2026-09-30T11:01:57.000Z</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>' +
	'<url><loc>https://utratadochodu.pl/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/</loc><lastmod>2026-12-15T21:31:00.000Z</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>' +
	'<url><loc>https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/</loc><lastmod>2026-08-27T20:29:49.000Z</lastmod><changefreq>weekly</changefreq><priority>0.6</priority></url>' +
	'<url><loc>https://utratadochodu.pl/stomatolog/</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>' +
	'</urlset>';

const LLMS_TXT = [
	'# UtrataDochodu.pl',
	'',
	'> Ubezpieczenie utraty dochodu dla samozatrudnionych.',
	'',
	'### Stomatologia (5)',
	'',
	'- [Stomatolog](https://utratadochodu.pl/stomatolog/): Gabinet stomatologiczny bez stomatologa nadal generuje koszty.',
	'',
	'## Baza wiedzy',
	'',
	'- [Czy prywatne L4 zapłaci po wypadku na nartach lub snowboardzie?](https://utratadochodu.pl/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/): Tak, jeśli wypadek zdarzył się na wyznaczonej trasie.',
	'- [7 rzeczy, które wykluczą wypłatę — najczęstsze pułapki w OWU ubezpieczeń od utraty dochodu](https://utratadochodu.pl/blog/7-rzeczy-ktore-wykluczaja-wyplate-owu/): Siedem sytuacji, w których ubezpieczyciel odmówi wypłaty.'
].join('\n');

const SITE = 'https://utratadochodu.pl';

/** Atrapa fetch: adres → odpowiedź (albo funkcja zwracająca odpowiedź / rzucająca). */
function fakeFetch(routes: Record<string, string | (() => Response | Promise<Response>)>) {
	const calls: string[] = [];
	const fn = vi.fn(async (input: RequestInfo | URL) => {
		const url = String(input);
		calls.push(url);
		const route = routes[url];
		if (route === undefined) return new Response('nie ma', { status: 404 });
		return typeof route === 'function' ? route() : new Response(route, { status: 200 });
	});
	return { fetch: fn as unknown as typeof fetch, calls };
}

/** Odpowiedź po przekierowaniu — `url` ustawia przeglądarka/runtime, w testach podstawiamy ręcznie. */
function redirected(body: string, url: string): Response {
	const res = new Response(body, { status: 200 });
	Object.defineProperty(res, 'url', { value: url });
	return res;
}

describe('parseSitemap', () => {
	it('rozpoznaje indeks map i zwraca adresy map podrzędnych', () => {
		expect(parseSitemap(INDEX_XML)).toEqual({ kind: 'index', sitemaps: [`${SITE}/sitemap-0.xml`] });
	});

	it('zwraca adresy i lastmod z urlset; brak lastmod = null', () => {
		const parsed = parseSitemap(URLSET_XML);
		expect(parsed.kind).toBe('urlset');
		if (parsed.kind !== 'urlset') return;
		expect(parsed.urls).toHaveLength(7);
		expect(parsed.urls[0]).toEqual({ loc: `${SITE}/`, lastmod: null });
		expect(parsed.urls[3]).toEqual({
			loc: `${SITE}/blog/7-rzeczy-ktore-wykluczaja-wyplate-owu/`,
			lastmod: '2026-09-30T11:01:57.000Z'
		});
	});

	it('znosi odstępy, CDATA, encje, komentarze i prefiks przestrzeni nazw', () => {
		const xml = `<?xml version="1.0"?>
<!-- <urlset><url><loc>https://zly.example/</loc></url></urlset> -->
<s:urlset xmlns:s="http://www.sitemaps.org/schemas/sitemap/0.9">
  <s:url>
    <s:loc> <![CDATA[https://utratadochodu.pl/blog/a-b/]]> </s:loc>
    <s:lastmod>2026-01-02</s:lastmod>
  </s:url>
  <s:url><s:loc>https://utratadochodu.pl/blog/x/?a=1&amp;b=2</s:loc></s:url>
</s:urlset>`;
		expect(parseSitemap(xml)).toEqual({
			kind: 'urlset',
			urls: [
				{ loc: `${SITE}/blog/a-b/`, lastmod: '2026-01-02' },
				{ loc: `${SITE}/blog/x/?a=1&b=2`, lastmod: null }
			]
		});
	});

	it('HTML albo śmieci → unknown', () => {
		expect(parseSitemap('<!doctype html><html><body>404</body></html>')).toEqual({ kind: 'unknown' });
		expect(parseSitemap('')).toEqual({ kind: 'unknown' });
	});
});

describe('blogArticlePath', () => {
	it.each([
		[`${SITE}/blog/kto-placi-za-l4/`, '/blog/kto-placi-za-l4/'],
		[`${SITE}/blog/kto-placi-za-l4`, '/blog/kto-placi-za-l4']
	])('artykuł %s → %s', (loc, path) => {
		expect(blogArticlePath(loc)).toBe(path);
	});

	it.each([
		[`${SITE}/blog/`, 'sam indeks bloga'],
		[`${SITE}/blog`, 'indeks bez ukośnika'],
		[`${SITE}/blog/strona/2/`, 'dwa segmenty'],
		[`${SITE}/stomatolog/`, 'strona zawodu'],
		['http://utratadochodu.pl/blog/a/', 'http'],
		['https://www.utratadochodu.pl/blog/a/', 'www'],
		['https://evil.example/blog/a/', 'obca domena'],
		[`${SITE}/blog/a/?utm_source=x`, 'query'],
		[`${SITE}/blog/a%2Fb/`, 'zakodowany ukośnik — worker go nie przyjmie'],
		['nie-adres', 'śmieć']
	])('odrzuca %s (%s)', (loc) => {
		expect(blogArticlePath(loc)).toBeNull();
	});
});

describe('parseLlmsTitles', () => {
	it('tytuł i opis po adresie, bez końcowego ukośnika w kluczu; linie bez wzoru pomija', () => {
		const titles = parseLlmsTitles(LLMS_TXT);
		expect(titles.get('utratadochodu.pl/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu')).toEqual({
			title: 'Czy prywatne L4 zapłaci po wypadku na nartach lub snowboardzie?',
			description: 'Tak, jeśli wypadek zdarzył się na wyznaczonej trasie.'
		});
		expect(titles.size).toBe(3);
	});

	it('nawias kwadratowy w tytule, link bez opisu, www i CRLF', () => {
		const titles = parseLlmsTitles(
			'- [Raport [2026]: L4](https://www.utratadochodu.pl/blog/raport/)\r\n* [Drugi](https://utratadochodu.pl/blog/drugi): opis\r\n'
		);
		expect(titles.get('utratadochodu.pl/blog/raport')).toEqual({ title: 'Raport [2026]: L4', description: '' });
		expect(titles.get('utratadochodu.pl/blog/drugi')).toEqual({ title: 'Drugi', description: 'opis' });
	});
});

describe('buildArticles', () => {
	it('tylko artykuły bloga, tytuły z llms.txt, najnowsze na górze', () => {
		const parsed = parseSitemap(URLSET_XML);
		if (parsed.kind !== 'urlset') throw new Error('urlset');
		const articles = buildArticles(parsed.urls, parseLlmsTitles(LLMS_TXT));
		expect(articles.map((a) => a.path)).toEqual([
			'/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/',
			'/blog/7-rzeczy-ktore-wykluczaja-wyplate-owu/',
			'/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/'
		]);
		expect(articles[0]).toEqual({
			url: `${SITE}/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/`,
			path: '/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/',
			title: 'Czy prywatne L4 zapłaci po wypadku na nartach lub snowboardzie?',
			description: 'Tak, jeśli wypadek zdarzył się na wyznaczonej trasie.',
			lastmod: '2026-12-15T21:31:00.000Z'
		});
		// Artykułu nie ma w llms.txt → tytuł z końcówki adresu, bez opisu.
		expect(articles[2].title).toBe('Wypadek przy pracy a dlugie l4 co mowi zus i co dzieje sie po 182 dniach');
		expect(articles[2].description).toBe('');
	});

	it('bez daty na końcu (po tytule), zła data = brak daty, powtórki raz', () => {
		const articles = buildArticles(
			[
				{ loc: `${SITE}/blog/zeta/`, lastmod: null },
				{ loc: `${SITE}/blog/alfa/`, lastmod: 'wczoraj' },
				{ loc: `${SITE}/blog/nowy/`, lastmod: '2026-12-01' },
				{ loc: `${SITE}/blog/nowy/`, lastmod: '2026-12-02' },
				{ loc: `${SITE}/blog/stary/`, lastmod: '2025-01-01T00:00:00+01:00' }
			],
			new Map()
		);
		expect(articles.map((a) => [a.path, a.lastmod])).toEqual([
			['/blog/nowy/', '2026-12-01T00:00:00.000Z'],
			['/blog/stary/', '2024-12-31T23:00:00.000Z'],
			['/blog/alfa/', null],
			['/blog/zeta/', null]
		]);
	});

	it('humanizeSlug: końcówka adresu jako zdanie', () => {
		expect(humanizeSlug('/blog/kto-placi-za-l4-w-2026-roku/')).toBe('Kto placi za l4 w 2026 roku');
		expect(humanizeSlug('/blog/%C5%BCycie_po-l4')).toBe('Życie po l4');
	});
});

describe('readCapped', () => {
	it('czyta do limitu i przerywa po przekroczeniu (także bez content-length)', async () => {
		expect(await readCapped(new Response('abc'), 3)).toBe('abc');
		const stream = new ReadableStream({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('x'.repeat(10)));
				controller.enqueue(new TextEncoder().encode('y'.repeat(10)));
				controller.close();
			}
		});
		await expect(readCapped(new Response(stream), 15)).rejects.toThrow(/większy niż/);
		const declared = new Response('mało', { headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } });
		await expect(readCapped(declared, MAX_RESPONSE_BYTES)).rejects.toThrow('plik większy niż 2 MB');
	});
});

describe('loadBlogArticles', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sitemap.xml (301 na indeks) → mapa podrzędna + tytuły z llms.txt', async () => {
		const { fetch, calls } = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => redirected(INDEX_XML, `${SITE}/sitemap-index.xml`),
			[`${SITE}/sitemap-0.xml`]: URLSET_XML,
			[`${SITE}/llms.txt`]: LLMS_TXT
		});
		const result = await loadBlogArticles({ fetch });
		expect(result.error).toBeNull();
		expect(result.articles).toHaveLength(3);
		expect(result.articles[1].title).toBe(
			'7 rzeczy, które wykluczą wypłatę — najczęstsze pułapki w OWU ubezpieczeń od utraty dochodu'
		);
		expect(calls.sort()).toEqual([`${SITE}/llms.txt`, `${SITE}/sitemap-0.xml`, `${SITE}/sitemap.xml`]);
	});

	it('jeden wspólny limit czasu dla wszystkich pobrań (ten sam sygnał)', async () => {
		const { fetch } = fakeFetch({ [`${SITE}/sitemap.xml`]: INDEX_XML, [`${SITE}/sitemap-0.xml`]: URLSET_XML });
		await loadBlogArticles({ fetch });
		const signals = (fetch as unknown as ReturnType<typeof vi.fn>).mock.calls.map(([, init]) => (init as RequestInit).signal);
		expect(signals).toHaveLength(3);
		expect(signals[0]).toBeInstanceOf(AbortSignal);
		expect(new Set(signals).size).toBe(1);
	});

	it('blog wisi → całość kończy się po jednym limicie czasu, bez drugiej próby indeksu', async () => {
		const calls: string[] = [];
		// Fetch, który nigdy nie odpowiada, dopóki sygnał go nie przerwie — jak martwy serwer.
		const hanging = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
			calls.push(String(input));
			return new Promise<Response>((_, reject) => {
				const signal = init?.signal;
				signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		}) as unknown as typeof fetch;
		const started = performance.now();
		const result = await loadBlogArticles({ fetch: hanging, timeoutMs: 60 });
		const elapsed = performance.now() - started;
		expect(result).toEqual({
			articles: [],
			error: 'Nie udało się pobrać listy artykułów z utratadochodu.pl (strona nie odpowiedziała w ciągu 0.06 s).'
		});
		// Jeden limit, nie dwa ani trzy z rzędu (sitemap.xml → sitemap-index.xml → mapa podrzędna).
		expect(elapsed).toBeLessThan(60 * 1.9);
		expect(calls.sort()).toEqual([`${SITE}/llms.txt`, `${SITE}/sitemap.xml`]);
	});

	it('brak połączenia przy sitemap.xml → bez drugiej próby; zły kod HTTP → próbuje indeksu', async () => {
		const offline = fakeFetch({ [`${SITE}/sitemap.xml`]: () => Promise.reject(new TypeError('fetch failed')) });
		expect((await loadBlogArticles(offline)).error).toContain('brak połączenia');
		expect(offline.calls).not.toContain(`${SITE}/sitemap-index.xml`);

		const notFound = fakeFetch({ [`${SITE}/sitemap.xml`]: () => new Response('', { status: 404 }) });
		await loadBlogArticles(notFound);
		expect(notFound.calls).toContain(`${SITE}/sitemap-index.xml`);
	});

	it('sitemap.xml nie działa → próbuje sitemap-index.xml', async () => {
		const { fetch } = fakeFetch({
			[`${SITE}/sitemap-index.xml`]: INDEX_XML,
			[`${SITE}/sitemap-0.xml`]: URLSET_XML
		});
		const result = await loadBlogArticles({ fetch });
		expect(result.error).toBeNull();
		expect(result.articles).toHaveLength(3);
		// Bez llms.txt (404) tytuły z adresów — to nie jest błąd.
		expect(result.articles[0].title).toBe('Narty snowboard ubezpieczenie od utraty dochodu');
	});

	it('mapa podrzędna z obcej domeny jest pomijana; map podrzędnych najwyżej 5', async () => {
		const many = Array.from({ length: 8 }, (_, i) => `<sitemap><loc>${SITE}/sitemap-${i}.xml</loc></sitemap>`).join('');
		const index = `<sitemapindex><sitemap><loc>https://evil.example/sitemap.xml</loc></sitemap><sitemap><loc>http://utratadochodu.pl/sitemap-x.xml</loc></sitemap>${many}</sitemapindex>`;
		const { fetch, calls } = fakeFetch({
			[`${SITE}/sitemap.xml`]: index,
			[`${SITE}/sitemap-0.xml`]: URLSET_XML,
			'https://evil.example/sitemap.xml': `<urlset><url><loc>${SITE}/blog/podrzucony/</loc></url></urlset>`
		});
		const result = await loadBlogArticles({ fetch });
		expect(calls).not.toContain('https://evil.example/sitemap.xml');
		expect(calls).not.toContain('http://utratadochodu.pl/sitemap-x.xml');
		expect(calls.filter((c) => /sitemap-\d\.xml$/.test(c))).toHaveLength(MAX_CHILD_SITEMAPS);
		expect(result.articles.map((a) => a.path)).not.toContain('/blog/podrzucony/');
	});

	it('za duża mapa strony → pusta lista i komunikat', async () => {
		const { fetch } = fakeFetch({
			[`${SITE}/sitemap.xml`]: () =>
				new Response(URLSET_XML, { headers: { 'content-length': String(MAX_RESPONSE_BYTES + 1) } })
		});
		const result = await loadBlogArticles({ fetch });
		expect(result.articles).toEqual([]);
		expect(result.error).toBe('Nie udało się pobrać listy artykułów z utratadochodu.pl (plik większy niż 2 MB).');
	});

	it('przekroczony czas → pusta lista i komunikat, nie wyjątek', async () => {
		const timeout = () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError'));
		const { fetch } = fakeFetch({ [`${SITE}/sitemap.xml`]: timeout, [`${SITE}/sitemap-index.xml`]: timeout });
		const result = await loadBlogArticles({ fetch });
		expect(result).toEqual({
			articles: [],
			error: `Nie udało się pobrać listy artykułów z utratadochodu.pl (strona nie odpowiedziała w ciągu ${FETCH_TIMEOUT_MS / 1000} s).`
		});
	});

	it('błąd HTTP, brak połączenia i przekierowanie poza domenę → komunikat', async () => {
		const down = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => new Response('', { status: 503 }),
			[`${SITE}/sitemap-index.xml`]: () => new Response('', { status: 503 })
		});
		expect((await loadBlogArticles(down)).error).toBe(
			'Nie udało się pobrać listy artykułów z utratadochodu.pl (/sitemap.xml odpowiedział kodem 503).'
		);

		const offline = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => Promise.reject(new TypeError('fetch failed')),
			[`${SITE}/sitemap-index.xml`]: () => Promise.reject(new TypeError('fetch failed'))
		});
		expect((await loadBlogArticles(offline)).error).toContain('brak połączenia');

		const hijacked = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => redirected(URLSET_XML, 'https://parking.example/sitemap.xml'),
			[`${SITE}/sitemap-index.xml`]: () => redirected(URLSET_XML, 'https://parking.example/sitemap.xml')
		});
		const r = await loadBlogArticles(hijacked);
		expect(r.articles).toEqual([]);
		expect(r.error).toContain('poza utratadochodu.pl');
	});

	it('strona zamiast mapy (HTML) → komunikat o formacie', async () => {
		const html = '<!doctype html><html><body>Nie ma</body></html>';
		const { fetch } = fakeFetch({ [`${SITE}/sitemap.xml`]: html, [`${SITE}/sitemap-index.xml`]: html });
		expect((await loadBlogArticles({ fetch })).error).toContain('nieznany format');
	});

	it('Cache API: trafienie bez sieci; zapis tylko niepustej listy', async () => {
		const store = new Map<string, Response>();
		const cache = {
			match: vi.fn(async (req: Request) => store.get(req.url)?.clone()),
			put: vi.fn(async (req: Request, res: Response) => void store.set(req.url, res))
		};
		vi.stubGlobal('caches', { default: cache });

		const ok = fakeFetch({ [`${SITE}/sitemap.xml`]: URLSET_XML, [`${SITE}/llms.txt`]: LLMS_TXT });
		const first = await loadBlogArticles(ok);
		expect(first.articles).toHaveLength(3);
		expect(cache.put).toHaveBeenCalledTimes(1);
		const [, saved] = cache.put.mock.calls[0];
		expect(saved.headers.get('cache-control')).toBe('public, max-age=3600');

		const second = fakeFetch({});
		expect(await loadBlogArticles(second)).toEqual(first);
		expect(second.calls).toEqual([]);

		store.clear();
		cache.put.mockClear();
		const failing = fakeFetch({});
		expect((await loadBlogArticles(failing)).articles).toEqual([]);
		expect(cache.put).not.toHaveBeenCalled();
	});
});
