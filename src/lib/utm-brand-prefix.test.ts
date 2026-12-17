import { describe, expect, it } from 'vitest';
import { brandPrefixLinks, prefixPathContent, storedUtmContent } from './utm-brand-prefix';

// Zgodność z workerem (mapa prefiksów, reguły ścieżki) sprawdza
// workers/linki-utratadochodu/prefix-sync.test.ts — tam worker nie wpada
// do svelte-check, który typuje wszystko, co importuje src/.

const ARTICLE =
	'https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/';
const PATH = '/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/';

describe('brandPrefixLinks', () => {
	it('artykuł → cztery linki z prefiksami, w kolejności LinkedIn, Facebook, Instagram, TikTok', () => {
		const result = brandPrefixLinks(ARTICLE);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.path).toBe(PATH);
		expect(result.content).toBe('wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach');
		expect(result.links.map((l) => [l.label, l.source, l.url])).toEqual([
			['LinkedIn', 'linkedin', `https://hub.utratadochodu.pl/li${PATH}`],
			['Facebook', 'facebook', `https://hub.utratadochodu.pl/fb${PATH}`],
			['Instagram', 'instagram', `https://hub.utratadochodu.pl/ig${PATH}`],
			['TikTok', 'tiktok', `https://hub.utratadochodu.pl/tt${PATH}`]
		]);
	});

	it.each([
		'http://utratadochodu.pl/blog/abc/',
		'https://www.utratadochodu.pl/blog/abc/',
		'HTTPS://WWW.UTRATADOCHODU.PL/blog/abc/',
		'utratadochodu.pl/blog/abc/',
		'www.utratadochodu.pl/blog/abc/',
		'  https://utratadochodu.pl/blog/abc/  ',
		'https://utratadochodu.pl/blog/abc/?utm_source=x&fbclid=1#sekcja'
	])('przyjmuje %s (query i kotwica pominięte)', (input) => {
		const result = brandPrefixLinks(input);

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.links[0].url).toBe('https://hub.utratadochodu.pl/li/blog/abc/');
		expect(result.content).toBe('abc');
	});

	it('zostawia ścieżkę bez ukośnika na końcu', () => {
		const result = brandPrefixLinks('https://utratadochodu.pl/blog/abc');

		expect(result.ok && result.links[0].url).toBe('https://hub.utratadochodu.pl/li/blog/abc');
	});

	it('strona główna → gołe /li/ bez utm_content', () => {
		const result = brandPrefixLinks('https://utratadochodu.pl/');

		expect(result.ok).toBe(true);
		if (!result.ok) return;
		expect(result.content).toBe('');
		expect(result.links[0].url).toBe('https://hub.utratadochodu.pl/li/');
	});

	it.each([
		['https://evil.com/blog/abc/', 'evil.com'],
		['https://hub.utratadochodu.pl/li/blog/abc/', 'hub.utratadochodu.pl'],
		['https://utratadochodu.pl.evil.com/blog/', 'utratadochodu.pl.evil.com'],
		['https://rozwod.waw.pl/blog/abc/', 'rozwod.waw.pl']
	])('odrzuca obcy host %s', (input, host) => {
		const result = brandPrefixLinks(input);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain(host);
		expect(result.error).toContain('utratadochodu.pl');
	});

	it.each([
		'',
		'   ',
		'nie adres',
		'ftp://utratadochodu.pl/blog/',
		'javascript:alert(1)',
		'https://user@utratadochodu.pl/blog/',
		'https://utratadochodu.pl:8443/blog/'
	])('odrzuca %j', (input) => {
		expect(brandPrefixLinks(input).ok).toBe(false);
	});

	it.each([
		'https://utratadochodu.pl//',
		'https://utratadochodu.pl///',
		'https://utratadochodu.pl/blog/a@b/',
		'https://utratadochodu.pl/blog//abc/',
		'https://utratadochodu.pl/blog/%2F%2Fevil.com',
		'https://utratadochodu.pl/blog/abc%0d%0a'
	])('odrzuca ścieżkę, której worker nie przyjmie: %s', (input) => {
		const result = brandPrefixLinks(input);

		expect(result.ok).toBe(false);
		if (result.ok) return;
		expect(result.error).toContain('generatorze');
	});

	it('odrzuca adres dłuższy niż limit workera', () => {
		expect(brandPrefixLinks(`https://utratadochodu.pl/${'a'.repeat(508)}`).ok).toBe(true);
		expect(brandPrefixLinks(`https://utratadochodu.pl/${'a'.repeat(509)}`).ok).toBe(false);
	});
});

describe('prefixPathContent', () => {
	it.each([
		['/', ''],
		['/blog/abc/', 'abc'],
		['/blog/abc', 'abc'],
		['/blog/Za%C5%BC%C3%B3%C5%82%C4%87/', 'Zażółć'],
		['/blog/%20abc%20/', 'abc']
	])('%s → %j', (path, content) => {
		expect(prefixPathContent(path)).toBe(content);
	});

	it.each(['//', '///', '//evil.com', '/blog//abc'])('%s → null (pusty segment w środku)', (path) => {
		expect(prefixPathContent(path)).toBeNull();
	});
});

describe('storedUtmContent', () => {
	it('pokazuje wartość tak, jak zapisze ją analityka: slug, najwyżej 64 znaki', () => {
		expect(storedUtmContent('Zażółć Jaźń')).toBe('zazolc-jazn');
		expect(
			storedUtmContent('wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach')
		).toBe('wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-18');
		expect(storedUtmContent('')).toBe('');
	});
});
