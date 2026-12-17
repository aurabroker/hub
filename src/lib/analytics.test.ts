import { describe, expect, it } from 'vitest';
import { OWN_REDIRECT_HOSTS, isOwnRedirectHost, topReferrers, trafficChannel } from './analytics';

describe('trafficChannel', () => {
	it.each([
		['', '', 'Wejścia bezpośrednie'],
		['google.com', '', 'Wyszukiwarki'],
		['m.facebook.com', '', 'Media społecznościowe'],
		['chatgpt.com', 'chatgpt.com', 'Asystenci AI'],
		['', 'email', 'Kampanie'],
		['blog-partnera.pl', '', 'Polecenia']
	] as const)('referrer %j, utm_source %j → %s', (referrer, source, channel) => {
		expect(trafficChannel(referrer, source)).toBe(channel);
	});

	it('nasz przekierownik nie jest poleceniem: kanał z UTM, bez UTM — wejście bezpośrednie', () => {
		for (const host of OWN_REDIRECT_HOSTS) {
			expect(trafficChannel(host, 'linkedin')).toBe('Media społecznościowe');
			expect(trafficChannel(host, 'qr')).toBe('Kampanie');
			expect(trafficChannel(host, 'email')).toBe('Kampanie');
			expect(trafficChannel(host, '')).toBe('Wejścia bezpośrednie');
		}
		// Dotąd hub.utratadochodu.pl bez UTM był „Poleceniem” — obcą stroną.
		expect(trafficChannel('hub.utratadochodu.pl', '')).not.toBe('Polecenia');
	});

	it('rozpoznanie hosta: wielkość liter i www bez znaczenia; podobne domeny to nie my', () => {
		expect(isOwnRedirectHost('HUB.utratadochodu.pl')).toBe(true);
		expect(isOwnRedirectHost('www.hub.auraexpert.pl')).toBe(true);
		expect(isOwnRedirectHost('utratadochodu.pl')).toBe(false);
		expect(isOwnRedirectHost('hub.utratadochodu.pl.evil.example')).toBe(false);
		expect(isOwnRedirectHost('')).toBe(false);
		expect(trafficChannel('hub.utratadochodu.pl.evil.example', '')).toBe('Polecenia');
	});
});

describe('topReferrers', () => {
	// Kształt z danych: utratadochodu.pl, 7 dni (17.12.2026).
	const rows = [
		{ host: '', value: 18671 },
		{ host: 'google.com', value: 251 },
		{ host: 'hub.utratadochodu.pl', value: 114 },
		{ host: 'm.facebook.com', value: 12 },
		{ host: 'facebook.com', value: 10 },
		{ host: 'hub.auraexpert.pl', value: 3 }
	];

	it('nasze przekierowniki w jednym nazwanym wierszu; suma bez zmian', () => {
		const top = topReferrers(rows, 10);
		expect(top.map((r) => [r.label, r.value])).toEqual([
			['wejścia bezpośrednie', 18671],
			['google.com', 251],
			['nasze adresy: krótkie linki i panel HUB (hub.utratadochodu.pl, hub.auraexpert.pl)', 117],
			['m.facebook.com', 12],
			['facebook.com', 10]
		]);
		const sum = (xs: { value: number }[]) => xs.reduce((s, r) => s + r.value, 0);
		expect(sum(top)).toBe(sum(rows));
		expect(top.some((r) => r.label === 'hub.utratadochodu.pl')).toBe(false);
		expect(top.reduce((s, r) => s + r.share, 0)).toBeCloseTo(1, 10);
	});

	it('nazwa wiersza wymienia tylko hosty obecne w danych', () => {
		const top = topReferrers([{ host: 'hub.utratadochodu.pl', value: 5 }], 10);
		expect(top).toEqual([{ label: 'nasze krótkie linki (hub.utratadochodu.pl)', value: 5, share: 1 }]);
	});

	it('host panelu HUB nie udaje samych krótkich linków — to także kliknięcia z panelu', () => {
		const top = topReferrers([{ host: 'hub.auraexpert.pl', value: 2 }], 10);
		expect(top.map((r) => r.label)).toEqual(['nasze adresy: krótkie linki i panel HUB (hub.auraexpert.pl)']);
	});

	it('bez naszych hostów — jak dotąd; ucięcie do limitu po złożeniu', () => {
		expect(topReferrers([{ host: 'google.com', value: 2 }, { host: '', value: 1 }], 10).map((r) => r.label)).toEqual([
			'google.com',
			'wejścia bezpośrednie'
		]);
		// Każdy nasz host osobno jest poza dwójką, razem wchodzą na drugie miejsce.
		const top = topReferrers(
			[
				{ host: 'google.com', value: 10 },
				{ host: 'bing.com', value: 6 },
				{ host: 'hub.utratadochodu.pl', value: 4 },
				{ host: 'hub.auraexpert.pl', value: 4 }
			],
			2
		);
		expect(top.map((r) => [r.label, r.value])).toEqual([
			['google.com', 10],
			['nasze adresy: krótkie linki i panel HUB (hub.utratadochodu.pl, hub.auraexpert.pl)', 8]
		]);
	});
});
