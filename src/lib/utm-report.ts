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
 * | leady | linku z tym samym hostem i kampanią; potem hosta landing_url; potem linku atrybucji (link_id) |
 * | wejścia | linku z tym samym hostem i kampanią; potem hosta zdarzenia w Analytics Engine (blob1, bez „www.") |
 *
 * Pierwszy krok przy leadach i wejściach to ta sama reguła co przy kliknięciach:
 * link z serwisem A może mieć ręczny base_url na hoście B (formularz w /utm
 * pozwala nadpisać adres serwisu). Bez tego kroku kliknięcia tej kampanii
 * stałyby w tabeli A, a jej wejścia w tabeli B — jedna kampania w dwóch
 * miejscach, z czego jedno wygląda na martwe.
 *
 * Dwa serwisy na jednym hoście są po samym hoście nie do rozróżnienia: wygrywa
 * pierwszy wg sort_order (destinationForHost). Kampanie z linkami i tak trafiają
 * dobrze — przez pierwszy krok — ale wejścia z ruchu spoza generatora pójdą do
 * pierwszego z nich.
 *
 * Co nie pasuje do żadnego serwisu, trafia do grupy „Inne adresy" — nie znika.
 * Funkcje są czyste (bez bazy i sieci), żeby dało się je przetestować.
 */
import {
	destinationForHost,
	destinationForLink,
	groupByDestination,
	OTHER_GROUP_KEY,
	OTHER_GROUP_NAME,
	siteHost,
	sortDestinations,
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
	/** Link w archiwum: nie liczy się do linków ani kliknięć, ale wciąż przypisuje leady i wejścia. */
	archived?: boolean | null;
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
	/**
	 * Własne kliknięcia (/l/) z ostatnich 30 dni warszawskich — to samo okno co
	 * wejścia, więc tylko tę parę wolno zestawiać na jednym pasku. Bitly nie
	 * podaje kliknięć z podziałem na dni, więc go tu nie ma.
	 */
	clicks_30d: number;
	entries: number;
	leads: number;
	last_click_at: string | null;
	/**
	 * Kampania widoczna w ruchu albo w leadach, a w bibliotece linków (łącznie
	 * z archiwum, we wszystkich serwisach) nie ma linku z tymi trzema wartościami.
	 */
	only_in_traffic: boolean;
	/**
	 * Wiersz bez aktywnego linku w tym serwisie, choć link z tymi wartościami
	 * w bibliotece jest: nazwy serwisów, w których stoi, albo „archiwum".
	 * Null, gdy wiersz ma własne linki albo nie ma ich nigdzie.
	 */
	linked_in: string[] | null;
};

export type ReportTotals = { campaigns: number; clicks: number; clicks_30d: number; entries: number; leads: number };

export type ServiceReport<D extends GroupDestination> = DestinationGroup<D, CampaignRow> & {
	totals: ReportTotals;
};

/** Klucz łączący wiersze: te same trzy wartości, znormalizowane po obu stronach. */
export function campaignKey(source: unknown, medium: unknown, campaign: unknown): string {
	return `${source ?? ''}|${medium ?? ''}|${campaign ?? ''}`;
}

/**
 * Przypisanie leadów i wejść do serwisu, z tymi samymi linkami, z których
 * liczą się kliknięcia. Linki trzeba podać wszystkie, także zarchiwizowane:
 * lead sprzed archiwizacji nadal należy do serwisu swojego linku.
 */
export type ServiceResolver<D extends GroupDestination> = {
	/** Serwisy w kolejności sort_order — tej samej, w której szuka resolver. */
	destinations: D[];
	link(link: ReportLink): D | null;
	entry(entry: Pick<ReportEntry, 'host' | 'source' | 'medium' | 'campaign'>): D | null;
	attribution(attribution: ReportAttribution): D | null;
};

/** Brak jednoznacznego serwisu: dwa linki z tym samym hostem i kampanią w dwóch serwisach. */
const AMBIGUOUS = Symbol('ambiguous');

export function createServiceResolver<D extends GroupDestination>(
	destinations: readonly D[],
	links: readonly ReportLink[]
): ServiceResolver<D> {
	const ordered = sortDestinations(destinations);
	const forLink = (link: ReportLink) => destinationForLink(link, ordered);
	const linksById = new Map(links.map((l) => [l.id, l]));

	// (host base_url, kampania) → serwis linku. Gdy dwa linki o tym samym
	// hoście i kampanii należą do różnych serwisów, nie zgadujemy — decyduje host.
	const byHostAndKey = new Map<string, D | typeof AMBIGUOUS>();
	for (const link of links) {
		const host = siteHost(link.base_url);
		const destination = forLink(link);
		if (!host || !destination) continue;
		const k = `${host}#${campaignKey(link.utm_source, link.utm_medium, link.utm_campaign)}`;
		const seen = byHostAndKey.get(k);
		if (seen === undefined) byHostAndKey.set(k, destination);
		else if (seen !== destination) byHostAndKey.set(k, AMBIGUOUS);
	}
	const viaLink = (host: string | null | undefined, source: unknown, medium: unknown, campaign: unknown): D | null => {
		const clean = (host ?? '').trim().toLowerCase().replace(/^www\./, '');
		if (!clean) return null;
		const hit = byHostAndKey.get(`${clean}#${campaignKey(source, medium, campaign)}`);
		return hit && hit !== AMBIGUOUS ? hit : null;
	};

	return {
		destinations: ordered,
		link: forLink,
		entry: (e) => viaLink(e.host, e.source, e.medium, e.campaign) ?? destinationForHost(e.host, ordered),
		attribution: (a) => {
			const host = siteHost(a.landing_url);
			const byLinkKey = viaLink(host, a.utm_source, a.utm_medium, a.utm_campaign);
			if (byLinkKey) return byLinkKey;
			const byHost = destinationForHost(host, ordered);
			if (byHost) return byHost;
			const link = a.link_id ? linksById.get(a.link_id) : undefined;
			return link ? forLink(link) : null;
		}
	};
}

/**
 * Serwis leada (skrót do createServiceResolver dla pojedynczego wiersza):
 * najpierw link z tym samym hostem i kampanią, potem host strony, na której
 * wypełniono formularz, a na końcu link atrybucji (link_id), także z archiwum.
 */
export function destinationForAttribution<D extends GroupDestination>(
	attribution: ReportAttribution,
	destinations: readonly D[],
	links: readonly ReportLink[] = []
): D | null {
	return createServiceResolver(destinations, links).attribution(attribution);
}

function sumTotals(rows: readonly CampaignRow[]): ReportTotals {
	return {
		campaigns: new Set(rows.map((r) => r.utm_campaign)).size,
		clicks: rows.reduce((sum, r) => sum + r.clicks_total, 0),
		clicks_30d: rows.reduce((sum, r) => sum + r.clicks_30d, 0),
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
 * `links` to cała biblioteka, łącznie z archiwum (`archived: true`). Linki
 * zarchiwizowane nie tworzą wierszy i nie liczą się do kliknięć, ale
 * przypisują leady i wejścia do serwisu i decydują o fladze „spoza generatora".
 *
 * Wiersz kampanii powstaje z aktywnego linku albo z leada. Wejścia doklejają
 * się do istniejącego wiersza; nowy wiersz „tylko z ruchu" tworzą wyłącznie
 * wtedy, gdy mają nazwę kampanii — `utm_source=chatgpt.com` dokleja sam
 * asystent i to nie jest kampania.
 */
export function buildServiceReport<D extends GroupDestination>(input: {
	destinations: readonly D[];
	links: readonly ReportLink[];
	stats: ReadonlyMap<string, ReportLinkStats>;
	attributions: readonly ReportAttribution[];
	entries: readonly ReportEntry[];
	/** Własne kliknięcia z 30 dni na link (clicksByLink); brak = zero. */
	recentClicks?: ReadonlyMap<string, number>;
}): { groups: ServiceReport<D>[]; totals: ReportTotals; resolver: ServiceResolver<D> } {
	const { links, stats, attributions, entries } = input;
	const recentClicks = input.recentClicks ?? new Map<string, number>();
	const resolver = createServiceResolver(input.destinations, links);

	// Gdzie w bibliotece stoi link z danymi trzema wartościami: grupa → aktywny?
	const library = new Map<string, Map<string, { name: string; active: boolean }>>();
	for (const link of links) {
		const k = campaignKey(link.utm_source, link.utm_medium, link.utm_campaign);
		const destination = resolver.link(link);
		const groupKey = destination?.id ?? OTHER_GROUP_KEY;
		const places = library.get(k) ?? new Map<string, { name: string; active: boolean }>();
		const place = places.get(groupKey) ?? { name: destination?.name ?? OTHER_GROUP_NAME, active: false };
		place.active ||= !link.archived;
		places.set(groupKey, place);
		library.set(k, places);
	}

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
				clicks_30d: 0,
				entries: 0,
				leads: 0,
				last_click_at: null,
				only_in_traffic: true,
				linked_in: null
			};
			rows.set(k, row);
		}
		return row;
	};

	for (const link of links) {
		if (link.archived) continue;
		const row = rowFor(resolver.link(link), link.utm_source, link.utm_medium, link.utm_campaign);
		const s = stats.get(link.id);
		const own = Number(s?.clicks_total ?? 0) || 0;
		const bitly = Number(link.bitly_clicks ?? 0) || 0;
		row.links += 1;
		row.clicks_own += own;
		row.clicks_bitly += bitly;
		row.clicks_total += own + bitly;
		row.clicks_30d += recentClicks.get(link.id) ?? 0;
		row.only_in_traffic = false;
		const last = s?.last_click_at ?? null;
		if (last && (!row.last_click_at || last > row.last_click_at)) row.last_click_at = last;
	}

	for (const attribution of attributions) {
		const destination = resolver.attribution(attribution);
		rowFor(destination, attribution.utm_source, attribution.utm_medium, attribution.utm_campaign).leads += 1;
	}

	for (const entry of entries) {
		const destination = resolver.entry(entry);
		const k = `${destination?.id ?? OTHER_GROUP_KEY}#${campaignKey(entry.source, entry.medium, entry.campaign)}`;
		if (!rows.has(k) && !entry.campaign) continue;
		rowFor(destination, entry.source, entry.medium, entry.campaign).entries += entry.value;
	}

	// Flaga „spoza generatora" patrzy na całą bibliotekę, nie na jeden serwis:
	// kampania z linkiem w innym serwisie jest w generatorze, tylko gdzie indziej.
	for (const row of rows.values()) {
		if (row.links > 0) continue;
		const places = library.get(campaignKey(row.utm_source, row.utm_medium, row.utm_campaign));
		if (!places) continue;
		row.only_in_traffic = false;
		const own = row.destination?.id ?? OTHER_GROUP_KEY;
		const elsewhere = [...places].filter(([key, p]) => key !== own && p.active).map(([, p]) => p.name);
		row.linked_in = elsewhere.length ? elsewhere : ['archiwum'];
	}

	const all = [...rows.values()].sort(byTraffic);
	const groups = groupByDestination(all, resolver.destinations, (row) => row.destination).map((group) => {
		const items = group.items.map(stripDestination);
		return { ...group, items, totals: sumTotals(items) };
	});

	return { groups, totals: sumTotals(all), resolver };
}
