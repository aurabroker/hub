import { error } from '@sveltejs/kit';
import { adminClient } from '$lib/server/supabase';
import { shortLinkBaseFor, shortLinkFor } from '$lib/server/utm';
import { clicksErrorMessage, loadClickLinks, loadRecentClicks } from '$lib/server/utm-clicks';
import { destinationForLink, serviceColor, type ShortBaseDestination } from '$lib/utm';
import { channelMix, clicksByLink, countedClicks } from '$lib/utm-charts';
import type { BrandLinkDef } from '$lib/utm-brand-set';
import { buildBrandSetView, linksWord, type BrandLinkRow, type BrandSetView } from '$lib/utm-brand-view';
import type { CreateMissingResult } from '$lib/server/utm-brand';

/**
 * Wspólny `load` zakładek linków marki (/utm/utrata, /utm/auraconsulting):
 * serwis ze słowników, jego linki z krótkim adresem i kliknięciami, pasek
 * „Skąd kliknięcia” i zestaw marki. Zakładka dokłada swoje (artykuły bloga,
 * listę stron) w trasie.
 */

/** Górna granica linków serwisu na zakładce. Starsze są w generatorze (/utm). */
const LINK_LIMIT = 500;

const LINK_COLUMNS =
	'id, slug, label, final_url, destination_id, base_url, short_url_external, utm_source, utm_medium, utm_campaign, utm_content, created_at';

type Destination = ShortBaseDestination & { code: string; name: string };

/** Wycinek wiersza utm_links, po którym trasa rozpoznaje „swoje” linki. */
export type ClaimInput = {
	slug: string;
	base_url: string | null;
	utm_source: string;
	utm_medium: string;
	utm_campaign: string;
	utm_content: string | null;
};

export interface BrandPageConfig<C> {
	/** Kod serwisu w utm_destinations. */
	destinationCode: string;
	/** Zestaw marki (stałe slugi). */
	defs: readonly BrandLinkDef[];
	/**
	 * Link, który zakładka pokazuje gdzie indziej (np. przy stronie z mapy),
	 * a nie w „Pozostałych linkach”. `key` łączy linki jednego miejsca:
	 * najnowszy z nich jest linkiem miejsca (`row`), starsze idą do `older`
	 * (liczą się do kliknięć miejsca) — żaden nie zostaje w pozostałych.
	 */
	claim?: (link: ClaimInput) => (C & { key: string }) | null;
}

/** Linki jednego miejsca zakładki: najnowszy i starsze (od najnowszego). */
export type Claimed<C> = C & { key: string; row: BrandLinkRow; older: BrandLinkRow[] };

/** Dane wspólne obu zakładek — kształt sprzed wydzielenia (zakładka Utraty). */
export type BrandPageData = {
	destination: { name: string; base_url: string; short_base: string | null } | null;
	/** Kolor serwisu — ten sam co w generatorze i w raporcie. */
	color: string;
	/** Null, gdy kliknięć nie udało się wczytać (komunikat w clicksError). */
	channels: ReturnType<typeof channelMix> | null;
	clicksError: string | null;
	/** Baza krótkich adresów serwisu — do podglądu adresu brakującej pozycji. */
	shortBase: string;
} & BrandSetView;

export async function loadBrandPage<C = never>(
	event: { url: URL },
	config: BrandPageConfig<C>
): Promise<{ data: BrandPageData; claimed: Claimed<C>[] }> {
	const db = adminClient();
	const setSlugs = config.defs.map((d) => d.slug);

	const [
		{ data: destinationRows, error: destinationsError },
		{ data: setSlugRows, error: setSlugsError },
		recent
	] = await Promise.all([
		// `*`, a nie lista kolumn: bez migracji short_base zapytanie o tę kolumnę
		// padłoby, a zakładka ma działać także wtedy (z adresem HUB).
		db.from('utm_destinations').select('*'),
		// Wszystkie linki o slugach zestawu — także zarchiwizowane i innych serwisów.
		db.from('utm_links').select('slug, archived').in('slug', setSlugs),
		// Pasek „Skąd kliknięcia" i „30 dni" przy linkach: te same kliknięcia,
		// to samo okno (30 dni warszawskich) i ta sama reguła archiwum co
		// sparkline w generatorze i wykres w raporcie. Błąd nie wywraca zakładki.
		Promise.all([loadRecentClicks(db), loadClickLinks(db)]).catch((e) => new Error(clicksErrorMessage(e)))
	]);
	// Błąd bazy ma być błędem, a nie pustą listą: z pustych danych wyszłoby
	// „końcówka zajęta” przy każdej pozycji i zero kliknięć.
	const queryError = destinationsError ?? setSlugsError;
	if (queryError) error(500, `Nie udało się wczytać linków: ${queryError.message}`);
	const destinations = (destinationRows ?? []) as Destination[];
	const destination = destinations.find((d) => d.code === config.destinationCode) ?? null;

	let rows: BrandLinkRow[] = [];
	const claimed: Claimed<C>[] = [];
	/**
	 * Kliknięcia z 30 dni wszystkich linków serwisu spoza archiwum (nie tylko
	 * z listy poniżej) — po kanale do paska i po linku do wierszy.
	 */
	let channels: ReturnType<typeof channelMix> | null = null;
	let recent30 = new Map<string, number>();
	if (destination && !(recent instanceof Error)) {
		const [clicks, clickLinks] = recent;
		const ours = countedClicks(clicks, clickLinks).filter(
			({ link }) => destinationForLink(link, destinations)?.id === destination.id
		);
		recent30 = clicksByLink(ours.map(({ click }) => click));
		channels = channelMix(
			[...recent30].map(([id, n]) => {
				const link = clickLinks.get(id)!;
				return { source: link.utm_source, medium: link.utm_medium, clicks: n };
			})
		);
	}

	if (destination) {
		// Linki serwisu: przypisane po destination_id albo wpisane ręcznie (bez
		// destination_id) i dopasowane po hoście — jak w destinationForLink.
		const { data: candidates, error: linksError } = await db
			.from('utm_links')
			.select(LINK_COLUMNS)
			.eq('archived', false)
			.or(`destination_id.eq.${destination.id},destination_id.is.null`)
			.order('created_at', { ascending: false })
			.limit(LINK_LIMIT);
		if (linksError) error(500, `Nie udało się wczytać linków: ${linksError.message}`);
		const links = (candidates ?? []).filter(
			(link) => destinationForLink(link, destinations)?.id === destination.id
		);

		const statsById = new Map<string, Record<string, unknown>>();
		if (links.length) {
			const { data: stats, error: statsError } = await db
				.from('utm_link_stats')
				.select('link_id, clicks_total, clicks_7d')
				.in(
					'link_id',
					links.map((l) => l.id)
				);
			if (statsError) error(500, `Nie udało się wczytać kliknięć: ${statsError.message}`);
			for (const row of stats ?? []) statsById.set(row.link_id as string, row);
		}

		const all = links.map((link) => {
			const stats = statsById.get(link.id);
			const row: BrandLinkRow = {
				id: link.id,
				slug: link.slug,
				label: link.label,
				final_url: link.final_url,
				utm_source: link.utm_source,
				utm_medium: link.utm_medium,
				utm_campaign: link.utm_campaign,
				utm_content: link.utm_content ?? null,
				created_at: link.created_at,
				...shortLinkFor(link, destinations, event.url.origin),
				clicks_7d: Number(stats?.clicks_7d ?? 0),
				clicks_total: Number(stats?.clicks_total ?? 0),
				clicks_30d: channels ? (recent30.get(link.id) ?? 0) : null
			};
			return { link, row };
		});

		if (config.claim) {
			// Najnowszy link danego miejsca wygrywa — niezależnie od kolejności z bazy.
			const newestFirst = [...all].sort((a, b) =>
				a.row.created_at < b.row.created_at ? 1 : a.row.created_at > b.row.created_at ? -1 : 0
			);
			const byKey = new Map<string, Claimed<C>>();
			const claimedIds = new Set<string>();
			for (const { link, row } of newestFirst) {
				// Pozycje zestawu zawsze zostają w zestawie.
				if (setSlugs.includes(link.slug)) continue;
				const claim = config.claim(link);
				if (!claim) continue;
				claimedIds.add(row.id);
				const newest = byKey.get(claim.key);
				if (newest) {
					newest.older.push(row);
					continue;
				}
				const entry: Claimed<C> = { ...claim, row, older: [] };
				byKey.set(claim.key, entry);
				claimed.push(entry);
			}
			rows = all.filter(({ row }) => !claimedIds.has(row.id)).map(({ row }) => row);
		} else {
			rows = all.map(({ row }) => row);
		}
	}

	return {
		data: {
			destination: destination
				? {
						name: destination.name,
						base_url: destination.base_url,
						short_base: destination.short_base ?? null
					}
				: null,
			color: serviceColor(config.destinationCode),
			channels,
			clicksError: recent instanceof Error ? recent.message : null,
			shortBase: shortLinkBaseFor(destination, event.url.origin),
			...buildBrandSetView({
				defs: config.defs,
				links: rows,
				setSlugRows: (setSlugRows ?? []).map((r) => ({
					slug: r.slug as string,
					archived: Boolean(r.archived)
				}))
			})
		},
		claimed
	};
}

/**
 * Komunikat akcji „Utwórz brakujące” (wspólny dla zakładek marek). `ok: false`
 * — trasa zwraca fail(500): nic nie powstało, a był błąd zapisu albo odczytu.
 */
export function createMissingMessage(
	result: CreateMissingResult
): { ok: true; data: { success: string; warning?: string } } | { ok: false; error: string } {
	if (!result.ok) return { ok: false, error: result.error };

	const notes: string[] = [];
	if (result.archived.length) {
		notes.push(
			`Pominięto ${result.archived.join(', ')} — zarchiwizowany link; ta końcówka nie wraca do obiegu. Przywróć go w archiwum generatora.`
		);
	}
	if (result.taken.length) {
		notes.push(`Pominięto ${result.taken.join(', ')} — końcówkę zajmuje inny link.`);
	}
	if (result.duplicateParams.length) {
		notes.push(
			`Pominięto ${result.duplicateParams.join(', ')} — taki komplet parametrów UTM ma już inny link (jest w pozostałych linkach).`
		);
	}
	if (result.failed.length) {
		notes.push(`Błąd zapisu: ${result.failed.map((f) => `${f.slug} (${f.error})`).join(', ')}.`);
	}

	const n = result.created.length;
	if (!n && result.failed.length) return { ok: false, error: notes.join(' ') };

	return {
		ok: true,
		data: {
			success: n
				? `Utworzono ${n} ${linksWord(n)} z zestawu: ${result.created.join(', ')}`
				: notes.length
					? 'Nie utworzono żadnego linku — powód niżej'
					: 'Nie było czego tworzyć — wszystkie linki z zestawu już są',
			...(notes.length ? { warning: notes.join(' ') } : {})
		}
	};
}
