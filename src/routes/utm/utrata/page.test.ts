import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { UTRATA_LINKS } from '$lib/utm-brand-set';
import { buildBrandSetView, type BrandLinkRow } from '$lib/utm-brand-view';
import Page from './+page.svelte';

/** Strona z modelu zbudowanego tą samą drogą co w `load` (buildBrandSetView). */

function row(slug: string, extra: Partial<BrandLinkRow> = {}): BrandLinkRow {
	return {
		id: `id-${slug}`,
		slug,
		label: `UD — ${slug}`,
		final_url: `https://utratadochodu.pl/?utm_source=facebook&utm_medium=social&utm_campaign=${slug}`,
		short_link: `https://hub.utratadochodu.pl/l/${slug}`,
		copy_short: `https://hub.utratadochodu.pl/l/${slug}`,
		brand_short: true,
		utm_source: 'facebook',
		utm_medium: 'social',
		utm_campaign: slug,
		utm_content: null,
		created_at: '2026-12-16T10:00:00.000Z',
		clicks_7d: 0,
		clicks_total: 0,
		...extra
	};
}

function renderPage(opts: { links?: BrandLinkRow[]; archived?: string[]; shortBase?: string | null } = {}) {
	const links = opts.links ?? [];
	const view = buildBrandSetView({
		defs: UTRATA_LINKS,
		links,
		setSlugRows: [
			...links.map((l) => ({ slug: l.slug, archived: false })),
			...(opts.archived ?? []).map((slug) => ({ slug, archived: true }))
		]
	});
	const shortBase = opts.shortBase === undefined ? 'https://hub.utratadochodu.pl' : opts.shortBase;
	const data = {
		destination: { name: 'Utrata Dochodu', base_url: 'https://utratadochodu.pl', short_base: shortBase },
		shortBase: shortBase ?? 'https://hub.auraexpert.pl',
		...view
	};
	return render(Page, { props: { data, form: null } as never }).body;
}

/** Tekst bez znaczników — do szukania fraz. */
function text(html: string): string {
	return html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/[ \t\n]+/g, ' ');
}

describe('strona UTM — Utrata', () => {
	const full = UTRATA_LINKS.map((d) => row(d.slug, { clicks_7d: 1, clicks_total: 5 }));
	const html = renderPage({ links: [...full, row('reklama1', { label: 'Ads — grudzień' })] });
	const plain = text(html);

	it('adresy marki dla każdej pozycji zestawu i przyciski Kopiuj', () => {
		for (const def of UTRATA_LINKS) {
			expect(plain).toContain(`https://hub.utratadochodu.pl/l/${def.slug}`);
		}
		// 13 z zestawu + 1 z pozostałych.
		expect(plain.match(/⧉ Kopiuj(?! pełny)/g)).toHaveLength(14);
		expect(plain.match(/⧉ Kopiuj pełny adres/g)).toHaveLength(14);
	});

	it('grupy w kolejności, opis i wskazówka pozycji', () => {
		const order = ['Instagram', 'Facebook', 'TikTok', 'LinkedIn', 'Druk'].map((g) =>
			html.indexOf(`id="grupa-${g.toLowerCase()}"`)
		);
		expect(order.every((i) => i > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(plain).toContain('Strona → Informacje → Witryna');
		expect(plain).toContain('Kliknięcia: 7 dni 1 · łącznie 5');
	});

	it('kod QR: pobieranie SVG przy każdym linku, przy druku obrazek i przycisk główny', () => {
		expect(html).toContain('href="/utm/qr/id-fb-post?cel=krotki&amp;px=512&amp;pobierz=1"');
		expect(html).toContain('src="/utm/qr/id-ulotka?cel=krotki&amp;px=320"');
		expect(plain).toContain('Pobierz kod QR (SVG)');
		expect(plain.match(/Pobierz kod QR \(SVG\)/g)).toHaveLength(1);
	});

	it('pozostałe linki z nazwą; bez przycisku tworzenia, gdy komplet', () => {
		expect(plain).toContain('Pozostałe linki do utratadochodu.pl (1)');
		expect(plain).toContain('Ads — grudzień');
		expect(plain).toContain('https://hub.utratadochodu.pl/l/reklama1');
		expect(html).not.toContain('?/createMissing');
	});

	it('brakujące i zarchiwizowane: wyszarzone, bez kopiowania; przycisk „Utwórz brakujące"', () => {
		const partial = renderPage({ links: [row('fb-post')], archived: ['fb-dm'] });
		const p = text(partial);

		expect(partial).toContain('action="?/createMissing"');
		expect(p).toContain('Utwórz brakujące (11)');
		expect(p.match(/nie utworzono/g)).toHaveLength(11);
		expect(p).toContain('zarchiwizowany');
		expect(partial.match(/class="ul-item[^"]*ul-inactive/g)).toHaveLength(12);
		expect(p.match(/⧉ Kopiuj(?! pełny)/g)).toHaveLength(1);
		// Adres brakującej pozycji widać (wyszarzony), żeby wiedzieć, co powstanie.
		expect(p).toContain('https://hub.utratadochodu.pl/l/ig-bio');
	});

	it('bez short_base: ostrzeżenie, adresy HUB', () => {
		const noBrand = text(renderPage({ shortBase: null }));
		expect(noBrand).toContain('nie ma domeny krótkich linków');
		expect(noBrand).toContain('https://hub.auraexpert.pl/l/ig-bio');
	});
});
