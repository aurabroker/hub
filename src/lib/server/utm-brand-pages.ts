import type { SupabaseClient } from '@supabase/supabase-js';
import { humanizeSlug } from '$lib/server/site-list';
import { shortLinkFor } from '$lib/server/utm';
import { violates } from '$lib/server/utm-brand';
import { buildUtmUrl, destinationForLink, normalizeUtmParts, type ShortBaseDestination } from '$lib/utm';
import {
	PAGE_CAMPAIGN,
	PAGE_LINK_NOTES,
	cleanPageTitle,
	linkPagePath,
	pageChannel,
	pageContent,
	pageContentFull,
	pageSlugCandidates,
	parsePageUrl,
	type PageChannel,
	type PageLinkResult
} from '$lib/utm-brand-pages';

/**
 * Krótki link do strony auraconsulting.pl w danym kanale — tworzony na
 * żądanie przyciskiem kanału na /utm/auraconsulting. Idempotentny: gdy
 * strona ma już aktywny link w tym kanale, zwraca go zamiast tworzyć drugi.
 *
 * Wiersz powstaje tak jak w generatorze i w „Utwórz brakujące”, ze slugiem
 * `ac-li-{końcówka}` / `ac-em-{końcówka}` (przy kolizji `-2` … `-9`).
 */

export type CreatePageLinkResult =
	| { ok: true; pageLink: PageLinkResult }
	| { ok: false; status: 400 | 409 | 500; error: string };

type Destination = ShortBaseDestination & { code: string };

type ExistingLink = {
	id: string;
	slug: string;
	base_url: string | null;
	destination_id: string | null;
	short_url_external: string | null;
	utm_content: string | null;
	archived: boolean | null;
	created_at: string;
};

const EXISTING_COLUMNS = 'id, slug, base_url, destination_id, short_url_external, utm_content, archived, created_at';

const newestFirst = (a: ExistingLink, b: ExistingLink) =>
	a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0;

export async function createPageLink(
	db: SupabaseClient,
	opts: {
		/** Pole `url` formularza — adres strony. */
		url: unknown;
		/** Pole `channel` formularza — klucz kanału (`li`, `em`). */
		channel: unknown;
		/** Pole `title` formularza — tytuł z listy stron (może być puste). */
		title: unknown;
		destinationCode: string;
		userId: string | null;
		/** Origin żądania — baza krótkiego adresu, gdy serwis nie ma short_base. */
		origin: string;
		/**
		 * Slugi zestawu marki (`ac-li-post` …). Link strony nigdy ich nie bierze,
		 * nawet zanim „Utwórz brakujące” je założy — inaczej strona /wiedza/post/
		 * zajęłaby na stałe końcówkę pozycji zestawu.
		 */
		reservedSlugs?: readonly string[];
	}
): Promise<CreatePageLinkResult> {
	const page = parsePageUrl(typeof opts.url === 'string' ? opts.url : '');
	if (!page.ok) return { ok: false, status: 400, error: page.error };
	const channel = pageChannel(typeof opts.channel === 'string' ? opts.channel : '');
	if (!channel) return { ok: false, status: 400, error: 'Nieznany kanał linku.' };
	// parsePageUrl wymaga litery albo cyfry w każdym segmencie, więc to zapora
	// na przyszłość: pusta końcówka to nie „zajęta przez inną stronę”.
	if (!pageContent(page.path)) {
		return { ok: false, status: 400, error: 'Z tego adresu nie da się zrobić końcówki linku — zrób link w generatorze.' };
	}

	// Wszystkie serwisy, nie tylko docelowy: link ręczny (bez destination_id)
	// przypisujemy po hoście tak jak w load — destinationForLink.
	const { data: destRows, error: destError } = await db.from('utm_destinations').select('*');
	if (destError) return { ok: false, status: 500, error: destError.message };
	const destinations = (destRows ?? []) as Destination[];
	const destination = destinations.find((d) => d.code === opts.destinationCode);
	if (!destination) {
		return { ok: false, status: 500, error: `Nie znaleziono serwisu „${opts.destinationCode}” w słownikach` };
	}

	const found = (link: ExistingLink): PageLinkResult => ({
		url: page.url,
		channel: channel.key,
		short: shortLinkFor(link, destinations, opts.origin).copy_short,
		slug: link.slug,
		created: false
	});

	// Linki serwisu w tym kanale i kampanii — także zarchiwizowane: blokują
	// odtworzenie i mówią, czy końcówka ma już link do innej strony.
	const { data: channelRows, error: channelError } = await db
		.from('utm_links')
		.select(EXISTING_COLUMNS)
		.eq('utm_source', channel.source)
		.eq('utm_medium', channel.medium)
		.eq('utm_campaign', PAGE_CAMPAIGN)
		.or(`destination_id.eq.${destination.id},destination_id.is.null`);
	if (channelError) return { ok: false, status: 500, error: channelError.message };
	const links = ((channelRows ?? []) as ExistingLink[])
		.filter((l) => destinationForLink(l, destinations)?.id === destination.id)
		.sort(newestFirst);

	const samePage = links.filter((l) => linkPagePath(l.base_url) === page.path);
	const active = samePage.find((l) => !l.archived);
	if (active) return { ok: true, pageLink: found(active) };

	/** Czy ta wartość utm_content ma już link prowadzący na inną stronę. */
	const usedElsewhere = (content: string) =>
		links.some((l) => (l.utm_content ?? '') === content && linkPagePath(l.base_url) !== page.path);

	const contents = [pageContent(page.path), pageContentFull(page.path)].filter(
		(c, i, all) => c && all.indexOf(c) === i
	);
	const usable = contents.filter((c) => !usedElsewhere(c));
	if (!usable.length) {
		return {
			ok: false,
			status: 409,
			error: 'Ten komplet parametrów UTM ma już link do innej strony — zrób link do tej strony w generatorze.'
		};
	}

	const title = cleanPageTitle(typeof opts.title === 'string' ? opts.title : '') || humanizeSlug(page.path);
	for (const content of usable) {
		if (samePage.some((l) => l.archived && (l.utm_content ?? '') === content)) {
			return {
				ok: false,
				status: 409,
				error: `Link ${channel.label} do tej strony jest zarchiwizowany — przywróć go w archiwum generatora (/utm, „Archiwum”).`
			};
		}
		const outcome = await insertPageLink(db, {
			destination,
			channel,
			content,
			url: page.url,
			title,
			userId: opts.userId,
			reservedSlugs: opts.reservedSlugs ?? []
		});
		if (outcome.kind === 'created') {
			const link = {
				slug: outcome.slug,
				destination_id: destination.id,
				base_url: page.url,
				short_url_external: null
			};
			return {
				ok: true,
				pageLink: {
					url: page.url,
					channel: channel.key,
					short: shortLinkFor(link, destinations, opts.origin).copy_short,
					slug: outcome.slug,
					created: true
				}
			};
		}
		if (outcome.kind === 'error') return { ok: false, status: outcome.status, error: outcome.error };

		// Komplet parametrów zajęty (więz utm_links_params_uniq) — ktoś utworzył
		// link w międzyczasie albo ma go link spoza zapytania wyżej. Ten sam
		// komplet dla tej strony to nasz link; dla innej — próbujemy treści
		// z całej ścieżki.
		const { data: twins, error: twinError } = await db
			.from('utm_links')
			.select(EXISTING_COLUMNS)
			.eq('destination_id', destination.id)
			.eq('utm_source', channel.source)
			.eq('utm_medium', channel.medium)
			.eq('utm_campaign', PAGE_CAMPAIGN)
			.eq('utm_content', content)
			.eq('archived', false)
			.limit(1);
		if (twinError) return { ok: false, status: 500, error: twinError.message };
		const twin = ((twins ?? []) as ExistingLink[])[0];
		if (twin && linkPagePath(twin.base_url) === page.path) return { ok: true, pageLink: found(twin) };
	}
	return {
		ok: false,
		status: 409,
		error: 'Taki komplet parametrów UTM ma już inny link — znajdziesz go w pozostałych linkach.'
	};
}

type InsertOutcome =
	| { kind: 'created'; slug: string }
	| { kind: 'params-taken' }
	| { kind: 'error'; status: 409 | 500; error: string };

/** Wstawia link z pierwszym wolnym slugiem z listy kandydatów (bez sufiksu, potem -2 … -9). */
async function insertPageLink(
	db: SupabaseClient,
	opts: {
		destination: Destination;
		channel: PageChannel;
		content: string;
		url: string;
		title: string;
		userId: string | null;
		reservedSlugs: readonly string[];
	}
): Promise<InsertOutcome> {
	const candidates = pageSlugCandidates(opts.channel.slugPrefix, opts.content);
	// Slugi zajęte przez dowolny link — także zarchiwizowany i innego serwisu —
	// oraz zarezerwowane dla zestawu marki, choćby jeszcze nie istniały.
	const { data: takenRows, error: takenError } = await db.from('utm_links').select('slug').in('slug', candidates);
	if (takenError) return { kind: 'error', status: 500, error: takenError.message };
	const taken = new Set([...opts.reservedSlugs, ...(takenRows ?? []).map((r) => r.slug as string)]);

	const parts = {
		source: opts.channel.source,
		medium: opts.channel.medium,
		campaign: PAGE_CAMPAIGN,
		content: opts.content
	};
	const n = normalizeUtmParts(parts);
	for (const slug of candidates) {
		if (taken.has(slug)) continue;
		const { error } = await db.from('utm_links').insert({
			label: `AC — ${opts.channel.label}: ${opts.title}`,
			destination_id: opts.destination.id,
			base_url: opts.url,
			utm_source: n.source,
			utm_medium: n.medium,
			utm_campaign: n.campaign,
			utm_content: n.content,
			utm_term: n.term,
			extra_params: n.extra,
			final_url: buildUtmUrl(opts.url, parts),
			category_id: null,
			notes: PAGE_LINK_NOTES,
			created_by: opts.userId,
			slug
		});
		if (!error) return { kind: 'created', slug };
		// Slug zajęty w międzyczasie — następny kandydat.
		if (violates(error, 'utm_links_slug_key')) continue;
		if (violates(error, 'utm_links_params_uniq')) return { kind: 'params-taken' };
		return { kind: 'error', status: 500, error: error.message ?? 'nieznany błąd' };
	}
	return {
		kind: 'error',
		status: 409,
		error: `Końcówki ${candidates[0]} … ${candidates[candidates.length - 1]} są zajęte — zrób link w generatorze.`
	};
}
