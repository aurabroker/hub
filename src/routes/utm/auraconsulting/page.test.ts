import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { AURACONSULTING_LINKS } from '$lib/utm-brand-set';
import type { PageLink, PageRow, PageRowsResult } from '$lib/utm-brand-pages';
import { buildBrandSetView, type BrandLinkRow } from '$lib/utm-brand-view';
import { channelMix } from '$lib/utm-charts';
import Page from './+page.svelte';

/** Strona z modelu zbudowanego tą samą drogą co w `load` (buildBrandSetView). */

const SITE = 'https://www.auraconsulting.pl';

function row(slug: string, extra: Partial<BrandLinkRow> = {}): BrandLinkRow {
	return {
		id: `id-${slug}`,
		slug,
		label: `AC — ${slug}`,
		final_url: `${SITE}/?utm_source=linkedin&utm_medium=social&utm_campaign=${slug}`,
		short_link: `https://hub.auraconsulting.pl/l/${slug}`,
		copy_short: `https://hub.auraconsulting.pl/l/${slug}`,
		brand_short: false,
		utm_source: 'linkedin',
		utm_medium: 'social',
		utm_campaign: slug,
		utm_content: null,
		created_at: '2026-12-22T10:00:00.000Z',
		clicks_7d: 0,
		clicks_total: 0,
		clicks_30d: 0,
		...extra
	};
}

const OC_LINK = row('ac-li-oc-programisty-b2b', {
	label: 'AC — LinkedIn: OC programisty B2B',
	utm_campaign: 'wiedza',
	utm_content: 'oc-programisty-b2b',
	clicks_7d: 2,
	clicks_30d: 7,
	clicks_total: 9
});

const PAGE_LINKS: PageLink[] = [{ path: '/wiedza/oc-programisty-b2b/', channel: 'li', link: OC_LINK }];

function page(path: string, title: string, extra: Partial<PageRow> = {}): PageRow {
	return {
		url: `${SITE}${path}`,
		path,
		title,
		description: '',
		lastmod: null,
		section: 'Wiedza',
		links: { li: null, em: null },
		listed: true,
		...extra
	};
}

const ROWS: PageRow[] = [
	page('/wiedza/oc-programisty-b2b/', 'Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić', {
		description: 'Co zwykle obejmuje, czego nie.',
		lastmod: '2026-12-22T00:00:00.000Z',
		links: { li: OC_LINK, em: null }
	}),
	page('/wiedza/llmjacking/', 'LLMjacking: kradzież kluczy API i rachunek za tokeny', {
		lastmod: '2026-11-07T00:00:00.000Z'
	}),
	page('/regulacje/ai-act/', 'AI Act: czym jest', { section: 'Regulacje', lastmod: '2026-11-21T00:00:00.000Z' }),
	page('/kontakt/', 'Kontakt', { section: 'Inne', lastmod: '2026-12-16T00:00:00.000Z' })
];

const COLOR = 'var(--svc-auraconsulting)';

function renderPage(
	opts: {
		links?: BrandLinkRow[];
		pages?: PageRowsResult | Promise<PageRowsResult>;
		pageLinks?: PageLink[];
		mix?: Parameters<typeof channelMix>[0] | null;
		form?: unknown;
		destination?: boolean;
		shortBase?: string | null;
	} = {}
) {
	const links = opts.links ?? AURACONSULTING_LINKS.map((d) => row(d.slug, { clicks_30d: 1 }));
	const view = buildBrandSetView({
		defs: AURACONSULTING_LINKS,
		links,
		setSlugRows: links.map((l) => ({ slug: l.slug, archived: false }))
	});
	const data = {
		destination:
			opts.destination === false
				? null
				: {
						name: 'Aura Consulting',
						base_url: 'https://auraconsulting.pl',
						short_base: opts.shortBase === undefined ? 'https://hub.auraconsulting.pl' : opts.shortBase
					},
		shortBase: opts.shortBase === null ? 'https://hub.auraexpert.pl' : (opts.shortBase ?? 'https://hub.auraconsulting.pl'),
		color: COLOR,
		channels: opts.mix === null ? null : channelMix(opts.mix ?? []),
		clicksError: opts.mix === null ? 'Nie udało się wczytać kliknięć do wykresu. timeout' : null,
		pageLinks: opts.pageLinks ?? PAGE_LINKS,
		pages: opts.pages ?? { rows: ROWS, error: null },
		...view
	};
	return render(Page, { props: { data, form: opts.form ?? null } as never });
}

/** Tekst bez znaczników — do szukania fraz. */
function text(html: string): string {
	return html
		.replace(/<!--[\s\S]*?-->/g, '')
		.replace(/<[^>]+>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/[ \t\n]+/g, ' ');
}

describe('strona UTM — Aura Consulting', () => {
	const rendered = renderPage();
	const html = rendered.body;
	const plain = text(html);

	it('tytuł, domena i karta przeglądarki Aura Consulting; ani śladu Utraty', () => {
		expect(html).toMatch(/<span class="ul-host[^"]*">auraconsulting\.pl<\/span> <h1 class="page-title[^"]*">Linki Aura Consulting<\/h1>/);
		expect(rendered.head).toContain('<title>UTM — Aura Consulting — Aura HUB</title>');
		expect(html).toContain(`style="--svc: ${COLOR}"`);
		expect(html + rendered.head).not.toMatch(/utratadochodu|Utrata/);
		// Prefiksy kanałów to mechanizm Utraty — tu ich nie ma.
		expect(html).not.toContain('id="artykuly"');
		expect(html).not.toContain('Liczy analityka');
	});

	it('adresy z domeny marki hub.auraconsulting.pl, bez ostrzeżenia o short_base', () => {
		expect(plain).not.toContain('nie ma domeny krótkich linków');
		expect(html).toMatch(/>https:\/\/<\/span>hub\.auraconsulting\.pl\/l\/ac-li-bio</);
		expect(html).not.toContain('hub.auraexpert.pl/l/');
	});

	it('brak short_base → ostrzeżenie, że adresy idą przez HUB zamiast hub.auraconsulting.pl', () => {
		const noBase = text(renderPage({ shortBase: null }).body);
		expect(noBase).toContain('nie ma domeny krótkich linków');
		expect(noBase).toContain('zamiast hub.auraconsulting.pl');
	});

	it('zestaw marki: LinkedIn (6), E-mail (1), Druk (1) z kodem QR', () => {
		const order = ['linkedin', 'e-mail', 'druk'].map((g) => html.indexOf(`id="grupa-${g}"`));
		expect(order.every((i) => i > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		for (const def of AURACONSULTING_LINKS) expect(html, def.slug).toContain(`id="url-id-${def.slug}"`);
		expect(plain).toContain('Podpis w mailu');
		expect(plain).toContain('Stopka/podpis w programie pocztowym');
		const druk = html.slice(html.indexOf('id="grupa-druk"'), html.indexOf('id="strony"'));
		expect(druk).toContain('src="/utm/qr/id-ac-wizytowka?cel=krotki&amp;px=160"');
		expect(text(druk)).toContain('Pobierz PNG');
	});

	it('brakująca pozycja zestawu: „Powstanie jako hub.auraconsulting.pl/l/ac-…” i przycisk tworzenia', () => {
		const partial = renderPage({ links: [row('ac-li-bio')] }).body;
		expect(text(partial)).toContain('Powstanie jako hub.auraconsulting.pl/l/ac-email-podpis');
		expect(text(partial)).toContain(`Utwórz brakujące (${AURACONSULTING_LINKS.length - 1})`);
	});

	describe('strony i artykuły', () => {
		const section = html.slice(html.indexOf('id="strony"'), html.indexOf('id="ul-page"'));
		const rows = section.split('<li class="ul-row ul-blog-row ul-page-row').slice(1);

		it('sekcja po zestawie, przed polem „Strona spoza listy” i pozostałymi; chip z liczbą pierwszy', () => {
			expect(html.indexOf('id="grupa-druk"')).toBeLessThan(html.indexOf('id="strony"'));
			expect(html.indexOf('id="strony"')).toBeLessThan(html.indexOf('id="ul-page"'));
			expect(html.indexOf('id="ul-page"')).toBeLessThan(html.indexOf('id="pozostale"'));
			expect(text(section)).toContain('Strony i artykuły 4');
			const nav = html.slice(html.indexOf('<nav class="ul-jump'), html.indexOf('</nav>'));
			const chip = /<a class="chip-filter[^"]*" href="#strony">[\s\S]*?<\/a>/.exec(nav)?.[0] ?? '';
			expect(text(chip).trim()).toBe('Strony i artykuły 4');
			expect(nav.indexOf('href="#strony"')).toBeLessThan(nav.indexOf('href="#grupa-linkedin"'));
		});

		it('kolumna „Kliknięcia 30 dni” i suma kliknięć linków strony', () => {
			expect(text(section)).toContain('Strony i artykuły 4 Kliknięcia 30 dni');
			const [oc, llm] = rows;
			expect(oc).toMatch(/title="Kliknięcia 30 dni — LinkedIn: 7"[^>]*>\s*7\s*</);
			// Strona bez linku: kreska, nie zero.
			expect(llm).toMatch(/class="ul-num[^"]*faint[^"]*"[^>]*>\s*—\s*</);
		});

		it('starsze linki strony w kanale liczą się do sumy; przycisk kopiuje najnowszy', () => {
			const older = row('ac-li-oc-stary', { utm_campaign: 'wiedza', utm_content: 'oc-v1', clicks_30d: 20 });
			const withOlder = renderPage({ pageLinks: [{ ...PAGE_LINKS[0], older: [older] }] }).body;
			const s = withOlder.slice(withOlder.indexOf('id="strony"'), withOlder.indexOf('id="ul-page"'));
			const [oc] = s.split('<li class="ul-row ul-blog-row ul-page-row').slice(1);
			expect(oc).toMatch(/title="Kliknięcia 30 dni — LinkedIn: 27 \(2 linki\)"[^>]*>\s*27\s*</);
			expect(oc).toContain('title="Kopiuj https://hub.auraconsulting.pl/l/ac-li-oc-programisty-b2b — kliknięcia 30 dni: 27"');
			expect(oc).not.toContain('ac-li-oc-stary');
		});

		it('wiersz: tytuł otwiera stronę bez referrera; dział, data zmiany i opis', () => {
			expect(rows).toHaveLength(ROWS.length);
			const [oc, , ai, kontakt] = rows;
			expect(oc).toMatch(
				/<a class="ul-label ul-blog-title[^"]*" href="https:\/\/www\.auraconsulting\.pl\/wiedza\/oc-programisty-b2b\/" target="_blank" rel="noopener noreferrer"/
			);
			expect(text(oc)).toContain('Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić');
			expect(text(oc)).toContain('Wiedza · zm. 22.12.2026 · Co zwykle obejmuje, czego nie.');
			expect(text(ai)).toContain('Regulacje · zm. 21.11.2026');
			expect(text(kontakt)).toContain('Inne · zm. 16.12.2026');
		});

		it('przyciski kanałów: istniejący link → Kopiuj krótki adres; brak → formularz createPageLink', () => {
			const [oc, llm] = rows;
			// LinkedIn strony OC programisty: link istnieje — przycisk kopiuje go (z kliknięciami w podpowiedzi).
			expect(oc).toMatch(
				/<button class="btn btn-ghost ul-chan[^"]*" type="button" title="Kopiuj https:\/\/hub\.auraconsulting\.pl\/l\/ac-li-oc-programisty-b2b — kliknięcia 30 dni: 7"[^>]*>[\s\S]*?<span class="ul-chan-label[^"]*">LinkedIn<\/span>/
			);
			// E-mail tej samej strony: jeszcze nie ma — formularz z adresem strony i kanałem.
			const forms = [...oc.matchAll(/<form class="ul-chan-form[^"]*" method="POST" action="\?\/createPageLink">([\s\S]*?)<\/form>/g)];
			expect(forms).toHaveLength(1);
			expect(forms[0][1]).toContain(`<input type="hidden" name="url" value="${SITE}/wiedza/oc-programisty-b2b/"`);
			expect(forms[0][1]).toContain('<input type="hidden" name="channel" value="em"');
			expect(forms[0][1]).toContain(
				'<input type="hidden" name="title" value="Ubezpieczenie OC programisty na B2B: co obejmuje i kiedy kupić"'
			);
			expect(forms[0][1]).toMatch(/aria-label="Utwórz link E-mail"[\s\S]*?>E-mail<\/span>/);
			// Strona bez linków: dwa formularze, zero przycisków kopiowania.
			expect(llm.match(/action="\?\/createPageLink"/g)).toHaveLength(2);
			expect(llm).not.toContain('title="Kopiuj');
			expect(llm).toContain('aria-label="Linki do strony: LLMjacking: kradzież kluczy API i rachunek za tokeny"');
		});

		it('pole „Szukaj strony” i opis adresu krótkiego linku', () => {
			expect(section).toMatch(/<input[^>]*placeholder="Szukaj strony"/);
			expect(text(section)).toContain('hub.auraconsulting.pl/l/ac-li-…');
		});

		it('lista w drodze: „Wczytuję…”, reszta strony już jest', () => {
			const streaming = renderPage({ pages: new Promise<PageRowsResult>(() => {}) }).body;
			const s = streaming.slice(streaming.indexOf('id="strony"'), streaming.indexOf('id="ul-page"'));
			expect(text(s)).toContain('Wczytuję listę stron z auraconsulting.pl…');
			expect(s).not.toContain('<li');
			expect(streaming).toContain('id="url-id-ac-li-post"');
		});

		it('błąd pobrania: komunikat z odesłaniem do pola, a strony z linkami nadal mają wiersze', () => {
			const failed = renderPage({
				pages: {
					rows: [ROWS[0]].map((r) => ({ ...r, listed: false, lastmod: null, description: '' })),
					error: 'Nie udało się pobrać listy stron z auraconsulting.pl (strona nie odpowiedziała w ciągu 5 s).'
				}
			}).body;
			const s = failed.slice(failed.indexOf('id="strony"'), failed.indexOf('id="ul-page"'));
			expect(text(s)).toContain(
				'Nie udało się pobrać listy stron z auraconsulting.pl (strona nie odpowiedziała w ciągu 5 s). Wklej adres w polu Strona spoza listy poniżej.'
			);
			expect(s).not.toContain('ul-count');
			expect(s.match(/<li class="ul-row/g)).toHaveLength(1);
			expect(text(s)).toContain('spoza mapy strony');
		});

		it('pusta lista bez błędu: komunikat', () => {
			const empty = text(renderPage({ pages: { rows: [], error: null } }).body);
			expect(empty).toContain('W mapie strony auraconsulting.pl nie ma żadnych stron');
		});
	});

	it('strona spoza listy: pole adresu, bez wierszy, dopóki nic nie wklejono', () => {
		const s = html.slice(html.indexOf('id="ul-page"'), html.indexOf('id="pozostale"'));
		expect(s).toMatch(
			/<label class="form-label" for="ul-page-url">Nie ma jej na liście\? Wklej adres strony z auraconsulting\.pl<\/label>/
		);
		expect(s).toContain('placeholder="https://www.auraconsulting.pl/wiedza/…"');
		expect(text(s)).toContain('utm_campaign=wiedza');
		expect(s).not.toContain('<li');
	});

	it('pozostałe linki do auraconsulting.pl', () => {
		const withOther = renderPage({
			links: [...AURACONSULTING_LINKS.map((d) => row(d.slug)), row('ac-ads', { label: 'Ads — OC IT', utm_source: 'google', utm_medium: 'cpc' })]
		}).body;
		expect(text(withOther)).toContain('Pozostałe linki do auraconsulting.pl 1');
		expect(text(withOther)).toContain('google / cpc / ac-ads');
	});

	it('bez serwisu w słownikach: komunikat z kodem auraconsulting, przyciski tworzenia wyłączone', () => {
		const missing = renderPage({ destination: false }).body;
		expect(text(missing)).toContain('W słownikach nie ma serwisu auraconsulting');
		const s = missing.slice(missing.indexOf('id="strony"'), missing.indexOf('id="ul-page"'));
		expect(s).toMatch(/<button class="btn btn-ghost ul-chan is-new[^"]*" type="submit" disabled/);
	});

	it('wynik akcji bez JS (przeładowanie): komunikat u góry z adresem nowego linku', () => {
		const after = text(
			renderPage({
				form: {
					pageLink: {
						url: `${SITE}/wiedza/llmjacking/`,
						channel: 'em',
						short: 'https://hub.auraconsulting.pl/l/ac-em-llmjacking',
						slug: 'ac-em-llmjacking',
						created: true
					}
				}
			}).body
		);
		expect(after).toContain('Utworzono link https://hub.auraconsulting.pl/l/ac-em-llmjacking — skopiuj go z wiersza strony.');
		const error = text(renderPage({ form: { error: 'Link LinkedIn do tej strony jest zarchiwizowany' } }).body);
		expect(error).toContain('Link LinkedIn do tej strony jest zarchiwizowany');
	});
});
