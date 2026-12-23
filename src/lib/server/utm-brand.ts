import type { SupabaseClient } from '@supabase/supabase-js';
import { buildUtmUrl, destinationForLink, normalizeUtmParts } from '$lib/utm';
import {
	BRAND_SET_NOTES,
	brandLinkLabel,
	type BrandLinkDef
} from '$lib/utm-brand-set';

/**
 * Tworzenie brakujących linków zestawu marki (/utm/utrata, /utm/auraconsulting).
 * Wiersz powstaje tak samo jak w akcji `create` generatora, ale ze stałym
 * slugiem z definicji — nigdy losowym: adres z zestawu ma być ten sam w bio,
 * w relacji i na ulotce.
 */

export type PostgrestErrorLike = { code?: string; message?: string; details?: string };

/** 23505 na konkretnym więzie — dwa unikalne indeksy utm_links dają ten sam kod. */
export function violates(error: PostgrestErrorLike, constraint: string): boolean {
	if (error.code !== '23505') return false;
	return `${error.message ?? ''} ${error.details ?? ''}`.includes(constraint);
}

export type CreateMissingResult =
	| { ok: false; error: string }
	| {
			ok: true;
			created: string[];
			/** Slug ma zarchiwizowany link — nie tworzymy drugiego pod tym samym adresem. */
			archived: string[];
			/** Slug zajęty przez aktywny link innego serwisu (już w bazie albo dodany w międzyczasie). */
			taken: string[];
			/** Taki komplet utm_* ma już inny link serwisu (więz utm_links_params_uniq). */
			duplicateParams: string[];
			failed: { slug: string; error: string }[];
	  };

export async function createMissingBrandLinks(
	db: SupabaseClient,
	opts: {
		defs: readonly BrandLinkDef[];
		destinationCode: string;
		userId: string | null;
		/** Prefiks nazwy linku (brandLinkLabel); domyślnie „UD”. */
		labelPrefix?: string;
		/** Notatka przy linku; domyślnie BRAND_SET_NOTES (zestaw Utraty). */
		notes?: string;
		/** Adres docelowy zamiast base_url serwisu ze słowników (np. od razu z www). */
		baseUrl?: string;
	}
): Promise<CreateMissingResult> {
	// Wszystkie serwisy, nie tylko docelowy: link ręczny (bez destination_id)
	// przypisujemy po hoście tak jak w load — destinationForLink.
	const { data: destRows, error: destError } = await db
		.from('utm_destinations')
		.select('id, code, base_url');
	if (destError) return { ok: false, error: destError.message };
	const destinations = (destRows ?? []) as { id: string; code: string; base_url: string }[];
	const destination = destinations.find((d) => d.code === opts.destinationCode);
	if (!destination) {
		return { ok: false, error: `Nie znaleziono serwisu „${opts.destinationCode}” w słownikach` };
	}

	// Także linki zarchiwizowane: ich slugi nie wracają do obiegu.
	const slugs = opts.defs.map((d) => d.slug);
	const { data: existing, error: existingError } = await db
		.from('utm_links')
		.select('slug, archived, destination_id, base_url')
		.in('slug', slugs);
	// Bez listy istniejących nie wiemy, co jest brakujące — lepiej nie tworzyć nic.
	if (existingError) return { ok: false, error: existingError.message };

	const result = {
		ok: true as const,
		created: [] as string[],
		archived: [] as string[],
		taken: [] as string[],
		duplicateParams: [] as string[],
		failed: [] as { slug: string; error: string }[]
	};
	const known = new Map(
		(existing ?? []).map((r) => [
			r.slug as string,
			{
				archived: Boolean(r.archived),
				ours: destinationForLink(r, destinations)?.id === destination.id
			}
		])
	);

	const baseUrl = opts.baseUrl ?? (destination.base_url as string);
	for (const def of opts.defs) {
		const row = known.get(def.slug);
		if (row) {
			// Istniejący link serwisu zostaje; zarchiwizowany i cudzy tylko zgłaszamy —
			// cudzy slug prowadzi do innego serwisu, więc pozycja zestawu nie działa.
			if (row.archived) result.archived.push(def.slug);
			else if (!row.ours) result.taken.push(def.slug);
			continue;
		}

		const parts = { source: def.source, medium: def.medium, campaign: def.campaign };
		const n = normalizeUtmParts(parts);
		const { error } = await db.from('utm_links').insert({
			label: brandLinkLabel(def, opts.labelPrefix),
			destination_id: destination.id,
			base_url: baseUrl,
			utm_source: n.source,
			utm_medium: n.medium,
			utm_campaign: n.campaign,
			utm_content: n.content,
			utm_term: n.term,
			extra_params: n.extra,
			final_url: buildUtmUrl(baseUrl, parts),
			category_id: null,
			notes: opts.notes ?? BRAND_SET_NOTES,
			created_by: opts.userId,
			slug: def.slug
		});

		if (!error) result.created.push(def.slug);
		else if (violates(error, 'utm_links_slug_key')) result.taken.push(def.slug);
		else if (violates(error, 'utm_links_params_uniq')) result.duplicateParams.push(def.slug);
		else result.failed.push({ slug: def.slug, error: error.message ?? 'nieznany błąd' });
	}
	return result;
}
