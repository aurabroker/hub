/**
 * Wspólna (klient + serwer) logika UTM: normalizacja wartości i budowanie
 * finalnego adresu. `slugifyUtm` jest lustrzanym odbiciem SQL-owej funkcji
 * public.utm_slugify(text) — tak jak normalizeInterest odbija
 * email_normalize_interest. Obie muszą dawać ten sam wynik.
 */

/** Parametry UTM w kolejności, w jakiej trafiają do adresu. */
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

export type UtmKey = (typeof UTM_KEYS)[number];

/** Rodzaje wpisów w słowniku wartości (utm_presets.kind). */
export const PRESET_KINDS = ['source', 'medium', 'campaign', 'content', 'term'] as const;

export type PresetKind = (typeof PRESET_KINDS)[number];

export const PRESET_LABELS: Record<PresetKind, string> = {
	source: 'Źródło (utm_source)',
	medium: 'Medium (utm_medium)',
	campaign: 'Kampania (utm_campaign)',
	content: 'Wariant (utm_content)',
	term: 'Słowo kluczowe (utm_term)'
};

/** Polskie znaki → ASCII. Ta sama mapa co translate() w utm_slugify. */
const PL_MAP: Record<string, string> = {
	ą: 'a', ć: 'c', ę: 'e', ł: 'l', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
	Ą: 'a', Ć: 'c', Ę: 'e', Ł: 'l', Ń: 'n', Ó: 'o', Ś: 's', Ź: 'z', Ż: 'z'
};

/**
 * Normalizuje wartość parametru UTM: polskie znaki na ASCII, małe litery,
 * wszystko poza [a-z0-9] na myślnik, bez myślników na brzegach.
 * Puste wejście zwraca pusty string (w bazie odpowiada mu NULL).
 */
export function slugifyUtm(src: string | null | undefined): string {
	return (src ?? '')
		.replace(/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/g, (ch) => PL_MAP[ch] ?? ch)
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/-{2,}/g, '-')
		.replace(/^-+|-+$/g, '');
}

export type UtmParts = {
	source: string;
	medium: string;
	campaign: string;
	content?: string | null;
	term?: string | null;
	extra?: Record<string, string> | null;
};

/** Normalizuje komplet parametrów. Nie waliduje — do tego służy validateUtm. */
export function normalizeUtmParts(parts: UtmParts): Required<Omit<UtmParts, 'extra'>> & {
	extra: Record<string, string>;
} {
	const extra: Record<string, string> = {};
	for (const [key, value] of Object.entries(parts.extra ?? {})) {
		const k = key.trim();
		const v = String(value ?? '').trim();
		// Parametry utm_* trzymamy w dedykowanych kolumnach, nie w extra_params.
		if (!k || !v || (UTM_KEYS as readonly string[]).includes(k)) continue;
		extra[k] = v;
	}
	return {
		source: slugifyUtm(parts.source),
		medium: slugifyUtm(parts.medium),
		campaign: slugifyUtm(parts.campaign),
		content: slugifyUtm(parts.content) || null,
		term: slugifyUtm(parts.term) || null,
		extra
	};
}

/** Zwraca komunikat błędu albo null, gdy komplet jest poprawny. */
export function validateUtm(baseUrl: string, parts: UtmParts): string | null {
	const url = parseHttpUrl(baseUrl);
	if (!url) return 'Adres docelowy musi być poprawnym adresem http(s)';
	const n = normalizeUtmParts(parts);
	if (!n.source) return 'Podaj źródło (utm_source)';
	if (!n.medium) return 'Podaj medium (utm_medium)';
	if (!n.campaign) return 'Podaj nazwę kampanii (utm_campaign)';
	return null;
}

/** Parsuje adres, przyjmując tylko http i https. Zwraca null przy błędzie. */
export function parseHttpUrl(src: string | null | undefined): URL | null {
	const raw = (src ?? '').trim();
	if (!raw) return null;
	try {
		const url = new URL(raw);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
	} catch {
		return null;
	}
}

/**
 * Skleja adres docelowy z parametrami UTM. Zachowuje parametry, które były już
 * w adresie bazowym, i nadpisuje wyłącznie te utm_*, które podajemy.
 */
export function buildUtmUrl(baseUrl: string, parts: UtmParts): string {
	const url = parseHttpUrl(baseUrl);
	if (!url) return '';
	const n = normalizeUtmParts(parts);

	const values: Record<UtmKey, string | null> = {
		utm_source: n.source || null,
		utm_medium: n.medium || null,
		utm_campaign: n.campaign || null,
		utm_content: n.content,
		utm_term: n.term
	};

	for (const key of UTM_KEYS) {
		const value = values[key];
		if (value) url.searchParams.set(key, value);
		else url.searchParams.delete(key);
	}
	for (const [key, value] of Object.entries(n.extra)) {
		url.searchParams.set(key, value);
	}
	return url.toString();
}

/** Losowy slug krótkiego linku: 7 znaków z alfabetu bez mylących par. */
const SLUG_ALPHABET = '23456789abcdefghijkmnpqrstuvwxyz';

export function randomSlug(length = 7): string {
	const bytes = crypto.getRandomValues(new Uint8Array(length));
	let out = '';
	for (const byte of bytes) out += SLUG_ALPHABET[byte % SLUG_ALPHABET.length];
	return out;
}

/** Pełny adres krótkiego linku dla danego sluga. */
export function shortLinkUrl(base: string, slug: string): string {
	return `${(base || '').replace(/\/+$/, '')}/l/${slug}`;
}

/**
 * Własna końcówka krótkiego linku (np. `ig`, `tatuazysta`). Wpis przechodzi
 * przez slugifyUtm, więc „Tatuażysta" i „tatuazysta" to ta sama końcówka.
 * Wzorzec jest podzbiorem tego, co przyjmuje worker domeny marki
 * (workers/linki-utratadochodu), więc każda własna końcówka działa też tam.
 */
export const CUSTOM_SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;

/**
 * Czyta pole „Własna końcówka". Puste pole = `slug: null`, czyli losowy slug
 * jak dotąd. Zwraca błąd, gdy po normalizacji końcówka nie pasuje do wzorca.
 */
export function parseCustomSlug(
	raw: FormDataEntryValue | string | null | undefined
): { ok: true; slug: string | null } | { ok: false; error: string } {
	const input = typeof raw === 'string' ? raw.trim() : '';
	if (!input) return { ok: true, slug: null };
	const slug = slugifyUtm(input);
	if (!CUSTOM_SLUG_PATTERN.test(slug)) {
		return {
			ok: false,
			error: 'Własna końcówka: od 2 do 40 znaków — małe litery, cyfry i myślniki, na początku litera albo cyfra'
		};
	}
	return { ok: true, slug };
}

/** Serwis w roli źródła bazy krótkich linków (wycinek wiersza utm_destinations). */
export type ShortBaseDestination = {
	id: string;
	base_url: string;
	short_base?: string | null;
};

/** Host adresu bez „www.", małymi literami. Null, gdy adres nie jest http(s). */
export function siteHost(src: string | null | undefined): string | null {
	const url = parseHttpUrl(src);
	return url ? url.hostname.toLowerCase().replace(/^www\./, '') : null;
}

/**
 * Serwis, do którego należy link. Najpierw po destination_id; link bez niego
 * (adres wpisany ręcznie) dopasowujemy po hoście base_url, bez „www." —
 * ręczny link na https://www.utratadochodu.pl/kalkulator/ też należy do
 * serwisu utratadochodu.pl i dostaje jego krótki adres marki.
 */
export function destinationForLink<D extends ShortBaseDestination>(
	link: { destination_id?: string | null; base_url?: string | null },
	destinations: readonly D[]
): D | null {
	if (link.destination_id) {
		const byId = destinations.find((d) => d.id === link.destination_id);
		if (byId) return byId;
	}
	const host = siteHost(link.base_url);
	if (!host) return null;
	return destinations.find((d) => siteHost(d.base_url) === host) ?? null;
}

/** Nazwa grupy dla linków i kampanii, których nie da się przypisać do żadnego serwisu. */
export const OTHER_GROUP_NAME = 'Inne adresy';

/** Klucz grupy „Inne adresy" — nie koliduje z uuid serwisu. */
export const OTHER_GROUP_KEY = 'inne';

/** Serwis w roli nagłówka grupy (wycinek wiersza utm_destinations). */
export type GroupDestination = ShortBaseDestination & {
	name: string;
	code?: string | null;
	sort_order?: number | null;
};

/**
 * Grupa „jeden serwis, jedna tabela". `tone` to numer barwy z palety
 * `--data-1`…`--data-6`, liczony z pozycji serwisu na pełnej liście, więc ten
 * sam serwis ma ten sam kolor w generatorze i w raporcie. „Inne adresy" barwy
 * nie mają (null).
 */
export type DestinationGroup<D extends GroupDestination, T> = {
	key: string;
	anchor: string;
	name: string;
	host: string | null;
	tone: number | null;
	destination: D | null;
	items: T[];
};

/** Serwisy w kolejności sort_order, przy remisie po nazwie. Nie zmienia wejścia. */
export function sortDestinations<D extends GroupDestination>(destinations: readonly D[]): D[] {
	return [...destinations].sort(
		(a, b) =>
			Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0) || a.name.localeCompare(b.name, 'pl')
	);
}

/**
 * Rozkłada elementy na grupy serwisów. `pick` zwraca serwis elementu albo null
 * (wtedy element trafia do „Inne adresy"). Grupy idą w kolejności sort_order,
 * „Inne adresy" na końcu; puste grupy są pomijane, a elementy w grupie
 * zachowują kolejność wejścia.
 */
export function groupByDestination<D extends GroupDestination, T>(
	items: readonly T[],
	destinations: readonly D[],
	pick: (item: T) => D | null
): DestinationGroup<D, T>[] {
	const sorted = sortDestinations(destinations);
	const byId = new Map<string, T[]>();
	const other: T[] = [];
	for (const item of items) {
		const destination = pick(item);
		if (!destination) {
			other.push(item);
			continue;
		}
		const bucket = byId.get(destination.id);
		if (bucket) bucket.push(item);
		else byId.set(destination.id, [item]);
	}

	const groups: DestinationGroup<D, T>[] = [];
	sorted.forEach((destination, index) => {
		const bucket = byId.get(destination.id);
		if (!bucket?.length) return;
		groups.push({
			key: destination.id,
			anchor: `serwis-${slugifyUtm(destination.code || destination.name) || destination.id}`,
			name: destination.name,
			host: siteHost(destination.base_url),
			tone: (index % 6) + 1,
			destination,
			items: bucket
		});
	});
	if (other.length) {
		groups.push({
			key: OTHER_GROUP_KEY,
			anchor: `serwis-${OTHER_GROUP_KEY}`,
			name: OTHER_GROUP_NAME,
			host: null,
			tone: null,
			destination: null,
			items: other
		});
	}
	return groups;
}

/**
 * Linki pogrupowane po serwisie docelowym: najpierw destination_id, potem host
 * base_url bez „www." (destinationForLink). Link, który nie pasuje do żadnego
 * serwisu, ląduje w „Inne adresy".
 */
export function groupLinksByDestination<
	L extends { destination_id?: string | null; base_url?: string | null },
	D extends GroupDestination
>(links: readonly L[], destinations: readonly D[]): DestinationGroup<D, L>[] {
	// Dopasowanie po hoście bierze pierwszy pasujący serwis, więc kolejność
	// musi być ta sama co w raporcie (sort_order, potem nazwa), a nie ta,
	// w jakiej przyszły z bazy.
	const ordered = sortDestinations(destinations);
	return groupByDestination(links, ordered, (link) => destinationForLink(link, ordered));
}

/**
 * Serwis po samym hoście (bez „www."). Null, gdy host nie należy do żadnego serwisu.
 *
 * Dwa serwisy na jednym hoście (np. drugi z base_url https://utratadochodu.pl/kalkulator)
 * są nie do rozróżnienia po samym hoście — wygrywa pierwszy na liście. Wołający
 * podaje serwisy w kolejności sortDestinations, żeby wynik był stały.
 */
export function destinationForHost<D extends ShortBaseDestination>(
	host: string | null | undefined,
	destinations: readonly D[]
): D | null {
	const clean = (host ?? '').trim().toLowerCase().replace(/^www\./, '');
	if (!clean) return null;
	return destinations.find((d) => siteHost(d.base_url) === clean) ?? null;
}

/**
 * Baza krótkiego linku: domena marki serwisu (short_base), a gdy jej nie ma —
 * baza domyślna przekazana przez wołającego (PUBLIC_SHORT_LINK_BASE albo origin).
 */
export function resolveShortBase(
	destination: { short_base?: string | null } | null | undefined,
	fallback: string
): string {
	return (destination?.short_base || fallback || '').replace(/\/+$/, '');
}

/**
 * Podpowiedź „obok czego" w ostrzeżeniu słownikowym. Tylko do tekstu komunikatu —
 * do słownika te aliasy celowo nie trafiają (powstałyby z nich osobne wiersze raportu).
 */
const DICTIONARY_HINTS: Partial<Record<PresetKind, Record<string, string>>> = {
	source: { fb: 'facebook', fbpage: 'facebook', ig: 'instagram', insta: 'instagram', yt: 'youtube', li: 'linkedin', tt: 'tiktok' },
	medium: { ppc: 'cpc', paid: 'cpc', mail: 'email', newsletter: 'email', socialmedia: 'social', sm: 'social' }
};

type PresetLike = { kind: string; value: string; active?: boolean | null };

/**
 * Wspólny rdzeń ostrzeżeń słownikowych: wartość po slugifyUtm i podpowiedź
 * „obok czego". Null, gdy wartość jest pusta, znana — albo gdy słownik danego
 * rodzaju jest pusty. Pusty słownik to prawie na pewno nieudany odczyt
 * utm_presets, a nie brak wpisów; wtedy lepiej milczeć, niż oznaczyć jako
 * błędne także „facebook" czy „social".
 */
function dictionaryMiss(
	kind: PresetKind,
	value: string | null | undefined,
	presets: readonly PresetLike[]
): { slug: string; where: string } | null {
	const slug = slugifyUtm(value);
	if (!slug) return null;
	const known = presets.filter((p) => p.kind === kind && p.active !== false).map((p) => p.value);
	if (!known.length || known.includes(slug)) return null;

	let hint = DICTIONARY_HINTS[kind]?.[slug];
	if (!hint || !known.includes(hint)) {
		const prefixed = slug.length >= 2 ? known.filter((k) => k.startsWith(slug) || slug.startsWith(k)) : [];
		hint = prefixed.length === 1 ? prefixed[0] : undefined;
	}

	return { slug, where: hint ? `osobno obok „${hint}”` : 'jako osobna wartość' };
}

/**
 * Ostrzeżenie „spoza słownika" pod polem generatora: wartość po slugifyUtm nie
 * ma odpowiednika wśród aktywnych wpisów danego rodzaju. Nie blokuje zapisu —
 * tylko mówi, że w raportach powstanie osobny wiersz. Podpowiedź bierzemy
 * z krótkiej mapy aliasów, a bez niej z jedynego wpisu, z którym wartość
 * dzieli początek (np. „facebook-page" → „facebook").
 */
export function outOfDictionary(
	kind: PresetKind,
	value: string | null | undefined,
	presets: readonly PresetLike[]
): string | null {
	const miss = dictionaryMiss(kind, value, presets);
	if (!miss) return null;
	return `„${miss.slug}” nie ma w słowniku — w raportach wyląduje ${miss.where}. Wybierz wartość z listy albo dodaj ją w Słownikach.`;
}

/** Nazwa parametru w narzędniku, do komunikatu po zapisie („ze źródłem", „z medium"). */
const SAVED_WITH: Partial<Record<PresetKind, string>> = {
	source: 'ze źródłem',
	medium: 'z medium'
};

/**
 * To samo ostrzeżenie po zapisie linku. Parametrów UTM zapisanego linku nie da
 * się już edytować, więc rada „wybierz z listy" nie ma tu zastosowania —
 * jedyną poprawką jest archiwizacja i utworzenie linku od nowa (więz
 * utm_links_params_uniq pomija linki archiwalne).
 */
export function outOfDictionaryAfterSave(
	kind: PresetKind,
	value: string | null | undefined,
	presets: readonly PresetLike[]
): string | null {
	const miss = dictionaryMiss(kind, value, presets);
	if (!miss) return null;
	const param = SAVED_WITH[kind] ?? `z wartością ${kind}`;
	return `Link zapisano ${param} „${miss.slug}” — w raportach wyląduje ${miss.where}. Jeśli to pomyłka, zarchiwizuj go i utwórz ponownie z wartością ze słownika.`;
}

/**
 * Dokleja parametry UTM do wszystkich linków http(s) w treści HTML maila.
 * Linki, które już mają utm_source, zostają nietknięte — ręcznie wklejony
 * link z biblioteki UTM ma pierwszeństwo przed automatem.
 * Pomijamy `mailto:`, kotwice oraz `{{{UNSUBSCRIBE_URL}}}`, którego adres
 * podstawia dopiero Resend.
 *
 * W atrybucie HTML separator parametrów bywa zapisany jako `&amp;`, więc przed
 * parsowaniem rozkodowujemy encje, a przy zapisie kodujemy `&` z powrotem.
 */
export function decorateLinksWithUtm(html: string, parts: UtmParts): string {
	if (!html) return html;
	return html.replace(
		/(<a\b[^>]*?\bhref=)(["'])(.*?)\2/gi,
		(match, prefix: string, quote: string, href: string) => {
			if (href.includes('{{')) return match;
			const decoded = decodeHtmlAmp(href);
			if (!/^https?:\/\//i.test(decoded)) return match;
			const url = parseHttpUrl(decoded);
			if (!url || url.searchParams.has('utm_source')) return match;
			return `${prefix}${quote}${encodeHtmlAmp(buildUtmUrl(decoded, parts))}${quote}`;
		}
	);
}

function decodeHtmlAmp(value: string): string {
	return value.replaceAll('&amp;', '&');
}

function encodeHtmlAmp(value: string): string {
	return value.replaceAll('&', '&amp;');
}
