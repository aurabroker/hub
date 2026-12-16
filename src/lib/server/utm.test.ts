import { beforeEach, describe, expect, it, vi } from 'vitest';
import { destinationForLink } from '$lib/utm';

const publicEnv = vi.hoisted(() => ({ PUBLIC_SHORT_LINK_BASE: '' as string | undefined }));
vi.mock('$env/dynamic/public', () => ({ env: publicEnv }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { shortLinkBaseFor, shortLinkFor } = await import('./utm');

const ORIGIN = 'https://hub.auraexpert.pl';
const DESTINATIONS = [
	{ id: 'd-ud', base_url: 'https://utratadochodu.pl', short_base: 'https://hub.utratadochodu.pl' },
	{ id: 'd-gr', base_url: 'https://grupowe.pro', short_base: null }
];

beforeEach(() => {
	publicEnv.PUBLIC_SHORT_LINK_BASE = '';
});

describe('shortLinkBaseFor', () => {
	it('serwis z short_base → domena marki, nawet gdy ustawiono PUBLIC_SHORT_LINK_BASE', () => {
		publicEnv.PUBLIC_SHORT_LINK_BASE = 'https://hub.auraexpert.pl';
		expect(shortLinkBaseFor(DESTINATIONS[0], 'https://preview.pages.dev')).toBe('https://hub.utratadochodu.pl');
	});

	it('serwis bez short_base → PUBLIC_SHORT_LINK_BASE', () => {
		publicEnv.PUBLIC_SHORT_LINK_BASE = 'https://hub.auraexpert.pl/';
		expect(shortLinkBaseFor(DESTINATIONS[1], 'https://preview.pages.dev')).toBe('https://hub.auraexpert.pl');
	});

	it('bez short_base i bez PUBLIC_SHORT_LINK_BASE → origin żądania', () => {
		expect(shortLinkBaseFor(null, `${ORIGIN}/`)).toBe(ORIGIN);
		expect(shortLinkBaseFor(undefined, ORIGIN)).toBe(ORIGIN);
	});

	it('link ręczny na www.utratadochodu.pl dostaje adres marki przez dopasowanie po hoście', () => {
		const link = { destination_id: null, base_url: 'https://www.utratadochodu.pl/kalkulator/' };
		expect(shortLinkBaseFor(destinationForLink(link, DESTINATIONS), ORIGIN)).toBe('https://hub.utratadochodu.pl');
	});

	it('link ręczny na serwis bez short_base zostaje przy bazie HUB', () => {
		const link = { destination_id: null, base_url: 'https://grupowe.pro/oferta' };
		expect(shortLinkBaseFor(destinationForLink(link, DESTINATIONS), ORIGIN)).toBe(ORIGIN);
	});
});

describe('shortLinkFor — lista, przycisk „Krótki" i kod QR', () => {
	const BITLY = 'https://bit.ly/3xYz';

	it('serwis z short_base i Bitly → pokazuje i kopiuje adres marki, nie Bitly', () => {
		const link = { slug: 'ig', destination_id: 'd-ud', base_url: 'https://utratadochodu.pl', short_url_external: BITLY };
		expect(shortLinkFor(link, DESTINATIONS, ORIGIN)).toEqual({
			short_link: 'https://hub.utratadochodu.pl/l/ig',
			brand_short: true,
			copy_short: 'https://hub.utratadochodu.pl/l/ig'
		});
	});

	it('serwis bez short_base i z Bitly → kopiuje Bitly, pokazuje adres HUB', () => {
		const link = { slug: 'abc1234', destination_id: 'd-gr', base_url: 'https://grupowe.pro', short_url_external: BITLY };
		expect(shortLinkFor(link, DESTINATIONS, ORIGIN)).toEqual({
			short_link: `${ORIGIN}/l/abc1234`,
			brand_short: false,
			copy_short: BITLY
		});
	});

	it('serwis bez short_base i bez Bitly → kopiuje adres HUB', () => {
		const link = { slug: 'abc1234', destination_id: 'd-gr', base_url: 'https://grupowe.pro', short_url_external: null };
		expect(shortLinkFor(link, DESTINATIONS, ORIGIN).copy_short).toBe(`${ORIGIN}/l/abc1234`);
	});

	it('ręczny link na www.utratadochodu.pl → hub.utratadochodu.pl także przy Bitly', () => {
		const link = {
			slug: 'kalk123',
			destination_id: null,
			base_url: 'https://www.utratadochodu.pl/kalkulator/',
			short_url_external: BITLY
		};
		const result = shortLinkFor(link, DESTINATIONS, ORIGIN);
		expect(result.short_link).toBe('https://hub.utratadochodu.pl/l/kalk123');
		expect(result.copy_short).toBe('https://hub.utratadochodu.pl/l/kalk123');
	});
});
