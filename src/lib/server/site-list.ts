/**
 * Lista stron witryny z jej mapy strony i `llms.txt` — wspólny rdzeń dla
 * zakładek linków marki: artykułów bloga utratadochodu.pl (/utm/utrata,
 * `blog-articles.ts`) i stron auraconsulting.pl (/utm/auraconsulting,
 * `site-pages.ts`). Witrynę opisuje `SiteListConfig`: adres, dozwolone hosty,
 * klucz cache'a, treść komunikatów i budowa wpisów (filtr ścieżek, tytuły,
 * kolejność).
 *
 * Źródła (oba publiczne, z tej samej domeny):
 *  - mapa strony: `sitemap.xml` (albo `sitemap-index.xml`, na który dziś
 *    przekierowuje) i najwyżej 5 map podrzędnych z indeksu,
 *  - `llms.txt` — tytuły i opisy w liniach `- [Tytuł](adres): opis`.
 *
 * Bez nowych zależności: mapa strony to prosty XML, więc wystarczą wyrażenia
 * regularne odporne na odstępy, CDATA i encje. Całe wczytanie ma jeden
 * wspólny limit czasu (nie po 5 s na każde z kolejnych pobrań), każda
 * odpowiedź — limit rozmiaru, a każdy błąd kończy się pustą listą
 * z komunikatem. Strona nie czeka na tę listę: load oddaje ją jako
 * nieczekaną obietnicę (streaming), więc zakładka rysuje się od razu, także
 * wtedy, gdy witryna leży.
 *
 * Wynik trzymamy godzinę w Cache API (tylko na Cloudflare; w testach i w
 * `vite dev` `caches` nie ma i pobieramy za każdym razem). Nowa strona
 * pojawia się więc na liście najpóźniej po godzinie — do tego czasu jest pole
 * „… spoza listy” na zakładce.
 */

/** Ile map podrzędnych z indeksu pobieramy. Dziś jest jedna; limit chroni przed pętlą zapytań. */
export const MAX_CHILD_SITEMAPS = 5;
/** Górna granica jednej odpowiedzi. Dzisiejsze mapy mają kilka–kilkadziesiąt kB. */
export const MAX_RESPONSE_BYTES = 2_000_000;
/** Limit czasu na CAŁE wczytanie listy (wszystkie pobrania razem), nie na jedno pobranie. */
export const FETCH_TIMEOUT_MS = 5000;
export const CACHE_SECONDS = 3600;
/**
 * Pole z listą w zapisie cache'a. Nazwa została z pierwszej wersji (sam blog
 * Utraty) — ten sam kształt zapisu pod tym samym kluczem co przed wydzieleniem
 * rdzenia, więc wdrożenie nie unieważnia zapamiętanej listy.
 */
const CACHE_FIELD = 'articles';

export type SitemapEntry = { loc: string; lastmod: string | null };

export type ParsedSitemap =
	| { kind: 'index'; sitemaps: string[] }
	| { kind: 'urlset'; urls: SitemapEntry[] }
	| { kind: 'unknown' };

export type LlmsTitle = { title: string; description: string };

export interface SiteListConfig<T> {
	/** Adres witryny bez końcowego ukośnika, np. `https://utratadochodu.pl`. */
	site: string;
	/** Hosty (małymi literami), z których wolno pobrać mapę podrzędną wskazaną w indeksie. */
	sitemapHosts: readonly string[];
	/** Hosty dopuszczalne jako adres końcowy odpowiedzi (po przekierowaniach). */
	responseHosts: readonly string[];
	/** Syntetyczny adres klucza w Cache API — nigdy nie jest pobierany z sieci. */
	cacheKey: string;
	/** Początek każdego komunikatu błędu, np. „Nie udało się pobrać listy artykułów z utratadochodu.pl”. */
	failed: string;
	/** Domena w komunikacie o przekierowaniu poza witrynę. */
	domain: string;
	/** Wpisy listy z map strony i tytułów z llms.txt: filtr ścieżek, budowa wpisu, kolejność. */
	build: (entries: SitemapEntry[], titles: Map<string, LlmsTitle>) => T[];
}

export interface SiteListResult<T> {
	items: T[];
	error: string | null;
}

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

/** Czy adres jest https na jednym z hostów (bez portu i użytkownika). */
export function isHttpsOnHosts(value: string, hosts: readonly string[]): boolean {
	try {
		const url = new URL(value);
		return (
			url.protocol === 'https:' &&
			hosts.includes(url.hostname.toLowerCase()) &&
			!url.port &&
			!url.username &&
			!url.password
		);
	} catch {
		return false;
	}
}

/** Klucz porównania adresów: bez schematu, `www.` i końcowego ukośnika, host małymi literami. */
export function urlKey(value: string): string | null {
	try {
		const url = new URL(value);
		const host = url.hostname.toLowerCase().replace(/^www\./, '');
		return `${host}${url.pathname.replace(/\/+$/, '')}`;
	} catch {
		return null;
	}
}

/**
 * Wpis llms.txt: `- [Tytuł](https://…)`, opcjonalnie wersja tekstowa strony
 * ` ([md](https://….md))` (format auraconsulting.pl) i opcjonalnie `: opis`.
 * Tytuł bierzemy zachłannie do ostatniego `](` przed adresem — nawias
 * kwadratowy w tytule nie psuje dopasowania.
 */
const LLMS_LINE = /^\s*[-*]\s+\[(.+)\]\((https?:\/\/[^\s)]+)\)(?:\s*\(\[[^\]]*\]\(https?:\/\/[^\s)]+\)\))?\s*(?::\s*(.*))?$/;

/** Tytuły i opisy z llms.txt, kluczem jest adres (bez końcowego ukośnika). */
export function parseLlmsTitles(text: string): Map<string, LlmsTitle> {
	const out = new Map<string, LlmsTitle>();
	for (const line of text.split(/\r?\n/)) {
		const m = LLMS_LINE.exec(line);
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

/** Czas z `lastmod` (NaN, gdy daty nie ma albo jest nieczytelna). */
export function lastmodTime(value: string | null): number {
	if (!value) return Number.NaN;
	return Date.parse(value);
}

/** `lastmod` jako ISO albo null — zła data to brak daty, nie błąd. */
export function lastmodIso(value: string | null): string | null {
	const time = lastmodTime(value);
	return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

/** Porządek „ostatnio zmienione na górze”: bez daty na końcu, przy remisie po tytule. */
export function byLastmodThenTitle(
	a: { lastmod: string | null; title: string },
	b: { lastmod: string | null; title: string }
): number {
	const ta = lastmodTime(a.lastmod);
	const tb = lastmodTime(b.lastmod);
	const ha = Number.isFinite(ta);
	const hb = Number.isFinite(tb);
	if (ha && hb && ta !== tb) return tb - ta;
	if (ha !== hb) return ha ? -1 : 1;
	return a.title.localeCompare(b.title, 'pl');
}

// --- Pobieranie -------------------------------------------------------------

type Fetch = typeof fetch;

/** Błąd z gotowym zdaniem dla operatora (po polsku, bez szczegółów technicznych). */
class SiteFetchError extends Error {}

/** Błąd, po którym nie ma sensu próbować drugiego adresu mapy: termin minął albo nie ma sieci. */
class SiteUnreachableError extends SiteFetchError {}

/** Treść odpowiedzi do `max` bajtów — dłuższej nie czytamy do końca. */
export async function readCapped(response: Response, max: number, failed: string): Promise<string> {
	const declared = Number(response.headers.get('content-length'));
	if (Number.isFinite(declared) && declared > max) throw new SiteFetchError(`${failed} (plik większy niż ${max / 1_000_000} MB).`);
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
			throw new SiteFetchError(`${failed} (plik większy niż ${max / 1_000_000} MB).`);
		}
		text += decoder.decode(value, { stream: true });
	}
	return text + decoder.decode();
}

/** Pobieranie z jednym terminem dla wszystkich zapytań danego wczytania. */
type Fetcher = { fetch: Fetch; signal: AbortSignal; timeoutMs: number; config: SiteListConfig<unknown> };

async function fetchText({ fetch: fetchFn, signal, timeoutMs, config }: Fetcher, url: string): Promise<string> {
	let response: Response;
	try {
		response = await fetchFn(url, {
			signal,
			headers: { accept: 'application/xml, text/xml, text/plain;q=0.9, */*;q=0.1' }
		});
	} catch (e) {
		const name = (e as { name?: string } | null)?.name;
		if (signal.aborted || name === 'TimeoutError' || name === 'AbortError') {
			throw new SiteUnreachableError(`${config.failed} (strona nie odpowiedziała w ciągu ${timeoutMs / 1000} s).`);
		}
		throw new SiteUnreachableError(`${config.failed} (brak połączenia ze stroną).`);
	}
	// Przekierowanie poza naszą domenę (np. przejęta domena) — nie czytamy obcej treści.
	if (response.url && !isHttpsOnHosts(response.url, config.responseHosts)) {
		throw new SiteFetchError(`${config.failed} (adres przekierowuje poza ${config.domain}).`);
	}
	if (!response.ok) {
		throw new SiteFetchError(`${config.failed} (${new URL(url).pathname} odpowiedział kodem ${response.status}).`);
	}
	return readCapped(response, MAX_RESPONSE_BYTES, config.failed);
}

/**
 * Wpisy ze wszystkich map strony: sitemap.xml (albo indeks) i do 5 map podrzędnych.
 * Drugi adres (`sitemap-index.xml`) próbujemy tylko po złym kodzie HTTP albo
 * nieznanym formacie — po przekroczonym czasie albo braku sieci druga próba
 * tylko wydłużyłaby czekanie.
 */
async function loadSitemapEntries(fetcher: Fetcher): Promise<SitemapEntry[]> {
	const { config } = fetcher;
	let root: ParsedSitemap | null = null;
	let firstError: unknown = null;
	for (const url of [`${config.site}/sitemap.xml`, `${config.site}/sitemap-index.xml`]) {
		try {
			root = parseSitemap(await fetchText(fetcher, url));
			if (root.kind !== 'unknown') break;
		} catch (e) {
			firstError ??= e;
			if (e instanceof SiteUnreachableError) break;
		}
	}
	if (!root) throw firstError;
	if (root.kind === 'unknown') throw new SiteFetchError(`${config.failed} (mapa strony ma nieznany format).`);
	if (root.kind === 'urlset') return root.urls;

	const children = root.sitemaps
		.filter((loc) => isHttpsOnHosts(loc, config.sitemapHosts))
		.slice(0, MAX_CHILD_SITEMAPS);
	if (!children.length) throw new SiteFetchError(`${config.failed} (indeks mapy strony jest pusty).`);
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
 * Lista stron witryny. Nigdy nie rzuca: przy błędzie zwraca pustą listę
 * i zdanie do pokazania. Brak llms.txt nie jest błędem — tytuły powstają
 * wtedy z końcówki adresu.
 */
export async function loadSiteList<T>(
	config: SiteListConfig<T>,
	{
		fetch: fetchFn,
		timeoutMs = FETCH_TIMEOUT_MS
	}: {
		fetch: Fetch;
		/** Wspólny termin całego wczytania; parametr tylko dla testów. */
		timeoutMs?: number;
	}
): Promise<SiteListResult<T>> {
	const cache = defaultCache();
	const key = new Request(config.cacheKey);
	if (cache) {
		try {
			const hit = await cache.match(key);
			if (hit) {
				const cached = (await hit.json()) as Record<string, unknown>;
				const items = cached[CACHE_FIELD];
				if (Array.isArray(items) && items.length) {
					return { items: items as T[], error: null };
				}
			}
		} catch {
			// Nieudany odczyt cache'a nie jest powodem, żeby nie pobrać listy.
		}
	}

	// Jeden termin na wszystko: mapa, indeks, mapy podrzędne i llms.txt.
	const fetcher: Fetcher = {
		fetch: fetchFn,
		signal: AbortSignal.timeout(timeoutMs),
		timeoutMs,
		config: config as SiteListConfig<unknown>
	};
	try {
		const [entries, llms] = await Promise.all([
			loadSitemapEntries(fetcher),
			fetchText(fetcher, `${config.site}/llms.txt`).catch(() => '')
		]);
		const items = config.build(entries, parseLlmsTitles(llms));
		// Pustej listy nie zapamiętujemy — to raczej chwilowa awaria niż witryna bez stron.
		if (cache && items.length) {
			try {
				await cache.put(
					key,
					new Response(JSON.stringify({ [CACHE_FIELD]: items }), {
						headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${CACHE_SECONDS}` }
					})
				);
			} catch {
				// Zapis do cache'a jest tylko oszczędnością.
			}
		}
		return { items, error: null };
	} catch (e) {
		const message = e instanceof SiteFetchError ? e.message : `${config.failed}.`;
		if (!(e instanceof SiteFetchError)) console.error(`site-list (${config.domain}):`, e);
		return { items: [], error: message };
	}
}
