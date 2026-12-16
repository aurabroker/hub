import { describe, expect, it } from 'vitest';
import {
	destinationColors,
	destinationForHost,
	groupLinksByDestination,
	OTHER_GROUP_COLOR,
	OTHER_GROUP_KEY,
	OTHER_GROUP_NAME,
	serviceColor,
	sortDestinations
} from './utm';

/** Kolejność wejścia celowo różna od sort_order — grupy mają iść po sort_order. */
const ROZWOD = { id: 'd-rw', code: 'rozwod', name: 'Rozwód Warszawa', base_url: 'https://rozwod.waw.pl', sort_order: 60 };
const UD = { id: 'd-ud', code: 'utratadochodu', name: 'Utrata dochodu', base_url: 'https://www.utratadochodu.pl', sort_order: 30 };
const GRUPOWE = { id: 'd-gr', code: 'grupowe', name: 'Ubezpieczenia grupowe', base_url: 'https://grupowe.pro', sort_order: 40 };
const DESTINATIONS = [ROZWOD, UD, GRUPOWE];

const link = (id: string, base_url: string, destination_id: string | null = null) => ({ id, base_url, destination_id });

describe('groupLinksByDestination', () => {
	it('przypisuje po destination_id, a bez niego po hoście base_url (bez www.)', () => {
		const groups = groupLinksByDestination(
			[
				link('a', 'https://example.com/', 'd-ud'),
				link('b', 'https://utratadochodu.pl/kalkulator/'),
				link('c', 'https://www.rozwod.waw.pl/kontakt')
			],
			DESTINATIONS
		);
		expect(groups.map((g) => [g.key, g.items.map((l) => l.id)])).toEqual([
			['d-ud', ['a', 'b']],
			['d-rw', ['c']]
		]);
	});

	it('grupy idą po sort_order, puste grupy są pominięte', () => {
		const groups = groupLinksByDestination(
			[link('r', 'https://rozwod.waw.pl'), link('u', 'https://utratadochodu.pl')],
			DESTINATIONS
		);
		expect(groups.map((g) => g.name)).toEqual(['Utrata dochodu', 'Rozwód Warszawa']);
		expect(groups.some((g) => g.key === 'd-gr')).toBe(false);
	});

	it('link spoza serwisów ląduje w „Inne adresy" na samym końcu', () => {
		const groups = groupLinksByDestination(
			[link('x', 'https://example.com/'), link('r', 'https://rozwod.waw.pl'), link('y', 'https://blog.utratadochodu.pl/')],
			DESTINATIONS
		);
		const last = groups.at(-1)!;
		expect(last.key).toBe(OTHER_GROUP_KEY);
		expect(last.name).toBe(OTHER_GROUP_NAME);
		expect(last.host).toBeNull();
		expect(last.color).toBe(OTHER_GROUP_COLOR);
		expect(last.items.map((l) => l.id)).toEqual(['x', 'y']);
	});

	it('nagłówek grupy: nazwa, host bez www., kotwica i kolor serwisu', () => {
		const [ud, rozwod] = groupLinksByDestination(
			[link('u', 'https://utratadochodu.pl'), link('r', 'https://rozwod.waw.pl')],
			DESTINATIONS
		);
		expect(ud).toMatchObject({ host: 'utratadochodu.pl', anchor: 'serwis-utratadochodu', color: 'var(--svc-utratadochodu)' });
		expect(rozwod).toMatchObject({ host: 'rozwod.waw.pl', anchor: 'serwis-rozwod', color: 'var(--svc-rozwod)' });
	});

	it('serwis bez własnej barwy dostaje barwę zapasową z pełnej listy, nie z widocznych grup', () => {
		const NOWY = { id: 'd-nw', code: 'nowy-serwis', name: 'Nowy serwis', base_url: 'https://nowy.pl', sort_order: 70 };
		const groups = groupLinksByDestination([link('n', 'https://nowy.pl')], [...DESTINATIONS, NOWY]);
		expect(groups[0].color).toBe('var(--svc-reserve-1)');
	});

	it('zachowuje kolejność linków w grupie (najnowsze na górze z zapytania)', () => {
		const groups = groupLinksByDestination(
			[link('3', 'https://grupowe.pro'), link('1', 'https://grupowe.pro'), link('2', 'https://grupowe.pro')],
			DESTINATIONS
		);
		expect(groups[0].items.map((l) => l.id)).toEqual(['3', '1', '2']);
	});

	it('dwa serwisy na jednym hoście: link bez destination_id trafia do pierwszego wg sort_order, nie wg kolejności z bazy', () => {
		const KALK = { id: 'd-kalk', code: 'kalk', name: 'Utrata – kalkulator', base_url: 'https://utratadochodu.pl/kalkulator', sort_order: 10 };
		for (const destinations of [[UD, KALK], [KALK, UD]]) {
			const groups = groupLinksByDestination([link('m', 'https://utratadochodu.pl/oferta')], destinations);
			expect(groups.map((g) => g.key)).toEqual(['d-kalk']);
		}
	});

	it('brak linków = brak grup', () => {
		expect(groupLinksByDestination([], DESTINATIONS)).toEqual([]);
	});
});

describe('sortDestinations', () => {
	it('sort_order, przy remisie nazwa; wejście nietknięte', () => {
		const a = { id: '1', name: 'B', base_url: 'https://b.pl', sort_order: 10 };
		const b = { id: '2', name: 'A', base_url: 'https://a.pl', sort_order: 10 };
		const c = { id: '3', name: 'C', base_url: 'https://c.pl', sort_order: 5 };
		const input = [a, b, c];
		expect(sortDestinations(input).map((d) => d.id)).toEqual(['3', '2', '1']);
		expect(input.map((d) => d.id)).toEqual(['1', '2', '3']);
	});
});

describe('destinationForHost', () => {
	it('dopasowuje host z i bez www. do base_url z i bez www.', () => {
		expect(destinationForHost('utratadochodu.pl', DESTINATIONS)).toBe(UD);
		expect(destinationForHost('www.rozwod.waw.pl', DESTINATIONS)).toBe(ROZWOD);
	});

	it('subdomena i pusty host nie pasują', () => {
		expect(destinationForHost('app.utratadochodu.pl', DESTINATIONS)).toBeNull();
		expect(destinationForHost('', DESTINATIONS)).toBeNull();
		expect(destinationForHost(null, DESTINATIONS)).toBeNull();
	});
});

describe('serviceColor', () => {
	it('serwis z własną barwą → --svc-{kod}, bez zapasu z palety --data-* (ta powtarza odcienie serwisów)', () => {
		expect(serviceColor('utratadochodu')).toBe('var(--svc-utratadochodu)');
		expect(serviceColor('Beautypolisa', 3)).toBe('var(--svc-beautypolisa)');
	});

	it('serwis bez własnej barwy → barwa zapasowa, cyklicznie', () => {
		expect(serviceColor('nowy-serwis', 1)).toBe('var(--svc-reserve-1)');
		expect(serviceColor('nowy-serwis', 2)).toBe('var(--svc-reserve-2)');
		expect(serviceColor('nowy-serwis', 3)).toBe('var(--svc-reserve-1)');
	});

	it('bez kodu i bez numeru zapasu → szarość „Inne adresy"', () => {
		expect(serviceColor(null)).toBe('var(--svc-inne)');
		expect(OTHER_GROUP_COLOR).toBe('var(--svc-inne)');
		expect(serviceColor('nowy-serwis')).toBe('var(--svc-inne)');
	});

	it('kod z bazy nie trafia do atrybutu style — tylko kody z zamkniętej listy', () => {
		expect(serviceColor('x;}body{color:red', 1)).toBe('var(--svc-reserve-1)');
	});

	it('destinationColors: znane serwisy po kodzie, zapas kolejno dla pozostałych w kolejności sort_order', () => {
		const A = { id: 'd-a', code: 'alfa', name: 'Alfa', base_url: 'https://alfa.pl', sort_order: 70 };
		const B = { id: 'd-b', code: 'beta', name: 'Beta', base_url: 'https://beta.pl', sort_order: 5 };
		const colors = destinationColors([...DESTINATIONS, A, B]);
		expect(colors.get('d-ud')).toBe('var(--svc-utratadochodu)');
		expect(colors.get('d-rw')).toBe('var(--svc-rozwod)');
		expect(colors.get('d-b')).toBe('var(--svc-reserve-1)');
		expect(colors.get('d-a')).toBe('var(--svc-reserve-2)');
	});
});
