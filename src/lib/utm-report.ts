/**
 * Raport UTM w podziale na serwisy: jedna tabela kampanii na każdą domenę.
 *
 * Widok `utm_campaign_performance` sumuje kampanie ze wszystkich serwisów naraz
 * (nie ma w nim serwisu), więc ta sama kampania na utratadochodu.pl i na
 * rozwod.waw.pl zlewała się w jeden wiersz. Tu składamy to samo w kodzie, z
 * serwisem w kluczu:
 *
 * | Licznik | Serwis z… |
 * |---|---|
 * | linki, kliknięcia własne i Bitly | linku: destination_id, potem host base_url (destinationForLink) |
 * | leady | hosta landing_url; bez dopasowania — z linku atrybucji (link_id) |
 * | wejścia | hosta zdarzenia w Analytics Engine (blob1, już bez „www.") |
 *
 * Co nie pasuje do żadnego serwisu, trafia do grupy „Inne adresy" — nie znika.
 * Funkcje są czyste (bez bazy i sieci), żeby dało się je przetestować.
 */
import {
	destinationForHost,
	destinationForLink,
	groupByDestination,
	OTHER_GROUP_KEY,
	siteHost,
	type DestinationGroup,
	type GroupDestination
} from '$lib/utm';

export type ReportLink = {
	id: string;
	destination_id?: string | null;
	base_url?: string | null;
	utm_source?: string | null;
	utm_medium?: string | null;
	utm_campaign?: string | null;
	bitly_clicks?: number | null;
};

export type ReportLinkStats = { clicks_total?: number | string | null; last_click_at?: string | null };

export type ReportAttribution = {
	utm_source?: string | null;
	utm_medium?: string | null;
	utm_campaign?: string | null;
	landing_url?: string | null;
	link_id?: string | null;
};

/** Wejścia z Analytics Engine: host, trzy parametry i suma ważona _sample_interval. */
export type ReportEntry = { host: string; source: string; medium: string; campaign: string; value: number };

export type CampaignRow = {
	utm_campaign: string | null;
	utm_source: string | null;
	utm_medium: string | null;
	links: number;
	clicks_own: number;
	clicks_bitly: number;
	clicks_total: number;
	entries: number;
	leads: number;
	last_click_at: string | null;
	/** Kampania widoczna w ruchu albo w leadach, ale bez linku w generatorze. */
	only_in_traffic: boolean;
};

export type ReportTotals = { campaigns: number; clicks: number; entries: number; leads: number };

export type ServiceReport<D extends GroupDestination> = DestinationGroup<D, CampaignRow> & {
	totals: ReportTotals;
};

/** Klucz łączący wiersze: te same trzy wartości, znormalizowane po obu stronach. */
export function campaignKey(source: unknown, medium: unknown, campaign: unknown): string {
	return `${source ?? ''}|${medium ?? ''}|${campaign ?? ''}`;
}

/**
 * Serwis leada: najpierw host strony, na której wypełniono formularz. Gdy host
 * nie należy do żadnego serwisu (albo landing_url jest pusty), a atrybucja
 * wskazuje link z biblioteki — serwis tego linku.
 */
export function destinationForAttribution<D extends GroupDestination>(
	attribution: ReportAttribution,
	destinations: readonly D[],
	linksById?: ReadonlyMap<string, ReportLink>
): D | null {
	const byHost = destinationForHost(siteHost(attribution.landing_url), destinations);
	if (byHost) return byHost;
	const link = attribution.link_id ? linksById?.get(attribution.link_id) : undefined;
	return link ? destinationForLink(link, destinations) : null;
}

function sumTotals(rows: readonly CampaignRow[]): ReportTotals {
	return {
		campaigns: new Set(rows.map((r) => r.utm_campaign)).size,
		clicks: rows.reduce((sum, r) => sum + r.clicks_total, 0),
		entries: rows.reduce((sum, r) => sum + r.entries, 0),
		leads: rows.reduce((sum, r) => sum + r.leads, 0)
	};
}

/** Wiersz bez pomocniczego pola serwisu — serwis niesie nagłówek grupy. */
function stripDestination(row: CampaignRow & { destination: unknown }): CampaignRow {
	const { destination, ...rest } = row;
	void destination;
	return rest;
}

/** Kolejność wierszy: najwięcej ruchu (kliknięcia + wejścia) na górze, potem leady, potem nazwa. */
function byTraffic(a: CampaignRow, b: CampaignRow): number {
	return (
		b.clicks_total + b.entries - (a.clicks_total + a.entries) ||
		b.leads - a.leads ||
		(a.utm_campaign ?? '').localeCompare(b.utm_campaign ?? '', 'pl')
	);
}

/**
 * Składa raport kampanii w grupach serwisów.
 *
 * Wiersz kampanii powstaje z linku (nieaktywne linki wołający ma odfiltrować)
 * albo z leada. Wejścia doklejają się do istniejącego wiersza; nowy wiersz
 * „tylko z ruchu" tworzą wyłącznie wtedy, gdy mają nazwę kampanii —
 * `utm_source=chatgpt.com` dokleja sam asystent i to nie jest kampania.
 */
export function buildServiceReport<D extends GroupDestination>(input: {
	destinations: readonly D[];
	links: readonly ReportLink[];
	stats: ReadonlyMap<string, ReportLinkStats>;
	attributions: readonly ReportAttribution[];
	entries: readonly ReportEntry[];
}): { groups: ServiceReport<D>[]; totals: ReportTotals } {
	const { destinations, links, stats, attributions, entries } = input;
	const linksById = new Map(links.map((l) => [l.id, l]));

	type Acc = CampaignRow & { destination: D | null };
	const rows = new Map<string, Acc>();

	const rowFor = (destination: D | null, source: unknown, medium: unknown, campaign: unknown): Acc => {
		const k = `${destination?.id ?? OTHER_GROUP_KEY}#${campaignKey(source, medium, campaign)}`;
		let row = rows.get(k);
		if (!row) {
			row = {
				destination,
				utm_source: (source as string) || null,
				utm_medium: (medium as string) || null,
				utm_campaign: (campaign as string) || null,
				links: 0,
				clicks_own: 0,
				clicks_bitly: 0,
				clicks_total: 0,
				entries: 0,
				leads: 0,
				last_click_at: null,
				only_in_traffic: true
			};
			rows.set(k, row);
		}
		return row;
	};

	for (const link of links) {
		const row = rowFor(destinationForLink(link, destinations), link.utm_source, link.utm_medium, link.utm_campaign);
		const s = stats.get(link.id);
		const own = Number(s?.clicks_total ?? 0) || 0;
		const bitly = Number(link.bitly_clicks ?? 0) || 0;
		row.links += 1;
		row.clicks_own += own;
		row.clicks_bitly += bitly;
		row.clicks_total += own + bitly;
		row.only_in_traffic = false;
		const last = s?.last_click_at ?? null;
		if (last && (!row.last_click_at || last > row.last_click_at)) row.last_click_at = last;
	}

	for (const attribution of attributions) {
		const destination = destinationForAttribution(attribution, destinations, linksById);
		rowFor(destination, attribution.utm_source, attribution.utm_medium, attribution.utm_campaign).leads += 1;
	}

	for (const entry of entries) {
		const destination = destinationForHost(entry.host, destinations);
		const k = `${destination?.id ?? OTHER_GROUP_KEY}#${campaignKey(entry.source, entry.medium, entry.campaign)}`;
		if (!rows.has(k) && !entry.campaign) continue;
		rowFor(destination, entry.source, entry.medium, entry.campaign).entries += entry.value;
	}

	const all = [...rows.values()].sort(byTraffic);
	const groups = groupByDestination(all, destinations, (row) => row.destination).map((group) => {
		const items = group.items.map(stripDestination);
		return { ...group, items, totals: sumTotals(items) };
	});

	return { groups, totals: sumTotals(all) };
}
