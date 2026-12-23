<script lang="ts">
	import BrandLinksPage from '$lib/components/brand-links/BrandLinksPage.svelte';
	import { AURACONSULTING_BRAND } from '$lib/components/brand-links/brands';
	import type { ActionData, PageServerData } from './$types';

	/** Zakładka linków marki Aura Consulting — cały widok we wspólnym komponencie. */
	let { data, form }: { data: PageServerData; form: ActionData } = $props();
</script>

<BrandLinksPage {data} {form} brand={AURACONSULTING_BRAND} />
