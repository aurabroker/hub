/**
 * Strony auraconsulting.pl do zakładki /utm/auraconsulting (sekcja „Strony
 * i artykuły”). Pobieranie, limity i cache — wspólny rdzeń `site-list.ts`,
 * ten sam co dla bloga Utraty.
 *
 * Mapa strony: `https://www.auraconsulting.pl/sitemap.xml` → 301 na
 * `sitemap-index.xml` → `sitemap-pages.xml` (mapa podrzędna na www, więc
 * dozwolone hosty są z www i bez). Tytuły i opisy z `llms.txt`, gdzie po
 * adresie stoi jeszcze ` ([md](….md))` — parser go pomija.
 */

import {
	AC_SITE,
	PAGE_CHANNELS,
	PAGE_SECTIONS,
	pageSection,
	parsePageUrl,
	type PageChannelKey,
	type PageLink,
	type PageRow,
	type PageRowsResult,
	type SitePage
} from '$lib/utm-brand-pages';
import {
	byLastmodThenTitle,
	humanizeSlug,
	lastmodIso,
	loadSiteList,
	urlKey,
	type LlmsTitle,
	type SiteListConfig,
	type SitemapEntry
} from './site-list';

/** Syntetyczny adres klucza w Cache API — nigdy nie jest pobierany z sieci. */
const CACHE_KEY = 'https://blog-articles.aura.internal/auraconsulting/v1';
const FAILED = 'Nie udało się pobrać listy stron z auraconsulting.pl';
const HOSTS = ['www.auraconsulting.pl', 'auraconsulting.pl'];

export interface SitePagesResult {
	pages: SitePage[];
	error: string | null;
}

/** Kolejność działów, potem ostatnio zmienione na górze, potem tytuł. */
function byPageOrder(a: SitePage, b: SitePage): number {
	return PAGE_SECTIONS.indexOf(a.section) - PAGE_SECTIONS.indexOf(b.section) || byLastmodThenTitle(a, b);
}

/**
 * Strony z wpisów map strony i tytułów z llms.txt: tylko https na
 * auraconsulting.pl (z www albo bez), bez strony głównej i stron formalnych
 * (reguła parsePageUrl), bez powtórzeń; po działach, w dziale ostatnio
 * zmienione na górze.
 */
export function buildSitePages(entries: SitemapEntry[], titles: Map<string, LlmsTitle>): SitePage[] {
	const seen = new Set<string>();
	const pages: SitePage[] = [];
	for (const entry of entries) {
		// Tylko https wprost — adres bez schematu z mapy strony to śmieć, nie skrót.
		if (!/^https:\/\//i.test(entry.loc.trim())) continue;
		const page = parsePageUrl(entry.loc);
		if (!page.ok || seen.has(page.path)) continue;
		seen.add(page.path);
		const meta = titles.get(urlKey(page.url)!);
		pages.push({
			url: page.url,
			path: page.path,
			title: meta?.title || humanizeSlug(page.path),
			description: meta?.description ?? '',
			lastmod: lastmodIso(entry.lastmod),
			section: pageSection(page.path)
		});
	}
	return pages.sort(byPageOrder);
}

const PAGES_LIST: SiteListConfig<SitePage> = {
	site: AC_SITE,
	sitemapHosts: HOSTS,
	responseHosts: HOSTS,
	cacheKey: CACHE_KEY,
	failed: FAILED,
	domain: 'auraconsulting.pl',
	build: buildSitePages
};

/**
 * Strony auraconsulting.pl. Nigdy nie rzuca: przy błędzie pusta lista
 * i zdanie do pokazania.
 */
export async function loadAuraConsultingPages(opts: {
	fetch: typeof fetch;
	/** Wspólny termin całego wczytania; parametr tylko dla testów. */
	timeoutMs?: number;
}): Promise<SitePagesResult> {
	const { items, error } = await loadSiteList(PAGES_LIST, opts);
	return { pages: items, error };
}

/**
 * Wiersze listy: strony z mapy z linkami kanałów. Strona, która ma link,
 * a nie ma jej w mapie (usunięta, przeniesiona, lista nie przyszła), też
 * dostaje wiersz — jej link nie trafia do „Pozostałych linków”, więc
 * inaczej zniknąłby z zakładki.
 */
export function buildPageRows(pages: readonly SitePage[], pageLinks: readonly PageLink[]): PageRow[] {
	const empty = (): Record<PageChannelKey, PageRow['links'][PageChannelKey]> =>
		Object.fromEntries(PAGE_CHANNELS.map((c) => [c.key, null])) as PageRow['links'];
	const rows = new Map<string, PageRow>();
	for (const page of pages) rows.set(page.path, { ...page, links: empty(), listed: true });
	for (const { path, channel, link } of pageLinks) {
		let row = rows.get(path);
		if (!row) {
			row = {
				url: `${AC_SITE}${path}`,
				path,
				title: humanizeSlug(path),
				description: '',
				lastmod: null,
				section: pageSection(path),
				links: empty(),
				listed: false
			};
			rows.set(path, row);
		}
		row.links[channel] ??= link;
	}
	return [...rows.values()].sort(byPageOrder);
}

/** Wiersze z listy stron, gdy przyjdzie — dla obietnicy oddawanej strumieniem. */
export async function pageRows(
	pages: Promise<SitePagesResult>,
	pageLinks: readonly PageLink[]
): Promise<PageRowsResult> {
	const { pages: list, error } = await pages;
	return { rows: buildPageRows(list, pageLinks), error };
}
