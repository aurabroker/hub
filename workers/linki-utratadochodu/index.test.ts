import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import worker from './index.js';

/**
 * Worker hub.utratadochodu.pl przy zamockowanym fetch. Sprawdzamy kontrakt,
 * na którym worker stoi: HUB odpowiada na /l/{slug} przekierowaniem 302
 * z nagłówkiem location albo 404 dla nieznanego sluga.
 */

const SITE = 'https://utratadochodu.pl/';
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
	return worker.fetch(new Request(`https://hub.utratadochodu.pl${path}`, init));
}

describe('worker linki-utratadochodu', () => {
	it('przekazuje 302 z HUB i woła upstream z redirect: manual i nagłówkami odwiedzającego', async () => {
		const target = 'https://utratadochodu.pl/?utm_source=instagram&utm_medium=social&utm_campaign=bio';
		fetchMock.mockResolvedValue(new Response(null, { status: 302, headers: { location: target } }));

		const res = await call('/l/abc1234', {
			headers: {
				'user-agent': 'Mozilla/5.0 test',
				referer: 'https://l.instagram.com/',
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
		expect(headers.get('referer')).toBe('https://l.instagram.com/');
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
		const target = 'https://utratadochodu.pl/?utm_source=qr';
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
});

describe('worker linki-utratadochodu — prefiksy kanałów', () => {
	const ARTICLE = '/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/';

	function location(res: Response): URL {
		const value = res.headers.get('location');
		expect(value).not.toBeNull();
		return new URL(value as string);
	}

	it.each([
		['li', 'linkedin'],
		['fb', 'facebook'],
		['ig', 'instagram'],
		['tt', 'tiktok']
	])('/%s/{artykuł} → 302 na artykuł z utm_source=%s', async (prefix, source) => {
		const res = await call(`/${prefix}${ARTICLE}`);

		expect(res.status).toBe(302);
		expect(res.headers.get('cache-control')).toBe('no-store');
		expect(res.headers.get('x-linki-upstream')).toBeNull();
		const target = location(res);
		expect(target.origin).toBe('https://utratadochodu.pl');
		expect(target.pathname).toBe(ARTICLE);
		expect(target.searchParams.get('utm_source')).toBe(source);
		expect(target.searchParams.get('utm_medium')).toBe('social');
		expect(target.searchParams.get('utm_campaign')).toBe('blog');
		expect(target.searchParams.get('utm_content')).toBe(
			'wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('pełny Location dla artykułu z ukośnikiem na końcu', async () => {
		const res = await call('/li/blog/abc/');

		expect(res.headers.get('location')).toBe(
			'https://utratadochodu.pl/blog/abc/?utm_source=linkedin&utm_medium=social&utm_campaign=blog&utm_content=abc'
		);
	});

	it('ścieżka bez ukośnika na końcu zostaje bez ukośnika', async () => {
		const target = location(await call('/fb/blog/abc'));

		expect(target.pathname).toBe('/blog/abc');
		expect(target.searchParams.get('utm_content')).toBe('abc');
	});

	it('utm_content to ostatni segment, zdekodowany i bez normalizacji', async () => {
		const target = location(await call('/li/blog/Za%C5%BC%C3%B3%C5%82%C4%87%20Ja%C5%BA%C5%84/'));

		expect(target.pathname).toBe('/blog/Za%C5%BC%C3%B3%C5%82%C4%87%20Ja%C5%BA%C5%84/');
		expect(target.searchParams.get('utm_content')).toBe('Zażółć Jaźń');
	});

	it('utm_content przycięty do 120 znaków', async () => {
		const long = 'a'.repeat(200);
		const target = location(await call(`/li/blog/${long}/`));

		expect(target.pathname).toBe(`/blog/${long}/`);
		expect(target.searchParams.get('utm_content')).toBe('a'.repeat(120));
	});

	it.each(['/li', '/li/'])('%s → strona główna z UTM, bez utm_content', async (path) => {
		const res = await call(path);

		expect(res.status).toBe(302);
		expect(res.headers.get('location')).toBe(
			'https://utratadochodu.pl/?utm_source=linkedin&utm_medium=social&utm_campaign=blog'
		);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('zachowuje query z wejścia i istniejący utm_content; source/medium/campaign nadpisuje', async () => {
		const target = location(
			await call(
				'/ig/blog/abc/?fbclid=XYZ&utm_source=zle&utm_medium=zle&utm_campaign=zle&utm_content=wlasny&x=1'
			)
		);

		expect(target.origin).toBe('https://utratadochodu.pl');
		expect(target.pathname).toBe('/blog/abc/');
		expect(target.searchParams.get('fbclid')).toBe('XYZ');
		expect(target.searchParams.get('x')).toBe('1');
		expect(target.searchParams.getAll('utm_source')).toEqual(['instagram']);
		expect(target.searchParams.getAll('utm_medium')).toEqual(['social']);
		expect(target.searchParams.getAll('utm_campaign')).toEqual(['blog']);
		expect(target.searchParams.get('utm_content')).toBe('wlasny');
	});

	it('pusty utm_content z wejścia zastępuje ostatnim segmentem', async () => {
		const target = location(await call('/li/blog/abc/?utm_content='));

		expect(target.searchParams.get('utm_content')).toBe('abc');
	});

	it('HEAD działa jak GET', async () => {
		const res = await call('/tt/blog/abc/', { method: 'HEAD' });

		expect(res.status).toBe(302);
		expect(location(res).searchParams.get('utm_source')).toBe('tiktok');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('POST /li/blog/abc/ → 405', async () => {
		const res = await call('/li/blog/abc/', { method: 'POST' });

		expect(res.status).toBe(405);
		expect(res.headers.get('allow')).toBe('GET, HEAD');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each(['/xx/blog/abc/', '/LI/blog/abc/', '/lix/blog', '/li-blog/abc', '/yt/blog/abc/'])(
		'nieznany prefiks %s → 301 na stronę',
		async (path) => {
			const res = await call(path);

			expect(res.status).toBe(301);
			expect(res.headers.get('location')).toBe(SITE);
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it.each([
		'/li//',
		'/fb//?x=1',
		'/ig///',
		'/tt//#x',
		'/li//evil.com',
		'/li//evil.com/',
		'/li/%2F%2Fevil.com',
		'/li/%2f%2fevil.com/x',
		'/li/\\evil.com',
		'/li/\\\\evil.com',
		'/li/%5C%5Cevil.com',
		'/li/%5cevil.com',
		'/li/@evil.com',
		'/li/user@evil.com/',
		'/li/blog/abc%0d%0aSet-Cookie:%20x=1',
		'/li/blog/%0aabc',
		'/li/blog/%00',
		'/li/blog/abc/?x=%0d%0aSet-Cookie:%20a=1',
		'/li/blog/abc/?%0d%0a=1',
		'/li/%2e%2e%2fl%2fabc1234',
		'/li/blog/%2E%2E%2F%2E%2E%2Fevil',
		'/li/blog/%E0%A4%A',
		'/li/blog//abc',
		'/li/blog/abc//',
		'/li/https:%2F%2Fevil.com',
		'/li/blog/a;b',
		'/li/blog/a:b'
	])('atak %s zostaje na https://utratadochodu.pl (301 na stronę, bez HUB)', async (path) => {
		const res = await call(path);

		expect(res.status).toBe(301);
		expect(location(res).origin).toBe('https://utratadochodu.pl');
		expect(res.headers.get('location')).toBe(SITE);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it.each(['/li/evil.com', '/li/evil.com/', '/fb/www.evil.com', '/li/%65vil.com'])(
		'%s to tylko ścieżka na utratadochodu.pl',
		async (path) => {
			const res = await call(path);

			expect(res.status).toBe(302);
			const target = location(res);
			expect(target.origin).toBe('https://utratadochodu.pl');
			expect(target.host).toBe('utratadochodu.pl');
			expect(target.pathname.startsWith('/')).toBe(true);
			expect(target.pathname.startsWith('//')).toBe(false);
			expect(fetchMock).not.toHaveBeenCalled();
		}
	);

	it('kropki są rozwiązywane przez parser URL, zanim worker zobaczy ścieżkę', async () => {
		// /li/../l/x to dla przeglądarki, Cloudflare i Request po prostu /l/x —
		// zwykły krótki link, a nie prefiks. Worker nie ma jak tego rozróżnić
		// i nie musi: to ten sam adres, który każdy może wpisać wprost.
		expect(new Request('https://hub.utratadochodu.pl/li/../l/x').url).toBe(
			'https://hub.utratadochodu.pl/l/x'
		);
		expect(new Request('https://hub.utratadochodu.pl/li/%2e%2e/l/x').url).toBe(
			'https://hub.utratadochodu.pl/l/x'
		);
		// Kropki wewnątrz ścieżki prefiksu znikają tak samo i cel zostaje na stronie.
		const target = location(await call('/li/blog/../abc/'));
		expect(target.origin).toBe('https://utratadochodu.pl');
		expect(target.pathname).toBe('/abc/');
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('/li/../utm (z kropkami) → 301 na stronę, bez HUB', async () => {
		const res = await call('/li/../utm');

		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe(SITE);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('ścieżka dłuższa niż 512 znaków → 301 na stronę', async () => {
		const ok = `/li/${'a'.repeat(508)}`;
		expect(ok.length).toBe(512);
		expect((await call(ok)).status).toBe(302);

		const res = await call(`/li/${'a'.repeat(509)}`);
		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe(SITE);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it('query dłuższe niż 1024 znaki → 301 na stronę', async () => {
		const res = await call(`/li/blog/abc/?x=${'a'.repeat(1100)}`);

		expect(res.status).toBe(301);
		expect(res.headers.get('location')).toBe(SITE);
	});
});
