import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { UTRATA_LINKS } from '$lib/utm-brand-set';
import { buildBrandSetView, type BrandLinkRow } from '$lib/utm-brand-view';
import { channelMix } from '$lib/utm-charts';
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

type Mix = Parameters<typeof channelMix>[0];

const COLOR = 'var(--svc-utratadochodu)';

function renderPage(
	opts: { links?: BrandLinkRow[]; archived?: string[]; shortBase?: string | null; mix?: Mix | null } = {}
) {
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
		color: COLOR,
		channels: opts.mix === null ? null : channelMix(opts.mix ?? []),
		clicksError: opts.mix === null ? 'Nie udało się wczytać kliknięć do wykresu. timeout' : null,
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
					color: COLOR,
					channels: channelMix([]),
					clicksError: null,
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

	it('pasek w kolorze serwisu tylko przy domenie i tytule; grupy zestawu bez kolorowych kropek', () => {
		expect(html).toContain(`class="ul-head`);
		expect(html).toContain(`style="--svc: ${COLOR}"`);
		expect(html).toMatch(/<div class="ul-head-band[^"]*"><span class="ul-host[^"]*">utratadochodu\.pl<\/span> <h1/);
		expect(html).not.toContain('--ch-');
		expect(html).not.toContain('ul-dot');
	});

	it('skąd kliknięcia: pasek 100% w odcieniach koloru serwisu, od największego kanału; procenty i liczby jako tekst', () => {
		const mixed = renderPage({
			links: full,
			mix: [
				{ source: 'facebook', medium: 'social', clicks: 30 },
				{ source: 'instagram', medium: 'social', clicks: 60 },
				{ source: 'qr', medium: 'print', clicks: 9 },
				{ source: 'targi', medium: 'event', clicks: 1 }
			]
		});
		const t = text(mixed);
		expect(t).toContain('Skąd kliknięcia — 30 dni');
		expect(t).toContain('100 kliknięć');
		expect(t).toMatch(/Instagram 60% 60 .*Facebook 30% 30 .*Druk 9% 9 .*Inne 1% 1/);
		expect(mixed).toContain('aria-label="Udział kanałów w kliknięciach z 30 dni: Instagram 60%, Facebook 30%, Druk 9%, Inne 1%"');
		// Największy kanał w pełnym kolorze serwisu, najmniejszy najjaśniejszy.
		expect(mixed).toContain('flex-grow: 60; background: color-mix(in srgb, var(--svc) 100%, var(--color-surface))');
		expect(mixed).toContain('flex-grow: 1; background: color-mix(in srgb, var(--svc) 28%, var(--color-surface))');
	});

	it('skąd kliknięcia: bez kliknięć spokojny komunikat, bez paska i bez „0 kliknięć"', () => {
		expect(plain).toContain('Brak kliknięć w ostatnich 30 dniach.');
		expect(plain).not.toContain('0 kliknięć');
		expect(html).not.toContain('class="ul-mix-bar');
	});

	it('skąd kliknięcia: błąd odczytu → komunikat zamiast paska', () => {
		const failed = text(renderPage({ links: full, mix: null }));
		expect(failed).toContain('Nie udało się wczytać kliknięć do wykresu. timeout');
		expect(failed).not.toContain('Brak kliknięć w ostatnich 30 dniach');
	});

	it('przy linku: 7 dni, 30 dni (gdy wczytane) i łącznie', () => {
		const withMonth = text(
			renderPage({ links: [row('ig-bio', { clicks_7d: 2, clicks_30d: 5, clicks_total: 1234 })] })
		);
		expect(withMonth).toContain('Kliknięcia: 7 dni 2 · 30 dni 5 · łącznie 1234');
		const without = text(renderPage({ links: [row('ig-bio', { clicks_7d: 2, clicks_total: 9 })] }));
		expect(without).toContain('Kliknięcia: 7 dni 2 · łącznie 9');
	});

	it('bez short_base: ostrzeżenie, adresy HUB', () => {
		const noBrand = text(renderPage({ shortBase: null }));
		expect(noBrand).toContain('nie ma domeny krótkich linków');
		expect(noBrand).toContain('https://hub.auraexpert.pl/l/ig-bio');
	});
});
