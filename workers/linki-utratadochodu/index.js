/**
 * hub.utratadochodu.pl — krótkie linki marki Utrata Dochodu.
 *
 * Adres w bio, relacjach i na ulotkach ma nieść domenę utratadochodu.pl,
 * a nie hub.auraexpert.pl. Ten worker niczego nie przechowuje: pyta HUB
 * (który zna slug, zapisuje kliknięcie w utm_clicks i zna adres docelowy
 * z UTM-ami) i oddaje przeglądarce jego przekierowanie. Odwiedzający
 * widzi jeden skok: hub.utratadochodu.pl/l/{slug} → utratadochodu.pl/?utm_…
 *
 * Wszystko poza /l/{slug} wraca na stronę główną — panel HUB nie jest
 * dostępny pod domeną marki.
 *
 * Kliknięcia przez ten adres mają w utm_clicks adres IP i kraj workera,
 * nie odwiedzającego (Cloudflare nadpisuje cf-connecting-ip w podzapytaniu).
 * Żaden ekran HUB tych pól dziś nie pokazuje; liczba kliknięć jest poprawna.
 */

const HUB = 'https://hub.auraexpert.pl';
const SITE = 'https://utratadochodu.pl/';
const SLUG = /^\/l\/([A-Za-z0-9_-]{1,64})\/?$/;
const FORWARD = ['user-agent', 'referer', 'accept-language'];

function go(location, status, upstream) {
	const headers = { Location: location, 'Cache-Control': 'no-store' };
	if (upstream !== undefined) headers['X-Linki-Upstream'] = String(upstream);
	return new Response(null, { status, headers });
}

export default {
	async fetch(request) {
		const url = new URL(request.url);

		if (request.method !== 'GET' && request.method !== 'HEAD') {
			return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
		}
		if (url.pathname === '/robots.txt') {
			return new Response('User-agent: *\nAllow: /\n', {
				headers: { 'Content-Type': 'text/plain; charset=utf-8' }
			});
		}

		const m = url.pathname.match(SLUG);
		if (!m) return go(SITE, 301);

		const headers = new Headers();
		for (const name of FORWARD) {
			const value = request.headers.get(name);
			if (value) headers.set(name, value);
		}
		const ip = request.headers.get('cf-connecting-ip');
		if (ip) headers.set('x-forwarded-for', ip);

		let upstream;
		try {
			upstream = await fetch(`${HUB}/l/${encodeURIComponent(m[1])}`, {
				method: request.method,
				headers,
				redirect: 'manual'
			});
		} catch (err) {
			console.log(JSON.stringify({ slug: m[1], upstream: 'error', err: String(err) }));
			return go(SITE, 302, 'error');
		}

		const location = upstream.headers.get('location');
		if (upstream.status >= 300 && upstream.status < 400 && location) {
			return go(new URL(location, HUB).toString(), 302);
		}
		// Nieznany slug (404) albo awaria HUB: odwiedzający i tak trafia na stronę.
		// Log widać w Workers Logs (observability) — bez danych odwiedzającego.
		console.log(JSON.stringify({ slug: m[1], upstream: upstream.status }));
		return go(SITE, 302, upstream.status);
	}
};
