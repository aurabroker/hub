import { describe, expect, it } from 'vitest';
import { CUSTOM_SLUG_PATTERN } from './utm';
import {
	AC_SITE,
	MAX_SLUG,
	cleanPageTitle,
	isExcludedPagePath,
	linkPagePath,
	pageChannel,
	pageContent,
	pageContentFull,
	pageLinkChannel,
	pageSection,
	pageSlug,
	pageSlugCandidates,
	parsePageUrl
} from './utm-brand-pages';

describe('pageSection — dział strony', () => {
	it.each([
		['/wiedza/oc-programisty-b2b/', 'Wiedza'],
		['/wiedza/ransomware-2-0/', 'Wiedza'],
		['/regulacje/ai-act/', 'Regulacje'],
		['/regulacje/pld/', 'Regulacje'],
		['/oc-cyber-dla-it/', 'Oferta'],
		['/oc-zawodowe/', 'Oferta'],
		['/ubezpieczenie-ai/', 'Oferta'],
		['/ubezpieczenie-ai/ai-w-firmie/', 'Oferta'],
		['/ubezpieczenie-cyber/', 'Oferta'],
		['/ubezpieczenia/', 'Katalog'],
		['/ubezpieczenia/oc-czlonkow-zarzadu-d-o/', 'Katalog'],
		// Sam indeks /wiedza/ nie jest artykułem.
		['/wiedza/', 'Inne'],
		['/slownik/', 'Inne'],
		['/rynek-lloyds/', 'Inne'],
		['/kontakt/', 'Inne'],
		['/o-nas/', 'Inne'],
		['/zespol/marek-ciesla/', 'Inne']
	])('%s → %s', (path, section) => {
		expect(pageSection(path)).toBe(section);
	});
});

describe('wykluczenia', () => {
	it('strona główna i strony formalne — z ukośnikiem na końcu i bez', () => {
		for (const path of ['/', '', '/polityka-prywatnosci/', '/reklamacje', '/informacje-o-brokerze/']) {
			expect(isExcludedPagePath(path), path).toBe(true);
		}
		expect(isExcludedPagePath('/kontakt/')).toBe(false);
		expect(isExcludedPagePath('/wiedza/reklamacje/')).toBe(false);
	});
});

describe('parsePageUrl — walidacja adresu (serwer i przeglądarka)', () => {
	it.each([
		['https://www.auraconsulting.pl/wiedza/oc-programisty-b2b/', '/wiedza/oc-programisty-b2b/'],
		// Bez www i bez ukośnika — kanoniczny adres jest na www, z ukośnikiem (jak w mapie strony).
		['https://auraconsulting.pl/wiedza/oc-programisty-b2b', '/wiedza/oc-programisty-b2b/'],
		['  https://WWW.AuraConsulting.pl/regulacje/ai-act/  ', '/regulacje/ai-act/'],
		// Bez schematu — jak wklejone z paska adresu, który ukrywa https://.
		['www.auraconsulting.pl/ubezpieczenia/oc-mediow/', '/ubezpieczenia/oc-mediow/'],
		['https://www.auraconsulting.pl/zespol/marek-ciesla/', '/zespol/marek-ciesla/'],
		// Myślnik na brzegu segmentu nie przeszkadza, byle była litera albo cyfra.
		['https://www.auraconsulting.pl/wiedza/-x-/', '/wiedza/-x-/']
	])('przyjmuje %s', (input, path) => {
		expect(parsePageUrl(input)).toEqual({ ok: true, path, url: `${AC_SITE}${path}` });
	});

	it.each([
		['', 'Wklej adres'],
		['http://www.auraconsulting.pl/wiedza/llmjacking/', 'https://'],
		['https://evil.example/wiedza/llmjacking/', 'evil.example'],
		['https://cyber.auraconsulting.pl/wiedza/llmjacking/', 'cyber.auraconsulting.pl'],
		['https://www.auraconsulting.pl.evil.example/wiedza/x/', 'evil.example'],
		['https://www.auraconsulting.pl:8443/wiedza/llmjacking/', 'port'],
		['https://ktos@www.auraconsulting.pl/wiedza/llmjacking/', 'nazwę użytkownika'],
		['https://www.auraconsulting.pl/wiedza/llmjacking/?utm_source=x', 'parametry'],
		['https://www.auraconsulting.pl/kontakt/#formularz', 'kotwicę'],
		['https://www.auraconsulting.pl/', 'strona główna'],
		['https://www.auraconsulting.pl', 'strona główna'],
		['https://www.auraconsulting.pl/polityka-prywatnosci/', 'nie ma na liście'],
		['https://auraconsulting.pl/reklamacje', 'nie ma na liście'],
		['https://www.auraconsulting.pl/informacje-o-brokerze/', 'nie ma na liście'],
		['https://www.auraconsulting.pl/wiedza/%C5%BCycie/', 'znaki spoza'],
		['https://www.auraconsulting.pl/wiedza/oc_programisty/', 'znaki spoza'],
		['https://www.auraconsulting.pl/Wiedza/llmjacking/', 'znaki spoza'],
		['https://www.auraconsulting.pl/wiedza//llmjacking/', 'znaki spoza'],
		['https://www.auraconsulting.pl/wiedza/llmjacking.md', 'znaki spoza'],
		// Segment z samych myślników dałby pusty utm_content (i slug bez końcówki).
		['https://www.auraconsulting.pl/-/', 'samych myślników'],
		['https://www.auraconsulting.pl/wiedza/-/', 'samych myślników'],
		['https://www.auraconsulting.pl/wiedza/--/x/', 'samych myślników'],
		[`https://www.auraconsulting.pl/${'a'.repeat(300)}/`, 'za długi'],
		['javascript:alert(1)', 'nie wygląda'],
		['nie adres', 'nie wygląda']
	])('odrzuca %s', (input, fragment) => {
		const result = parsePageUrl(input);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error).toContain(fragment);
	});
});

describe('linkPagePath — dopasowanie linku do strony', () => {
	it.each([
		['https://www.auraconsulting.pl/wiedza/oc-programisty-b2b/', '/wiedza/oc-programisty-b2b/'],
		['https://auraconsulting.pl/wiedza/oc-programisty-b2b', '/wiedza/oc-programisty-b2b/'],
		['http://AURACONSULTING.PL/wiedza/oc-programisty-b2b/', '/wiedza/oc-programisty-b2b/'],
		// Query i kotwica w base_url nie przeszkadzają dopasowaniu (porównujemy host i ścieżkę).
		['https://www.auraconsulting.pl/wiedza/oc-programisty-b2b/?ref=x#a', '/wiedza/oc-programisty-b2b/']
	])('%s → %s', (base, path) => {
		expect(linkPagePath(base)).toBe(path);
	});

	it.each([
		'https://www.auraconsulting.pl/',
		'https://auraconsulting.pl',
		'https://www.auraconsulting.pl/polityka-prywatnosci/',
		'https://cyber.auraconsulting.pl/wiedza/oc-programisty-b2b/',
		'https://utratadochodu.pl/wiedza/oc-programisty-b2b/',
		'https://www.auraconsulting.pl:8080/wiedza/oc-programisty-b2b/',
		'ftp://www.auraconsulting.pl/wiedza/x/',
		'',
		null
	])('nie jest stroną z listy: %s', (base) => {
		expect(linkPagePath(base)).toBeNull();
	});
});

describe('pageLinkChannel — kanał linku do strony', () => {
	it('źródło i medium kanału oraz kampania wiedza', () => {
		expect(pageLinkChannel({ utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'wiedza' })).toBe('li');
		expect(pageLinkChannel({ utm_source: 'email', utm_medium: 'email', utm_campaign: 'wiedza' })).toBe('em');
		// Zestaw marki ma kampanie bio/post/… — to nie są linki stron.
		expect(pageLinkChannel({ utm_source: 'linkedin', utm_medium: 'social', utm_campaign: 'post' })).toBeNull();
		expect(pageLinkChannel({ utm_source: 'facebook', utm_medium: 'social', utm_campaign: 'wiedza' })).toBeNull();
		expect(pageLinkChannel({ utm_source: 'linkedin', utm_medium: 'email', utm_campaign: 'wiedza' })).toBeNull();
	});

	it('pageChannel: tylko znane klucze', () => {
		expect(pageChannel('li')?.slugPrefix).toBe('ac-li');
		expect(pageChannel('em')?.slugPrefix).toBe('ac-em');
		expect(pageChannel('fb')).toBeNull();
		expect(pageChannel(null)).toBeNull();
	});
});

describe('utm_content i slug', () => {
	it('content z ostatniego segmentu; z całej ścieżki przy kolizji', () => {
		expect(pageContent('/wiedza/oc-programisty-b2b/')).toBe('oc-programisty-b2b');
		expect(pageContent('/ubezpieczenia/oc-czlonkow-zarzadu-d-o/')).toBe('oc-czlonkow-zarzadu-d-o');
		expect(pageContent('/kontakt/')).toBe('kontakt');
		expect(pageContentFull('/wiedza/oc-programisty-b2b/')).toBe('wiedza-oc-programisty-b2b');
		expect(pageContentFull('/kontakt/')).toBe('kontakt');
	});

	it('istniejący ręczny link ma dokładnie ten slug i content', () => {
		expect(pageSlug('ac-li', pageContent('/wiedza/oc-programisty-b2b/'))).toBe('ac-li-oc-programisty-b2b');
	});

	it('długi slug przycięty na granicy słowa, bez myślnika na końcu', () => {
		const content = 'wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus';
		expect(pageSlug('ac-li', content)).toBe('ac-li-wypadek-przy-pracy-a-dlugie-l4-co');
		// Cięcie wypada tuż przed myślnikiem — całe słowo zostaje.
		const exact = `${'a'.repeat(34)}-ogon`;
		expect(pageSlug('ac-li', exact)).toBe(`ac-li-${'a'.repeat(34)}`);
		expect(pageSlug('ac-li', exact)).toHaveLength(MAX_SLUG);
		// Jedno długie słowo — cięcie twarde, ale zostaje coś z treści, nie sam prefiks.
		expect(pageSlug('ac-em', 'x'.repeat(50))).toBe(`ac-em-${'x'.repeat(34)}`);
	});

	it('sufiksy -2 … -9 mieszczą się w 40 znakach', () => {
		const content = 'wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus';
		expect(pageSlug('ac-li', content, 2)).toBe('ac-li-wypadek-przy-pracy-a-dlugie-l4-2');
		expect(pageSlug('ac-li', 'llmjacking', 9)).toBe('ac-li-llmjacking-9');
		const all = pageSlugCandidates('ac-li', content);
		expect(all).toHaveLength(9);
		expect(new Set(all).size).toBe(9);
		for (const slug of all) {
			expect(slug.length).toBeLessThanOrEqual(MAX_SLUG);
			expect(slug).toMatch(CUSTOM_SLUG_PATTERN);
			expect(slug.endsWith('-')).toBe(false);
		}
		expect(pageSlugCandidates('ac-em', 'kontakt')).toEqual([
			'ac-em-kontakt',
			...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `ac-em-kontakt-${n}`)
		]);
	});
});

describe('cleanPageTitle', () => {
	it('bez znaków sterujących i podwójnych odstępów, najwyżej 120 znaków', () => {
		expect(cleanPageTitle('  OC\u0000 programisty\n\tB2B  ')).toBe('OC programisty B2B');
		expect(cleanPageTitle('x'.repeat(200))).toHaveLength(120);
		expect(cleanPageTitle(null)).toBe('');
	});
});
