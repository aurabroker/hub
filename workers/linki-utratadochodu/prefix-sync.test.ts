import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
	BRAND_PREFIXES,
	BRAND_PREFIX_CAMPAIGN,
	BRAND_PREFIX_MEDIUM,
	STORED_UTM_MAX,
	BRAND_PREFIX_CHANNELS,
	brandPrefixLinks
} from '../../src/lib/utm-brand-prefix';
import { UTRATA_LINKS } from '../../src/lib/utm-brand-set';
import worker from './index.js';

const ARTICLE =
	'https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/';

/**
 * Worker jest czystym JS bez wspólnych importów, więc mapa prefiksów i reguły
 * ścieżki istnieją w nim drugi raz. Te testy pilnują, żeby obie kopie mówiły
 * to samo: generator nie może pokazać linku, którego worker nie obsłuży.
 */
describe('zgodność z workerem hub.utratadochodu.pl', () => {
	const fetchMock = vi.fn();

	beforeEach(() => {
		fetchMock.mockReset();
		vi.stubGlobal('fetch', fetchMock);
	});

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it('mapa prefiksów w workerze jest identyczna z BRAND_PREFIXES', () => {
		const source = readFileSync(
			new URL('./index.js', import.meta.url),
			'utf8'
		);
		const literal = /const PREFIXES = Object\.freeze\(\{([^}]*)\}\)/.exec(source);
		expect(literal).not.toBeNull();
		const workerMap = Object.fromEntries(
			[...(literal as RegExpExecArray)[1].matchAll(/(\w+):\s*'([^']*)'/g)].map((m) => [m[1], m[2]])
		);
		expect(workerMap).toEqual({ ...BRAND_PREFIXES });

		// Medium i kampania — te same wartości po obu stronach.
		expect(source).toContain(`const PREFIX_MEDIUM = '${BRAND_PREFIX_MEDIUM}';`);
		expect(source).toContain(`const PREFIX_CAMPAIGN = '${BRAND_PREFIX_CAMPAIGN}';`);

		// Regex trasy w workerze zna dokładnie te same prefiksy.
		const route = /const PREFIX = \/\^\\\/\(([^)]*)\)/.exec(source);
		expect(route).not.toBeNull();
		expect((route as RegExpExecArray)[1].split('|').sort()).toEqual(Object.keys(BRAND_PREFIXES).sort());
		expect(BRAND_PREFIX_CHANNELS.map((c) => c.prefix).sort()).toEqual(Object.keys(BRAND_PREFIXES).sort());
	});

	it.each([
		ARTICLE,
		'https://utratadochodu.pl/',
		'https://utratadochodu.pl/blog/abc',
		'https://www.utratadochodu.pl/blog/abc/',
		'https://utratadochodu.pl/blog/zażółć-gęślą-jaźń/',
		'https://utratadochodu.pl/blog/a%20b/',
		'https://utratadochodu.pl/kalkulator/',
		`https://utratadochodu.pl/${'a'.repeat(508)}`
	])('link z generatora dla %s prowadzi przez worker na ten sam artykuł', async (input) => {
		const result = brandPrefixLinks(input);
		expect(result.ok).toBe(true);
		if (!result.ok) return;

		for (const link of result.links) {
			const res = await worker.fetch(new Request(link.url));
			expect(res.status).toBe(302);
			const target = new URL(res.headers.get('location') as string);
			expect(target.origin).toBe('https://utratadochodu.pl');
			expect(target.pathname).toBe(result.path);
			expect(target.searchParams.get('utm_source')).toBe(link.source);
			expect(target.searchParams.get('utm_medium')).toBe(BRAND_PREFIX_MEDIUM);
			expect(target.searchParams.get('utm_campaign')).toBe(BRAND_PREFIX_CAMPAIGN);
			expect(target.searchParams.get('utm_content')).toBe(result.content || null);
		}
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('kampania prefiksów nie zlewa się z zestawem marki (li-post, fb-post…)', () => {
		// Raport UTM i analityka grupują po źródle, medium i kampanii — ta sama
		// trójka co w krótkim linku zestawu dopisałaby mu wejścia z prefiksów.
		const taken = UTRATA_LINKS.map((l) => `${l.source}|${l.medium}|${l.campaign}`);
		for (const source of Object.values(BRAND_PREFIXES)) {
			expect(taken).not.toContain(`${source}|${BRAND_PREFIX_MEDIUM}|${BRAND_PREFIX_CAMPAIGN}`);
		}
	});

	it('limit utm_content w analityce to MAX_UTM kolektora', () => {
		const collector = readFileSync(
			new URL('../analytics-collector/index.ts', import.meta.url),
			'utf8'
		);
		expect(collector).toContain(`const MAX_UTM = ${STORED_UTM_MAX};`);
	});

	it.each([
		'//',
		'///',
		'/blog/a@b/',
		'/blog//abc/',
		'/blog/%2F%2Fevil.com',
		'/blog/%5Cevil',
		'/blog/abc%0d%0a',
		'/blog/a:b',
		`/${'a'.repeat(509)}`
	])('ścieżki %s nie przyjmuje ani generator, ani worker', async (path) => {
		expect(brandPrefixLinks(`https://utratadochodu.pl${path}`).ok).toBe(false);

		const res = await worker.fetch(new Request(`https://hub.utratadochodu.pl/li${path}`));
		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe('https://utratadochodu.pl/');
	});
});
