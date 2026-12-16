import type { SupabaseClient } from '@supabase/supabase-js';
import { fetchAllRows } from '$lib/server/supabase';
import { CHART_DAYS } from '$lib/utm-charts';
import { lastWarsawDays, warsawDayStartIso } from '$lib/warsaw';

export type RecentClick = { link_id: string; clicked_at: string };

/** Link w roli właściciela kliknięcia: serwis, kanał i archiwum. */
export type ClickLink = {
	id: string;
	destination_id: string | null;
	base_url: string | null;
	utm_source: string | null;
	utm_medium: string | null;
	archived: boolean | null;
};

/**
 * Surowe kliknięcia z ostatnich `days` dni warszawskich (od północy najstarszego
 * dnia, nie „teraz minus 30 × 24 h"), do wykresów dziennych. Tylko dwie kolumny:
 * do wykresu nie potrzeba skrótu IP ani przeglądarki.
 *
 * Pełna lista przez fetchAllRows — PostgREST po cichu tnie odpowiedź do 1000
 * wierszy (README, „Limity i pułapki"), a miesiąc kliknięć łatwo to przekroczy.
 */
export async function loadRecentClicks(
	db: SupabaseClient,
	days = CHART_DAYS,
	now = Date.now()
): Promise<RecentClick[]> {
	const since = warsawDayStartIso(lastWarsawDays(days, now)[0]) as string;
	return fetchAllRows<RecentClick>(
		(from, to) =>
			db
				.from('utm_clicks')
				.select('link_id, clicked_at')
				.gte('clicked_at', since)
				.order('id')
				.range(from, to),
		'utm_clicks'
	);
}

/**
 * Wszystkie linki (także z archiwum — `countedClicks` odsiewa je jawnie),
 * z kolumnami, po których kliknięcie trafia do serwisu i kanału.
 */
export async function loadClickLinks(db: SupabaseClient): Promise<Map<string, ClickLink>> {
	const rows = await fetchAllRows<ClickLink>(
		(from, to) =>
			db
				.from('utm_links')
				.select('id, destination_id, base_url, utm_source, utm_medium, archived')
				.order('id')
				.range(from, to),
		'utm_links'
	);
	return new Map(rows.map((l) => [l.id, l]));
}

/** Komunikat dla strony, gdy wykres nie może się wczytać — reszta strony działa dalej. */
export function clicksErrorMessage(e: unknown): string {
	return `Nie udało się wczytać kliknięć do wykresu. ${e instanceof Error ? e.message : String(e)}`;
}
