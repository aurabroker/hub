/**
 * hub.utratadochodu.pl — krótkie linki marki Utrata Dochodu.
 *
 * Adres w bio, relacjach i na ulotkach ma nieść domenę utratadochodu.pl,
 * a nie hub.auraexpert.pl. Ten worker niczego nie przechowuje: pyta HUB
 * (który zna slug, zapisuje kliknięcie w utm_clicks i zna adres docelowy
 * z UTM-ami) i oddaje przeglądarce jego przekierowanie. Odwiedzający
 * widzi jeden skok: hub.utratadochodu.pl/l/{slug} → utratadochodu.pl/?utm_…
 *
 * Prefiksy kanałów — artykuł z bloga bez zakładania linku per artykuł:
 *   hub.utratadochodu.pl/li/blog/artykul/ → utratadochodu.pl/blog/artykul/
 *     ?utm_source=linkedin&utm_medium=social&utm_campaign=blog&utm_content=artykul
 * li → linkedin, fb → facebook, ig → instagram, tt → tiktok. utm_content to
 * ostatni niepusty segment ścieżki (zdekodowany, bez normalizacji — robi ją
 * slugifyUtm w kolektorze analityki; trzecia kopia slugify byłaby trzecią
 * okazją do rozjechania się). Gołe /li i /li/ prowadzą na stronę główną bez
 * utm_content. Parametry z adresu wejścia zostają; utm_source, utm_medium
 * i utm_campaign nadpisujemy, utm_content tylko dopisujemy, gdy go nie ma.
 * Prefiks nie woła HUB i nie trafia do utm_clicks — takie wejście widzi
 * analityka (web_events z utm_*), nie licznik kliknięć.
 *
 * Bezpieczeństwo prefiksów: cel to zawsze https://utratadochodu.pl, nic
 * innego. Segment ścieżki to wyłącznie znaki niezarezerwowane i kodowanie
 * procentowe; po zdekodowaniu nie może mieć „/”, „\”, znaków sterujących
 * ani być segmentem „.”/„..”. Puste segmenty w środku (//evil.com, także
 * samo „/li//”), „@”, zbyt długi adres albo cokolwiek wątpliwego → 301 na
 * stronę główną.
 * Uwaga: „/li/../l/x” parser URL (i Cloudflare) sprowadza do „/l/x”, zanim
 * worker go zobaczy — to zwykły krótki link, obsłużony jak każdy inny.
 *
 * Wszystko poza /l/{slug} i prefiksami wraca na stronę główną — panel HUB
 * nie jest dostępny pod domeną marki.
 *
 * Kliknięcia przez ten adres mają w utm_clicks adres IP i kraj workera,
 * nie odwiedzającego (Cloudflare nadpisuje cf-connecting-ip w podzapytaniu).
 * Żaden ekran HUB tych pól dziś nie pokazuje; liczba kliknięć jest poprawna.
 */

const HUB = 'https://hub.auraexpert.pl';
const SITE = 'https://utratadochodu.pl/';
const SLUG = /^\/l\/([A-Za-z0-9_-]{1,64})\/?$/;
const FORWARD = ['user-agent', 'referer', 'accept-language'];

/** Prefiks kanału → utm_source. Lustro: BRAND_PREFIXES w src/lib/utm-brand-prefix.ts (test pilnuje). */
const PREFIXES = Object.freeze({ li: 'linkedin', fb: 'facebook', ig: 'instagram', tt: 'tiktok' });
const PREFIX = /^\/(li|fb|ig|tt)(\/.*)?$/;
const PREFIX_MEDIUM = 'social';
/**
 * Własna kampania, nie „post”: zestaw marki ma już li-post i fb-post
 * (linkedin|facebook / social / post), a raport UTM i analityka grupują po
 * źródle, medium i kampanii — wejścia z prefiksów wsiąkłyby w ich wiersz.
 */
const PREFIX_CAMPAIGN = 'blog';
/** Cała ścieżka żądania (z prefiksem) i query string — dłuższe → strona główna. */
const MAX_PATH = 512;
const MAX_QUERY = 1024;
const MAX_CONTENT = 120;
/** Surowy segment: znaki niezarezerwowane i kodowanie procentowe, nic więcej. */
const SEGMENT = /^[A-Za-z0-9._~%-]+$/;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/;
const SITE_ORIGIN = 'https://utratadochodu.pl';

function go(location, status, upstream) {
	const headers = { Location: location, 'Cache-Control': 'no-store' };
	if (upstream !== undefined) headers['X-Linki-Upstream'] = String(upstream);
	return new Response(null, { status, headers });
}

/**
 * Adres docelowy dla /{prefiks}/{ścieżka} albo null, gdy cokolwiek budzi
 * wątpliwość (wtedy 301 na stronę główną). Nigdy nie wychodzi poza SITE_ORIGIN.
 */
function prefixTarget(url, prefix, rest) {
	if (url.pathname.length > MAX_PATH || url.search.length > MAX_QUERY) return null;

	const path = rest || '/';
	let content = '';
	// Goły prefiks rozpoznajemy po całej ścieżce, nie po segmentach: „//” po
	// zdjęciu końcowego pustego segmentu też dałoby [''], a ma dostać 301.
	if (path !== '/') {
		const segments = path.slice(1).split('/');
		// Ukośnik na końcu daje pusty ostatni segment — jedyny dozwolony pusty.
		// Każdy inny pusty segment (także w „//”) odpada na SEGMENT niżej.
		if (segments.length > 1 && segments[segments.length - 1] === '') segments.pop();
		for (const raw of segments) {
			if (!SEGMENT.test(raw)) return null;
			let decoded;
			try {
				decoded = decodeURIComponent(raw);
			} catch {
				return null;
			}
			if (CONTROL.test(decoded) || /[/\\]/.test(decoded) || decoded === '.' || decoded === '..') {
				return null;
			}
			content = decoded;
		}
	}

	const params = new URLSearchParams(url.search);
	// Zakodowany CR/LF albo inny znak sterujący w parametrach: nie przepychamy go dalej.
	for (const [key, value] of params) {
		if (CONTROL.test(key) || CONTROL.test(value)) return null;
	}
	params.set('utm_source', PREFIXES[prefix]);
	params.set('utm_medium', PREFIX_MEDIUM);
	params.set('utm_campaign', PREFIX_CAMPAIGN);
	content = content.trim().slice(0, MAX_CONTENT).trim();
	if (content && !params.get('utm_content')) params.set('utm_content', content);

	const target = new URL(SITE);
	target.pathname = path;
	target.search = params.toString();
	if (target.origin !== SITE_ORIGIN || target.username || target.password || target.hash) return null;
	const href = target.toString();
	if (!href.startsWith(SITE) || /[\r\n]/.test(href)) return null;
	return href;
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

		const p = url.pathname.match(PREFIX);
		if (p) {
			const target = prefixTarget(url, p[1], p[2]);
			return target ? go(target, 302) : go(SITE, 301);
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
