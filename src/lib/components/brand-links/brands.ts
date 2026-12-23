/**
 * Konfiguracja zakładek linków marki — jedna strona (BrandLinksPage.svelte),
 * dwie marki. Teksty po polsku, jak na stronie; trasa przekazuje obiekt marki
 * razem z `data` i `form`.
 */

import type { BlogArticlesResult } from '$lib/utm-brand-prefix';
import type { PageLink, PageLinkResult, PageRowsResult } from '$lib/utm-brand-pages';
import type { BrandSetView } from '$lib/utm-brand-view';
import type { channelMix } from '$lib/utm-charts';

/** Wartość albo obietnica — SvelteKit dosyła obietnice z load strumieniem. */
type MaybePromise<T> = T | Promise<T>;

/** Dane strony z load (wspólny loadBrandPage + dodatki trasy). */
export type BrandLinksData = BrandSetView & {
	destination: { name: string; base_url: string; short_base: string | null } | null;
	/** Kolor serwisu — ten sam co w generatorze i w raporcie. */
	color: string;
	/** Null, gdy kliknięć nie udało się wczytać (komunikat w clicksError). */
	channels: ReturnType<typeof channelMix> | null;
	clicksError: string | null;
	/** Baza krótkich adresów serwisu — do podglądu adresu brakującej pozycji. */
	shortBase: string;
	/** Tryb `prefix`: artykuły bloga. */
	blog?: MaybePromise<BlogArticlesResult>;
	/** Tryb `short`: istniejące linki stron (najnowszy na stronę i kanał). */
	pageLinks?: PageLink[];
	/** Tryb `short`: wiersze „Stron i artykułów”. */
	pages?: MaybePromise<PageRowsResult>;
};

/** Wynik akcji strony (createMissing, createPageLink). */
export type BrandLinksForm =
	| { error?: string; success?: string; warning?: string; pageLink?: PageLinkResult }
	| null
	| undefined;

export interface BrandLinksBrand {
	/** Kod serwisu w utm_destinations — do komunikatu o jego braku w słownikach. */
	code: string;
	/** Domena nad tytułem i w nagłówku „Pozostałe linki do …”. */
	host: string;
	/** Tytuł strony (h1). */
	title: string;
	/** Tytuł karty przeglądarki. */
	docTitle: string;
	/** Pierwsze zdania opisu pod tytułem. */
	intro: string;
	/** Zdanie przed odnośnikiem do generatora na końcu opisu („… w generatorze.”). */
	generatorHint: string;
	/**
	 * Czy serwis powinien mieć domenę krótkich linków (short_base). Bez niej
	 * zakładka ostrzega, że adresy idą przez HUB. Obie marki mają własną
	 * domenę (hub.utratadochodu.pl, hub.auraconsulting.pl); `false` zostaje
	 * dla marki, której adresy HUB są stanem docelowym.
	 */
	expectsShortBase: boolean;
	/** Domena krótkich linków marki — do treści ostrzeżenia. */
	shortHost: string;
	/**
	 * Sekcja stron serwisu:
	 * - `prefix` — artykuły bloga z linkami z prefiksem kanału, rozwiązywanymi
	 *   przez worker marki (Utrata, bez zapisu w bazie),
	 * - `short` — strony z mapy strony ze zwykłymi krótkimi linkami, tworzonymi
	 *   na żądanie (Aura Consulting).
	 */
	mode: 'prefix' | 'short';
}

export const UTRATA_BRAND: BrandLinksBrand = {
	code: 'utratadochodu',
	host: 'utratadochodu.pl',
	title: 'Linki Utrata Dochodu',
	docTitle: 'UTM — Utrata — Aura HUB',
	intro:
		'Kopiuj link z wiersza, który pasuje do miejsca wklejenia. Krótki link sam przekierowuje na stronę z parametrami UTM i liczy kliknięcia.',
	generatorHint: 'Post na konkretny temat? Zrób link z wariantem w',
	expectsShortBase: true,
	shortHost: 'hub.utratadochodu.pl',
	mode: 'prefix'
};

export const AURACONSULTING_BRAND: BrandLinksBrand = {
	code: 'auraconsulting',
	host: 'auraconsulting.pl',
	title: 'Linki Aura Consulting',
	docTitle: 'UTM — Aura Consulting — Aura HUB',
	intro:
		'Kopiuj link z wiersza, który pasuje do miejsca wklejenia. Krótki link sam przekierowuje na stronę z parametrami UTM i liczy kliknięcia.',
	generatorHint:
		'Post albo mail o konkretnej stronie? Kliknij kanał przy stronie w sekcji „Strony i artykuły”. Inny wariant zrobisz w',
	expectsShortBase: true,
	shortHost: 'hub.auraconsulting.pl',
	mode: 'short'
};
