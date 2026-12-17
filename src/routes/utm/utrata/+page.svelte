<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import { shortLinkUrl, slugifyUtm } from '$lib/utm';
	import {
		BRAND_PREFIX_CAMPAIGN,
		BRAND_PREFIX_MEDIUM,
		brandPrefixLinks,
		storedUtmContent
	} from '$lib/utm-brand-prefix';
	import type { BrandLinkRow } from '$lib/utm-brand-view';
	import { clicksWord, fmtCount } from '$lib/utm-charts';
	import type { ActionData, PageServerData } from './$types';

	let { data, form }: { data: PageServerData; form: ActionData } = $props();

	/** Grupa „Druk" ma przy linku miniaturę kodu QR i jego pobieranie — tam to jest produkt. */
	const PRINT_GROUP = 'Druk';

	const STATUS_LABELS = {
		missing: 'nie utworzono',
		archived: 'zarchiwizowany',
		taken: 'końcówka zajęta'
	} as const;

	const UTM_COPY_HINT = 'Kopiuj długi adres z UTM (bez licznika kliknięć)';

	/** Liczba przy linku: 30 dni, gdy wczytane; inaczej 7 dni ze statystyk linku. */
	const monthLoaded = $derived(data.channels !== null);

	// --- Kopiowanie ----------------------------------------------------------
	// Telefon to częste miejsce użycia. Schowek bywa niedostępny (stara
	// przeglądarka, brak uprawnień) — wtedy próbujemy starej drogi, a na końcu
	// zaznaczamy adres, żeby dało się go skopiować palcem.
	let feedback = $state<{ key: string; ok: boolean } | null>(null);
	/** Tekst dla czytników ekranu — etykieta przycisku zmienia się bez ogłoszenia. */
	let announcement = $state('');
	/** Wiersz, pod którym pokazujemy długi adres do ręcznego skopiowania. */
	let revealed = $state('');
	let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

	/**
	 * `onReveal` odsłania adres na stronie, zanim go zaznaczymy — dla linków,
	 * których adres nie stoi w wierszu (długi adres z UTM, linki artykułów).
	 */
	async function copy(value: string, key: string, elementId: string, onReveal?: () => void) {
		let ok = false;
		try {
			if (navigator.clipboard?.writeText) {
				await navigator.clipboard.writeText(value);
				ok = true;
			}
		} catch {
			ok = false;
		}
		if (!ok) ok = legacyCopy(value);
		if (!ok) {
			// Długi adres nie stoi na stronie — odsłaniamy go pod wierszem i zaznaczamy.
			if (onReveal) {
				onReveal();
				await tick();
			} else if (elementId.startsWith('full-')) {
				revealed = elementId.slice('full-'.length);
				await tick();
			}
			selectElement(elementId);
		}

		feedback = { key, ok };
		announcement = ok ? 'Skopiowano adres' : 'Adres zaznaczony — skopiuj go ręcznie';
		clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(
			() => {
				feedback = null;
				announcement = '';
			},
			ok ? 2000 : 6000
		);
	}

	function legacyCopy(value: string): boolean {
		const area = document.createElement('textarea');
		area.value = value;
		area.setAttribute('readonly', '');
		area.style.position = 'fixed';
		area.style.opacity = '0';
		// Zaznaczenie zabiera fokus — oddajemy go potem przyciskowi, inaczej
		// klawiatura i czytnik ekranu lądują na początku długiej strony.
		const previous = document.activeElement as HTMLElement | null;
		document.body.appendChild(area);
		area.select();
		area.setSelectionRange(0, value.length);
		let ok = false;
		try {
			ok = document.execCommand('copy');
		} catch {
			ok = false;
		}
		area.remove();
		previous?.focus({ preventScroll: true });
		return ok;
	}

	function selectElement(id: string) {
		const element = document.getElementById(id);
		if (!element) return;
		const range = document.createRange();
		range.selectNodeContents(element);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	/** Etykieta przycisku po kopiowaniu. Wąski przycisk „UTM" dostaje krótkie
	 *  „!" przy awarii schowka — komunikat niesie wtedy odsłonięte pole z adresem. */
	function copyLabel(key: string, idle: string, done = 'Skopiowano', failed = 'Zaznaczono'): string {
		if (feedback?.key !== key) return idle;
		return feedback.ok ? done : failed;
	}

	/** Adres bez „https://" do pokazania; schemat zostaje w tekście (niewidoczny) na kopię ręczną. */
	function splitUrl(url: string): { scheme: string; rest: string } {
		const m = /^(https?:\/\/)(.*)$/.exec(url);
		return m ? { scheme: m[1], rest: m[2] } : { scheme: '', rest: url };
	}

	// --- Artykuł z bloga: linki z prefiksem kanału ---------------------------
	// Wyłącznie w przeglądarce, bez zapisu: link hub.utratadochodu.pl/{prefiks}/…
	// rozwiązuje worker, więc nie ma czego tworzyć w bazie.
	let articleInput = $state('');
	const article = $derived(articleInput.trim() ? brandPrefixLinks(articleInput) : null);
	const articleError = $derived(article && !article.ok ? article.error : '');

	/** Podpowiedź pokazuje utm_content tak, jak zapisze go analityka (slug, 64 znaki). */
	function articleHint(source: string, content: string): string {
		return [source, BRAND_PREFIX_MEDIUM, BRAND_PREFIX_CAMPAIGN, storedUtmContent(content)]
			.filter(Boolean)
			.join(' / ');
	}

	// --- Artykuły z bloga: lista z mapy strony ------------------------------
	// Każdy artykuł dostaje cztery linki z prefiksem kanału — te same, które
	// pole „Artykuł spoza listy” robi z wklejonego adresu (brandPrefixLinks).
	// `data.blog` to obietnica dosyłana strumieniem (load na nią nie czeka),
	// więc listę liczymy z wartości w bloku {#await}, nie w $derived.
	type BlogResult = Awaited<PageServerData['blog']>;
	type BlogRow = BlogResult['articles'][number] & {
		idx: number;
		links: Extract<ReturnType<typeof brandPrefixLinks>, { ok: true }>['links'];
		search: string;
	};

	/** Artykuły z gotowymi linkami. Wynik pamiętany per odpowiedź — przelicza się raz, nie przy każdej literze szukania. */
	const blogRowsCache = new WeakMap<object, BlogRow[]>();
	function blogRows(result: BlogResult): BlogRow[] {
		let rows = blogRowsCache.get(result);
		if (!rows) {
			rows = result.articles.flatMap((a, idx) => {
				const links = brandPrefixLinks(a.url);
				return links.ok ? [{ ...a, idx, links: links.links, search: fold(`${a.title} ${a.path}`) }] : [];
			});
			blogRowsCache.set(result, rows);
		}
		return rows;
	}

	let blogQuery = $state('');
	function filterBlog(rows: BlogRow[], query: string): BlogRow[] {
		const words = fold(query).split(/\s+/).filter(Boolean);
		return words.length ? rows.filter((a) => words.every((w) => a.search.includes(w))) : rows;
	}
	/** Artykuł, pod którym odsłoniliśmy link, gdy schowek zawiódł. */
	let revealedBlog = $state<{ idx: number; url: string } | null>(null);

	/** Szukanie bez wielkości liter i polskich znaków: „zus” znajdzie „ZUS”, „ciaza” — „Ciąża”. */
	function fold(value: string): string {
		return value
			.toLocaleLowerCase('pl')
			.normalize('NFD')
			.replace(/\p{M}/gu, '')
			.replace(/ł/g, 'l');
	}

	const dateFormat = new Intl.DateTimeFormat('pl-PL', {
		timeZone: 'Europe/Warsaw',
		day: '2-digit',
		month: '2-digit',
		year: 'numeric'
	});

	/**
	 * Data z mapy strony jako DD.MM.RRRR (czas warszawski). To `lastmod`, czyli
	 * ostatnia zmiana artykułu, a nie publikacja — stąd „zm.” przed datą.
	 */
	function articleDate(iso: string | null): string {
		if (!iso) return '';
		const ts = Date.parse(iso);
		return Number.isFinite(ts) ? dateFormat.format(ts) : '';
	}

	// --- Kod QR jako PNG (do Canvy, Worda) -----------------------------------
	/** PNG składamy w przeglądarce z SVG z /utm/qr — jak w generatorze. */
	async function downloadPng(link: BrandLinkRow, size = 1024) {
		const response = await fetch(qrUrl(link, size));
		const svg = await response.text();
		const img = new Image();
		img.src = 'data:image/svg+xml;base64,' + btoa(String.fromCharCode(...new TextEncoder().encode(svg)));
		await img.decode();
		const canvas = document.createElement('canvas');
		canvas.width = size;
		canvas.height = size;
		canvas.getContext('2d')?.drawImage(img, 0, 0, size, size);
		const a = document.createElement('a');
		a.href = canvas.toDataURL('image/png');
		a.download = `qr-${link.slug}.png`;
		a.click();
	}

	function qrUrl(link: BrandLinkRow, px = 512): string {
		return `/utm/qr/${link.id}?cel=krotki&px=${px}`;
	}

	const groupId = (name: string) => `grupa-${slugifyUtm(name)}`;
	const setSize = $derived(data.groups.reduce((n, g) => n + g.items.length, 0));

	/** Brakujące pozycje po grupach — do nazwania ich w komunikacie u góry. */
	const missingByGroup = $derived(
		data.groups
			.map((g) => ({
				name: g.name,
				labels: g.items.filter((i) => i.status === 'missing').map((i) => i.def.label)
			}))
			.filter((g) => g.labels.length > 0)
	);

	/**
	 * Odcień odcinka paska kanałów: kolor serwisu zmieszany z tłem, od pełnego
	 * (największy kanał) do jasnego. Kanały nie mają własnych barw — jedyną
	 * barwą tej strony jest serwis, a kanał poznajesz po nazwie i pozycji
	 * (legenda idzie w tej samej kolejności co odcinki).
	 */
	function shade(index: number, count: number): string {
		const strength = count <= 1 ? 100 : Math.round(100 - (index * 72) / (count - 1));
		return `color-mix(in srgb, var(--svc) ${strength}%, var(--color-surface))`;
	}

	function clicksTitle(link: BrandLinkRow): string {
		const parts = [`7 dni: ${fmtCount(link.clicks_7d)}`];
		if (link.clicks_30d != null) parts.push(`30 dni: ${fmtCount(link.clicks_30d)}`);
		parts.push(`łącznie: ${fmtCount(link.clicks_total)}`);
		return `Kliknięcia — ${parts.join(', ')}`;
	}
</script>

<svelte:head><title>UTM — Utrata — Aura HUB</title></svelte:head>

<div class="ul-page">
	<header class="ul-head" style="--svc: {data.color}">
		<div class="ul-head-band">
			<span class="ul-host">utratadochodu.pl</span>
			<h1 class="page-title">Linki Utrata Dochodu</h1>
		</div>
		<p class="page-subtitle">
			Kopiuj link z wiersza, który pasuje do miejsca wklejenia. Krótki link sam przekierowuje na
			stronę z parametrami UTM i liczy kliknięcia. Post na konkretny temat? Zrób link z wariantem
			w <a href="/utm?nowy=1">generatorze</a>.
		</p>
	</header>

	<div class="sr-only" aria-live="polite">{announcement}</div>

	{#if form?.error}
		<div class="alert alert-error">{form.error}</div>
	{/if}
	{#if form && 'success' in form && form.success}
		<div class="alert alert-success">{form.success}</div>
	{/if}
	{#if form && 'warning' in form && form.warning}
		<div class="alert alert-warning">{form.warning}</div>
	{/if}

	{#if !data.destination}
		<div class="alert alert-error">
			W słownikach nie ma serwisu <span class="mono">utratadochodu</span> — dodaj go w
			<a href="/utm/slowniki">słownikach</a>, inaczej linków nie da się utworzyć.
		</div>
	{:else if !data.destination.short_base}
		<div class="alert alert-warning">
			Serwis nie ma domeny krótkich linków (<span class="mono">short_base</span>), więc adresy
			poniżej prowadzą przez HUB. Działają, ale niosą domenę panelu zamiast hub.utratadochodu.pl.
		</div>
	{/if}

	{#snippet createButton()}
		<button
			class="btn btn-primary"
			type="submit"
			title="Tworzy tylko brakujące linki zestawu — istniejących nie rusza"
		>
			Utwórz brakujące ({data.missingCount})
		</button>
	{/snippet}

	{#if data.destination && data.missingCount > 0}
		<form class="ul-create" method="POST" action="?/createMissing" use:enhance>
			<p>
				Brakuje <strong>{data.missingCount}</strong> z {setSize} linków zestawu:
				{#each missingByGroup as g, i (g.name)}{i > 0 ? '; ' : ''}<strong>{g.name}</strong> — {g.labels
						.length > 4
						? `${g.labels.length} pozycji`
						: g.labels.join(', ')}{/each}.
			</p>
			{@render createButton()}
		</form>
	{/if}

	{#if data.destination}
		<section class="ul-mix" aria-labelledby="ul-mix-title" style="--svc: {data.color}">
			<div class="ul-mix-head">
				<h2 id="ul-mix-title">Skąd kliknięcia — 30 dni</h2>
				{#if data.channels && data.channels.total > 0}
					<span class="ul-mix-total">
						<strong>{fmtCount(data.channels.total)}</strong>
						{clicksWord(data.channels.total)}
					</span>
				{/if}
			</div>
			{#if !data.channels}
				<p class="ul-mix-empty">{data.clicksError}</p>
			{:else if data.channels.total > 0}
				{@const count = data.channels.channels.length}
				<div
					class="ul-mix-bar"
					role="img"
					aria-label="Udział kanałów w kliknięciach z 30 dni: {data.channels.channels
						.map((c) => `${c.label} ${c.percent}%`)
						.join(', ')}"
				>
					{#each data.channels.channels as c, i (c.key)}
						<span
							style="flex-grow: {c.value}; background: {shade(i, count)}"
							title="{c.label}: {fmtCount(c.value)} ({c.percent}%)"
						></span>
					{/each}
				</div>
				<ul class="ul-mix-legend">
					{#each data.channels.channels as c, i (c.key)}
						<li>
							<span class="ul-key" style="background: {shade(i, count)}" aria-hidden="true"></span>
							<span>{c.label}</span>
							<strong>{c.percent}%</strong>
							<span class="ul-mix-num">{fmtCount(c.value)}</span>
						</li>
					{/each}
				</ul>
			{:else}
				<p class="ul-mix-empty">Brak kliknięć w ostatnich 30 dniach.</p>
			{/if}
		</section>
	{/if}

	<nav class="ul-jump" aria-label="Przejdź do grupy">
		<!-- Artykuły pierwsze: na telefonie rząd chipów się przewija, a dalsze
		     chipy są poza ekranem — lista artykułów jest najdalej na stronie. -->
		<a class="chip-filter" href="#artykuly">
			Artykuły z bloga{#await data.blog then blog}{#if !blog.error}{' '}<span class="faint"
						>{blogRows(blog).length}</span
					>{/if}{/await}
		</a>
		{#each data.groups as group (group.name)}
			<a class="chip-filter" href="#{groupId(group.name)}">
				{group.name} <span class="faint">{group.items.length}</span>
			</a>
		{/each}
		<a class="chip-filter" href="#pozostale">
			Pozostałe <span class="faint">{data.otherLinks.length}</span>
		</a>
	</nav>

	<!-- Jeden link = jeden wiersz: gdzie wkleić · adres · Kopiuj · kliknięcia. -->
	{#snippet groupHead(title: string, count: number, missing = 0)}
		<div class="ul-group-head">
			<h2 class="ul-group-title">{title} <span class="ul-count">{count}</span></h2>
			{#if missing > 0 && data.destination}
				<!-- Przycisk przy grupie, w której czegoś brakuje — skok z chipa
				     ląduje tutaj, a komunikat u góry strony jest wtedy poza ekranem. -->
				<form class="ul-group-create" method="POST" action="?/createMissing" use:enhance>
					{@render createButton()}
				</form>
			{/if}
			<span class="ul-col-label">{monthLoaded ? 'Kliknięcia 30 dni' : 'Kliknięcia 7 dni'}</span>
		</div>
	{/snippet}

	{#snippet linkRow(link: BrandLinkRow, label: string, hint: string, hintMono: boolean, print: boolean)}
		{@const url = splitUrl(link.copy_short)}
		<li class="ul-row" class:is-print={print}>
			<div class="ul-where">
				{#if print}
					<img class="ul-qr" src={qrUrl(link, 160)} alt="Kod QR — {label}" width="56" height="56" />
				{/if}
				<div class="ul-where-text">
					<strong class="ul-label">{label}</strong>
					<span class="ul-hint" class:mono={hintMono} title={hint}>{hint}</span>
					{#if print}
						<span class="ul-print-dl">
							<button class="btn btn-primary btn-xs" type="button" onclick={() => downloadPng(link)}>
								Pobierz PNG
							</button>
							<a class="btn btn-ghost btn-xs" href="{qrUrl(link)}&pobierz=1" download>
								SVG do drukarni
							</a>
						</span>
					{/if}
				</div>
			</div>
			<!-- Tekst adresu zawiera schemat (ukryty wizualnie) — zaznaczenie przy
			     awarii schowka daje pełny adres do wklejenia. -->
			<span class="ul-link mono" id="url-{link.id}" title={link.copy_short}
				><span class="ul-scheme">{url.scheme}</span>{url.rest}</span
			>
			<div class="ul-actions">
				<button
					class="btn btn-primary ul-copy"
					type="button"
					title="Kopiuj krótki link {link.copy_short}"
					onclick={() => copy(link.copy_short, 's' + link.id, 'url-' + link.id)}
				>
					{copyLabel('s' + link.id, 'Kopiuj')}
				</button>
				<button
					class="btn btn-ghost ul-icon"
					type="button"
					aria-label={UTM_COPY_HINT}
					title={UTM_COPY_HINT}
					onclick={() => copy(link.final_url, 'f' + link.id, 'full-' + link.id)}
				>
					{copyLabel('f' + link.id, 'UTM', '✓', '!')}
				</button>
				{#if print}
					<!-- Kod QR druku ma pobieranie przy miniaturze; puste miejsce trzyma
					     kolumnę Kopiuj w jednej linii z innymi grupami. -->
					<span class="ul-icon ul-slot" aria-hidden="true"></span>
				{:else}
					<a
						class="btn btn-ghost ul-icon"
						href="{qrUrl(link)}&pobierz=1"
						download
						aria-label="Pobierz kod QR (SVG)"
						title="Pobierz kod QR (SVG)">QR</a
					>
				{/if}
			</div>
			<span class="ul-num" title={clicksTitle(link)}>
				{fmtCount(monthLoaded ? (link.clicks_30d ?? 0) : link.clicks_7d)}
			</span>
			{#if revealed === link.id}
				<div class="ul-reveal">
					<span class="ul-reveal-label">Schowek niedostępny. Długi adres z UTM jest zaznaczony — skopiuj go ręcznie:</span>
					<span class="mono" id="full-{link.id}">{link.final_url}</span>
					<button
						class="btn btn-ghost ul-reveal-close"
						type="button"
						aria-label="Zamknij"
						title="Zamknij"
						onclick={() => (revealed = '')}>×</button
					>
				</div>
			{/if}
		</li>
	{/snippet}

	{#each data.groups as group (group.name)}
		<section class="ul-group" id={groupId(group.name)}>
			{@render groupHead(
				group.name,
				group.items.length,
				group.items.filter((i) => i.status === 'missing').length
			)}
			<ul class="ul-list">
				{#each group.items as item (item.def.slug)}
					{#if item.status === 'ok'}
						{@render linkRow(item.link, item.def.label, item.def.hint, false, group.name === PRINT_GROUP)}
					{:else}
						<!-- Bez kopiowania i bez pola adresu: ten adres dziś nie działa (brakujący
						     daje 404, zajęty prowadzi do innego serwisu), więc nie ułatwiamy wklejenia. -->
						<li class="ul-row is-off">
							<div class="ul-where">
								<div class="ul-where-text">
									<strong class="ul-label">{item.def.label}</strong>
									<span class="ul-hint">{item.def.hint}</span>
								</div>
							</div>
							<span class="ul-pending">
								{#if item.status === 'missing'}
									Powstanie jako <span class="mono">{splitUrl(shortLinkUrl(data.shortBase, item.def.slug)).rest}</span>
								{:else if item.status === 'archived'}
									Przywróć go w <a href="/utm?archived=1">archiwum generatora</a> — końcówka nie
									wraca do obiegu jako nowy link.
								{:else}
									<span class="mono">{splitUrl(shortLinkUrl(data.shortBase, item.def.slug)).rest}</span> ma
									link innego serwisu — nie wklejaj tego adresu.
								{/if}
							</span>
							<div class="ul-actions">
								<span class="badge badge-muted">{STATUS_LABELS[item.status]}</span>
							</div>
							<span class="ul-num faint">—</span>
						</li>
					{/if}
				{/each}
			</ul>
		</section>
	{/each}

	<!-- Artykuły z bloga: lista z mapy strony utratadochodu.pl, ostatnio
	     zmienione na górze. Jeden artykuł = jeden wiersz: tytuł (otwiera
	     artykuł), data zmiany i opis, cztery przyciski kopiujące link
	     z prefiksem kanału. Sekcja stoi zawsze (skok z chipa), a jej treść
	     dochodzi strumieniem, gdy blog odpowie. -->
	<section class="ul-group ul-blog" id="artykuly" aria-labelledby="ul-blog-title">
		<div class="ul-group-head">
			<h2 class="ul-group-title" id="ul-blog-title">
				Artykuły z bloga{#await data.blog then blog}{#if !blog.error}{' '}<span class="ul-count"
							>{blogRows(blog).length}</span
						>{/if}{/await}
			</h2>
			<span
				class="ul-col-label"
				title="Wejścia z tych linków widać w Analityce (Ruch z kampanii) i w kolumnie Wejścia raportu UTM — razem dla kampanii, bez podziału na artykuły"
			>
				Liczy analityka
			</span>
		</div>
		{#await data.blog}
			<p class="ul-other-intro" aria-live="polite">Wczytuję listę artykułów z utratadochodu.pl…</p>
		{:then blog}
			{@const rows = blogRows(blog)}
			{@const shown = filterBlog(rows, blogQuery)}
			{#if blog.error}
				<p class="ul-other-intro">
					{blog.error} Wklej adres w polu <a href="#ul-article">Artykuł spoza listy</a> poniżej.
				</p>
			{:else if rows.length === 0}
				<p class="ul-other-intro">
					W mapie strony utratadochodu.pl nie ma żadnych artykułów — wklej adres w polu
					<a href="#ul-article">Artykuł spoza listy</a> poniżej.
				</p>
			{:else}
				<div class="ul-blog-tools">
					<input
						class="form-input ul-blog-search"
						type="search"
						placeholder="Szukaj artykułu"
						aria-label="Szukaj artykułu"
						aria-controls="ul-blog-list"
						autocomplete="off"
						bind:value={blogQuery}
					/>
					<span class="ul-blog-note" aria-live="polite">
						{#if blogQuery.trim()}
							{shown.length} z {rows.length}
						{:else}
							Ostatnio zmienione na górze. Przycisk kanału kopiuje link
							<span class="mono">hub.utratadochodu.pl/li/blog/…</span>
						{/if}
					</span>
				</div>
				{#if shown.length === 0}
					<p class="ul-other-intro">Żaden tytuł nie pasuje do „{blogQuery.trim()}”.</p>
				{/if}
				<ul class="ul-list" id="ul-blog-list">
					{#each shown as a (a.path)}
						{@const date = articleDate(a.lastmod)}
						<li class="ul-row ul-blog-row">
							<div class="ul-where">
								<div class="ul-where-text">
									<!-- noreferrer: klik z panelu nie zostawia w analityce strony
									     referrera hub.auraexpert.pl (to nie jest wejście klienta). -->
									<a
										class="ul-label ul-blog-title"
										href={a.url}
										target="_blank"
										rel="noopener noreferrer"
										title={a.title}>{a.title}</a
									>
									{#if date || a.description}
										<span class="ul-hint ul-blog-meta" title={a.description || undefined}
											>{#if date}<time
													datetime={a.lastmod}
													title="Ostatnia zmiana artykułu (z mapy strony), nie data publikacji"
													>zm. {date}</time
												>{/if}{#if a.description}<span class="ul-blog-desc"
													>{date ? ' · ' : ''}{a.description}</span
												>{/if}</span
										>
									{/if}
								</div>
							</div>
							<div class="ul-blog-actions" role="group" aria-label="Kopiuj link do artykułu: {a.title}">
								{#each a.links as link (link.prefix)}
									{@const key = `b${link.prefix}${a.idx}`}
									{@const done = feedback?.key === key && feedback.ok}
									<button
										class="btn btn-ghost ul-chan"
										class:is-done={done}
										type="button"
										title="Kopiuj link {link.url}"
										onclick={() =>
											copy(link.url, key, `blog-url-${a.idx}`, () => (revealedBlog = { idx: a.idx, url: link.url }))}
									>
										<!-- Ikona mówi „kopiuj” także na telefonie, gdzie podpowiedzi nie ma;
										     po skopiowaniu zmienia się w ptaszek, a nazwa kanału zostaje. -->
										<svg class="ul-chan-icon" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
											{#if done}
												<path d="M3 8.5l3.2 3.2L13 4.8" />
											{:else}
												<rect x="5.5" y="5.5" width="8" height="8" rx="1.5" />
												<path d="M10.5 3.5v-.5a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h.5" />
											{/if}
										</svg>
										<span class="ul-chan-label">{copyLabel(key, link.label, link.label)}</span>
									</button>
								{/each}
							</div>
							{#if revealedBlog?.idx === a.idx}
								<div class="ul-reveal">
									<span class="ul-reveal-label">Schowek niedostępny. Link jest zaznaczony — skopiuj go ręcznie:</span>
									<span class="mono" id="blog-url-{a.idx}">{revealedBlog.url}</span>
									<button
										class="btn btn-ghost ul-reveal-close"
										type="button"
										aria-label="Zamknij"
										title="Zamknij"
										onclick={() => (revealedBlog = null)}>×</button
									>
								</div>
							{/if}
						</li>
					{/each}
				</ul>
			{/if}
		{/await}
	</section>

	<!-- Artykuł spoza listy: jeden adres → cztery linki z prefiksem kanału.
	     Stoi pod listą „Artykuły z bloga”, jako jej uzupełnienie: na artykuł,
	     którego na liście jeszcze nie ma (cache godzinny), i na inne strony
	     serwisu. Linki nie trafiają do utm_clicks (worker nie woła HUB), więc
	     zamiast kliknięć wejścia z nich widać w analityce. -->
	<section class="ul-group ul-article" id="ul-article" aria-labelledby="ul-article-title">
		<div class="ul-group-head">
			<h2 class="ul-group-title" id="ul-article-title">Artykuł spoza listy</h2>
			<span class="ul-col-label" title="Wejścia z tych linków widać w Analityce (Ruch z kampanii) i w kolumnie Wejścia raportu UTM — razem dla kampanii, bez podziału na artykuły">
				Liczy analityka
			</span>
		</div>
		<div class="ul-article-form" class:has-list={article?.ok}>
			<label class="form-label" for="ul-article-url"
				>Nie ma go na liście? Wklej adres artykułu lub strony z utratadochodu.pl</label
			>
			<input
				class="form-input mono"
				id="ul-article-url"
				type="url"
				inputmode="url"
				autocomplete="off"
				autocapitalize="off"
				spellcheck="false"
				placeholder="https://utratadochodu.pl/blog/…"
				aria-invalid={articleError ? 'true' : undefined}
				aria-describedby="ul-article-msg"
				bind:value={articleInput}
			/>
			<p class="form-hint" class:form-hint-error={articleError} id="ul-article-msg" aria-live="polite">
				{#if articleError}
					{articleError}
				{:else}
					Bez zakładania linku: każdy kanał dostaje adres z prefiksem, a UTM dokłada
					hub.utratadochodu.pl — <span class="mono">utm_campaign={BRAND_PREFIX_CAMPAIGN}</span>,
					<span class="mono">utm_content</span> = końcówka adresu. Nowy artykuł trafia na listę
					wyżej najpóźniej po godzinie.
				{/if}
			</p>
		</div>
		{#if article?.ok}
			<ul class="ul-list">
				{#each article.links as link (link.prefix)}
					{@const url = splitUrl(link.url)}
					{@const hint = articleHint(link.source, article.content)}
					<li class="ul-row">
						<div class="ul-where">
							<div class="ul-where-text">
								<strong class="ul-label">{link.label}</strong>
								<span class="ul-hint mono" title={hint}>{hint}</span>
							</div>
						</div>
						<span class="ul-link mono" id="art-{link.prefix}" title={link.url}
							><span class="ul-scheme">{url.scheme}</span>{url.rest}</span
						>
						<div class="ul-actions">
							<button
								class="btn btn-primary ul-copy"
								type="button"
								title="Kopiuj link {link.url}"
								onclick={() => copy(link.url, 'a' + link.prefix, 'art-' + link.prefix)}
							>
								{copyLabel('a' + link.prefix, 'Kopiuj')}
							</button>
							<!-- Miejsca po UTM i QR trzymają kolumnę Kopiuj w jednej linii z grupami niżej. -->
							<span class="ul-icon ul-slot" aria-hidden="true"></span>
							<span class="ul-icon ul-slot" aria-hidden="true"></span>
						</div>
						<span class="ul-num" aria-hidden="true"></span>
					</li>
				{/each}
			</ul>
		{/if}
	</section>

	<section class="ul-group" id="pozostale">
		{@render groupHead(`Pozostałe linki do utratadochodu.pl`, data.otherLinks.length)}
		<p class="ul-other-intro">
			Linki z generatora spoza zestawu — reklamy, maile, posty z wariantem. Najnowsze na górze.
		</p>
		{#if data.otherLinks.length}
			<ul class="ul-list">
				{#each data.otherLinks as link (link.id)}
					{@render linkRow(
						link,
						link.label,
						`${link.utm_source} / ${link.utm_medium} / ${link.utm_campaign}${link.utm_content ? ' / ' + link.utm_content : ''}`,
						true,
						false
					)}
				{/each}
			</ul>
		{:else}
			<p class="ul-other-intro">Brak innych linków do tego serwisu.</p>
		{/if}
	</section>
</div>

<style>
	/* Strona do kopiowania linków: wąska kolumna (nie rozjeżdża się na
	   szerokim monitorze), jeden link w jednym wierszu. Jedyny kolor to
	   pasek serwisu przy tytule i odcienie paska kanałów.

	   Układ wiersza zależy od szerokości, którą strona faktycznie dostaje
	   (kontener), a nie od okna: przy pasku bocznym okno 960 px daje treści
	   ok. 640 px, czyli tyle co tablet. */
	.ul-page {
		max-width: 62rem;
		container: ul / inline-size;
		/* Kolumna flex: na telefonie pasek „Skąd kliknięcia" schodzi pod listę (order). */
		display: flex;
		flex-direction: column;
	}

	.ul-head {
		margin-bottom: var(--space-5);
	}

	.ul-head-band {
		border-left: 4px solid var(--svc);
		padding-left: var(--space-3);
		margin-bottom: var(--space-2);
	}

	.ul-head-band .page-title {
		margin-bottom: 0;
	}

	.ul-head .page-subtitle {
		margin-bottom: 0;
	}

	.ul-host {
		display: block;
		font-size: var(--text-xs);
		font-weight: 600;
		color: var(--color-text-muted);
	}

	/* --- Utwórz brakujące: jeden wiersz, tylko gdy czegoś brakuje --------- */
	.ul-create {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-3) var(--space-4);
		margin-bottom: var(--space-4);
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-lg);
		background: var(--color-surface);
		font-size: var(--text-sm);
	}

	.ul-create p {
		flex: 1 1 20rem;
		margin: 0;
	}

	.ul-create .btn,
	.ul-group-create .btn {
		white-space: nowrap;
	}

	.ul-group-create {
		display: flex;
		justify-content: flex-end;
	}

	.ul-group-create .btn {
		min-height: 30px;
		padding: 0 var(--space-3);
		font-size: var(--text-xs);
	}

	/* --- Skąd kliknięcia: cienki pasek 100% i legenda w jednej linii ------- */
	.ul-mix {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--space-3) var(--space-4);
		margin-bottom: var(--space-3);
	}

	.ul-mix-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		margin-bottom: var(--space-2);
	}

	.ul-mix-head h2 {
		font-size: var(--text-sm);
		margin: 0;
	}

	.ul-mix-total {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.ul-mix-total strong {
		color: var(--color-text);
	}

	.ul-mix-bar {
		display: flex;
		gap: 2px;
		height: 6px;
		border-radius: 2px;
		overflow: hidden;
	}

	/* Obrys w pełnym kolorze serwisu trzyma krawędź jasnych odcinków
	   (kontrast do tła co najmniej 3:1). */
	.ul-mix-bar span,
	.ul-key {
		box-shadow: inset 0 0 0 1px var(--svc);
	}

	.ul-mix-bar span {
		flex-basis: 0;
		/* Kanał z jednym kliknięciem przy tysiącu innych nadal ma widoczną kreskę. */
		min-width: 3px;
	}

	.ul-mix-legend {
		list-style: none;
		margin: var(--space-2) 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1) var(--space-5);
		font-size: var(--text-xs);
		font-variant-numeric: tabular-nums;
	}

	.ul-mix-legend li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.ul-key {
		display: inline-block;
		width: 10px;
		height: 6px;
		border-radius: 1px;
		flex: none;
	}

	.ul-mix-num {
		color: var(--color-text-muted);
	}

	.ul-mix-empty {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	/* --- Artykuł z bloga: pole adresu nad wierszami linków ----------------- */
	.ul-article-form {
		padding: var(--space-3) var(--space-4);
	}

	.ul-article-form.has-list {
		border-bottom: 1px solid var(--color-border);
	}

	.ul-article-form .form-input {
		max-width: 40rem;
	}

	.ul-article-form .form-hint {
		margin-bottom: 0;
	}

	.ul-article-form .form-hint .mono {
		font-size: 1em;
	}

	.ul-jump {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-4);
	}

	.ul-jump a {
		text-decoration: none;
		flex: none;
	}

	/* --- Grupa kanału: nagłówek i wiersze na wspólnej siatce -------------- */
	.ul-group {
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-lg);
		margin-bottom: var(--space-4);
		/* Skok z chipa nie może chować nagłówka pod przyklejonym paskiem górnym. */
		scroll-margin-top: calc(var(--topbar-h) + var(--space-3));
	}

	/* Kolumny: gdzie wkleić | adres | akcje | kliknięcia. Adres ma twarde
	   minimum (cały „hub.utratadochodu.pl/l/li-polecane"), skraca się opis
	   miejsca. Akcje i liczba mają stałą szerokość, więc kolumny zgadzają się
	   między grupami stojącymi jedna pod drugą. Siatka mieści się od ok. 53rem
	   szerokości treści — węziej działa układ dwuwierszowy niżej. */
	.ul-group-head,
	.ul-row {
		display: grid;
		grid-template-columns: minmax(11rem, 18rem) minmax(17rem, 1fr) 13.5rem 6.5rem;
		grid-template-areas: 'where link actions num';
		column-gap: var(--space-4);
		align-items: center;
		padding: 0 var(--space-4);
	}

	.ul-group-head {
		min-height: 44px;
		border-bottom: 1px solid var(--color-border);
	}

	.ul-group-title {
		grid-column: 1 / 3;
		font-size: var(--text-base);
		margin: 0;
	}

	.ul-group-create {
		grid-column: 3;
	}

	.ul-count {
		font-weight: 400;
		color: var(--color-text-faint);
		font-variant-numeric: tabular-nums;
	}

	.ul-col-label {
		grid-column: 4;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		text-align: right;
		white-space: nowrap;
	}

	.ul-other-intro {
		margin: 0;
		padding: var(--space-2) var(--space-4);
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		border-bottom: 1px solid var(--color-border);
	}

	.ul-other-intro:last-child {
		border-bottom: none;
	}

	.ul-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.ul-row {
		min-height: 52px;
		padding-top: var(--space-2);
		padding-bottom: var(--space-2);
		border-top: 1px solid var(--color-border);
	}

	.ul-row:first-child {
		border-top: none;
	}

	.ul-row:hover {
		background: var(--color-surface-offset);
	}

	.ul-row:last-child {
		border-bottom-left-radius: var(--radius-lg);
		border-bottom-right-radius: var(--radius-lg);
	}

	.ul-where {
		grid-area: where;
		display: flex;
		align-items: center;
		gap: var(--space-3);
		min-width: 0;
	}

	.ul-where-text {
		display: flex;
		flex-direction: column;
		min-width: 0;
		line-height: 1.3;
	}

	.ul-label {
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.ul-hint {
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ul-link {
		grid-area: link;
		min-width: 0;
		font-size: 0.8125rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		/* Dotknięcie zaznacza cały adres — awaryjna droga, gdy schowek zawiedzie. */
		user-select: all;
		-webkit-user-select: all;
	}

	/* Schemat jest w tekście (kopiuje się z zaznaczeniem), ale nie zajmuje miejsca. */
	.ul-scheme {
		font-size: 0;
	}

	.ul-pending {
		grid-area: link;
		min-width: 0;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		/* Łamanie tylko długiego adresu, nigdy litera po literze w zwykłych słowach. */
		overflow-wrap: break-word;
	}

	/* Adres przyszłego linku w tym samym rozmiarze co opis (globalne .mono to 0.8em). */
	.ul-pending .mono {
		font-size: 1em;
		color: var(--color-text);
	}

	.is-off .ul-label {
		color: var(--color-text-muted);
	}

	/* Plakietka stanu zdaniem, nie wersalikami. */
	.is-off .badge {
		text-transform: none;
		letter-spacing: 0;
		font-size: var(--text-xs);
	}

	.ul-actions {
		grid-area: actions;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-1);
	}

	.ul-copy,
	.ul-icon {
		flex: none;
		min-height: 32px;
		padding: 0 var(--space-3);
		font-size: var(--text-sm);
	}

	/* Stała szerokość: „Kopiuj" → „Skopiowano" nie przesuwa sąsiadów. */
	.ul-copy {
		width: 7rem;
	}

	.ul-icon {
		width: 3rem;
		padding: 0;
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.ul-slot {
		visibility: hidden;
	}

	.ul-num {
		grid-area: num;
		text-align: right;
		font-variant-numeric: tabular-nums;
		font-size: var(--text-sm);
		font-weight: 600;
	}

	.ul-num.faint {
		font-weight: 400;
	}

	/* Druk: miniatura kodu i pobieranie przy nazwie, nie osobny blok. */
	.ul-qr {
		width: 56px;
		height: 56px;
		flex: none;
		background: #fff;
		border: 1px solid var(--color-border);
		border-radius: var(--radius-sm);
	}

	.ul-print-dl {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-1);
		margin-top: var(--space-1);
	}

	.btn-xs {
		padding: 2px var(--space-2);
		font-size: var(--text-xs);
		min-height: 26px;
		white-space: nowrap;
	}

	.ul-reveal {
		grid-column: 1 / -1;
		position: relative;
		margin-top: var(--space-2);
		padding: var(--space-2) 2.75rem var(--space-2) var(--space-3);
		background: var(--color-surface-offset);
		border-radius: var(--radius-md);
		font-size: var(--text-xs);
		overflow-wrap: anywhere;
	}

	.ul-reveal .mono {
		font-size: 1em;
		user-select: all;
		-webkit-user-select: all;
	}

	.ul-reveal-label {
		display: block;
		color: var(--color-text-muted);
	}

	.ul-reveal-close {
		position: absolute;
		top: var(--space-1);
		right: var(--space-1);
		width: 2rem;
		min-height: 2rem;
		padding: 0;
		font-size: var(--text-base);
		line-height: 1;
	}

	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		padding: 0;
		margin: -1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
		border: 0;
	}

	/* --- Artykuły z bloga: tytuł z datą i opisem, cztery przyciski kanałów --
	   Własna siatka (bez kolumny adresu i kliknięć): linków jest 4 × liczba
	   artykułów, więc adresu nie pokazujemy — stoi w podpowiedzi przycisku.
	   Przyciski obrysowane, nie pełne: dziewięćdziesiąt pełnych przycisków
	   pod rząd byłoby jedną plamą koloru. */
	.ul-blog-tools {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-4);
		padding: var(--space-2) var(--space-4);
		border-bottom: 1px solid var(--color-border);
	}

	.ul-blog-search {
		flex: 0 1 18rem;
		min-height: 32px;
		padding-top: 4px;
		padding-bottom: 4px;
		font-size: var(--text-sm);
	}

	.ul-blog-note {
		flex: 1 1 16rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.ul-blog-note .mono {
		font-size: 1em;
	}

	.ul-row.ul-blog-row {
		grid-template-columns: minmax(0, 1fr) auto;
		grid-template-areas: 'where actions';
	}

	.ul-blog-title {
		color: var(--color-text);
		text-decoration: none;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.ul-blog-title:hover {
		color: var(--color-primary);
		text-decoration: underline;
	}

	.ul-blog-meta time {
		font-variant-numeric: tabular-nums;
	}

	.ul-blog-actions {
		grid-area: actions;
		display: flex;
		gap: var(--space-1);
	}

	/* Stała szerokość: „LinkedIn” → „Zaznaczono” nie przesuwa sąsiadów. */
	.ul-chan {
		flex: none;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.3rem;
		width: 6.25rem;
		min-height: 32px;
		padding: 0 var(--space-1);
		font-size: var(--text-xs);
		font-weight: 600;
		white-space: nowrap;
	}

	.ul-chan-icon {
		flex: none;
		width: 0.875rem;
		height: 0.875rem;
		fill: none;
		stroke: currentColor;
		stroke-width: 1.5;
		stroke-linecap: round;
		stroke-linejoin: round;
		opacity: 0.7;
	}

	/* Po skopiowaniu: ptaszek i obrys w kolorze powodzenia, napis zostaje w kolorze
	   tekstu (zielony napis na białym tle byłby za blady do czytania). */
	.ul-chan.is-done {
		border-color: var(--color-success);
	}

	.ul-chan.is-done .ul-chan-icon {
		stroke: var(--color-success);
		opacity: 1;
		stroke-width: 2.25;
	}

	/* --- Średnia szerokość (okno obok innego, tablet): dwa wiersze --------
	   Na górze gdzie wkleić i liczba, pod spodem adres (cały, łamany zamiast
	   ucinania) i przyciski. */
	@container ul (width < 53.5rem) {
		.ul-group-head {
			display: flex;
			flex-wrap: wrap;
			align-items: center;
			gap: var(--space-2) var(--space-3);
			padding-top: var(--space-2);
			padding-bottom: var(--space-2);
		}

		.ul-group-title {
			flex: 1 1 auto;
		}

		.ul-row {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas:
				'where num'
				'link actions';
			row-gap: var(--space-1);
		}

		.ul-link {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.ul-hint {
			white-space: normal;
		}

		/* Artykuł ma własną siatkę (tytuł | przyciski) i mieści się w jednym
		   wierszu dłużej niż wiersz zestawu — data i opis zostają w jednej linii. */
		.ul-blog-row .ul-hint {
			white-space: nowrap;
		}
	}

	/* --- Artykuł węziej: tytuł i data nad przyciskami, nadal po jednej linii -- */
	@container ul (width < 44rem) {
		.ul-row.ul-blog-row {
			grid-template-columns: minmax(0, 1fr);
			grid-template-areas:
				'where'
				'actions';
			row-gap: var(--space-1);
		}
	}

	/* --- Telefon: wiersz staje się zwartą kartą ---------------------------- */
	@container ul (width < 34rem) {
		.ul-row {
			grid-template-areas:
				'where num'
				'link link'
				'actions actions';
			row-gap: var(--space-2);
			padding-top: var(--space-3);
			padding-bottom: var(--space-3);
		}

		.ul-row:hover {
			background: none;
		}

		.ul-num {
			align-self: start;
		}

		.ul-actions {
			justify-content: flex-start;
		}

		.ul-copy {
			flex: 1 1 auto;
			width: auto;
		}

		.ul-copy,
		.ul-icon {
			min-height: 44px;
		}

		.ul-icon {
			width: 44px;
		}

		/* Puste miejsce po QR trzyma kolumnę tylko na szerokim ekranie. */
		.ul-slot {
			display: none;
		}

		/* Na telefonie pole na całą szerokość i większe pod palec (iOS nie powiększa
		   strony przy fokusie dopiero od 16 px). */
		.ul-article-form .form-input {
			max-width: none;
			min-height: 44px;
			font-size: 16px;
		}

		.btn-xs {
			min-height: 36px;
		}

		.ul-create .btn,
		.ul-group-create .btn {
			min-height: 44px;
		}

		.ul-create .btn {
			flex: 1 1 auto;
		}

		/* Tytuł grupy łamie się sam, podpis kolumny zostaje w tej samej linii;
		   przycisk tworzenia pod spodem na całą szerokość. */
		.ul-group-title {
			flex: 1 1 0;
			min-width: 0;
		}

		.ul-group-create {
			order: 3;
			flex: 1 1 100%;
		}

		.ul-group-create .btn {
			width: 100%;
		}

		/* Najpierw linki: statystyka schodzi pod listę, skróty do grup w jednym
		   przewijanym rzędzie. */
		.ul-mix {
			order: 1;
		}

		.ul-jump {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.ul-jump a {
			min-height: 36px;
		}

		/* Artykuł na telefonie: tytuł (do dwóch linii) i data, cztery przyciski
		   w jednym rzędzie — każdy ok. 78 × 44 px, czyli dość pod palec, a karta
		   ma wysokość karty linku z zestawu. Opis znika — przy dwudziestu kilku
		   kartach zjadałby ekran, a tytuł mówi to samo. */
		.ul-row.ul-blog-row {
			row-gap: var(--space-2);
		}

		.ul-blog-title {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			white-space: normal;
		}

		.ul-blog-desc {
			display: none;
		}

		.ul-blog-actions {
			display: grid;
			grid-template-columns: repeat(4, minmax(0, 1fr));
			gap: var(--space-1);
		}

		.ul-chan {
			width: auto;
			min-width: 0;
			min-height: 44px;
			gap: 0.2rem;
			padding: 0 2px;
		}

		.ul-blog-search {
			flex: 1 1 100%;
			min-height: 44px;
			font-size: 16px;
		}
	}

	/* Palec zamiast myszy: większe cele także w układzie dwuwierszowym. */
	@media (pointer: coarse) {
		.ul-copy,
		.ul-icon,
		.ul-chan {
			min-height: 44px;
		}
	}
</style>
