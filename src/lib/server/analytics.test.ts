import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$env/dynamic/private', () => ({
	env: { CF_ACCOUNT_ID: 'konto', ANALYTICS_TOKEN: 'token' }
}));

const { HTTP_LANDED, loadCampaignEntriesByHost, loadCampaigns } = await import('./analytics');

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
