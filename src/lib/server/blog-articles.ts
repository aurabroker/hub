/**
 * Lista artykułów z bloga utratadochodu.pl — do zakładki /utm/utrata, gdzie
 * każdy artykuł dostaje gotowe linki z prefiksem kanału (`brandPrefixLinks`).
 *
 * Źródła (oba publiczne, z tej samej domeny):
 *  - mapa strony: `sitemap.xml` (dziś 301 na `sitemap-index.xml`, a ten
 *    wskazuje `sitemap-0.xml`) — adresy artykułów i data zmiany (`lastmod`),
 *  - `llms.txt` — tytuły i opisy w liniach `- [Tytuł](adres): opis`.
 *
 * Bez nowych zależności: mapa strony to prosty XML, więc wystarczą wyrażenia
 * regularne odporne na odstępy, CDATA i encje. Całe wczytanie ma jeden
 * wspólny limit czasu (nie po 5 s na każde z kolejnych pobrań), każda
 * odpowiedź — limit rozmiaru, a każdy błąd kończy się pustą listą
 * z komunikatem. Strona nie czeka na tę listę: load oddaje ją jako
 * nieczekaną obietnicę (streaming), więc zakładka z linkami marki rysuje się
 * od razu, także wtedy, gdy blog leży.
 *
 * Wynik trzymamy godzinę w Cache API (tylko na Cloudflare; w testach i w
 * `vite dev` `caches` nie ma i pobieramy za każdym razem). Nowy artykuł
 * pojawia się więc na liście najpóźniej po godzinie — do tego czasu jest pole
 * „Artykuł spoza listy”.
 */

import { brandPrefixLinks } from '$lib/utm-brand-prefix';

export const BLOG_SITE = 'https://utratadochodu.pl';
const SITE_HOST = 'utratadochodu.pl';
/** Pierwsza próba to `sitemap.xml` (konwencja), druga — indeks, na który dziś przekierowuje. */
const SITEMAP_URLS = [`${BLOG_SITE}/sitemap.xml`, `${BLOG_SITE}/sitemap-index.xml`];
const LLMS_URL = `${BLOG_SITE}/llms.txt`;

/** Ile map podrzędnych z indeksu pobieramy. Dziś jest jedna; limit chroni przed pętlą zapytań. */
export const MAX_CHILD_SITEMAPS = 5;
/** Górna granica jednej odpowiedzi. Dzisiejsza mapa ma ok. 32 kB. */
export const MAX_RESPONSE_BYTES = 2_000_000;
/** Limit czasu na CAŁE wczytanie listy (wszystkie pobrania razem), nie na jedno pobranie. */
export const FETCH_TIMEOUT_MS = 5000;
const CACHE_SECONDS = 3600;
/** Syntetyczny adres klucza w Cache API — nigdy nie jest pobierany z sieci. */
const CACHE_KEY = 'https://blog-articles.aura.internal/utratadochodu/v1';

export interface BlogArticle {
	/** Kanoniczny adres artykułu (https://utratadochodu.pl/blog/…/). */
	url: string;
	/** Ścieżka w postaci z adresu (zakodowana procentowo), od „/”. */
	path: string;
	title: string;
	description: string;
	/** `lastmod` z mapy strony (ISO) albo null, gdy go nie ma. */
	lastmod: string | null;
}

export interface BlogArticlesResult {
	articles: BlogArticle[];
	error: string | null;
}

export type SitemapEntry = { loc: string; lastmod: string | null };

export type ParsedSitemap =
	| { kind: 'index'; sitemaps: string[] }
	| { kind: 'urlset'; urls: SitemapEntry[] }
	| { kind: 'unknown' };

// --- Parsowanie (czyste funkcje, testowane na kopiach prawdziwych plików) ---

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** Tekst elementu XML: bez CDATA, z rozwiniętymi encjami, przycięty. */
function xmlText(raw: string): string {
	const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(raw);
	const text = cdata ? cdata[1] : raw;
	return text
		.replace(/&(amp|lt|gt|quot|apos);/g, (_, name: string) => ENTITIES[name])
		.replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
		.replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)))
		.trim();
}

/** Zawartość pierwszego elementu o danej nazwie (z prefiksem przestrzeni nazw albo bez). */
function childText(block: string, name: string): string | null {
	const m = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}\\s*>`, 'i').exec(block);
	return m ? xmlText(m[1]) : null;
}

/** Wszystkie bloki `<name>…</name>` (z prefiksem przestrzeni nazw albo bez). */
function blocks(xml: string, name: string): string[] {
	const re = new RegExp(`<(?:[\\w-]+:)?${name}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:[\\w-]+:)?${name}\\s*>`, 'gi');
	return [...xml.matchAll(re)].map((m) => m[1]);
}

/** Mapa strony albo indeks map. Rozpoznaje po elemencie głównym, nie po nazwie pliku. */
export function parseSitemap(xml: string): ParsedSitemap {
	const body = xml.replace(/<!--[\s\S]*?-->/g, '');
	if (/<(?:[\w-]+:)?sitemapindex[\s>]/i.test(body)) {
		const sitemaps = blocks(body, 'sitemap')
			.map((b) => childText(b, 'loc'))
			.filter((loc): loc is string => !!loc);
		return { kind: 'index', sitemaps };
	}
	if (/<(?:[\w-]+:)?urlset[\s>]/i.test(body)) {
		const urls = blocks(body, 'url')
			.map((b) => ({ loc: childText(b, 'loc') ?? '', lastmod: childText(b, 'lastmod') || null }))
			.filter((u) => u.loc);
		return { kind: 'urlset', urls };
	}
	return { kind: 'unknown' };
}

/** Czy adres mapy podrzędnej jest na naszej domenie (https). Obcych nie pobieramy. */
export function isSiteSitemap(loc: string): boolean {
	try {
		const url = new URL(loc);
		return url.protocol === 'https:' && url.hostname.toLowerCase() === SITE_HOST && !url.port && !url.username;
	} catch {
		return false;
	}
}

/** Adres końcowy odpowiedzi (po przekierowaniach): https na utratadochodu.pl, z www albo bez. */
function isSiteResponse(value: string): boolean {
	try {
		const url = new URL(value);
		return url.protocol === 'https:' && /^(www\.)?utratadochodu\.pl$/i.test(url.hostname) && !url.port;
	} catch {
		return false;
	}
}

/**
 * Ścieżka artykułu albo null. Artykuł to dokładnie jeden segment pod /blog/
 * na https://utratadochodu.pl — samo /blog/, strony zawodów, paginacja
 * (/blog/strona/2/) i adresy z innych domen odpadają. Ostatnie sito to
 * `brandPrefixLinks`: ścieżki, której worker by nie przyjął, nie pokazujemy.
 */
export function blogArticlePath(loc: string): string | null {
	let url: URL;
	try {
		url = new URL(loc);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' || url.hostname.toLowerCase() !== SITE_HOST || url.port) return null;
	if (url.search || url.hash) return null;
	if (!/^\/blog\/[^/]+\/?$/.test(url.pathname)) return null;
	return brandPrefixLinks(url.href).ok ? url.pathname : null;
}

/** Klucz porównania adresów: bez schematu, `www.` i końcowego ukośnika, host małymi literami. */
function urlKey(value: string): string | null {
	try {
		const url = new URL(value);
		const host = url.hostname.toLowerCase().replace(/^www\./, '');
		return `${host}${url.pathname.replace(/\/+$/, '')}`;
	} catch {
		return null;
	}
}

/** Tytuły i opisy z llms.txt, kluczem jest adres (bez końcowego ukośnika). */
export function parseLlmsTitles(text: string): Map<string, { title: string; description: string }> {
	const out = new Map<string, { title: string; description: string }>();
	for (const line of text.split(/\r?\n/)) {
		// `- [Tytuł](https://…)` z opcjonalnym `: opis`. Tytuł bierzemy zachłannie
		// do ostatniego `](` przed adresem — nawias kwadratowy w tytule nie psuje dopasowania.
		const m = /^\s*[-*]\s+\[(.+)\]\((https?:\/\/[^\s)]+)\)\s*(?::\s*(.*))?$/.exec(line);
		if (!m) continue;
		const key = urlKey(m[2]);
		if (!key || out.has(key)) continue;
		out.set(key, { title: m[1].trim(), description: (m[3] ?? '').trim() });
	}
	return out;
}

/** Tytuł zapasowy z końcówki adresu: „kto-placi-za-l4” → „Kto placi za l4”. */
export function humanizeSlug(path: string): string {
	const segment = path.replace(/\/+$/, '').split('/').pop() ?? '';
	let decoded = segment;
	try {
		decoded = decodeURIComponent(segment);
	} catch {
		// Zostaje postać zakodowana — tytuł zapasowy i tak tylko podpowiada.
	}
	const words = decoded.replace(/[-_]+/g, ' ').trim();
	return words ? words.charAt(0).toLocaleUpperCase('pl') + words.slice(1) : segment;
}

function lastmodTime(value: string | null): number {
	if (!value) return Number.NaN;
	return Date.parse(value);
}

/**
 * Artykuły z wpisów map strony i tytułów z llms.txt: tylko artykuły bloga,
 * bez powtórzeń, najnowsze na górze (bez daty na końcu, potem po tytule).
 */
export function buildArticles(
	entries: SitemapEntry[],
	titles: Map<string, { title: string; description: string }>
): BlogArticle[] {
	const seen = new Set<string>();
	const articles: BlogArticle[] = [];
	for (const entry of entries) {
		const path = blogArticlePath(entry.loc);
		if (!path) continue;
		const url = `${BLOG_SITE}${path}`;
		const key = urlKey(url)!;
		if (seen.has(key)) continue;
		seen.add(key);
		const meta = titles.get(key);
		const time = lastmodTime(entry.lastmod);
		articles.push({
			url,
			path,
			title: meta?.title || humanizeSlug(path),
			description: meta?.description ?? '',
			lastmod: Number.isFinite(time) ? new Date(time).toISOString() : null
		});
	}
	return articles.sort((a, b) => {
		const ta = lastmodTime(a.lastmod);
		const tb = lastmodTime(b.lastmod);
		const ha = Number.isFinite(ta);
		const hb = Number.isFinite(tb);
		if (ha && hb && ta !== tb) return tb - ta;
		if (ha !== hb) return ha ? -1 : 1;
		return a.title.localeCompare(b.title, 'pl');
	});
}

// --- Pobieranie -------------------------------------------------------------

type Fetch = typeof fetch;

/** Błąd z gotowym zdaniem dla operatora (po polsku, bez szczegółów technicznych). */
class BlogFetchError extends Error {}

const FAILED = 'Nie udało się pobrać listy artykułów z utratadochodu.pl';

/** Treść odpowiedzi do `max` bajtów — dłuższej nie czytamy do końca. */
export async function readCapped(response: Response, max: number): Promise<string> {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > max) throw new BlogFetchError(`${FAILED} (plik większy niż ${max / 1_000_000} MB).`);
	if (!response.body) return '';
	const reader = response.body.getReader();
	const decoder = new TextDecoder();
	let size = 0;
	let text = '';
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > max) {
			await reader.cancel().catch(() => {});
			throw new BlogFetchError(`${FAILED} (plik większy niż ${max / 1_000_000} MB).`);
		}
		text += decoder.decode(value, { stream: true });
	}
	return text + decoder.decode();
}

/** Pobieranie z jednym terminem dla wszystkich zapytań danego wczytania. */
type Fetcher = { fetch: Fetch; signal: AbortSignal; timeoutMs: number };

/** Błąd, po którym nie ma sensu próbować drugiego adresu mapy: termin minął albo nie ma sieci. */
class BlogUnreachableError extends BlogFetchError {}

async function fetchText({ fetch: fetchFn, signal, timeoutMs }: Fetcher, url: string): Promise<string> {
	let response: Response;
	try {
		response = await fetchFn(url, {
			signal,
			headers: { accept: 'application/xml, text/xml, text/plain;q=0.9, */*;q=0.1' }
		});
	} catch (e) {
		const name = (e as { name?: string } | null)?.name;
		if (signal.aborted || name === 'TimeoutError' || name === 'AbortError') {
			throw new BlogUnreachableError(`${FAILED} (strona nie odpowiedziała w ciągu ${timeoutMs / 1000} s).`);
		}
		throw new BlogUnreachableError(`${FAILED} (brak połączenia ze stroną).`);
	}
	// Przekierowanie poza naszą domenę (np. przejęta domena) — nie czytamy obcej treści.
	if (response.url && !isSiteResponse(response.url)) {
		throw new BlogFetchError(`${FAILED} (adres przekierowuje poza utratadochodu.pl).`);
	}
	if (!response.ok) {
		throw new BlogFetchError(`${FAILED} (${new URL(url).pathname} odpowiedział kodem ${response.status}).`);
	}
	return readCapped(response, MAX_RESPONSE_BYTES);
}

/**
 * Wpisy ze wszystkich map strony: sitemap.xml (albo indeks) i do 5 map podrzędnych.
 * Drugi adres (`sitemap-index.xml`) próbujemy tylko po złym kodzie HTTP albo
 * nieznanym formacie — po przekroczonym czasie albo braku sieci druga próba
 * tylko wydłużyłaby czekanie.
 */
async function loadSitemapEntries(fetcher: Fetcher): Promise<SitemapEntry[]> {
	let root: ParsedSitemap | null = null;
	let firstError: unknown = null;
	for (const url of SITEMAP_URLS) {
		try {
			root = parseSitemap(await fetchText(fetcher, url));
			if (root.kind !== 'unknown') break;
		} catch (e) {
			firstError ??= e;
			if (e instanceof BlogUnreachableError) break;
		}
	}
	if (!root) throw firstError;
	if (root.kind === 'unknown') throw new BlogFetchError(`${FAILED} (mapa strony ma nieznany format).`);
	if (root.kind === 'urlset') return root.urls;

	const children = root.sitemaps.filter(isSiteSitemap).slice(0, MAX_CHILD_SITEMAPS);
	if (!children.length) throw new BlogFetchError(`${FAILED} (indeks mapy strony jest pusty).`);
	const parsed = await Promise.all(children.map(async (url) => parseSitemap(await fetchText(fetcher, url))));
	// Indeks w indeksie nie jest nam potrzebny (dziś jest jeden poziom) — pomijamy go.
	return parsed.flatMap((p) => (p.kind === 'urlset' ? p.urls : []));
}

function defaultCache(): Cache | null {
	try {
		return typeof caches !== 'undefined' ? ((caches as unknown as { default?: Cache }).default ?? null) : null;
	} catch {
		return null;
	}
}

/**
 * Artykuły bloga do zakładki /utm/utrata. Nigdy nie rzuca: przy błędzie zwraca
 * pustą listę i zdanie do pokazania. Brak llms.txt nie jest błędem — tytuły
 * powstają wtedy z końcówki adresu.
 */
export async function loadBlogArticles({
	fetch: fetchFn,
	timeoutMs = FETCH_TIMEOUT_MS
}: {
	fetch: Fetch;
	/** Wspólny termin całego wczytania; parametr tylko dla testów. */
	timeoutMs?: number;
}): Promise<BlogArticlesResult> {
	const cache = defaultCache();
	const key = new Request(CACHE_KEY);
	if (cache) {
		try {
			const hit = await cache.match(key);
			if (hit) {
				const cached = (await hit.json()) as { articles?: BlogArticle[] };
				if (Array.isArray(cached.articles) && cached.articles.length) {
					return { articles: cached.articles, error: null };
				}
			}
		} catch {
			// Nieudany odczyt cache'a nie jest powodem, żeby nie pobrać listy.
		}
	}

	// Jeden termin na wszystko: mapa, indeks, mapy podrzędne i llms.txt.
	const fetcher: Fetcher = { fetch: fetchFn, signal: AbortSignal.timeout(timeoutMs), timeoutMs };
	try {
		const [entries, llms] = await Promise.all([
			loadSitemapEntries(fetcher),
			fetchText(fetcher, LLMS_URL).catch(() => '')
		]);
		const articles = buildArticles(entries, parseLlmsTitles(llms));
		// Pustej listy nie zapamiętujemy — to raczej chwilowa awaria niż blog bez artykułów.
		if (cache && articles.length) {
			try {
				await cache.put(
					key,
					new Response(JSON.stringify({ articles }), {
						headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` }
					})
				);
			} catch {
				// Zapis do cache'a jest tylko oszczędnością.
			}
		}
		return { articles, error: null };
	} catch (e) {
		const message = e instanceof BlogFetchError ? e.message : `${FAILED}.`;
		if (!(e instanceof BlogFetchError)) console.error('blog-articles:', e);
		return { articles: [], error: message };
	}
}
