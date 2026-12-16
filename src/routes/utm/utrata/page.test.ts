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
		expect(plain.match(/⧉ Kopiuj(?! długi)/g)).toHaveLength(14);
		expect(plain.match(/⧉ Kopiuj długi adres/g)).toHaveLength(14);
		// Krótki link to ten „z UTM” — wstęp mówi, żeby wklejać właśnie jego.
		expect(plain).toContain('Krótki link sam przekierowuje na stronę z parametrami UTM');
		expect(plain).toContain('Długi adres z UTM (bez licznika kliknięć)');
		expect(html).toContain('aria-live="polite"');
	});

	it('grupy w kolejności, opis i wskazówka pozycji', () => {
		const order = ['Instagram', 'Facebook', 'TikTok', 'LinkedIn', 'Druk'].map((g) =>
			html.indexOf(`id="grupa-${g.toLowerCase()}"`)
		);
		expect(order.every((i) => i > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(plain).toContain('Strona → Informacje → Witryna');
		expect(plain).toContain('Link w treści posta lub w komentarzu');
		expect(plain).toContain('Kliknięcia: 7 dni 1 · łącznie 5');
	});

	it('kod QR: pobieranie SVG przy każdym linku; przy druku obrazek i pobieranie przed kopiowaniem', () => {
		expect(html).toContain('href="/utm/qr/id-fb-post?cel=krotki&amp;px=512&amp;pobierz=1"');
		expect(html).toContain('href="/utm/qr/id-ulotka?cel=krotki&amp;px=512&amp;pobierz=1"');
		expect(plain.match(/Pobierz kod QR \(PNG — obrazek\)/g)).toHaveLength(1);
		expect(plain.match(/SVG \(do drukarni\)/g)).toHaveLength(1);

		const druk = html.slice(html.indexOf('id="grupa-druk"'), html.indexOf('id="pozostale"'));
		const qrImg = druk.indexOf('src="/utm/qr/id-ulotka?cel=krotki&amp;px=320"');
		const download = druk.indexOf('Pobierz kod QR (PNG');
		const copy = druk.indexOf('⧉ Kopiuj');
		expect(qrImg).toBeGreaterThan(-1);
		expect(qrImg).toBeLessThan(download);
		expect(download).toBeLessThan(copy);
		// Kopiowanie w druku jest drugorzędne, w pozostałych grupach — główne.
		expect(druk).toMatch(/class="btn ul-tap ul-copy[^"]*btn-ghost[^"]*"[^>]*>\s*⧉ Kopiuj/);
	});

	it('pozostałe linki z nazwą; bez przycisku tworzenia, gdy komplet', () => {
		expect(plain).toContain('Pozostałe linki do utratadochodu.pl (1)');
		expect(plain).toContain('Ads — grudzień');
		expect(plain).toContain('https://hub.utratadochodu.pl/l/reklama1');
		expect(html).not.toContain('?/createMissing');
	});

	it('brakujące, zarchiwizowane i zajęte: bez kopiowania i bez pola adresu; przycisk „Utwórz brakujące"', () => {
		const links = [row('fb-post')];
		const view = buildBrandSetView({
			defs: UTRATA_LINKS,
			links,
			setSlugRows: [
				{ slug: 'fb-post', archived: false },
				{ slug: 'fb-dm', archived: true },
				{ slug: 'li-bio', archived: false }
			]
		});
		const partial = render(Page, {
			props: {
				data: {
					destination: { name: 'Utrata Dochodu', base_url: 'https://utratadochodu.pl', short_base: 'https://hub.utratadochodu.pl' },
					shortBase: 'https://hub.utratadochodu.pl',
					...view
				},
				form: null
			} as never
		}).body;
		const p = text(partial);

		expect(partial).toContain('action="?/createMissing"');
		expect(p).toContain('Utwórz brakujące (10)');
		expect(p.match(/nie utworzono/g)).toHaveLength(10);
		expect(p).toContain('zarchiwizowany');
		expect(p).toContain('końcówka zajęta');
		expect(p).toContain('nie wklejaj tego adresu');
		expect(p.match(/⧉ Kopiuj(?! długi)/g)).toHaveLength(1);
		// Adres brakującej pozycji widać jako zwykły tekst — co powstanie — ale nie
		// w polu z zaznaczaniem całości: dziś ten adres nie działa.
		expect(p).toContain('Powstanie jako: https://hub.utratadochodu.pl/l/ig-bio');
		expect(p).toContain('Adres z zestawu: https://hub.utratadochodu.pl/l/li-bio');
		expect(partial.match(/class="ul-url mono(?: svelte-[a-z0-9]+)?"/g)).toHaveLength(1);
	});

	it('bez short_base: ostrzeżenie, adresy HUB', () => {
		const noBrand = text(renderPage({ shortBase: null }));
		expect(noBrand).toContain('nie ma domeny krótkich linków');
		expect(noBrand).toContain('https://hub.auraexpert.pl/l/ig-bio');
	});
});
