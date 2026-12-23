/**
 * Lista artykułów z bloga utratadochodu.pl — do zakładki /utm/utrata, gdzie
 * każdy artykuł dostaje gotowe linki z prefiksem kanału (`brandPrefixLinks`).
 *
 * Pobieranie, parsowanie, limity i cache są wspólne z listą stron
 * auraconsulting.pl — rdzeń w `site-list.ts`. Tu zostaje to, co dotyczy
 * bloga Utraty: adres witryny, dozwolone hosty, klucz cache'a, treść
 * komunikatów i filtr „tylko artykuły bloga”.
 *
 * Źródła: `sitemap.xml` (dziś 301 na `sitemap-index.xml`, a ten wskazuje
 * `sitemap-0.xml`) — adresy artykułów i data zmiany (`lastmod`), oraz
 * `llms.txt` — tytuły i opisy.
 */

import { brandPrefixLinks, type BlogArticle, type BlogArticlesResult } from '$lib/utm-brand-prefix';
import {
	byLastmodThenTitle,
	humanizeSlug,
	isHttpsOnHosts,
	lastmodIso,
	loadSiteList,
	readCapped as readCappedCore,
	urlKey,
	type LlmsTitle,
	type SiteListConfig,
	type SitemapEntry
} from './site-list';

export type { BlogArticle, BlogArticlesResult } from '$lib/utm-brand-prefix';
export {
	FETCH_TIMEOUT_MS,
	MAX_CHILD_SITEMAPS,
	MAX_RESPONSE_BYTES,
	humanizeSlug,
	parseLlmsTitles,
	parseSitemap,
	type ParsedSitemap,
	type SitemapEntry
} from './site-list';

export const BLOG_SITE = 'https://utratadochodu.pl';
const SITE_HOST = 'utratadochodu.pl';
/** Syntetyczny adres klucza w Cache API — nigdy nie jest pobierany z sieci. */
const CACHE_KEY = 'https://blog-articles.aura.internal/utratadochodu/v1';
const FAILED = 'Nie udało się pobrać listy artykułów z utratadochodu.pl';

/** Czy adres mapy podrzędnej jest na naszej domenie (https, bez www). Obcych nie pobieramy. */
export function isSiteSitemap(loc: string): boolean {
	return isHttpsOnHosts(loc, [SITE_HOST]);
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

/**
 * Artykuły z wpisów map strony i tytułów z llms.txt: tylko artykuły bloga,
 * bez powtórzeń, najnowsze na górze (bez daty na końcu, potem po tytule).
 */
export function buildArticles(entries: SitemapEntry[], titles: Map<string, LlmsTitle>): BlogArticle[] {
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
		articles.push({
			url,
			path,
			title: meta?.title || humanizeSlug(path),
			description: meta?.description ?? '',
			lastmod: lastmodIso(entry.lastmod)
		});
	}
	return articles.sort(byLastmodThenTitle);
}

/** Treść odpowiedzi do `max` bajtów — dłuższej nie czytamy do końca. */
export function readCapped(response: Response, max: number): Promise<string> {
	return readCappedCore(response, max, FAILED);
}

const BLOG_LIST: SiteListConfig<BlogArticle> = {
	site: BLOG_SITE,
	// Mapy podrzędne tylko z https://utratadochodu.pl (bez www) — jak przed wydzieleniem rdzenia.
	sitemapHosts: [SITE_HOST],
	responseHosts: [SITE_HOST, `www.${SITE_HOST}`],
	cacheKey: CACHE_KEY,
	failed: FAILED,
	domain: SITE_HOST,
	build: buildArticles
};

/**
 * Artykuły bloga do zakładki /utm/utrata. Nigdy nie rzuca: przy błędzie zwraca
 * pustą listę i zdanie do pokazania. Brak llms.txt nie jest błędem — tytuły
 * powstają wtedy z końcówki adresu.
 */
export async function loadBlogArticles(opts: {
	fetch: typeof fetch;
	/** Wspólny termin całego wczytania; parametr tylko dla testów. */
	timeoutMs?: number;
}): Promise<BlogArticlesResult> {
	const { items, error } = await loadSiteList(BLOG_LIST, opts);
	return { articles: items, error };
}
