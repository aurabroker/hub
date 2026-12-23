import { fail } from '@sveltejs/kit';
import { loadBlogArticles } from '$lib/server/blog-articles';
import { adminClient } from '$lib/server/supabase';
import { createMissingBrandLinks } from '$lib/server/utm-brand';
import { createMissingMessage, loadBrandPage } from '$lib/server/utm-brand-page';
import { UTRATA_DESTINATION_CODE, UTRATA_LINKS } from '$lib/utm-brand-set';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, fetch }) => {
	// Artykuły z mapy strony utratadochodu.pl. Startują od razu, ale strona na
	// nie NIE czeka: obietnicę oddajemy nieczekaną, a SvelteKit dosyła wynik
	// strumieniem — przy wolnym albo leżącym blogu zakładka rysuje się od razu,
	// a grupa „Artykuły z bloga” pokazuje „wczytuję…”. loadBlogArticles nie
	// rzuca (przy awarii pusta lista i komunikat), ma wspólny limit czasu
	// i godzinny cache.
	const blog = loadBlogArticles({ fetch });

	const { data } = await loadBrandPage({ url }, {
		destinationCode: UTRATA_DESTINATION_CODE,
		defs: UTRATA_LINKS
	});

	return {
		...data,
		/**
		 * Artykuły bloga do grupy „Artykuły z bloga” (linki z prefiksem kanału).
		 * Obietnica, nie wartość — dosyłana strumieniem, patrz wyżej.
		 */
		blog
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
		const message = createMissingMessage(result);
		return message.ok ? message.data : fail(500, { error: message.error });
	}
};
