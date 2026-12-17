import { render } from 'svelte/server';
import { describe, expect, it } from 'vitest';
import { UTRATA_LINKS } from '$lib/utm-brand-set';
import { buildBrandSetView, type BrandLinkRow } from '$lib/utm-brand-view';
import type { BlogArticle } from '$lib/server/blog-articles';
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

type Blog = { articles: BlogArticle[]; error: string | null };

/** Artykuły jak z loadBlogArticles: najnowsze na górze, tytuły z llms.txt. */
const ARTICLES: BlogArticle[] = [
	{
		url: 'https://utratadochodu.pl/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/',
		path: '/blog/narty-snowboard-ubezpieczenie-od-utraty-dochodu/',
		title: 'Czy prywatne L4 zapłaci po wypadku na nartach lub snowboardzie?',
		description: 'Tak, jeśli wypadek zdarzył się na wyznaczonej trasie.',
		lastmod: '2026-12-15T21:31:00.000Z'
	},
	{
		url: 'https://utratadochodu.pl/blog/ciaza-wylaczenie-ubezpieczenie-utraty-dochodu/',
		path: '/blog/ciaza-wylaczenie-ubezpieczenie-utraty-dochodu/',
		title: 'Ciąża a ubezpieczenie od utraty dochodu',
		description: '',
		lastmod: '2026-11-23T22:07:00.000Z'
	},
	{
		url: 'https://utratadochodu.pl/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/',
		path: '/blog/wypadek-przy-pracy-a-dlugie-l4-co-mowi-zus-i-co-dzieje-sie-po-182-dniach/',
		title: 'Wypadek przy pracy a długie L4. Co mówi ZUS i co dzieje się po 182 dniach',
		description: 'Wypadek przy pracy rzadko zaczyna się dramatyczną sceną.',
		lastmod: null
	}
];

const COLOR = 'var(--svc-utratadochodu)';

function renderPage(
	opts: {
		links?: BrandLinkRow[];
		archived?: string[];
		shortBase?: string | null;
		mix?: Mix | null;
		blog?: Blog | Promise<Blog>;
	} = {}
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
		blog: opts.blog ?? { articles: [], error: null },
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

	it('jeden link = jeden wiersz: adres, dokładnie jeden Kopiuj i kopiowanie długiego adresu z UTM', () => {
		const rows = html.split('<li class="ul-row').slice(1);
		// 16 z zestawu + 1 z pozostałych.
		expect(rows).toHaveLength(UTRATA_LINKS.length + 1);
		for (const def of UTRATA_LINKS) {
			const r = rows.find((x) => x.includes(`id="url-id-${def.slug}"`));
			expect(r, def.slug).toBeDefined();
			// Pełny adres w tekście (schemat ukryty wizualnie) i w podpowiedzi.
			expect(r).toMatch(new RegExp(`>https://</span>hub\\.utratadochodu\\.pl/l/${def.slug}<`));
			expect(r).toContain(`title="https://hub.utratadochodu.pl/l/${def.slug}"`);
			expect(r!.match(/>\s*Kopiuj\s*</g)).toHaveLength(1);
			expect(r!.match(/aria-label="Kopiuj długi adres z UTM \(bez licznika kliknięć\)"/g)).toHaveLength(1);
		}
		expect(plain).toContain('Krótki link sam przekierowuje na stronę z parametrami UTM');
		expect(html).toContain('aria-live="polite"');
		// Długiego adresu nie ma na stronie jako bloku — tylko pod przyciskiem UTM.
		expect(html).not.toContain('Długi adres z UTM — skopiuj ręcznie');
	});

	it('artykuł spoza listy: pole adresu pod listą artykułów, bez wierszy, dopóki nic nie wklejono', () => {
		expect(html).toContain('id="ul-article-title"');
		expect(plain).toContain('Artykuł spoza listy');
		expect(html).toMatch(
			/<label class="form-label" for="ul-article-url">Nie ma go na liście\? Wklej adres artykułu lub strony z utratadochodu\.pl<\/label>/
		);
		expect(html).toContain('id="ul-article-url"');
		expect(plain).toContain('Liczy analityka');
		// Uzupełnienie listy: tuż pod „Artykułami z bloga”, przed pozostałymi linkami.
		expect(html.indexOf('id="artykuly"')).toBeLessThan(html.indexOf('id="ul-article-title"'));
		expect(html.indexOf('id="ul-article-title"')).toBeLessThan(html.indexOf('id="pozostale"'));
		expect(plain).toContain('Nowy artykuł trafia na listę wyżej najpóźniej po godzinie.');
		// Pusty input → żadnego linku z prefiksem na stronie.
		expect(html).not.toContain('id="art-li"');
	});

	it('grupy w kolejności, opis i wskazówka pozycji', () => {
		const order = ['Instagram', 'Facebook', 'TikTok', 'LinkedIn', 'Druk'].map((g) =>
			html.indexOf(`id="grupa-${g.toLowerCase()}"`)
		);
		expect(order.every((i) => i > -1)).toBe(true);
		expect([...order].sort((a, b) => a - b)).toEqual(order);
		expect(plain).toContain('Strona → Informacje → Witryna');
		expect(plain).toContain('Link w treści posta lub w komentarzu');
		// Liczba przy linku: 30 dni (tu wczytane, choć zerowe), reszta w podpowiedzi.
		expect(plain).toContain('Kliknięcia 30 dni');
		expect(html).toContain('title="Kliknięcia — 7 dni: 1, łącznie: 5"');
	});

	it('LinkedIn: sześć miejsc, każde z gotowym linkiem', () => {
		const li = html.slice(html.indexOf('id="grupa-linkedin"'), html.indexOf('id="grupa-druk"'));
		for (const slug of ['li-bio', 'li-polecane', 'li-firma', 'li-post', 'li-artykul', 'li-dm']) {
			expect(li).toContain(`id="url-id-${slug}"`);
		}
		expect(text(li)).toContain('Strona firmowa');
		expect(text(li)).toContain('Sekcja „Polecane”');
	});

	it('kod QR: pobieranie SVG przy każdym linku; przy druku miniatura i pobieranie PNG/SVG w wierszu', () => {
		expect(html).toContain('href="/utm/qr/id-fb-post?cel=krotki&amp;px=512&amp;pobierz=1"');
		expect(html).toContain('href="/utm/qr/id-ulotka?cel=krotki&amp;px=512&amp;pobierz=1"');
		expect(plain.match(/Pobierz PNG/g)).toHaveLength(1);
		expect(plain.match(/SVG do drukarni/g)).toHaveLength(1);

		const druk = html.slice(html.indexOf('id="grupa-druk"'), html.indexOf('id="pozostale"'));
		const qrImg = druk.indexOf('src="/utm/qr/id-ulotka?cel=krotki&amp;px=160"');
		const download = druk.indexOf('Pobierz PNG');
		const copy = druk.search(/>\s*Kopiuj\s*</);
		expect(qrImg).toBeGreaterThan(-1);
		expect(qrImg).toBeLessThan(download);
		expect(download).toBeLessThan(copy);
		// Jeden styl Kopiuj we wszystkich grupach; w druku puste miejsce po QR
		// trzyma kolumnę przycisków w jednej linii z innymi grupami.
		expect(druk).toMatch(/class="btn btn-primary ul-copy[^"]*"[^>]*>\s*Kopiuj/);
		expect(druk).toMatch(/class="ul-icon ul-slot[^"]*" aria-hidden="true"/);
		const ig = html.slice(html.indexOf('id="grupa-instagram"'), html.indexOf('id="grupa-facebook"'));
		expect(ig).toMatch(/class="btn btn-primary ul-copy[^"]*"[^>]*>\s*Kopiuj/);
		expect(ig).not.toContain('ul-slot');
	});

	it('pozostałe linki z nazwą; bez przycisku tworzenia, gdy komplet', () => {
		expect(plain).toContain('Pozostałe linki do utratadochodu.pl 1');
		expect(plain).toContain('Ads — grudzień');
		expect(plain).toContain('facebook / social / reklama1');
		expect(html).toContain('title="https://hub.utratadochodu.pl/l/reklama1"');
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
					blog: { articles: [], error: null },
					...view
				},
				form: null
			} as never
		}).body;
		const p = text(partial);

		expect(partial).toContain('action="?/createMissing"');
		const missing = UTRATA_LINKS.length - 3;
		expect(p).toContain(`Utwórz brakujące (${missing})`);
		expect(p).toContain(`Brakuje ${missing} z ${UTRATA_LINKS.length} linków zestawu`);
		expect(p.match(/nie utworzono/g)).toHaveLength(missing);
		expect(p).toContain('zarchiwizowany');
		expect(p).toContain('końcówka zajęta');
		expect(p).toContain('nie wklejaj tego adresu');
		// Kopiowanie (krótkie i długie) tylko przy działającym linku.
		expect(partial.match(/>\s*Kopiuj\s*</g)).toHaveLength(1);
		expect(partial.match(/aria-label="Kopiuj długi adres z UTM/g)).toHaveLength(1);
		// Adres brakującej pozycji widać jako zwykły tekst — co powstanie — ale nie
		// w polu z zaznaczaniem całości: dziś ten adres nie działa.
		expect(p).toContain('Powstanie jako hub.utratadochodu.pl/l/ig-bio');
		expect(p).toContain('hub.utratadochodu.pl/l/li-bio ma link innego serwisu');
		expect(partial.match(/class="ul-link mono(?: svelte-[a-z0-9]+)?"/g)).toHaveLength(1);
		expect(partial.match(/<li class="ul-row is-off/g)).toHaveLength(UTRATA_LINKS.length - 1);
	});

	it('nowe pozycje LinkedIn po wdrożeniu: nazwane u góry i przycisk tworzenia w nagłówku grupy', () => {
		const present = UTRATA_LINKS.filter((d) => !['li-polecane', 'li-firma', 'li-artykul'].includes(d.slug));
		const now = renderPage({ links: present.map((d) => row(d.slug)) });
		const t = text(now);
		expect(t).toContain(
			`Brakuje 3 z ${UTRATA_LINKS.length} linków zestawu: LinkedIn — Sekcja „Polecane”, Strona firmowa, Artykuł lub newsletter.`
		);
		// Dwa formularze: komunikat u góry i nagłówek grupy LinkedIn (skok z chipa ląduje tam).
		expect(now.match(/action="\?\/createMissing"/g)).toHaveLength(2);
		const li = now.slice(now.indexOf('id="grupa-linkedin"'), now.indexOf('id="grupa-druk"'));
		expect(li).toContain('action="?/createMissing"');
		expect(text(li)).toContain('Utwórz brakujące (3)');
		// Inne grupy, w których niczego nie brakuje, przycisku nie mają.
		const ig = now.slice(now.indexOf('id="grupa-instagram"'), now.indexOf('id="grupa-facebook"'));
		expect(ig).not.toContain('createMissing');
		expect(text(li)).toContain('Powstanie jako hub.utratadochodu.pl/l/li-polecane');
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

	it('przy linku: liczba z 30 dni (gdy wczytane), 7 dni i łącznie w podpowiedzi', () => {
		const withMonth = renderPage({ links: [row('ig-bio', { clicks_7d: 2, clicks_30d: 5, clicks_total: 1234 })] });
		expect(withMonth).toMatch(/title="Kliknięcia — 7 dni: 2, 30 dni: 5, łącznie: 1[\s\u00a0]?234"[^>]*>\s*5\s*</);
		expect(text(withMonth)).toContain('Kliknięcia 30 dni');
		// Bez kliknięć z 30 dni (błąd odczytu) kolumna pokazuje 7 dni i tak się nazywa.
		const without = renderPage({ links: [row('ig-bio', { clicks_7d: 2, clicks_total: 9 })], mix: null });
		expect(text(without)).toContain('Kliknięcia 7 dni');
		expect(without).toMatch(/title="Kliknięcia — 7 dni: 2, łącznie: 9"[^>]*>\s*2\s*</);
	});

	it('szerokość strony ograniczona, wiersze na wspólnej siatce (bez rozciągania)', () => {
		expect(html).toContain('class="ul-page');
		expect(html).not.toContain('class="ul-url');
		expect(html).not.toContain('<details');
	});

	describe('artykuły z bloga', () => {
		const withBlog = renderPage({ links: full, blog: { articles: ARTICLES, error: null } });
		const section = withBlog.slice(withBlog.indexOf('id="artykuly"'), withBlog.indexOf('id="ul-article"'));
		const rows = section.split('<li class="ul-row ul-blog-row').slice(1);

		it('grupa po zestawie marki, przed pozostałymi linkami; chip skoku z liczbą — pierwszy w rzędzie', () => {
			expect(withBlog.indexOf('id="grupa-druk"')).toBeLessThan(withBlog.indexOf('id="artykuly"'));
			expect(withBlog.indexOf('id="artykuly"')).toBeLessThan(withBlog.indexOf('id="pozostale"'));
			expect(text(section)).toContain('Artykuły z bloga 3');
			// Spacja przed liczbą naprawdę jest w HTML, nie tylko po zdjęciu znaczników.
			expect(section).toMatch(/Artykuły z bloga(?:<!--[^>]*-->)* <span class="ul-count[^"]*">3<\/span>/);
			const nav = withBlog.slice(withBlog.indexOf('<nav class="ul-jump'), withBlog.indexOf('</nav>'));
			const chip = /<a class="chip-filter[^"]*" href="#artykuly">[\s\S]*?<\/a>/.exec(nav)?.[0] ?? '';
			expect(text(chip).trim()).toBe('Artykuły z bloga 3');
			expect(chip).toMatch(/Artykuły z bloga(?:<!--[^>]*-->)* <span class="faint[^"]*">3<\/span>/);
			// Na telefonie rząd chipów się przewija — artykuły muszą być widać bez przewijania.
			expect(nav.indexOf('href="#artykuly"')).toBeLessThan(nav.indexOf('href="#grupa-instagram"'));
		});

		it('pole „Szukaj artykułu” nad wierszami', () => {
			expect(section).toMatch(/<input[^>]*placeholder="Szukaj artykułu"/);
			expect(section).toContain('aria-label="Szukaj artykułu"');
			expect(section.indexOf('Szukaj artykułu')).toBeLessThan(section.indexOf('<li class="ul-row'));
		});

		it('wiersz na artykuł: tytuł otwiera artykuł w nowej karcie (bez referrera), data zmiany DD.MM.RRRR i opis', () => {
			expect(rows).toHaveLength(ARTICLES.length);
			const [first, second, third] = rows;
			expect(first).toMatch(
				/<a class="ul-label ul-blog-title[^"]*" href="https:\/\/utratadochodu\.pl\/blog\/narty-snowboard-ubezpieczenie-od-utraty-dochodu\/" target="_blank" rel="noopener noreferrer"/
			);
			expect(text(first)).toContain('Czy prywatne L4 zapłaci po wypadku na nartach lub snowboardzie?');
			// 21:31 UTC to 22:31 w Warszawie — ten sam dzień. To lastmod, więc „zm.”, nie data publikacji.
			expect(first).toMatch(
				/<time datetime="2026-12-15T21:31:00\.000Z" title="Ostatnia zmiana artykułu \(z mapy strony\), nie data publikacji"[^>]*>zm\. 15\.12\.2026<\/time>/
			);
			expect(text(first)).toContain('zm. 15.12.2026 · Tak, jeśli wypadek zdarzył się na wyznaczonej trasie.');
			expect(text(section)).toContain('Ostatnio zmienione na górze.');
			expect(text(section)).not.toContain('Najnowsze na górze');
			// 22:07 UTC 23 listopada to już 23:07 — nadal 23.11 w Warszawie.
			expect(text(second)).toContain('23.11.2026');
			expect(text(second)).not.toContain(' · ');
			// Bez daty: sam opis, bez kropki na początku.
			expect(third).not.toContain('<time');
			expect(text(third)).toContain('Wypadek przy pracy rzadko zaczyna się dramatyczną sceną.');
			expect(text(third)).not.toContain('· Wypadek przy pracy rzadko');
		});

		it('cztery przyciski kopiowania na wiersz, z linkami z prefiksem kanału', () => {
			for (const [i, row] of rows.entries()) {
				const path = ARTICLES[i].path;
				const buttons = [
					...row.matchAll(
						/<button class="btn btn-ghost ul-chan[^"]*"[^>]*title="Kopiuj link ([^"]+)"[^>]*>[\s\S]*?<span class="ul-chan-label[^"]*">([^<]+)<\/span>/g
					)
				];
				expect(buttons.map((b) => [b[2], b[1]])).toEqual([
					['LinkedIn', `https://hub.utratadochodu.pl/li${path}`],
					['Facebook', `https://hub.utratadochodu.pl/fb${path}`],
					['Instagram', `https://hub.utratadochodu.pl/ig${path}`],
					['TikTok', `https://hub.utratadochodu.pl/tt${path}`]
				]);
				expect(row).toContain(`aria-label="Kopiuj link do artykułu: ${ARTICLES[i].title}"`);
				// Ikona kopiowania w każdym przycisku — na telefonie nie ma podpowiedzi „Kopiuj link…”.
				expect(row.match(/<svg class="ul-chan-icon[^"]*"[^>]*aria-hidden="true"/g)).toHaveLength(4);
			}
		});

		it('błąd pobrania: spokojna linia z odesłaniem do pola, bez wyszukiwarki i wierszy; reszta strony działa', () => {
			const failed = renderPage({
				links: full,
				blog: { articles: [], error: 'Nie udało się pobrać listy artykułów z utratadochodu.pl (strona nie odpowiedziała w ciągu 5 s).' }
			});
			const s = failed.slice(failed.indexOf('id="artykuly"'), failed.indexOf('id="ul-article"'));
			expect(text(s)).toContain(
				'Nie udało się pobrać listy artykułów z utratadochodu.pl (strona nie odpowiedziała w ciągu 5 s). Wklej adres w polu Artykuł spoza listy poniżej.'
			);
			expect(s).toContain('href="#ul-article"');
			expect(s).not.toContain('Szukaj artykułu');
			expect(s).not.toContain('<li');
			// Bez „0” — to nie znaczy „blog nie ma artykułów”, tylko „nie udało się pobrać”.
			expect(s).not.toContain('ul-count');
			expect(text(s)).toContain('Artykuły z bloga Liczy analityka');
			const nav = failed.slice(failed.indexOf('<nav class="ul-jump'), failed.indexOf('</nav>'));
			expect(text(/<a class="chip-filter[^"]*" href="#artykuly">[\s\S]*?<\/a>/.exec(nav)?.[0] ?? '').trim()).toBe('Artykuły z bloga');
			// Zestaw marki dalej ma swoje wiersze.
			expect(failed).toContain('id="url-id-li-post"');
		});

		it('pusta lista bez błędu: komunikat o braku artykułów', () => {
			const empty = text(renderPage({ links: full }));
			expect(empty).toContain('W mapie strony utratadochodu.pl nie ma żadnych artykułów');
		});

		it('lista jeszcze w drodze (strumień): sekcja stoi, z „wczytuję…”, reszta strony już jest', () => {
			const streaming = renderPage({ links: full, blog: new Promise<Blog>(() => {}) });
			const s = streaming.slice(streaming.indexOf('id="artykuly"'), streaming.indexOf('id="ul-article"'));
			expect(text(s)).toContain('Wczytuję listę artykułów z utratadochodu.pl…');
			expect(s).not.toContain('<li');
			expect(s).not.toContain('ul-count');
			expect(streaming).toContain('id="url-id-li-post"');
		});
	});

	it('bez short_base: ostrzeżenie, adresy HUB', () => {
		const noBrand = text(renderPage({ shortBase: null }));
		expect(noBrand).toContain('nie ma domeny krótkich linków');
		expect(noBrand).toContain('Powstanie jako hub.auraexpert.pl/l/ig-bio');
	});
});
