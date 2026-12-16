import { describe, expect, it } from 'vitest';
import { OTHER_GROUP_KEY, type GroupDestination } from './utm';
import {
	buildServiceReport,
	createServiceResolver,
	destinationForAttribution,
	type ReportAttribution,
	type ReportEntry,
	type ReportLink,
	type ReportLinkStats
} from './utm-report';

const UD = { id: 'd-ud', code: 'utratadochodu', name: 'Utrata dochodu', base_url: 'https://utratadochodu.pl', sort_order: 30 };
const ROZWOD = { id: 'd-rw', code: 'rozwod', name: 'Rozwód Warszawa', base_url: 'https://rozwod.waw.pl', sort_order: 60 };
const DESTINATIONS = [ROZWOD, UD];

const link = (id: string, over: Record<string, unknown> = {}) => ({
	id,
	destination_id: null as string | null,
	base_url: 'https://utratadochodu.pl/',
	utm_source: 'facebook',
	utm_medium: 'social',
	utm_campaign: 'wiosna',
	bitly_clicks: null as number | null,
	...over
});

const entry = (host: string, campaign: string, value: number, source = 'facebook', medium = 'social'): ReportEntry => ({
	host,
	source,
	medium,
	campaign,
	value
});

type ReportInput = {
	links?: ReportLink[];
	stats?: Map<string, ReportLinkStats>;
	attributions?: ReportAttribution[];
	entries?: ReportEntry[];
	recentClicks?: Map<string, number>;
};

function report(input: ReportInput) {
	return buildServiceReport<GroupDestination>({
		destinations: DESTINATIONS,
		links: [],
		stats: new Map(),
		attributions: [],
		entries: [],
		...input
	});
}

describe('buildServiceReport', () => {
	it('ta sama kampania w dwóch serwisach to dwa wiersze w dwóch tabelach', () => {
		const { groups } = report({
			links: [
				link('l1', { destination_id: 'd-ud' }),
				link('l2', { base_url: 'https://www.rozwod.waw.pl/kontakt' })
			],
			stats: new Map([
				['l1', { clicks_total: 5, last_click_at: '2026-12-01T10:00:00Z' }],
				['l2', { clicks_total: 2, last_click_at: null }]
			])
		});
		expect(groups.map((g) => g.name)).toEqual(['Utrata dochodu', 'Rozwód Warszawa']);
		expect(groups[0].items).toEqual([
			expect.objectContaining({ utm_campaign: 'wiosna', links: 1, clicks_own: 5, clicks_total: 5, only_in_traffic: false })
		]);
		expect(groups[1].items[0]).toMatchObject({ utm_campaign: 'wiosna', clicks_total: 2 });
	});

	it('sumuje linki tej samej kampanii w serwisie: własne, Bitly, ostatnie kliknięcie', () => {
		const { groups } = report({
			links: [link('a', { bitly_clicks: 3 }), link('b', { base_url: 'https://utratadochodu.pl/kalkulator/' })],
			stats: new Map([
				['a', { clicks_total: '4', last_click_at: '2026-12-01T10:00:00Z' }],
				['b', { clicks_total: 1, last_click_at: '2026-12-10T10:00:00Z' }]
			])
		});
		expect(groups).toHaveLength(1);
		expect(groups[0].items[0]).toMatchObject({
			links: 2,
			clicks_own: 5,
			clicks_bitly: 3,
			clicks_total: 8,
			last_click_at: '2026-12-10T10:00:00Z'
		});
	});

	it('wejścia przypisuje po hoście zdarzenia, nie po samej kampanii', () => {
		const { groups } = report({
			links: [link('a'), link('b', { base_url: 'https://rozwod.waw.pl' })],
			entries: [entry('utratadochodu.pl', 'wiosna', 40), entry('rozwod.waw.pl', 'wiosna', 7)]
		});
		const byName = Object.fromEntries(groups.map((g) => [g.name, g.items[0].entries]));
		expect(byName).toEqual({ 'Utrata dochodu': 40, 'Rozwód Warszawa': 7 });
	});

	it('kampania tylko z ruchu trafia do tabeli swojego serwisu i jest oznaczona', () => {
		const { groups } = report({
			links: [link('a')],
			entries: [entry('rozwod.waw.pl', 'google-ads-grudzien', 12, 'google', 'cpc')]
		});
		const rozwod = groups.find((g) => g.key === 'd-rw')!;
		expect(rozwod.items).toEqual([
			expect.objectContaining({
				utm_campaign: 'google-ads-grudzien',
				utm_source: 'google',
				utm_medium: 'cpc',
				links: 0,
				clicks_total: 0,
				entries: 12,
				only_in_traffic: true
			})
		]);
	});

	it('wejścia bez nazwy kampanii nie tworzą wiersza (np. utm_source=chatgpt.com)', () => {
		const { groups } = report({ entries: [entry('utratadochodu.pl', '', 9, 'chatgpt-com', '')] });
		expect(groups).toEqual([]);
	});

	it('wejścia z mierzonego hosta spoza serwisów idą do „Inne adresy"', () => {
		const { groups } = report({ entries: [entry('ergo.beautypolisa.eu', 'mailing-ergo', 3, 'newsletter', 'email')] });
		expect(groups.map((g) => g.key)).toEqual([OTHER_GROUP_KEY]);
		expect(groups[0].items[0]).toMatchObject({ utm_campaign: 'mailing-ergo', entries: 3 });
	});

	it('leady przypisuje po hoście landing_url (z www.), nieznany host → „Inne adresy"', () => {
		const { groups } = report({
			links: [link('a')],
			attributions: [
				{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: 'https://www.utratadochodu.pl/?utm_source=facebook' },
				{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: 'https://rozwod.waw.pl/' },
				{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: 'https://obca-strona.pl/' }
			]
		});
		expect(groups.map((g) => [g.key, g.items[0].leads])).toEqual([
			['d-ud', 1],
			['d-rw', 1],
			[OTHER_GROUP_KEY, 1]
		]);
	});

	it('„spoza generatora" tylko wtedy, gdy linku z tymi wartościami nie ma nigdzie w bibliotece', () => {
		const { groups } = report({
			links: [link('a')],
			attributions: [
				{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: 'https://rozwod.waw.pl/' },
				{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'lato', landing_url: 'https://rozwod.waw.pl/' }
			]
		});
		const rozwod = groups.find((g) => g.key === 'd-rw')!;
		const byCampaign = Object.fromEntries(rozwod.items.map((r) => [r.utm_campaign, [r.only_in_traffic, r.linked_in]]));
		// „wiosna" ma link — tyle że w serwisie Utrata dochodu.
		expect(byCampaign.wiosna).toEqual([false, ['Utrata dochodu']]);
		expect(byCampaign.lato).toEqual([true, null]);
		expect(groups.find((g) => g.key === 'd-ud')!.items[0]).toMatchObject({ only_in_traffic: false, linked_in: null });
	});

	it('link z serwisem A i ręcznym adresem na hoście B: kliknięcia, leady i wejścia w jednym wierszu A', () => {
		// destination_id = Utrata dochodu, a base_url na rozwod.waw.pl (formularz pozwala nadpisać adres).
		const { groups } = report({
			links: [link('x', { destination_id: 'd-ud', base_url: 'https://www.rozwod.waw.pl/kalk', utm_campaign: 'ergo' })],
			stats: new Map([['x', { clicks_total: 3 }]]),
			attributions: [{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'ergo', landing_url: 'https://rozwod.waw.pl/kalk' }],
			entries: [entry('rozwod.waw.pl', 'ergo', 5)]
		});
		expect(groups.map((g) => g.key)).toEqual(['d-ud']);
		expect(groups[0].items).toEqual([
			expect.objectContaining({ utm_campaign: 'ergo', links: 1, clicks_total: 3, leads: 1, entries: 5, only_in_traffic: false })
		]);
	});

	it('to samo z hostem spoza serwisów (go.auraexpert.pl) — wejścia nie lądują w „Inne adresy"', () => {
		const { groups } = report({
			links: [link('x', { destination_id: 'd-ud', base_url: 'https://go.auraexpert.pl/kalk', utm_campaign: 'ergo' })],
			entries: [entry('go.auraexpert.pl', 'ergo', 5)]
		});
		expect(groups.map((g) => [g.key, g.items[0].entries])).toEqual([['d-ud', 5]]);
	});

	it('dwa linki z tym samym hostem i kampanią w różnych serwisach — decyduje host', () => {
		const { groups } = report({
			links: [
				link('a', { destination_id: 'd-ud', base_url: 'https://rozwod.waw.pl/' }),
				link('b', { destination_id: 'd-rw', base_url: 'https://rozwod.waw.pl/' })
			],
			entries: [entry('rozwod.waw.pl', 'wiosna', 4)]
		});
		expect(groups.find((g) => g.key === 'd-rw')!.items[0].entries).toBe(4);
		expect(groups.find((g) => g.key === 'd-ud')!.items[0].entries).toBe(0);
	});

	it('link z archiwum nie liczy się do linków ani kliknięć, ale przypisuje leada i zdejmuje flagę', () => {
		const { groups } = report({
			links: [link('arch', { base_url: 'https://rozwod.waw.pl/', archived: true, bitly_clicks: 9 })],
			stats: new Map([['arch', { clicks_total: 7 }]]),
			attributions: [{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: null, link_id: 'arch' }]
		});
		expect(groups.map((g) => g.key)).toEqual(['d-rw']);
		expect(groups[0].items[0]).toMatchObject({
			links: 0,
			clicks_total: 0,
			leads: 1,
			only_in_traffic: false,
			linked_in: ['archiwum']
		});
	});

	it('dwa serwisy na jednym hoście: wygrywa pierwszy wg sort_order, niezależnie od kolejności wejścia', () => {
		const KALK = { id: 'd-kalk', code: 'kalk', name: 'Utrata – kalkulator', base_url: 'https://utratadochodu.pl/kalkulator', sort_order: 10 };
		for (const destinations of [[UD, KALK, ROZWOD], [ROZWOD, KALK, UD]]) {
			const { groups } = buildServiceReport<GroupDestination>({
				destinations,
				links: [],
				stats: new Map(),
				attributions: [],
				entries: [entry('utratadochodu.pl', 'zima', 2)]
			});
			expect(groups.map((g) => g.key)).toEqual(['d-kalk']);
		}
	});

	it('nagłówek grupy ma własne sumy, a całość — sumy wszystkich grup', () => {
		const { groups, totals } = report({
			links: [link('a'), link('b', { utm_campaign: 'lato' }), link('c', { base_url: 'https://rozwod.waw.pl' })],
			stats: new Map([
				['a', { clicks_total: 3 }],
				['b', { clicks_total: 1 }],
				['c', { clicks_total: 2 }]
			]),
			entries: [entry('utratadochodu.pl', 'wiosna', 10)],
			attributions: [{ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiosna', landing_url: 'https://utratadochodu.pl/' }],
			recentClicks: new Map([
				['a', 2],
				['c', 1]
			])
		});
		expect(groups[0].totals).toEqual({ campaigns: 2, clicks: 4, clicks_30d: 2, entries: 10, leads: 1 });
		expect(groups[1].totals).toEqual({ campaigns: 1, clicks: 2, clicks_30d: 1, entries: 0, leads: 0 });
		// „wiosna" jest w obu serwisach — w sumie to jedna nazwa kampanii.
		expect(totals).toEqual({ campaigns: 2, clicks: 6, clicks_30d: 3, entries: 10, leads: 1 });
	});

	it('kliknięcia z 30 dni: suma linków wiersza, bez linków z archiwum — ta sama reguła co kliknięcia od początku', () => {
		const { groups } = report({
			links: [
				link('a', { destination_id: 'd-ud' }),
				link('b', { destination_id: 'd-ud', utm_content: 'wariant' }),
				link('arch', { destination_id: 'd-ud', utm_campaign: 'ulotka', utm_source: 'qr', utm_medium: 'print', archived: true })
			],
			stats: new Map([
				['a', { clicks_total: 40 }],
				['b', { clicks_total: 9 }],
				['arch', { clicks_total: 500 }]
			]),
			recentClicks: new Map([
				['a', 5],
				['b', 2],
				['arch', 50]
			])
		});
		expect(groups).toHaveLength(1);
		expect(groups[0].items).toEqual([expect.objectContaining({ utm_campaign: 'wiosna', clicks_total: 49, clicks_30d: 7 })]);
		expect(groups[0].totals.clicks_30d).toBe(7);
	});

	it('w grupie najwięcej ruchu (kliknięcia + wejścia) na górze', () => {
		const { groups } = report({
			links: [link('a', { utm_campaign: 'mala' }), link('b', { utm_campaign: 'duza' })],
			stats: new Map([
				['a', { clicks_total: 1 }],
				['b', { clicks_total: 2 }]
			]),
			entries: [entry('utratadochodu.pl', 'mala', 5)]
		});
		expect(groups[0].items.map((r) => r.utm_campaign)).toEqual(['mala', 'duza']);
	});

	it('wiersze nie niosą obiektu serwisu — ten jest w nagłówku grupy', () => {
		const { groups } = report({ links: [link('a')] });
		expect(groups[0].items[0]).not.toHaveProperty('destination');
	});
});

describe('destinationForAttribution', () => {
	const links = [link('l-rw', { base_url: 'https://rozwod.waw.pl', utm_campaign: 'jesien' })];

	it('host landing_url wygrywa z linkiem', () => {
		expect(destinationForAttribution({ landing_url: 'https://utratadochodu.pl/', link_id: 'l-rw' }, DESTINATIONS, links)).toBe(UD);
	});

	it('bez dopasowania hosta bierze serwis linku atrybucji', () => {
		expect(destinationForAttribution({ landing_url: null, link_id: 'l-rw' }, DESTINATIONS, links)).toBe(ROZWOD);
	});

	it('null, gdy ani host, ani link nic nie mówią', () => {
		expect(destinationForAttribution({ landing_url: 'nie-adres', link_id: 'brak' }, DESTINATIONS, links)).toBeNull();
	});

	it('link z tym samym hostem i kampanią wygrywa z samym hostem', () => {
		const odd = [link('l-x', { destination_id: 'd-ud', base_url: 'https://rozwod.waw.pl/x', utm_campaign: 'ergo' })];
		const lead = { utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'ergo', landing_url: 'https://www.rozwod.waw.pl/x?utm_source=facebook' };
		expect(destinationForAttribution(lead, DESTINATIONS, odd)).toBe(UD);
		expect(destinationForAttribution({ ...lead, utm_campaign: 'inna' }, DESTINATIONS, odd)).toBe(ROZWOD);
	});
});

describe('createServiceResolver', () => {
	it('podaje serwisy w kolejności sort_order', () => {
		expect(createServiceResolver(DESTINATIONS, []).destinations.map((d) => d.id)).toEqual(['d-ud', 'd-rw']);
	});
});
