import { describe, expect, it } from 'vitest';
import {
	channelMix,
	channelOf,
	clicksByLink,
	clicksWord,
	countedClicks,
	dailyClicks,
	dayLabel,
	fmtCount,
	fmtPercent
} from './utm-charts';
import { lastWarsawDays, warsawDateKey, warsawDayStartIso } from './warsaw';

describe('dni warszawskie', () => {
	it('23:30 UTC zimą to już następny dzień w Warszawie, latem granica wypada o 22:00 UTC', () => {
		expect(warsawDateKey('2026-12-15T22:59:59Z')).toBe('2026-12-15');
		expect(warsawDateKey('2026-12-15T23:30:00Z')).toBe('2026-12-16');
		expect(warsawDateKey('2026-07-15T21:59:59Z')).toBe('2026-07-15');
		expect(warsawDateKey('2026-07-15T22:30:00Z')).toBe('2026-07-16');
		expect(warsawDateKey('nie-data')).toBeNull();
	});

	it('ostatnie dni liczone od dzisiejszej daty w Warszawie, nie w UTC', () => {
		expect(lastWarsawDays(3, Date.parse('2026-12-15T23:30:00Z'))).toEqual(['2026-12-14', '2026-12-15', '2026-12-16']);
	});

	it('zmiana czasu (25 października, doba 25 h) i przełom miesiąca: bez dziur i bez duplikatów', () => {
		expect(lastWarsawDays(4, Date.parse('2026-10-27T10:00:00Z'))).toEqual([
			'2026-10-24',
			'2026-10-25',
			'2026-10-26',
			'2026-10-27'
		]);
		expect(lastWarsawDays(3, Date.parse('2026-03-30T10:00:00Z'))).toEqual(['2026-03-28', '2026-03-29', '2026-03-30']);
		expect(lastWarsawDays(2, Date.parse('2027-01-01T05:00:00Z'))).toEqual(['2026-12-31', '2027-01-01']);
	});

	it('początek doby: północ czasu letniego to 22:00 UTC, zimowego 23:00 UTC', () => {
		expect(warsawDayStartIso('2026-10-25')).toBe('2026-10-24T22:00:00.000Z');
		expect(warsawDayStartIso('2026-10-26')).toBe('2026-10-25T23:00:00.000Z');
	});
});

describe('dailyClicks', () => {
	const series = [
		{ key: 'ud', name: 'Utrata dochodu', color: 'var(--svc-utratadochodu)' },
		{ key: 'rw', name: 'Rozwód Warszawa', color: 'var(--svc-rozwod)' },
		{ key: 'gr', name: 'Grupowe', color: 'var(--svc-grupowe)' }
	];
	const click = (at: string, key: string | null) => ({ at, key });
	const now = Date.parse('2026-10-27T10:00:00Z');

	it('kubełki po dniach warszawskich — także w dobie zmiany czasu i o 23:30 UTC', () => {
		const result = dailyClicks({
			clicks: [
				// 25.10 23:30 w Warszawie (już CET, +1) — nadal 25.
				click('2026-10-25T22:30:00Z', 'ud'),
				// 26.10 00:30 w Warszawie — już 26.
				click('2026-10-25T23:30:00Z', 'ud'),
				// 25.10 01:30 CEST = 24.10 23:30 UTC.
				click('2026-10-24T23:30:00Z', 'rw'),
				click('2026-10-27T09:00:00Z', 'rw')
			],
			at: (c) => c.at,
			keyOf: (c) => c.key,
			series,
			days: 4,
			now
		});
		expect(result.days).toEqual(['2026-10-24', '2026-10-25', '2026-10-26', '2026-10-27']);
		expect(result.series.map((s) => [s.key, s.values])).toEqual([
			['ud', [0, 1, 1, 0]],
			['rw', [0, 1, 0, 1]]
		]);
		expect(result.total).toBe(4);
	});

	it('pomija kliknięcia spoza okna, bez serii i z nieznaną serią; serie bez kliknięć odpadają z legendy', () => {
		const result = dailyClicks({
			clicks: [
				click('2026-10-20T10:00:00Z', 'ud'),
				click('2026-10-27T09:00:00Z', null),
				click('2026-10-27T09:00:00Z', 'obcy'),
				click('2026-10-27T09:00:00Z', 'gr')
			],
			at: (c) => c.at,
			keyOf: (c) => c.key,
			series,
			days: 4,
			now
		});
		expect(result.series.map((s) => s.key)).toEqual(['gr']);
		expect(result.series[0]).toMatchObject({ name: 'Grupowe', color: 'var(--svc-grupowe)', total: 1 });
		expect(result.total).toBe(1);
	});

	it('pusto → zero serii, ale pełna lista dni (wykres pokaże komunikat, nie puste osie)', () => {
		const result = dailyClicks({ clicks: [], at: () => null, keyOf: () => null, series, days: 30, now });
		expect(result.days).toHaveLength(30);
		expect(result.days.at(-1)).toBe('2026-10-27');
		expect(result.series).toEqual([]);
		expect(result.total).toBe(0);
	});
});

describe('channelOf', () => {
	it('źródło po normalizacji i aliasach', () => {
		expect(channelOf('Instagram').key).toBe('instagram');
		expect(channelOf('IG').key).toBe('instagram');
		expect(channelOf('fb').key).toBe('facebook');
		expect(channelOf('tiktok').key).toBe('tiktok');
		expect(channelOf('linkedin').key).toBe('linkedin');
		expect(channelOf('google-ads').key).toBe('google');
		expect(channelOf('newsletter').key).toBe('email');
		expect(channelOf('qr').key).toBe('print');
		expect(channelOf('partner').key).toBe('partner');
	});

	it('medium rozstrzyga tylko przy nieznanym źródle', () => {
		expect(channelOf('targi', 'print').key).toBe('print');
		expect(channelOf('facebook', 'print').key).toBe('facebook');
		expect(channelOf('targi', 'event').key).toBe('other');
		expect(channelOf(null).key).toBe('other');
	});

	it('etykieta z jednego miejsca; kanał nie ma własnej barwy (kolor = serwis)', () => {
		expect(channelOf('qr')).toEqual({ key: 'print', label: 'Druk' });
		expect(channelOf('xyz')).toEqual({ key: 'other', label: 'Inne' });
	});
});

describe('channelMix', () => {
	it('sumuje po kanale, przy remisie stała kolejność, procenty zawsze dają 100', () => {
		const mix = channelMix([
			{ source: 'linkedin', clicks: 1 },
			{ source: 'facebook', clicks: 1 },
			{ source: 'fb', clicks: 0 },
			{ source: 'instagram', clicks: 1 }
		]);
		expect(mix.total).toBe(3);
		expect(mix.channels.map((c) => [c.key, c.value, c.percent])).toEqual([
			['instagram', 1, 34],
			['facebook', 1, 33],
			['linkedin', 1, 33]
		]);
	});

	it('od największego kanału — kolejność legendy = kolejność odcinków na pasku', () => {
		const mix = channelMix([
			{ source: 'instagram', clicks: 2 },
			{ source: 'qr', medium: 'print', clicks: 5 },
			{ source: 'fb', clicks: 3 }
		]);
		expect(mix.channels.map((c) => c.key)).toEqual(['print', 'facebook', 'instagram']);
	});

	it('bez kliknięć → pusta lista', () => {
		expect(channelMix([{ source: 'instagram', clicks: 0 }])).toEqual({ total: 0, channels: [] });
	});
});

describe('countedClicks i clicksByLink', () => {
	const links = new Map([
		['a', { archived: false }],
		['b', { archived: null }],
		['arch', { archived: true }]
	]);
	const clicks = ['a', 'a', 'b', 'arch', 'usuniety'].map((link_id) => ({ link_id }));

	it('odpadają kliknięcia linków z archiwum i linków, których nie ma — ta sama reguła na każdym ekranie', () => {
		expect(countedClicks(clicks, links).map(({ click }) => click.link_id)).toEqual(['a', 'a', 'b']);
	});

	it('liczba kliknięć na link', () => {
		expect([...clicksByLink(countedClicks(clicks, links).map(({ click }) => click))]).toEqual([
			['a', 2],
			['b', 1]
		]);
	});
});

describe('podpisy', () => {
	it('odmiana „kliknięcie"', () => {
		expect([0, 1, 2, 4, 5, 12, 14, 22, 25, 112, 122].map((n) => `${n} ${clicksWord(n)}`)).toEqual([
			'0 kliknięć',
			'1 kliknięcie',
			'2 kliknięcia',
			'4 kliknięcia',
			'5 kliknięć',
			'12 kliknięć',
			'14 kliknięć',
			'22 kliknięcia',
			'25 kliknięć',
			'112 kliknięć',
			'122 kliknięcia'
		]);
	});

	it('data i liczba po polsku', () => {
		expect(dayLabel('2026-12-16')).toBe('16 gru');
		expect(fmtCount(12345)).toBe('12\u00a0345');
		expect(fmtPercent(0.0034)).toBe('0,3%');
		expect(fmtPercent(0.5)).toBe('50%');
	});
});
