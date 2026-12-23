import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';

/**
 * Worker hub.auraconsulting.pl przy zamockowanym fetch. Sprawdzamy kontrakt,
 * na którym worker stoi: HUB odpowiada na /l/{slug} przekierowaniem 302
 * z nagłówkiem location albo 404 dla nieznanego sluga.
 */

const SITE = 'https://www.auraconsulting.pl/';
const fetchMock = vi.fn();

beforeEach(() => {
	fetchMock.mockReset();
	vi.stubGlobal('fetch', fetchMock);
	// Worker loguje przekierowania awaryjne — w testach bez szumu.
	vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

function call(path: string, init: RequestInit = {}) {
	return worker.fetch(new Request(`https://hub.auraconsulting.pl${path}`, init));
}

describe('worker linki-auraconsulting', () => {
	it('przekazuje 302 z HUB i woła upstream z redirect: manual i nagłówkami odwiedzającego', async () => {
		const target = 'https://www.auraconsulting.pl/?utm_source=linkedin&utm_medium=social&utm_campaign=bio';
		fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: target } }));

		const res = await call('/l/abc1234', {
			headers: {
				'user-agent': 'Mozilla/5.0 test',
				referer: 'https://www.linkedin.com/',
				'cf-connecting-ip': '203.0.113.7'
			}
		});

		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(target);
		expect(res.headers.get('x-linki-upstream')).toBeNull();

		expect(fetchMock).toHaveBeenCalledTimes(1);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://hub.auraexpert.pl/l/abc1234');
		expect(init.redirect).toBe('manual');
		expect(init.method).toBe('GET');
		const headers = new Headers(init.headers);
		expect(headers.get('user-agent')).toBe('Mozilla/5.0 test');
		expect(headers.get('referer')).toBe('https://www.linkedin.com/');
		expect(headers.get('x-forwarded-for')).toBe('203.0.113.7');
	});

	it('nieznany slug (404 z HUB) → 302 na stronę z X-Linki-Upstream: 404', async () => {
		fetchMock.mockResolvedValue(new Response('Nie znaleziono', { status: 404 }));

		const res = await call('/l/nieistnieje');

		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(SITE);
		expect(res.headers.get('x-linki-upstream')).toBe('404');
		expect(fetchMock).toHaveBeenCalledTimes(1);
	});

	it('wyjątek przy wołaniu HUB → 302 na stronę z X-Linki-Upstream: error', async () => {
		fetchMock.mockRejectedValue(new TypeError('network down'));

		const res = await call('/l/abc1234');

		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(SITE);
		expect(res.headers.get('x-linki-upstream')).toBe('error');
	});

	it.each(['/', '/login', '/utm', '/l/', '/l/a/b', '/l/../utm', '/api/webhooks/ads-report'])(
		'%s → 301 na stronę, bez wołania HUB',
		async (path) => {
			const res = await call(path);

			expect(res.status).toBe(301);
			expect(res.headers.get('location')).toBe(SITE);
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it('POST /l/abc1234 → 405', async () => {
		const res = await call('/l/abc1234', { method: 'POST' });

		expect(res.status).toBe(405);
		expect(res.headers.get('allow')).toBe('GET, HEAD');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('HEAD /l/abc1234/ (ukośnik na końcu) → 302', async () => {
		const target = 'https://www.auraconsulting.pl/?utm_source=qr';
		fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: target } }));

		const res = await call('/l/abc1234/', { method: 'HEAD' });

		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(target);
		const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
		expect(url).toBe('https://hub.auraexpert.pl/l/abc1234');
		expect(init.method).toBe('HEAD');
	});

	it('/robots.txt → 200', async () => {
		const res = await call('/robots.txt');

		expect(res.status).toBe(200);
		expect(await res.text()).toContain('User-agent: *');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each(['/li/wiedza/llmjacking/', '/fb/', '/em/x'])('%s (prefiksy Utraty tu nie działają) → 301 na stronę', async (path) => {
		const res = await call(path);

		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe(SITE);
		expect(fetchMock).not.toHaveBeenCalled();
	});
});
