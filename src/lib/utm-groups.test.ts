import { describe, expect, it } from 'vitest';
import {
	destinationForHost,
	groupLinksByDestination,
	OTHER_GROUP_KEY,
	OTHER_GROUP_NAME,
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
		expect(last.tone).toBeNull();
		expect(last.items.map((l) => l.id)).toEqual(['x', 'y']);
	});

	it('nagłówek grupy: nazwa, host bez www., kotwica i stały kolor z pozycji serwisu', () => {
		const [ud, rozwod] = groupLinksByDestination(
			[link('u', 'https://utratadochodu.pl'), link('r', 'https://rozwod.waw.pl')],
			DESTINATIONS
		);
		expect(ud).toMatchObject({ host: 'utratadochodu.pl', anchor: 'serwis-utratadochodu', tone: 1 });
		// Kolor liczony z pełnej listy (UD 1, grupowe 2, rozwód 3), nie z widocznych grup —
		// ten sam serwis ma ten sam kolor niezależnie od filtra.
		expect(rozwod).toMatchObject({ host: 'rozwod.waw.pl', anchor: 'serwis-rozwod', tone: 3 });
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
