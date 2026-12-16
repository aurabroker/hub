import { describe, expect, it } from 'vitest';
import {
	CUSTOM_SLUG_PATTERN,
	destinationForLink,
	outOfDictionary,
	outOfDictionaryAfterSave,
	parseCustomSlug,
	resolveShortBase,
	siteHost
} from './utm';

const UD = { id: 'd-ud', base_url: 'https://utratadochodu.pl', short_base: 'https://hub.utratadochodu.pl' };
const GRUPOWE = { id: 'd-gr', base_url: 'https://grupowe.pro', short_base: null };
const DESTINATIONS = [GRUPOWE, UD];

describe('siteHost', () => {
	it('zwraca host bez www., małymi literami', () => {
		expect(siteHost('https://WWW.UtrataDochodu.pl/kalkulator/')).toBe('utratadochodu.pl');
		expect(siteHost('http://grupowe.pro')).toBe('grupowe.pro');
	});

	it('null dla pustego albo nie-http adresu', () => {
		expect(siteHost('')).toBeNull();
		expect(siteHost(null)).toBeNull();
		expect(siteHost('mailto:biuro@example.com')).toBeNull();
	});
});

describe('destinationForLink', () => {
	it('wybiera serwis po destination_id', () => {
		expect(destinationForLink({ destination_id: 'd-ud', base_url: 'https://utratadochodu.pl' }, DESTINATIONS)).toBe(UD);
	});

	it('destination_id ma pierwszeństwo przed hostem base_url', () => {
		expect(destinationForLink({ destination_id: 'd-gr', base_url: 'https://utratadochodu.pl/x' }, DESTINATIONS)).toBe(GRUPOWE);
	});

	it('link ręczny (bez destination_id) dopasowuje po hoście', () => {
		expect(destinationForLink({ destination_id: null, base_url: 'https://utratadochodu.pl/kalkulator/' }, DESTINATIONS)).toBe(UD);
	});

	it('ignoruje www. po obu stronach', () => {
		expect(destinationForLink({ base_url: 'https://www.utratadochodu.pl/kalkulator/' }, DESTINATIONS)).toBe(UD);
		const withWww = [{ id: 'd-w', base_url: 'https://www.gwarancje.pro', short_base: null }];
		expect(destinationForLink({ base_url: 'https://gwarancje.pro/oferta' }, withWww)).toBe(withWww[0]);
	});

	it('subdomena to inny host — brak dopasowania', () => {
		expect(destinationForLink({ base_url: 'https://blog.utratadochodu.pl/' }, DESTINATIONS)).toBeNull();
	});

	it('nieznane destination_id spada na dopasowanie po hoście', () => {
		expect(destinationForLink({ destination_id: 'usuniety', base_url: 'https://utratadochodu.pl' }, DESTINATIONS)).toBe(UD);
	});

	it('null, gdy nic nie pasuje', () => {
		expect(destinationForLink({ base_url: 'https://example.com/' }, DESTINATIONS)).toBeNull();
		expect(destinationForLink({ base_url: null }, DESTINATIONS)).toBeNull();
	});
});

describe('resolveShortBase', () => {
	it('serwis z short_base dostaje domenę marki', () => {
		expect(resolveShortBase(UD, 'https://hub.auraexpert.pl')).toBe('https://hub.utratadochodu.pl');
	});

	it('serwis bez short_base i brak serwisu → baza domyślna', () => {
		expect(resolveShortBase(GRUPOWE, 'https://hub.auraexpert.pl')).toBe('https://hub.auraexpert.pl');
		expect(resolveShortBase(null, 'https://hub.auraexpert.pl/')).toBe('https://hub.auraexpert.pl');
	});

	it('obcina ukośniki na końcu', () => {
		expect(resolveShortBase({ short_base: 'https://hub.utratadochodu.pl//' }, '')).toBe('https://hub.utratadochodu.pl');
	});
});

describe('parseCustomSlug', () => {
	it('puste pole = losowy slug', () => {
		expect(parseCustomSlug('')).toEqual({ ok: true, slug: null });
		expect(parseCustomSlug('   ')).toEqual({ ok: true, slug: null });
		expect(parseCustomSlug(null)).toEqual({ ok: true, slug: null });
	});

	it('normalizuje przez slugifyUtm', () => {
		expect(parseCustomSlug('ig')).toEqual({ ok: true, slug: 'ig' });
		expect(parseCustomSlug('  Tatuażysta ')).toEqual({ ok: true, slug: 'tatuazysta' });
		expect(parseCustomSlug('Bio Instagram!')).toEqual({ ok: true, slug: 'bio-instagram' });
	});

	it('odrzuca za krótkie, za długie i puste po normalizacji', () => {
		expect(parseCustomSlug('a').ok).toBe(false);
		expect(parseCustomSlug('---').ok).toBe(false);
		expect(parseCustomSlug('x'.repeat(41)).ok).toBe(false);
		expect(parseCustomSlug('x'.repeat(40))).toEqual({ ok: true, slug: 'x'.repeat(40) });
	});

	it('błąd ma polski komunikat', () => {
		const result = parseCustomSlug('a');
		expect(result.ok ? '' : result.error).toMatch(/Własna końcówka/);
	});

	it('wzorzec wymaga litery albo cyfry na początku', () => {
		expect(CUSTOM_SLUG_PATTERN.test('-ig')).toBe(false);
		expect(CUSTOM_SLUG_PATTERN.test('Ig')).toBe(false);
		expect(CUSTOM_SLUG_PATTERN.test('2026-ulotka')).toBe(true);
	});
});

describe('outOfDictionary', () => {
	const presets = [
		{ kind: 'source', value: 'facebook', active: true },
		{ kind: 'source', value: 'instagram', active: true },
		{ kind: 'source', value: 'google', active: true },
		{ kind: 'source', value: 'wycofany', active: false },
		{ kind: 'medium', value: 'social', active: true },
		{ kind: 'medium', value: 'cpc', active: true }
	];

	it('brak ostrzeżenia dla wartości ze słownika (także po normalizacji) i dla pustej', () => {
		expect(outOfDictionary('source', 'facebook', presets)).toBeNull();
		expect(outOfDictionary('source', ' Facebook ', presets)).toBeNull();
		expect(outOfDictionary('source', '', presets)).toBeNull();
	});

	it('fbpage → ostrzeżenie z podpowiedzią „facebook"', () => {
		expect(outOfDictionary('source', 'fbpage', presets)).toBe(
			'„fbpage” nie ma w słowniku — w raportach wyląduje osobno obok „facebook”. Wybierz wartość z listy albo dodaj ją w Słownikach.'
		);
	});

	it('ig → podpowiedź „instagram"', () => {
		expect(outOfDictionary('source', 'IG', presets)).toContain('osobno obok „instagram”');
	});

	it('podpowiedź po wspólnym początku, gdy pasuje dokładnie jeden wpis', () => {
		expect(outOfDictionary('source', 'facebook-page', presets)).toContain('obok „facebook”');
	});

	it('bez podpowiedzi — komunikat bez „obok"', () => {
		const warning = outOfDictionary('source', 'gazetka', presets);
		expect(warning).toBe(
			'„gazetka” nie ma w słowniku — w raportach wyląduje jako osobna wartość. Wybierz wartość z listy albo dodaj ją w Słownikach.'
		);
	});

	it('wpis nieaktywny nie liczy się jako słownik', () => {
		expect(outOfDictionary('source', 'wycofany', presets)).not.toBeNull();
	});

	it('sprawdza słownik właściwego rodzaju', () => {
		expect(outOfDictionary('medium', 'social', presets)).toBeNull();
		expect(outOfDictionary('medium', 'facebook', presets)).not.toBeNull();
		expect(outOfDictionary('medium', 'ppc', presets)).toContain('obok „cpc”');
	});

	it('alias nie podpowiada wartości, której nie ma w aktywnym słowniku', () => {
		const onlyGoogle = [{ kind: 'source', value: 'google', active: true }];
		expect(outOfDictionary('source', 'fbpage', onlyGoogle)).toContain('jako osobna wartość');
	});

	it('pusty słownik danego rodzaju (np. nieudany odczyt) → bez ostrzeżeń', () => {
		expect(outOfDictionary('source', 'facebook', [])).toBeNull();
		expect(outOfDictionary('source', 'fbpage', [])).toBeNull();
		const onlyMedium = presets.filter((p) => p.kind === 'medium');
		expect(outOfDictionary('source', 'fbpage', onlyMedium)).toBeNull();
		expect(outOfDictionary('medium', 'ppc', onlyMedium)).not.toBeNull();
	});
});

describe('outOfDictionaryAfterSave', () => {
	const presets = [
		{ kind: 'source', value: 'facebook', active: true },
		{ kind: 'medium', value: 'social', active: true }
	];

	it('po zapisie: bez rady „wybierz z listy", z drogą naprawy przez archiwum', () => {
		const warning = outOfDictionaryAfterSave('source', 'fbpage', presets);
		expect(warning).toBe(
			'Link zapisano ze źródłem „fbpage” — w raportach wyląduje osobno obok „facebook”. Jeśli to pomyłka, zarchiwizuj go i utwórz ponownie z wartością ze słownika.'
		);
		expect(warning).not.toContain('Wybierz wartość z listy');
	});

	it('medium ma własne sformułowanie', () => {
		expect(outOfDictionaryAfterSave('medium', 'socialmedia', presets)).toContain('Link zapisano z medium „socialmedia”');
	});

	it('wartość ze słownika i pusty słownik → null', () => {
		expect(outOfDictionaryAfterSave('source', 'facebook', presets)).toBeNull();
		expect(outOfDictionaryAfterSave('source', 'fbpage', [])).toBeNull();
	});
});
