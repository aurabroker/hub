import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BrandLinkRow } from '$lib/utm-brand-view';
import { parseLlmsTitles, parseSitemap } from './site-list';
import { buildPageRows, buildSitePages, loadAuraConsultingPages } from './site-pages';

// --- Przycięte kopie prawdziwych plików auraconsulting.pl (stan 2026-12-22) ---

const SITE = 'https://www.auraconsulting.pl';

const INDEX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap>
    <loc>https://www.auraconsulting.pl/sitemap-pages.xml</loc>
    <lastmod>2026-12-22</lastmod>
  </sitemap>
</sitemapindex>`;

const PAGES = [
	['/', '2026-11-02'],
	['/informacje-o-brokerze/', '2026-11-05'],
	['/kontakt/', '2026-12-16'],
	['/oc-cyber-dla-it/', '2026-12-22'],
	['/polityka-prywatnosci/', '2026-12-16'],
	['/regulacje/ai-act/', '2026-11-21'],
	['/reklamacje/', '2026-11-05'],
	['/ubezpieczenia/', '2026-11-02'],
	['/ubezpieczenia/oc-czlonkow-zarzadu-d-o/', '2026-12-22'],
	['/ubezpieczenie-ai/ai-w-firmie/', '2026-11-02'],
	['/wiedza/', '2026-11-23'],
	['/wiedza/klient-wymaga-oc-od-kontraktora/', '2026-12-22'],
	['/wiedza/llmjacking/', '2026-11-07'],
	['/wiedza/oc-programisty-b2b/', '2026-12-22'],
	['/zespol/marek-ciesla/', '2026-11-03']
] as const;

const URLSET_XML =
	'<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
	PAGES.map(([path, lastmod]) => `  <url>\n    <loc>${SITE}${path}</loc>\n    <lastmod>${lastmod}</lastmod>\n  </url>`).join('\n') +
	'\n</urlset>';

/** llms.txt Aura Consulting: po adresie stoi jeszcze ` ([md](….md))`. */
const LLMS_TXT = [
	'# Aura Consulting',
	'',
	'> Aura Consulting sp. z o.o. — broker ubezpieczeniowy.',
	'',
	'## Start',
	'',
	'- [Aura Consulting — broker ubezpieczeniowy: OC zawodowe, cyber i AI dla firm](https://www.auraconsulting.pl/) ([md](https://www.auraconsulting.pl/index.md)): Aura Consulting sp. z o.o. — broker ubezpieczeniowy.',
	'',
	'## Główne obszary',
	'',
	"- [OC zawodowe i ubezpieczenie cyber dla firm IT](https://www.auraconsulting.pl/oc-cyber-dla-it/) ([md](https://www.auraconsulting.pl/oc-cyber-dla-it.md)): OC zawodowe IT (Tech E&O) i ubezpieczenie cyber dla software house'ów, SaaS i dostawców usług IT: zakres, wyłączenia, USA i Kanada…",
	'- [AI w firmie a ubezpieczenie: asystenci, chatboty i agenci AI](https://www.auraconsulting.pl/ubezpieczenie-ai/ai-w-firmie/) ([md](https://www.auraconsulting.pl/ubezpieczenie-ai/ai-w-firmie.md)): Firma korzysta z asystentów AI, chatbota lub agenta AI?',
	'',
	'## Katalog ubezpieczeń',
	'',
	'- [Ubezpieczenie D&O: OC członków zarządu](https://www.auraconsulting.pl/ubezpieczenia/oc-czlonkow-zarzadu-d-o/) ([md](https://www.auraconsulting.pl/ubezpieczenia/oc-czlonkow-zarzadu-d-o.md))',
	'',
	'## Arkusze wiedzy i regulacje',
	'',
	'- [AI Act: czym jest, kogo dotyczy i od kiedy obowiązuje](https://www.auraconsulting.pl/regulacje/ai-act/) ([md](https://www.auraconsulting.pl/regulacje/ai-act.md)): AI Act (rozporządzenie (UE) 2024/1689) po zmianach z 2026 r.: kogo dotyczy, terminy stosowania, obowiązki firm korzystających z AI, kary…',
	'- [Klient wymaga OC od kontraktora B2B: czy musisz je mieć?](https://www.auraconsulting.pl/wiedza/klient-wymaga-oc-od-kontraktora/) ([md](https://www.auraconsulting.pl/wiedza/klient-wymaga-oc-od-kontraktora.md)): Klient wymaga OC w umowie B2B?',
	'- [LLMjacking: kradzież kluczy API i rachunek za tokeny](https://www.auraconsulting.pl/wiedza/llmjacking/) ([md](https://www.auraconsulting.pl/wiedza/llmjacking.md)): LLMjacking to kradzież kluczy API do modeli AI i nabijanie rachunku za tokeny.',
	'- [Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić](https://www.auraconsulting.pl/wiedza/oc-programisty-b2b/) ([md](https://www.auraconsulting.pl/wiedza/oc-programisty-b2b.md)): Ubezpieczenie OC programisty na B2B: co zwykle obejmuje, czego nie, kiedy wymaga go umowa i od czego zależy cena.',
	'',
	'## Firma i informacje prawne',
	'',
	'- [Kontakt](https://www.auraconsulting.pl/kontakt/) ([md](https://www.auraconsulting.pl/kontakt.md))',
	'- [Marek Cieśla](https://www.auraconsulting.pl/zespol/marek-ciesla/) ([md](https://www.auraconsulting.pl/zespol/marek-ciesla.md))',
	'- [Polityka prywatności](https://www.auraconsulting.pl/polityka-prywatnosci/) ([md](https://www.auraconsulting.pl/polityka-prywatnosci.md))',
	'',
	'## Optional',
	'',
	'- [Pełna treść serwisu](https://www.auraconsulting.pl/llms-full.txt): wszystkie strony w jednym pliku Markdown'
].join('\n');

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

/** Odpowiedź po przekierowaniu — `url` ustawia runtime, w testach podstawiamy ręcznie. */
function redirected(body: string, url: string): Response {
	const res = new Response(body, { status: 200 });
	Object.defineProperty(res, 'url', { value: url });
	return res;
}

describe('parseLlmsTitles — format z wersją .md', () => {
	it('pomija ` ([md](…))` po adresie: tytuł i opis jak bez niego', () => {
		const titles = parseLlmsTitles(LLMS_TXT);
		expect(titles.get('auraconsulting.pl/wiedza/oc-programisty-b2b')).toEqual({
			title: 'Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić',
			description:
				'Ubezpieczenie OC programisty na B2B: co zwykle obejmuje, czego nie, kiedy wymaga go umowa i od czego zależy cena.'
		});
		// Nawiasy w opisie nie przeszkadzają.
		expect(titles.get('auraconsulting.pl/regulacje/ai-act')?.description).toMatch(/^AI Act \(rozporządzenie \(UE\) 2024\/1689\)/);
		// Wpis bez opisu (sama wersja .md).
		expect(titles.get('auraconsulting.pl/kontakt')).toEqual({ title: 'Kontakt', description: '' });
		expect(titles.get('auraconsulting.pl/ubezpieczenia/oc-czlonkow-zarzadu-d-o')).toEqual({
			title: 'Ubezpieczenie D&O: OC członków zarządu',
			description: ''
		});
		// Klucz to strona HTML, nie plik .md.
		expect(titles.has('auraconsulting.pl/wiedza/oc-programisty-b2b.md')).toBe(false);
		expect(titles.size).toBe(12);
	});

	it('format utratadochodu.pl daje to samo co przed rozszerzeniem', () => {
		const text = [
			'- [Stomatolog](https://utratadochodu.pl/stomatolog/): Gabinet stomatologiczny bez stomatologa nadal generuje koszty.',
			'- [Raport [2026]: L4](https://www.utratadochodu.pl/blog/raport/)',
			'* [Drugi](https://utratadochodu.pl/blog/drugi): opis',
			// Zwykły nawias po adresie (nie wersja .md) — jak dotąd nie jest wpisem.
			'- [Dopisek](https://utratadochodu.pl/blog/dopisek/) (nowość): opis'
		].join('\r\n');
		const titles = parseLlmsTitles(text);
		expect([...titles]).toEqual([
			[
				'utratadochodu.pl/stomatolog',
				{ title: 'Stomatolog', description: 'Gabinet stomatologiczny bez stomatologa nadal generuje koszty.' }
			],
			['utratadochodu.pl/blog/raport', { title: 'Raport [2026]: L4', description: '' }],
			['utratadochodu.pl/blog/drugi', { title: 'Drugi', description: 'opis' }]
		]);
	});
});

describe('buildSitePages', () => {
	const parsed = parseSitemap(URLSET_XML);
	if (parsed.kind !== 'urlset') throw new Error('urlset');
	const pages = buildSitePages(parsed.urls, parseLlmsTitles(LLMS_TXT));

	it('bez strony głównej i stron formalnych; po działach, w dziale ostatnio zmienione, potem tytuł', () => {
		expect(pages.map((p) => [p.section, p.path])).toEqual([
			// 22.12 obie — kolejność po tytule („Klient…” przed „Ubezpieczenie…”).
			['Wiedza', '/wiedza/klient-wymaga-oc-od-kontraktora/'],
			['Wiedza', '/wiedza/oc-programisty-b2b/'],
			['Wiedza', '/wiedza/llmjacking/'],
			['Regulacje', '/regulacje/ai-act/'],
			['Oferta', '/oc-cyber-dla-it/'],
			['Oferta', '/ubezpieczenie-ai/ai-w-firmie/'],
			['Katalog', '/ubezpieczenia/oc-czlonkow-zarzadu-d-o/'],
			['Katalog', '/ubezpieczenia/'],
			['Inne', '/kontakt/'],
			['Inne', '/wiedza/'],
			['Inne', '/zespol/marek-ciesla/']
		]);
	});

	it('wpis: kanoniczny adres na www, tytuł i opis z llms.txt, lastmod jako ISO', () => {
		expect(pages[1]).toEqual({
			url: `${SITE}/wiedza/oc-programisty-b2b/`,
			path: '/wiedza/oc-programisty-b2b/',
			title: 'Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić',
			description:
				'Ubezpieczenie OC programisty na B2B: co zwykle obejmuje, czego nie, kiedy wymaga go umowa i od czego zależy cena.',
			lastmod: '2026-12-22T00:00:00.000Z',
			section: 'Wiedza'
		});
		// Strony nie ma w llms.txt → tytuł z końcówki adresu.
		expect(pages.find((p) => p.path === '/wiedza/')?.title).toBe('Wiedza');
	});

	it('adresy bez www, http, obce hosty, query i powtórki', () => {
		const list = buildSitePages(
			[
				{ loc: 'https://auraconsulting.pl/slownik', lastmod: null },
				{ loc: 'https://www.auraconsulting.pl/slownik/', lastmod: '2026-01-01' },
				{ loc: 'http://www.auraconsulting.pl/o-nas/', lastmod: null },
				{ loc: 'https://evil.example/wiedza/x/', lastmod: null },
				{ loc: 'https://www.auraconsulting.pl/wiedza/x/?a=1', lastmod: null },
				{ loc: 'www.auraconsulting.pl/rynek-lloyds/', lastmod: null }
			],
			new Map()
		);
		expect(list.map((p) => p.url)).toEqual([`${SITE}/slownik/`]);
	});
});

describe('loadAuraConsultingPages', () => {
	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('sitemap.xml (301 na indeks) → mapa podrzędna na www + tytuły z llms.txt', async () => {
		const { fetch, calls } = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => redirected(INDEX_XML, `${SITE}/sitemap-index.xml`),
			[`${SITE}/sitemap-pages.xml`]: URLSET_XML,
			[`${SITE}/llms.txt`]: LLMS_TXT
		});
		const result = await loadAuraConsultingPages({ fetch });
		expect(result.error).toBeNull();
		expect(result.pages).toHaveLength(11);
		expect(result.pages[0].title).toBe('Klient wymaga OC od kontraktora B2B: czy musisz je mieć?');
		expect(calls.sort()).toEqual([`${SITE}/llms.txt`, `${SITE}/sitemap-pages.xml`, `${SITE}/sitemap.xml`]);
	});

	it('mapa podrzędna bez www też jest nasza; obca domena i http — nie', async () => {
		const index =
			'<sitemapindex>' +
			'<sitemap><loc>https://evil.example/sitemap-pages.xml</loc></sitemap>' +
			'<sitemap><loc>http://www.auraconsulting.pl/sitemap-x.xml</loc></sitemap>' +
			'<sitemap><loc>https://auraconsulting.pl/sitemap-pages.xml</loc></sitemap>' +
			'</sitemapindex>';
		const { fetch, calls } = fakeFetch({
			[`${SITE}/sitemap.xml`]: index,
			'https://auraconsulting.pl/sitemap-pages.xml': URLSET_XML,
			'https://evil.example/sitemap-pages.xml': `<urlset><url><loc>${SITE}/wiedza/podrzucony/</loc></url></urlset>`
		});
		const result = await loadAuraConsultingPages({ fetch });
		expect(calls).not.toContain('https://evil.example/sitemap-pages.xml');
		expect(calls).not.toContain('http://www.auraconsulting.pl/sitemap-x.xml');
		expect(result.pages.map((p) => p.path)).not.toContain('/wiedza/podrzucony/');
		expect(result.pages).toHaveLength(11);
	});

	it('błąd → pusta lista i komunikat z nazwą domeny; przekierowanie poza domenę', async () => {
		const down = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => new Response('', { status: 503 }),
			[`${SITE}/sitemap-index.xml`]: () => new Response('', { status: 503 })
		});
		expect(await loadAuraConsultingPages(down)).toEqual({
			pages: [],
			error: 'Nie udało się pobrać listy stron z auraconsulting.pl (/sitemap.xml odpowiedział kodem 503).'
		});

		const hijacked = fakeFetch({
			[`${SITE}/sitemap.xml`]: () => redirected(URLSET_XML, 'https://parking.example/sitemap.xml'),
			[`${SITE}/sitemap-index.xml`]: () => redirected(URLSET_XML, 'https://parking.example/sitemap.xml')
		});
		expect((await loadAuraConsultingPages(hijacked)).error).toContain('poza auraconsulting.pl');
	});

	it('wiszący serwer → jeden wspólny limit czasu', async () => {
		const hanging = vi.fn((_: RequestInfo | URL, init?: RequestInit) => {
			return new Promise<Response>((_, reject) => {
				const signal = init?.signal;
				signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
			});
		}) as unknown as typeof fetch;
		expect(await loadAuraConsultingPages({ fetch: hanging, timeoutMs: 50 })).toEqual({
			pages: [],
			error: 'Nie udało się pobrać listy stron z auraconsulting.pl (strona nie odpowiedziała w ciągu 0.05 s).'
		});
	});

	it('Cache API pod własnym kluczem (nie tym od bloga Utraty)', async () => {
		const store = new Map<string, Response>();
		const cache = {
			match: vi.fn(async (req: Request) => store.get(req.url)?.clone()),
			put: vi.fn(async (req: Request, res: Response) => void store.set(req.url, res))
		};
		vi.stubGlobal('caches', { default: cache });

		const ok = fakeFetch({ [`${SITE}/sitemap.xml`]: URLSET_XML, [`${SITE}/llms.txt`]: LLMS_TXT });
		const first = await loadAuraConsultingPages(ok);
		expect(first.pages).toHaveLength(11);
		expect([...store.keys()]).toEqual(['https://blog-articles.aura.internal/auraconsulting/v1']);
		expect(cache.put.mock.calls[0][1].headers.get('cache-control')).toBe('public, max-age=3600');

		const second = fakeFetch({});
		expect(await loadAuraConsultingPages(second)).toEqual(first);
		expect(second.calls).toEqual([]);
	});
});

describe('buildPageRows — linki przypięte do stron', () => {
	const parsed = parseSitemap(URLSET_XML);
	if (parsed.kind !== 'urlset') throw new Error('urlset');
	const pages = buildSitePages(parsed.urls, parseLlmsTitles(LLMS_TXT));
	const link = (slug: string, created_at = '2026-12-20T10:00:00.000Z') =>
		({ id: `id-${slug}`, slug, copy_short: `https://hub.auraexpert.pl/l/${slug}`, created_at }) as BrandLinkRow;

	it('link trafia do wiersza swojej strony i kanału; strona bez linków ma null', () => {
		const rows = buildPageRows(pages, [
			{ path: '/wiedza/oc-programisty-b2b/', channel: 'li', link: link('ac-li-oc-programisty-b2b') }
		]);
		const row = rows.find((r) => r.path === '/wiedza/oc-programisty-b2b/')!;
		expect(row.links.li?.slug).toBe('ac-li-oc-programisty-b2b');
		expect(row.links.em).toBeNull();
		expect(row.listed).toBe(true);
		expect(rows.filter((r) => r.links.li || r.links.em)).toHaveLength(1);
		expect(rows).toHaveLength(pages.length);
	});

	it('strona z linkiem spoza mapy dostaje wiersz w swoim dziale (link nie znika); pusta lista też', () => {
		const rows = buildPageRows(pages, [
			{ path: '/wiedza/stary-artykul/', channel: 'em', link: link('ac-em-stary-artykul') }
		]);
		const extra = rows.find((r) => r.path === '/wiedza/stary-artykul/')!;
		expect(extra).toMatchObject({
			url: `${SITE}/wiedza/stary-artykul/`,
			title: 'Stary artykul',
			section: 'Wiedza',
			listed: false,
			lastmod: null
		});
		expect(extra.links.em?.slug).toBe('ac-em-stary-artykul');
		// Bez daty — na końcu działu Wiedza, przed Regulacjami.
		expect(rows.indexOf(extra)).toBe(3);

		expect(buildPageRows([], [{ path: '/kontakt/', channel: 'li', link: link('ac-li-kontakt') }]).map((r) => r.path)).toEqual([
			'/kontakt/'
		]);
	});
});
