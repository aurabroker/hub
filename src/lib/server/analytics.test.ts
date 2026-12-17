import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { CF_ACCOUNT_ID: 'konto', ANALYTICS_TOKEN: 'token' }
}));

const { HTTP_LANDED, loadCampaignEntriesByHost, loadCampaigns, loadChannels, loadTopReferrers } = await import(
	'./analytics'
);

const WIN = { from: new Date('2026-12-01T00:00:00Z'), to: new Date('2026-12-02T00:00:00Z') };

/** Ten sam warunek co w SQL, przeliczony w JS na kodach trzycyfrowych. */
function landed(code: string): boolean {
	return code < '300' || code > '399' || code === '304';
}

describe('wejścia z kampanii — bez przekierowań', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		fetchMock.mockResolvedValue(new Response(JSON.stringify({ data: [] })));
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('warunek odrzuca 301/307/308, przepuszcza 200, 304, 404 i 530', () => {
		expect(['200', '304', '404', '530'].every(landed)).toBe(true);
		expect(['301', '302', '307', '308'].some(landed)).toBe(false);
		// Porównanie tekstowe, nigdy toUInt32 (pułapka nr 3 w CLAUDE.md).
		expect(HTTP_LANDED).not.toContain('toUInt32');
	});

	it.each([
		['loadCampaigns', () => loadCampaigns(WIN, 'utratadochodu.pl')],
		['loadCampaignEntriesByHost', () => loadCampaignEntriesByHost(WIN)]
	])('%s liczy tylko odpowiedzi, które pokazały stronę', async (_name, run) => {
		await run();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const sql = String(fetchMock.mock.calls[0][1].body);
		expect(sql).toContain(`AND ${HTTP_LANDED}`);
		expect(sql).toContain("blob3 = 'pageview'");
		expect(sql).toContain('SUM(_sample_interval)');
	});
});

describe('nasze krótkie linki jako referrer — tylko po stronie panelu', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	function respond(data: Record<string, string | number>[]) {
		fetchMock.mockResolvedValue(new Response(JSON.stringify({ data })));
	}

	it('adresy odsyłające: hub.* w jednym wierszu „nasze krótkie linki”, suma odsłon bez zmian', async () => {
		respond([
			{ pozycja: '', odslony: 18671 },
			{ pozycja: 'google.com', odslony: 251 },
			{ pozycja: 'hub.utratadochodu.pl', odslony: 114 },
			{ pozycja: 'm.facebook.com', odslony: 12 }
		]);
		const rows = await loadTopReferrers(WIN, 'utratadochodu.pl');
		expect(rows.map((r) => [r.label, r.value])).toEqual([
			['wejścia bezpośrednie', 18671],
			['google.com', 251],
			['nasze krótkie linki (hub.utratadochodu.pl)', 114],
			['m.facebook.com', 12]
		]);
		const sql = String(fetchMock.mock.calls[0][1].body);
		expect(sql).toContain('SELECT blob5 AS pozycja, SUM(_sample_interval) AS odslony');
		expect(sql).toContain("blob6 != 'bot'");
		// Więcej niż dziesięć: złożenie może wciągnąć nasze hosty do dziesiątki.
		expect(sql).toMatch(/LIMIT 100\b/);
	});

	it('kanały: wejście przez hub.utratadochodu.pl liczy się wg UTM, bez UTM jako bezpośrednie', async () => {
		respond([
			{ referrer: '', zrodlo: '', n: 100 },
			{ referrer: 'hub.utratadochodu.pl', zrodlo: 'linkedin', n: 60 },
			{ referrer: 'hub.utratadochodu.pl', zrodlo: 'qr', n: 30 },
			{ referrer: 'hub.utratadochodu.pl', zrodlo: '', n: 20 },
			{ referrer: 'blog-partnera.pl', zrodlo: '', n: 5 }
		]);
		const channels = await loadChannels(WIN, 'utratadochodu.pl');
		expect(channels.map((c) => [c.label, c.value])).toEqual([
			['Wejścia bezpośrednie', 120],
			['Media społecznościowe', 60],
			['Kampanie', 30],
			['Polecenia', 5]
		]);
		expect(channels.reduce((s, c) => s + c.value, 0)).toBe(215);
	});
});
