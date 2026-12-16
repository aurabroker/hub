import { adminClient, fetchAllRows } from '$lib/server/supabase';
import { AnalyticsConfigError, loadCampaignEntriesByHost, windows } from '$lib/server/analytics';
import { clicksErrorMessage, loadRecentClicks } from '$lib/server/utm-clicks';
import {
	destinationAnchor,
	destinationColors,
	OTHER_GROUP_COLOR,
	OTHER_GROUP_KEY,
	OTHER_GROUP_NAME,
	siteHost,
	type GroupDestination
} from '$lib/utm';
import { CHART_DAYS, clicksByLink, countedClicks, dailyClicks } from '$lib/utm-charts';
import {
	buildServiceReport,
	type ReportAttribution,
	type ReportLink,
	type ReportLinkStats
} from '$lib/utm-report';
import type { PageServerLoad } from './$types';

type UtmDestinationRow = GroupDestination & { code: string; sort_order: number };

type RecentAttribution = ReportAttribution & {
	id: string;
	email: string | null;
	company_id: number | null;
	created_at: string;
};

/**
 * Skuteczność kampanii, zestawienie trzech różnych liczników — osobna tabela
 * dla każdego serwisu (domeny). Przypisanie do serwisu: `buildServiceReport`
 * w `src/lib/utm-report.ts`.
 *
 * | Licznik | Co znaczy | Skąd |
 * |---|---|---|
 * | kliknięcia własne | ktoś kliknął krótki link `/l/{slug}` | `utm_clicks` |
 * | kliknięcia Bitly | ktoś kliknął skrót bit.ly | API Bitly, pobierane ręcznie |
 * | wejścia | strona z parametrami `utm_*` faktycznie się otworzyła | Analytics Engine |
 *
 * Trzeci licznik jest tu dlatego, że bez niego raport kłamał przez przemilczenie.
 * Kampania, w której do reklamy wkleiono pełny adres z `utm_*` zamiast krótkiego
 * linku, ma zero kliknięć i wygląda na martwą — a w panelu analityki widać jej
 * ruch. Zero w tej kolumnie znaczy „nikt nie przeszedł przez nasz przekierownik",
 * a nie „nikt nie wszedł na stronę".
 */

/**
 * Okno dla wejść. Analytics Engine trzyma dane trzy miesiące, ale kolumna
 * z innym oknem niż reszta tabeli myli, więc bierzemy 30 dni i mówimy o tym
 * wprost w nagłówku kolumny.
 */
const ENTRIES_RANGE = '30d';

export const load: PageServerLoad = async () => {
	const db = adminClient();

	// Pełne listy przez fetchAllRows: PostgREST po cichu tnie odpowiedź do 1000
	// wierszy, a raport sumuje wszystko (README, „Limity i pułapki").
	const [destinations, links, stats, attributions, { data: recent }, entries, clicks] = await Promise.all([
		// Wszystkie serwisy, także wyłączone — kampania wyłączonego serwisu nadal
		// należy do niego, a nie do „Inne adresy".
		fetchAllRows<UtmDestinationRow>(
			(from, to) =>
				db
					.from('utm_destinations')
					.select('id, code, name, base_url, sort_order')
					// Ta sama kolejność co w /utm: przy dwóch serwisach na jednym
					// hoście wygrywa pierwszy (buildServiceReport i tak sortuje).
					.order('sort_order')
					.order('id')
					.range(from, to),
			'utm_destinations'
		),
		// Cała biblioteka, z archiwum: zarchiwizowane linki nie liczą się do
		// kliknięć (pomija je buildServiceReport), ale lead z link_id albo wejście
		// sprzed archiwizacji nadal należą do serwisu swojego linku.
		fetchAllRows<ReportLink>(
			(from, to) =>
				db
					.from('utm_links')
					.select('id, destination_id, base_url, utm_source, utm_medium, utm_campaign, bitly_clicks, archived')
					.order('id')
					.range(from, to),
			'utm_links'
		),
		fetchAllRows<ReportLinkStats & { link_id: string }>(
			(from, to) =>
				db.from('utm_link_stats').select('link_id, clicks_total, last_click_at').order('link_id').range(from, to),
			'utm_link_stats'
		),
		fetchAllRows<ReportAttribution>(
			(from, to) =>
				db
					.from('utm_attributions')
					.select('utm_source, utm_medium, utm_campaign, landing_url, link_id')
					.order('id')
					.range(from, to),
			'utm_attributions'
		),
		db
			.from('utm_attributions')
			.select('id, email, company_id, utm_source, utm_medium, utm_campaign, landing_url, link_id, created_at')
			.order('created_at', { ascending: false })
			.limit(50),
		// Analityka bywa nieskonfigurowana (brak CF_ACCOUNT_ID / ANALYTICS_TOKEN)
		// albo chwilowo niedostępna. Raport o kliknięciach ma się wtedy pokazać
		// bez tej jednej kolumny, a nie wysypać całą stronę.
		loadCampaignEntriesByHost(windows(ENTRIES_RANGE).current).catch((e) =>
			e instanceof Error ? e : new Error(String(e))
		),
		// Wykres dzienny jest dodatkiem: jego błąd ma zostawić raport na miejscu.
		loadRecentClicks(db).catch((e) => new Error(clicksErrorMessage(e)))
	]);

	const entriesError =
		entries instanceof Error
			? entries instanceof AnalyticsConfigError
				? entries.message
				: `Nie udało się pobrać wejść z Analytics Engine. ${entries.message}`
			: null;

	// Kliknięcia z 30 dni: tylko linki spoza archiwum (countedClicks) — ta sama
	// reguła co w kolumnie kliknięć od początku, w generatorze i na zakładce Utraty.
	const linksById = new Map(links.map((l) => [l.id, l]));
	const counted = clicks instanceof Error ? null : countedClicks(clicks, linksById);

	const report = buildServiceReport({
		destinations,
		links,
		stats: new Map(stats.map((s) => [s.link_id, s])),
		attributions,
		entries: entries instanceof Error ? [] : entries,
		// Pasek „kliknięcia → wejścia" zestawia dwa liczniki z tego samego okna.
		recentClicks: clicksByLink((counted ?? []).map(({ click }) => click))
	});

	const colors = destinationColors(report.resolver.destinations);

	// Serwis przy każdym ostatnim leadzie — ten sam resolver co w tabelach kampanii.
	const groupByKey = new Map(report.groups.map((g) => [g.key, g]));
	const recentRows = ((recent ?? []) as RecentAttribution[]).map((row) => {
		const destination = report.resolver.attribution(row);
		const group = groupByKey.get(destination?.id ?? OTHER_GROUP_KEY);
		return {
			...row,
			service: destination?.name ?? OTHER_GROUP_NAME,
			service_host: destination ? siteHost(destination.base_url) : null,
			service_anchor: group?.anchor ?? null,
			service_color: group?.color ?? (destination ? colors.get(destination.id) : null) ?? OTHER_GROUP_COLOR
		};
	});

	// Kliknięcia dziennie w kolorach serwisów. Serwis kliknięcia = serwis jego
	// linku, tą samą regułą co kolumna kliknięć (resolver.link).
	const daily =
		counted === null
			? null
			: dailyClicks({
					clicks: counted,
					at: ({ click }) => click.clicked_at,
					keyOf: ({ link }) => report.resolver.link(link)?.id ?? OTHER_GROUP_KEY,
					series: [
						...report.resolver.destinations.map((d) => ({
							key: d.id,
							name: d.name,
							color: colors.get(d.id) ?? OTHER_GROUP_COLOR,
							anchor: destinationAnchor(d)
						})),
						{ key: OTHER_GROUP_KEY, name: OTHER_GROUP_NAME, color: OTHER_GROUP_COLOR, anchor: `serwis-${OTHER_GROUP_KEY}` }
					]
				});

	return {
		daily,
		dailyError: clicks instanceof Error ? clicks.message : null,
		chartDays: CHART_DAYS,
		groups: report.groups.map(({ destination, ...group }) => {
			void destination;
			return group;
		}),
		recent: recentRows,
		entriesError,
		entriesRangeLabel: '30 dni',
		totals: { ...report.totals, attributions: attributions.length }
	};
};
