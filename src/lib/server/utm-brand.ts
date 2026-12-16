import type { SupabaseClient } from '@supabase/supabase-js';
import { buildUtmUrl, normalizeUtmParts } from '$lib/utm';
import {
	BRAND_SET_NOTES,
	brandLinkLabel,
	type BrandLinkDef
} from '$lib/utm-brand-set';

/**
 * Tworzenie brakujących linków zestawu marki (/utm/utrata). Wiersz powstaje
 * tak samo jak w akcji `create` generatora, ale ze stałym slugiem z definicji
 * — nigdy losowym: adres z zestawu ma być ten sam w bio, w relacji i na ulotce.
 */

type PostgrestErrorLike = { code?: string; message?: string; details?: string };

function violates(error: PostgrestErrorLike, constraint: string): boolean {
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
			/** Slug zajęty przez aktywny link (innego serwisu albo dodany w międzyczasie). */
			taken: string[];
			/** Taki komplet utm_* ma już inny link serwisu (więz utm_links_params_uniq). */
			duplicateParams: string[];
			failed: { slug: string; error: string }[];
	  };

export async function createMissingBrandLinks(
	db: SupabaseClient,
	opts: { defs: readonly BrandLinkDef[]; destinationCode: string; userId: string | null }
): Promise<CreateMissingResult> {
	const { data: destination, error: destError } = await db
		.from('utm_destinations')
		.select('id, base_url')
		.eq('code', opts.destinationCode)
		.maybeSingle();
	if (destError) return { ok: false, error: destError.message };
	if (!destination) {
		return { ok: false, error: `Nie znaleziono serwisu „${opts.destinationCode}” w słownikach` };
	}

	// Także linki zarchiwizowane: ich slugi nie wracają do obiegu.
	const slugs = opts.defs.map((d) => d.slug);
	const { data: existing, error: existingError } = await db
		.from('utm_links')
		.select('slug, archived')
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
	const known = new Map((existing ?? []).map((r) => [r.slug as string, Boolean(r.archived)]));

	const baseUrl = destination.base_url as string;
	for (const def of opts.defs) {
		if (known.has(def.slug)) {
			if (known.get(def.slug)) result.archived.push(def.slug);
			continue;
		}

		const parts = { source: def.source, medium: def.medium, campaign: def.campaign };
		const n = normalizeUtmParts(parts);
		const { error } = await db.from('utm_links').insert({
			label: brandLinkLabel(def),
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
			notes: BRAND_SET_NOTES,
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
