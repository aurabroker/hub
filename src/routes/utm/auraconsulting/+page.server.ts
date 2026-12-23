import { fail } from '@sveltejs/kit';
import { loadAuraConsultingPages, pageRows } from '$lib/server/site-pages';
import { adminClient } from '$lib/server/supabase';
import { createMissingBrandLinks } from '$lib/server/utm-brand';
import { createMissingMessage, loadBrandPage } from '$lib/server/utm-brand-page';
import { createPageLink } from '$lib/server/utm-brand-pages';
import {
	AURACONSULTING_BASE_URL,
	AURACONSULTING_DESTINATION_CODE,
	AURACONSULTING_LINKS,
	AURACONSULTING_SET_NOTES
} from '$lib/utm-brand-set';
import { linkPagePath, pageLinkChannel, type PageLink } from '$lib/utm-brand-pages';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, fetch }) => {
	// Strony z mapy strony auraconsulting.pl — jak artykuły na /utm/utrata:
	// startują od razu, a strona na nie nie czeka (obietnica dosyłana
	// strumieniem). Loader nie rzuca, ma wspólny limit czasu i godzinny cache.
	const sitePages = loadAuraConsultingPages({ fetch });

	const { data, claimed } = await loadBrandPage(
		{ url },
		{
			destinationCode: AURACONSULTING_DESTINATION_CODE,
			defs: AURACONSULTING_LINKS,
			// Link strony: kanał z listy (LinkedIn, E-mail), kampania `wiedza`
			// i adres strony z listy. Trafia do wiersza strony, nie do „Pozostałych”.
			claim: (link) => {
				const channel = pageLinkChannel(link);
				const path = channel ? linkPagePath(link.base_url) : null;
				return channel && path ? { key: `${channel} ${path}`, channel, path } : null;
			}
		}
	);
	const pageLinks: PageLink[] = claimed.map(({ path, channel, row, older }) => ({ path, channel, link: row, older }));

	return {
		...data,
		/**
		 * Istniejące linki stron (najnowszy na stronę i kanał, starsze w `older`
		 * do sumy kliknięć) — także do pola „Strona spoza listy”.
		 */
		pageLinks,
		/**
		 * Wiersze „Stron i artykułów”: strony z mapy z przypiętymi linkami.
		 * Obietnica, nie wartość — dosyłana strumieniem, patrz wyżej.
		 */
		pages: pageRows(sitePages, pageLinks)
	};
};

export const actions: Actions = {
	/** Brakujące pozycje zestawu marki — jak na /utm/utrata, z adresem na www. */
	createMissing: async ({ locals }) => {
		const result = await createMissingBrandLinks(adminClient(), {
			defs: AURACONSULTING_LINKS,
			destinationCode: AURACONSULTING_DESTINATION_CODE,
			userId: locals.user?.id ?? null,
			labelPrefix: 'AC',
			notes: AURACONSULTING_SET_NOTES,
			baseUrl: AURACONSULTING_BASE_URL
		});
		const message = createMissingMessage(result);
		return message.ok ? message.data : fail(500, { error: message.error });
	},

	/**
	 * Krótki link do strony w kanale (LinkedIn, E-mail). Istniejący zwraca bez
	 * tworzenia; strona po odpowiedzi odświeża dane i kopiuje adres.
	 */
	createPageLink: async ({ request, locals, url }) => {
		const form = await request.formData();
		const result = await createPageLink(adminClient(), {
			url: form.get('url'),
			channel: form.get('channel'),
			title: form.get('title'),
			destinationCode: AURACONSULTING_DESTINATION_CODE,
			userId: locals.user?.id ?? null,
			origin: url.origin,
			reservedSlugs: AURACONSULTING_LINKS.map((d) => d.slug)
		});
		if (!result.ok) return fail(result.status, { error: result.error });
		return { pageLink: result.pageLink };
	}
};
