import type { BrandLinkDef } from '$lib/utm-brand-set';

/**
 * Model widoku zakładek linków marki (/utm/utrata, /utm/auraconsulting), bez
 * dostępu do bazy — testowalny wprost. `load` dostarcza linki serwisu (już
 * z krótkim adresem i kliknięciami), a tu dzielimy je na zestaw marki
 * (w kolejności definicji, np. UTRATA_LINKS) i resztę.
 */

/** Link serwisu w postaci potrzebnej zakładce (wycinek utm_links + krótki adres + kliknięcia). */
export type BrandLinkRow = {
	id: string;
	slug: string;
	label: string;
	final_url: string;
	short_link: string;
	copy_short: string;
	brand_short: boolean;
	utm_source: string;
	utm_medium: string;
	utm_campaign: string;
	utm_content: string | null;
	created_at: string;
	clicks_7d: number;
	clicks_total: number;
	/** Kliknięcia z 30 dni warszawskich (to samo okno co pasek „Skąd kliknięcia"); null = nie wczytano. */
	clicks_30d?: number | null;
};

/** Wiersz utm_links o slugu z zestawu — także zarchiwizowany albo innego serwisu. */
export type SetSlugRow = { slug: string; archived: boolean };

/**
 * Stan pozycji zestawu:
 * - `ok` — link istnieje i należy do serwisu,
 * - `missing` — nie ma go; utworzy go „Utwórz brakujące”,
 * - `archived` — slug ma zarchiwizowany link; nie tworzymy go od nowa,
 *   bo raz wklejony albo wydrukowany adres prowadziłby gdzie indziej niż kiedyś,
 * - `taken` — slug zajęty przez aktywny link innego serwisu.
 */
export type BrandSetItem =
	| { def: BrandLinkDef; status: 'ok'; link: BrandLinkRow }
	| { def: BrandLinkDef; status: 'missing' | 'archived' | 'taken'; link: null };

export type BrandSetGroup = { name: string; items: BrandSetItem[] };

export type BrandSetView = {
	groups: BrandSetGroup[];
	otherLinks: BrandLinkRow[];
	missingCount: number;
	blockedCount: number;
};

export function buildBrandSetView(input: {
	defs: readonly BrandLinkDef[];
	/** Aktywne (niezarchiwizowane) linki serwisu. */
	links: readonly BrandLinkRow[];
	/** Wszystkie wiersze utm_links o slugach z zestawu, niezależnie od serwisu i archiwum. */
	setSlugRows: readonly SetSlugRow[];
}): BrandSetView {
	const bySlug = new Map(input.links.map((l) => [l.slug, l]));
	const slugRows = new Map<string, SetSlugRow>();
	for (const row of input.setSlugRows) {
		// Slug jest unikalny w bazie; przy dublu w danych wejściowych aktywny wygrywa.
		const prev = slugRows.get(row.slug);
		if (!prev || prev.archived) slugRows.set(row.slug, row);
	}

	const groups: BrandSetGroup[] = [];
	let missingCount = 0;
	let blockedCount = 0;
	for (const def of input.defs) {
		let group = groups.find((g) => g.name === def.group);
		if (!group) {
			group = { name: def.group, items: [] };
			groups.push(group);
		}
		const link = bySlug.get(def.slug);
		if (link) {
			group.items.push({ def, status: 'ok', link });
			continue;
		}
		const row = slugRows.get(def.slug);
		const status = !row ? 'missing' : row.archived ? 'archived' : 'taken';
		if (status === 'missing') missingCount++;
		else blockedCount++;
		group.items.push({ def, status, link: null });
	}

	const setSlugs = new Set(input.defs.map((d) => d.slug));
	const otherLinks = input.links
		.filter((l) => !setSlugs.has(l.slug))
		.sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));

	return { groups, otherLinks, missingCount, blockedCount };
}

/** Polska odmiana „link” po liczbie: 1 link, 2–4 linki, 5+ linków (12–14 linków). */
export function linksWord(n: number): string {
	if (n === 1) return 'link';
	const last = n % 10;
	const lastTwo = n % 100;
	return last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14) ? 'linki' : 'linków';
}
