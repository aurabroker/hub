import { error, fail } from '@sveltejs/kit';
import { loadBlogArticles } from '$lib/server/blog-articles';
import { adminClient } from '$lib/server/supabase';
import { shortLinkBaseFor, shortLinkFor } from '$lib/server/utm';
import { createMissingBrandLinks } from '$lib/server/utm-brand';
import { clicksErrorMessage, loadClickLinks, loadRecentClicks } from '$lib/server/utm-clicks';
import { destinationForLink, serviceColor, type ShortBaseDestination } from '$lib/utm';
import { channelMix, clicksByLink, countedClicks } from '$lib/utm-charts';
import { UTRATA_DESTINATION_CODE, UTRATA_LINKS } from '$lib/utm-brand-set';
import { buildBrandSetView, linksWord, type BrandLinkRow } from '$lib/utm-brand-view';
import type { Actions, PageServerLoad } from './$types';

/** Górna granica linków serwisu na zakładce. Starsze są w generatorze (/utm). */
const LINK_LIMIT = 500;

const LINK_COLUMNS =
	'id, slug, label, final_url, destination_id, base_url, short_url_external, utm_source, utm_medium, utm_campaign, utm_content, created_at';

const SET_SLUGS = UTRATA_LINKS.map((d) => d.slug);

type Destination = ShortBaseDestination & { code: string; name: string };

export const load: PageServerLoad = async ({ url, fetch }) => {
	const db = adminClient();

	// Artykuły z mapy strony utratadochodu.pl. Startują od razu, ale strona na
	// nie NIE czeka: obietnicę oddajemy nieczekaną, a SvelteKit dosyła wynik
	// strumieniem — przy wolnym albo leżącym blogu zakładka rysuje się od razu,
	// a grupa „Artykuły z bloga” pokazuje „wczytuję…”. loadBlogArticles nie
	// rzuca (przy awarii pusta lista i komunikat), ma wspólny limit czasu
	// i godzinny cache.
	const blog = loadBlogArticles({ fetch });

	const [
		{ data: destinationRows, error: destinationsError },
		{ data: setSlugRows, error: setSlugsError },
		recent
	] = await Promise.all([
		// `*`, a nie lista kolumn: bez migracji short_base zapytanie o tę kolumnę
		// padłoby, a zakładka ma działać także wtedy (z adresem HUB).
		db.from('utm_destinations').select('*'),
		// Wszystkie linki o slugach zestawu — także zarchiwizowane i innych serwisów.
		db.from('utm_links').select('slug, archived').in('slug', SET_SLUGS),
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
	const destination = destinations.find((d) => d.code === UTRATA_DESTINATION_CODE) ?? null;

	let rows: BrandLinkRow[] = [];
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

		rows = links.map((link) => {
			const stats = statsById.get(link.id);
			return {
				id: link.id,
				slug: link.slug,
				label: link.label,
				final_url: link.final_url,
				utm_source: link.utm_source,
				utm_medium: link.utm_medium,
				utm_campaign: link.utm_campaign,
				utm_content: link.utm_content ?? null,
				created_at: link.created_at,
				...shortLinkFor(link, destinations, url.origin),
				clicks_7d: Number(stats?.clicks_7d ?? 0),
				clicks_total: Number(stats?.clicks_total ?? 0),
				clicks_30d: channels ? (recent30.get(link.id) ?? 0) : null
			};
		});
	}

	return {
		destination: destination
			? {
					name: destination.name,
					base_url: destination.base_url,
					short_base: destination.short_base ?? null
				}
			: null,
		/** Kolor serwisu — ten sam co w generatorze i w raporcie. */
		color: serviceColor(UTRATA_DESTINATION_CODE),
		/** Null, gdy kliknięć nie udało się wczytać (komunikat w clicksError). */
		channels,
		clicksError: recent instanceof Error ? recent.message : null,
		/**
		 * Artykuły bloga do grupy „Artykuły z bloga” (linki z prefiksem kanału).
		 * Obietnica, nie wartość — dosyłana strumieniem, patrz wyżej.
		 */
		blog,
		/** Baza krótkich adresów serwisu — do podglądu adresu brakującej pozycji. */
		shortBase: shortLinkBaseFor(destination, url.origin),
		...buildBrandSetView({
			defs: UTRATA_LINKS,
			links: rows,
			setSlugRows: (setSlugRows ?? []).map((r) => ({
				slug: r.slug as string,
				archived: Boolean(r.archived)
			}))
		})
	};
};

export const actions: Actions = {
	/**
	 * Tworzy brakujące pozycje zestawu. Idempotentna: istniejących slugów nie
	 * rusza, zarchiwizowanych nie odtwarza, przy zajętym slugu pomija pozycję
	 * zamiast losować inny — adres z zestawu ma być zawsze ten sam.
	 */
	createMissing: async ({ locals }) => {
		const result = await createMissingBrandLinks(adminClient(), {
			defs: UTRATA_LINKS,
			destinationCode: UTRATA_DESTINATION_CODE,
			userId: locals.user?.id ?? null
		});
		if (!result.ok) return fail(500, { error: result.error });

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
		if (!n && result.failed.length) return fail(500, { error: notes.join(' ') });

		return {
			success: n
				? `Utworzono ${n} ${linksWord(n)} z zestawu: ${result.created.join(', ')}`
				: notes.length
					? 'Nie utworzono żadnego linku — powód niżej'
					: 'Nie było czego tworzyć — wszystkie linki z zestawu już są',
			...(notes.length ? { warning: notes.join(' ') } : {})
		};
	}
};
