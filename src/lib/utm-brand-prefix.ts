/**
 * Prefiksy kanałów dla artykułów z bloga utratadochodu.pl.
 *
 * Artykułów jest dużo, więc nie zakładamy linku per artykuł. Adres artykułu
 * zamieniamy na adres workera hub.utratadochodu.pl z prefiksem kanału:
 *   https://utratadochodu.pl/blog/artykul/ → https://hub.utratadochodu.pl/li/blog/artykul/
 * Worker (`workers/linki-utratadochodu/index.js`) odsyła 302 na artykuł
 * z utm_source wg prefiksu, utm_medium=social, utm_campaign=blog
 * i utm_content = ostatni segment ścieżki.
 *
 * Ta funkcja musi dawać dokładnie to, co worker przyjmuje — te same reguły
 * segmentu i ten sam limit długości. Worker to czysty JS bez wspólnych
 * importów, więc mapę i reguły trzymamy w dwóch miejscach, a test
 * `workers/linki-utratadochodu/prefix-sync.test.ts` sprawdza, że obie strony
 * się zgadzają.
 */

import { slugifyUtm } from './utm';

/** Prefiks → utm_source. Lustro: PREFIXES w workerze. */
export const BRAND_PREFIXES = Object.freeze({
	li: 'linkedin',
	fb: 'facebook',
	ig: 'instagram',
	tt: 'tiktok'
} as const);

export type BrandPrefix = keyof typeof BRAND_PREFIXES;

/** Kolejność i nazwy wierszy na zakładce /utm/utrata. */
export const BRAND_PREFIX_CHANNELS: readonly { prefix: BrandPrefix; label: string }[] = [
	{ prefix: 'li', label: 'LinkedIn' },
	{ prefix: 'fb', label: 'Facebook' },
	{ prefix: 'ig', label: 'Instagram' },
	{ prefix: 'tt', label: 'TikTok' }
];

/** Domena workera — prefiksy działają tylko tam, nie na hub.auraexpert.pl. */
export const BRAND_PREFIX_BASE = 'https://hub.utratadochodu.pl';
export const BRAND_PREFIX_MEDIUM = 'social';
/**
 * Własna kampania, nie „post”: zestaw marki ma li-post i fb-post z kampanią
 * `post`, a raport UTM i analityka grupują po źródle, medium i kampanii —
 * wejścia z prefiksów wsiąkłyby w wiersz tamtych krótkich linków.
 */
export const BRAND_PREFIX_CAMPAIGN = 'blog';

/**
 * Ile znaków utm_content zostaje w analityce. Kolektor zapisuje
 * `slugifyUtm(wartość).slice(0, MAX_UTM)` — lustro MAX_UTM
 * z `workers/analytics-collector/index.ts` (prefix-sync.test.ts pilnuje).
 */
export const STORED_UTM_MAX = 64;

const SITE_HOSTS = new Set(['utratadochodu.pl', 'www.utratadochodu.pl']);
/** Limit ścieżki żądania w workerze (z prefiksem). */
const MAX_PATH = 512;
const MAX_CONTENT = 120;
const SEGMENT = /^[A-Za-z0-9._~%-]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;

export interface BrandPrefixLink {
	prefix: BrandPrefix;
	label: string;
	source: string;
	url: string;
}

export type BrandPrefixResult =
	| { ok: true; path: string; content: string; links: BrandPrefixLink[] }
	| { ok: false; error: string };

/**
 * utm_content, który worker nada ścieżce, albo null, gdy worker jej nie
 * przyjmie. Ścieżka w postaci z URL (zakodowana procentowo), od „/”.
 */
export function prefixPathContent(path: string): string | null {
	if (!path.startsWith('/')) return null;
	// Goły „/” rozpoznajemy po całej ścieżce, jak worker: „//” po zdjęciu
	// końcowego pustego segmentu też dałoby [''], a worker odsyła je 301.
	if (path === '/') return '';
	const segments = path.slice(1).split('/');
	if (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
	let content = '';
	for (const raw of segments) {
		if (!SEGMENT.test(raw)) return null;
		let decoded: string;
		try {
			decoded = decodeURIComponent(raw);
		} catch {
			return null;
		}
		if (CONTROL.test(decoded) || /[/\\]/.test(decoded) || decoded === '.' || decoded === '..') {
			return null;
		}
		content = decoded;
	}
	return content.trim().slice(0, MAX_CONTENT).trim();
}

/**
 * Adres artykułu (wklejony z przeglądarki) → cztery linki z prefiksami.
 * Przyjmuje http i https, z www i bez, także bez schematu. Query string
 * i kotwicę pomija — worker i tak dokłada własne utm_*.
 */
export function brandPrefixLinks(input: string): BrandPrefixResult {
	const text = input.trim();
	if (!text) return { ok: false, error: 'Wklej adres artykułu.' };

	let url: URL;
	try {
		url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
	} catch {
		return { ok: false, error: 'To nie wygląda na adres strony.' };
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') {
		return { ok: false, error: 'To nie wygląda na adres strony.' };
	}
	if (!SITE_HOSTS.has(url.hostname.toLowerCase()) || url.port || url.username || url.password) {
		return {
			ok: false,
			error: `To adres z ${url.hostname || 'innej domeny'} — prefiksy działają tylko dla utratadochodu.pl.`
		};
	}

	const path = url.pathname;
	const content = prefixPathContent(path);
	if (content === null) {
		return {
			ok: false,
			error: 'Tej ścieżki nie da się przekazać przez prefiks — zrób link w generatorze.'
		};
	}
	if (`/li${path}`.length > MAX_PATH) {
		return { ok: false, error: 'Adres jest za długi dla prefiksu — zrób link w generatorze.' };
	}

	const links = BRAND_PREFIX_CHANNELS.map(({ prefix, label }) => ({
		prefix,
		label,
		source: BRAND_PREFIXES[prefix],
		url: `${BRAND_PREFIX_BASE}/${prefix}${path}`
	}));
	return { ok: true, path, content, links };
}

/**
 * Artykuł bloga z mapy strony utratadochodu.pl (listę składa
 * `loadBlogArticles` w $lib/server/blog-articles). Typ stoi tutaj, a nie przy
 * loaderze, bo używa go też strona w przeglądarce.
 */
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

/**
 * utm_content w postaci, w jakiej zobaczy go analityka (blob13): ta sama
 * normalizacja i to samo cięcie co w kolektorze. Worker przekazuje wartość
 * surową (do 120 znaków), bo normalizacja ma jedno miejsce — kolektor.
 */
export function storedUtmContent(content: string): string {
	return slugifyUtm(content).slice(0, STORED_UTM_MAX);
}
