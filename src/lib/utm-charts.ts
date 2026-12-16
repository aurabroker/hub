/**
 * Dane do wykresów modułu UTM — czyste funkcje, bez bazy i sieci.
 *
 * | Wykres | Funkcja | Gdzie |
 * |---|---|---|
 * | Kliknięcia dziennie, słupki w kolorach serwisów | `dailyClicks` | /utm/raport, sparkline w /utm |
 * | Skąd kliknięcia (pasek 100%) | `channelMix` | /utm/utrata |
 * | Kliknięcia z 30 dni na link i wiersz kampanii | `clicksByLink` | /utm/raport, /utm/utrata |
 *
 * Kolor niesie wyłącznie serwis (`serviceColor` w src/lib/utm.ts). Kanały
 * ruchu nie mają własnych barw — w palecie nie ma miejsca na dziewięć
 * kolejnych odcieni odróżnialnych od siedmiu serwisów, a kanał w barwie
 * serwisu czytałby się jak „ruch tamtego serwisu". Kanał poznajesz po nazwie
 * i pozycji, a pasek kanałów rysujemy odcieniami koloru serwisu.
 *
 * Jedna reguła dla wszystkich trzech ekranów: kliknięcia z 30 dni liczymy
 * tylko dla linków spoza archiwum (`countedClicks`) — tak samo jak tabele
 * raportu liczą kliknięcia od początku. Inaczej suma na wykresie mogła być
 * większa niż suma „od początku" pod nim.
 */
import { slugifyUtm } from '$lib/utm';
import { lastWarsawDays, warsawDateKey } from '$lib/warsaw';

/** Okno wykresów dziennych: dziś i 29 poprzednich dni (czas warszawski). */
export const CHART_DAYS = 30;

// --- Kanały ruchu ----------------------------------------------------------

export const CHANNEL_KEYS = [
	'instagram',
	'facebook',
	'tiktok',
	'linkedin',
	'google',
	'email',
	'print',
	'partner',
	'other'
] as const;

export type ChannelKey = (typeof CHANNEL_KEYS)[number];

export type Channel = { key: ChannelKey; label: string };

const CHANNEL_LABELS: Record<ChannelKey, string> = {
	instagram: 'Instagram',
	facebook: 'Facebook',
	tiktok: 'TikTok',
	linkedin: 'LinkedIn',
	google: 'Google',
	email: 'E-mail i SMS',
	print: 'Druk',
	partner: 'Partnerzy',
	other: 'Inne'
};

/**
 * Wartości utm_source (po slugifyUtm), które należą do kanału. Aliasy są tu,
 * a nie w słowniku, bo w danych bywają stare wpisy sprzed słownika.
 */
const SOURCE_CHANNEL: Record<string, ChannelKey> = {
	instagram: 'instagram',
	ig: 'instagram',
	insta: 'instagram',
	facebook: 'facebook',
	fb: 'facebook',
	fbpage: 'facebook',
	messenger: 'facebook',
	meta: 'facebook',
	tiktok: 'tiktok',
	tt: 'tiktok',
	linkedin: 'linkedin',
	li: 'linkedin',
	google: 'google',
	'google-ads': 'google',
	googleads: 'google',
	adwords: 'google',
	gads: 'google',
	email: 'email',
	'e-mail': 'email',
	mail: 'email',
	newsletter: 'email',
	sms: 'email',
	qr: 'print',
	print: 'print',
	druk: 'print',
	ulotka: 'print',
	offline: 'print',
	partner: 'partner',
	polecenie: 'partner',
	referral: 'partner'
};

/** Medium jako podpowiedź, gdy źródło nic nie mówi (np. `utm_source=targi`, `utm_medium=print`). */
const MEDIUM_CHANNEL: Record<string, ChannelKey> = {
	print: 'print',
	qr: 'print',
	email: 'email',
	sms: 'email',
	affiliate: 'partner',
	referral: 'partner'
};

/** Kanał po utm_source; medium rozstrzyga tylko, gdy źródło jest nieznane. */
export function channelOf(source: string | null | undefined, medium?: string | null): Channel {
	const key = SOURCE_CHANNEL[slugifyUtm(source)] ?? MEDIUM_CHANNEL[slugifyUtm(medium)] ?? 'other';
	return { key, label: CHANNEL_LABELS[key] };
}

export type ChannelShare = Channel & { value: number; percent: number };

/**
 * Udział kanałów w kliknięciach: tylko kanały z kliknięciami, od największego
 * (przy remisie w stałej kolejności CHANNEL_KEYS) — pasek rysuje je od
 * najciemniejszego odcienia, więc kolejność w legendzie = kolejność na pasku.
 * Procenty metodą największej reszty, więc zawsze sumują się do 100 —
 * „33 + 33 + 33" pod paskiem 100% wyglądałoby na błąd.
 */
export function channelMix(
	rows: readonly { source: string | null | undefined; medium?: string | null; clicks: number }[]
): { total: number; channels: ChannelShare[] } {
	const sums = new Map<ChannelKey, number>();
	for (const row of rows) {
		const clicks = Number(row.clicks) || 0;
		if (clicks <= 0) continue;
		const { key } = channelOf(row.source, row.medium);
		sums.set(key, (sums.get(key) ?? 0) + clicks);
	}
	const total = [...sums.values()].reduce((a, b) => a + b, 0);
	const present = CHANNEL_KEYS.filter((k) => sums.has(k)).sort(
		(a, b) => (sums.get(b) as number) - (sums.get(a) as number)
	);
	const exact = present.map((k) => (total ? ((sums.get(k) as number) / total) * 100 : 0));
	const percent = exact.map(Math.floor);
	let left = total ? 100 - percent.reduce((a, b) => a + b, 0) : 0;
	const byRemainder = exact.map((e, i) => [e - Math.floor(e), i] as const).sort((a, b) => b[0] - a[0]);
	for (const [, i] of byRemainder) {
		if (left <= 0) break;
		percent[i] += 1;
		left -= 1;
	}
	return {
		total,
		channels: present.map((key, i) => ({
			key,
			label: CHANNEL_LABELS[key],
			value: sums.get(key) as number,
			percent: percent[i]
		}))
	};
}

// --- Kliknięcia z 30 dni ---------------------------------------------------

/** Link w roli właściciela kliknięcia — wystarczy wiedzieć, czy jest w archiwum. */
export type ClickOwner = { archived?: boolean | null };

/**
 * Kliknięcia, które liczymy, razem z ich linkiem. Odpadają kliknięcia linków
 * z archiwum i linków, których już nie ma — ta sama reguła co w tabelach
 * raportu (buildServiceReport), w generatorze i na zakładce Utraty.
 */
export function countedClicks<C extends { link_id: string }, L extends ClickOwner>(
	clicks: readonly C[],
	links: ReadonlyMap<string, L>
): { click: C; link: L }[] {
	const out: { click: C; link: L }[] = [];
	for (const click of clicks) {
		const link = links.get(click.link_id);
		if (link && !link.archived) out.push({ click, link });
	}
	return out;
}

/** Liczba kliknięć na link (link_id → liczba). */
export function clicksByLink(clicks: readonly { link_id: string }[]): Map<string, number> {
	const out = new Map<string, number>();
	for (const c of clicks) out.set(c.link_id, (out.get(c.link_id) ?? 0) + 1);
	return out;
}

// --- Kliknięcia dziennie ---------------------------------------------------

export type DailySeries = {
	key: string;
	name: string;
	color: string;
	/** Kliknięcia w kolejnych dniach, równolegle do `days`. */
	values: number[];
	total: number;
};

export type SeriesDef = { key: string; name: string; color: string };

export type DailyClicks<S extends SeriesDef = SeriesDef> = {
	/** Klucze dni `YYYY-MM-DD` (Warszawa), od najstarszego do dzisiejszego. */
	days: string[];
	/** Serie z co najmniej jednym kliknięciem, w kolejności `series` z wejścia. */
	series: (S & DailySeries)[];
	total: number;
};

/**
 * Kliknięcia rozłożone na dni warszawskie i serie (serwisy). `keyOf` zwraca
 * klucz serii dla kliknięcia; klucz spoza `series` i kliknięcia spoza okna
 * są pomijane. Serie bez kliknięć w oknie odpadają, żeby legenda nie
 * wymieniała serwisów, których na wykresie nie ma.
 */
export function dailyClicks<C, S extends SeriesDef>(input: {
	clicks: readonly C[];
	at: (click: C) => string | null | undefined;
	keyOf: (click: C) => string | null;
	series: readonly S[];
	days?: number;
	now?: number;
}): DailyClicks<S> {
	const days = lastWarsawDays(input.days ?? CHART_DAYS, input.now ?? Date.now());
	const dayIndex = new Map(days.map((d, i) => [d, i]));
	const values = new Map(input.series.map((s) => [s.key, new Array<number>(days.length).fill(0)]));
	for (const click of input.clicks) {
		const at = input.at(click);
		const day = at ? warsawDateKey(at) : null;
		const i = day ? dayIndex.get(day) : undefined;
		if (i === undefined) continue;
		const key = input.keyOf(click);
		const row = key === null ? undefined : values.get(key);
		if (row) row[i] += 1;
	}
	const series = input.series
		.map((s) => {
			const v = values.get(s.key) as number[];
			return { ...s, values: v, total: v.reduce((a, b) => a + b, 0) };
		})
		.filter((s) => s.total > 0);
	return { days, series, total: series.reduce((a, s) => a + s.total, 0) };
}

const shortDay = new Intl.DateTimeFormat('pl-PL', { timeZone: 'UTC', day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat('pl-PL', {
	timeZone: 'UTC',
	weekday: 'short',
	day: 'numeric',
	month: 'long'
});

/** „16 gru" — podpis pod słupkiem. Klucz dnia czytamy jako datę, bez strefy. */
export function dayLabel(dayKey: string): string {
	return shortDay.format(new Date(`${dayKey}T00:00:00Z`));
}

/** „wt., 16 grudnia" — do podpowiedzi słupka. */
export function dayTitle(dayKey: string): string {
	return longDay.format(new Date(`${dayKey}T00:00:00Z`));
}

/** „1 kliknięcie", „3 kliknięcia", „5 kliknięć". */
export function clicksWord(n: number): string {
	const abs = Math.abs(n);
	if (abs === 1) return 'kliknięcie';
	const last = abs % 10;
	const lastTwo = abs % 100;
	if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'kliknięcia';
	return 'kliknięć';
}

const number = new Intl.NumberFormat('pl-PL');
const percent = new Intl.NumberFormat('pl-PL', { style: 'percent', maximumFractionDigits: 1 });

/** Liczba po polsku: spacja tysięcy („12 345"). */
export function fmtCount(n: number): string {
	return number.format(n);
}

/** Udział po polsku z jednym miejscem po przecinku: 0.0034 → „0,3%". */
export function fmtPercent(fraction: number): string {
	return percent.format(fraction);
}
