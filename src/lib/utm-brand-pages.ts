/**
 * Strony auraconsulting.pl z gotowymi krótkimi linkami — zakładka
 * /utm/auraconsulting, sekcja „Strony i artykuły”.
 *
 * Inaczej niż u Utraty (prefiksy kanałów rozwiązywane przez worker) Aura
 * Consulting nie ma własnej domeny przekierowań, więc każda strona dostaje
 * zwykły krótki link HUB `hub.auraexpert.pl/l/{slug}`, tworzony na żądanie
 * pierwszym kliknięciem kanału. Dzięki temu kliknięcia trafiają do
 * `utm_clicks` i widać je przy stronie.
 *
 * Czyste funkcje bez dostępu do bazy — używa ich serwer (load, akcja
 * `createPageLink`) i przeglądarka (pole „Strona spoza listy”). Walidacja
 * adresu jest jedna i ta sama po obu stronach.
 */

import { CUSTOM_SLUG_PATTERN, slugifyUtm } from './utm';
import type { BrandLinkRow } from './utm-brand-view';

/** Kanoniczny adres witryny (apex odpowiada 301 na www). */
export const AC_SITE = 'https://www.auraconsulting.pl';
const AC_HOSTS: readonly string[] = ['www.auraconsulting.pl', 'auraconsulting.pl'];

/** Kampania linków do stron — zawsze ta sama, wariant niesie utm_content. */
export const PAGE_CAMPAIGN = 'wiedza';

/** Notatka przy linkach tworzonych przyciskiem kanału. */
export const PAGE_LINK_NOTES = 'Strona z mapy (/utm/auraconsulting)';

/**
 * Kanały przycisków przy stronie. Prefiks slugu jest częścią adresu, który
 * trafia do obiegu — zmiana istniejącego oznacza nowe adresy, dopisanie
 * kanału jest bezpieczne.
 */
export const PAGE_CHANNELS = [
	{ key: 'li', label: 'LinkedIn', source: 'linkedin', medium: 'social', slugPrefix: 'ac-li' },
	{ key: 'em', label: 'E-mail', source: 'email', medium: 'email', slugPrefix: 'ac-em' }
] as const;

export type PageChannel = (typeof PAGE_CHANNELS)[number];
export type PageChannelKey = PageChannel['key'];

export function pageChannel(key: string | null | undefined): PageChannel | null {
	return PAGE_CHANNELS.find((c) => c.key === key) ?? null;
}

/**
 * Strony, których nie ma na liście: główna (ma ją zestaw marki) i strony
 * formalne, do których nikt nie linkuje z posta ani z maila.
 */
export const EXCLUDED_PAGE_PATHS: readonly string[] = [
	'/',
	'/polityka-prywatnosci/',
	'/reklamacje/',
	'/informacje-o-brokerze/'
];

/** Pierwsze segmenty stron ofertowych (dział „Oferta”). */
export const OFFER_SEGMENTS: readonly string[] = ['oc-cyber-dla-it', 'oc-zawodowe', 'ubezpieczenie-ai', 'ubezpieczenie-cyber'];

/** Działy w kolejności na liście. */
export const PAGE_SECTIONS = ['Wiedza', 'Regulacje', 'Oferta', 'Katalog', 'Inne'] as const;
export type PageSection = (typeof PAGE_SECTIONS)[number];

/** Najdłuższa ścieżka, jaką przyjmujemy — zapora na śmieci w adresie. */
const MAX_PAGE_PATH = 256;
/**
 * Segment ścieżki: małe litery, cyfry i myślniki, ale przynajmniej jedna
 * litera albo cyfra — z samych myślników („/wiedza/-/”) wyszedłby pusty
 * utm_content i slug bez końcówki.
 */
const SEGMENT = /^[a-z0-9-]*[a-z0-9][a-z0-9-]*$/;

/** Najdłuższy slug krótkiego linku (CUSTOM_SLUG_PATTERN: 2–40 znaków). */
export const MAX_SLUG = 40;
/** Sufiksy przy kolizji slugu: bez sufiksu, potem -2 … -9. */
export const MAX_SLUG_ATTEMPTS = 9;

/**
 * Dział strony, do etykiety w wierszu i do kolejności: artykuł pod /wiedza/
 * (sam indeks /wiedza/ to „Inne”), /regulacje/…, katalog /ubezpieczenia/…,
 * strony ofertowe, reszta.
 */
export function pageSection(path: string): PageSection {
	const segments = path.split('/').filter(Boolean);
	const first = segments[0] ?? '';
	if (first === 'wiedza' && segments.length > 1) return 'Wiedza';
	if (first === 'regulacje') return 'Regulacje';
	if (first === 'ubezpieczenia') return 'Katalog';
	if (OFFER_SEGMENTS.includes(first)) return 'Oferta';
	return 'Inne';
}

/** Czy strona jest wyłączona z listy (porównanie bez względu na końcowy ukośnik). */
export function isExcludedPagePath(path: string): boolean {
	const segments = path.split('/').filter(Boolean);
	const canonical = segments.length ? `/${segments.join('/')}/` : '/';
	return EXCLUDED_PAGE_PATHS.includes(canonical);
}

export type PageUrlResult =
	| {
			ok: true;
			/** Kanoniczny adres strony: https://www.auraconsulting.pl{path}. */
			url: string;
			/** Ścieżka z ukośnikiem na początku i na końcu, np. /wiedza/oc-programisty-b2b/. */
			path: string;
	  }
	| { ok: false; error: string };

/**
 * Adres strony z auraconsulting.pl (wklejony z przeglądarki albo z mapy
 * strony) → kanoniczny adres na www z ukośnikiem na końcu, jak w mapie
 * strony — link od razu na niego nie przechodzi przez przekierowanie.
 *
 * Wymaga https (adres bez schematu traktujemy jak https), hosta
 * auraconsulting.pl z www albo bez, bez portu i użytkownika, bez query
 * i kotwicy. Ścieżka: segmenty z [a-z0-9-], nie strona główna i nie strona
 * wyłączona z listy. Nie sprawdza, czy strona jest w mapie — lista bywa
 * godzinę stara.
 */
export function parsePageUrl(input: string | null | undefined): PageUrlResult {
	const text = (input ?? '').trim();
	if (!text) return { ok: false, error: 'Wklej adres strony z auraconsulting.pl.' };

	let url: URL;
	try {
		url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
	} catch {
		return { ok: false, error: 'To nie wygląda na adres strony.' };
	}
	if (url.protocol === 'http:') {
		return { ok: false, error: 'Adres musi zaczynać się od https:// — skopiuj go z paska przeglądarki.' };
	}
	if (url.protocol !== 'https:') return { ok: false, error: 'To nie wygląda na adres strony.' };
	if (!AC_HOSTS.includes(url.hostname.toLowerCase())) {
		return {
			ok: false,
			error: `To adres z ${url.hostname || 'innej domeny'} — tu tylko strony auraconsulting.pl.`
		};
	}
	if (url.port || url.username || url.password) {
		return {
			ok: false,
			error: 'Adres ma port albo nazwę użytkownika — wklej zwykły adres strony z paska przeglądarki.'
		};
	}
	if (url.search || url.hash) {
		return {
			ok: false,
			error: 'Adres ma parametry (?…) albo kotwicę (#…) — wklej sam adres strony, bez nich.'
		};
	}

	const raw = url.pathname;
	if (raw === '/' || raw === '') {
		return { ok: false, error: 'To strona główna — jej linki są w zestawie marki wyżej.' };
	}
	if (raw.length > MAX_PAGE_PATH) {
		return { ok: false, error: 'Adres jest za długi — zrób link w generatorze.' };
	}
	const segments = raw.slice(1).split('/');
	// Jeden ukośnik na końcu jest w porządku; pusty segment w środku („//”) nie.
	if (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
	if (!segments.every((s) => SEGMENT.test(s))) {
		return {
			ok: false,
			error: 'Ta ścieżka ma znaki spoza małych liter, cyfr i myślników albo segment z samych myślników — zrób link w generatorze.'
		};
	}
	const path = `/${segments.join('/')}/`;
	if (isExcludedPagePath(path)) {
		return {
			ok: false,
			error: 'Tej strony nie ma na liście (polityka prywatności, reklamacje, informacje o brokerze) — jeśli naprawdę potrzebujesz linku, zrób go w generatorze.'
		};
	}
	return { ok: true, url: `${AC_SITE}${path}`, path };
}

/**
 * Strona, na którą prowadzi base_url istniejącego linku — łagodniej niż
 * parsePageUrl: query i kotwica nie przeszkadzają (porównujemy sam host bez
 * www i ścieżkę bez końcowego ukośnika), http też. Null, gdy adres nie jest
 * stroną z listy auraconsulting.pl.
 */
export function linkPagePath(baseUrl: string | null | undefined): string | null {
	if (!baseUrl) return null;
	let url: URL;
	try {
		url = new URL(baseUrl);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
	const page = parsePageUrl(`https://${url.host}${url.pathname}`);
	return page.ok ? page.path : null;
}

/** Kanał linku do strony albo null: źródło i medium kanału, kampania `wiedza`. */
export function pageLinkChannel(link: {
	utm_source: string | null;
	utm_medium: string | null;
	utm_campaign: string | null;
}): PageChannelKey | null {
	if (link.utm_campaign !== PAGE_CAMPAIGN) return null;
	return PAGE_CHANNELS.find((c) => c.source === link.utm_source && c.medium === link.utm_medium)?.key ?? null;
}

/** utm_content strony: ostatni segment ścieżki (`/wiedza/oc-programisty-b2b/` → `oc-programisty-b2b`). */
export function pageContent(path: string): string {
	return slugifyUtm(path.split('/').filter(Boolean).pop() ?? '');
}

/**
 * utm_content z całej ścieżki (`/wiedza/oc-programisty-b2b/` →
 * `wiedza-oc-programisty-b2b`) — gdy ostatni segment ma już link do innej
 * strony z tym samym kompletem parametrów.
 */
export function pageContentFull(path: string): string {
	return slugifyUtm(path);
}

/**
 * Slug linku strony: `{prefiks}-{content}`, najwyżej 40 znaków. Za długi
 * przycinamy na granicy słowa (myślniku), bez myślnika na końcu; przy
 * kolizji (`attempt` 2–9) dokładamy `-2` … `-9`, przycinając bazę tak, żeby
 * całość dalej mieściła się w 40 znakach.
 */
export function pageSlug(prefix: string, content: string, attempt = 1): string {
	const suffix = attempt > 1 ? `-${attempt}` : '';
	const limit = MAX_SLUG - suffix.length;
	let base = content ? `${prefix}-${content}` : prefix;
	if (base.length > limit) {
		let cut = base.slice(0, limit);
		// Cięcie w środku słowa — cofamy się do myślnika, ale zostawiamy
		// przynajmniej jedno słowo treści (inaczej zostałby sam prefiks kanału).
		if (base[limit] !== '-') {
			const at = cut.lastIndexOf('-');
			if (at > prefix.length) cut = cut.slice(0, at);
		}
		base = cut.replace(/-+$/, '');
	}
	return `${base}${suffix}`;
}

/** Kolejne kandydaty slugu: bez sufiksu, potem -2 … -9. Każdy pasuje do CUSTOM_SLUG_PATTERN. */
export function pageSlugCandidates(prefix: string, content: string): string[] {
	const out: string[] = [];
	for (let attempt = 1; attempt <= MAX_SLUG_ATTEMPTS; attempt++) {
		const slug = pageSlug(prefix, content, attempt);
		if (CUSTOM_SLUG_PATTERN.test(slug) && !out.includes(slug)) out.push(slug);
	}
	return out;
}

/** Tytuł strony w nazwie linku: bez znaków sterujących, najwyżej 120 znaków. */
export function cleanPageTitle(value: string | null | undefined): string {
	return (
		(value ?? '')
			// eslint-disable-next-line no-control-regex
			.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')
			.replace(/\s+/g, ' ')
			.trim()
			.slice(0, 120)
			.trim()
	);
}

// --- Model widoku (dane z load) ---------------------------------------------

/** Strona z mapy strony, z tytułem i opisem z llms.txt. */
export interface SitePage {
	/** Kanoniczny adres (https://www.auraconsulting.pl/…/). */
	url: string;
	/** Ścieżka z ukośnikiem na początku i końcu. */
	path: string;
	title: string;
	description: string;
	/** `lastmod` z mapy strony (ISO) albo null. */
	lastmod: string | null;
	section: PageSection;
}

/** Istniejący link strony w danym kanale (najnowszy, gdy jest kilka). */
export interface PageLink {
	path: string;
	channel: PageChannelKey;
	link: BrandLinkRow;
	/**
	 * Starsze aktywne linki tej strony w tym kanale. Przycisk kopiuje
	 * najnowszy (`link`), ale kliknięcia wiersza to suma wszystkich, a żaden
	 * z nich nie trafia do „Pozostałych linków”.
	 */
	older?: BrandLinkRow[];
}

/** Wiersz listy „Strony i artykuły”: strona z linkami kanałów (null = jeszcze nie ma). */
export interface PageRow extends SitePage {
	links: Record<PageChannelKey, BrandLinkRow | null>;
	/**
	 * Strona z mapy strony (true) albo dołożona, bo ma link, a w mapie jej nie
	 * ma (usunięta, przeniesiona albo lista nie przyszła) — link nie znika.
	 */
	listed: boolean;
}

export interface PageRowsResult {
	rows: PageRow[];
	error: string | null;
}

/** Wynik akcji createPageLink — strona odświeża dane i kopiuje `short`. */
export interface PageLinkResult {
	url: string;
	channel: PageChannelKey;
	short: string;
	slug: string;
	/** false — link już był, akcja go tylko zwróciła. */
	created: boolean;
}
