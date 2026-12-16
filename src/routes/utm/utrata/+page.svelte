<script lang="ts">
	import { enhance } from '$app/forms';
	import { shortLinkUrl, slugifyUtm } from '$lib/utm';
	import type { BrandLinkRow } from '$lib/utm-brand-view';
	import { clicksWord, fmtCount } from '$lib/utm-charts';
	import type { ActionData, PageServerData } from './$types';

	let { data, form }: { data: PageServerData; form: ActionData } = $props();

	/** Grupa „Druk" dostaje kod QR na wierzchu — tam to jest główny produkt. */
	const PRINT_GROUP = 'Druk';

	const STATUS_LABELS = {
		missing: 'nie utworzono',
		archived: 'zarchiwizowany',
		taken: 'końcówka zajęta'
	} as const;

	// --- Kopiowanie ----------------------------------------------------------
	// Telefon to główne miejsce użycia. Schowek bywa niedostępny (stara
	// przeglądarka, brak uprawnień) — wtedy próbujemy starej drogi, a na końcu
	// zaznaczamy adres, żeby dało się go skopiować palcem.
	let feedback = $state<{ key: string; ok: boolean } | null>(null);
	/** Tekst dla czytników ekranu — etykieta przycisku zmienia się bez ogłoszenia. */
	let announcement = $state('');
	let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy(value: string, key: string, elementId: string) {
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
		if (!ok) selectElement(elementId);

		feedback = { key, ok };
		announcement = ok ? 'Skopiowano adres' : 'Adres zaznaczony — skopiuj go ręcznie';
		clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(() => {
			feedback = null;
			announcement = '';
		}, ok ? 2000 : 6000);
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
		const details = element.closest('details');
		if (details) details.open = true;
		const range = document.createRange();
		range.selectNodeContents(element);
		const selection = window.getSelection();
		selection?.removeAllRanges();
		selection?.addRange(range);
	}

	function copyLabel(key: string, idle: string): string {
		if (feedback?.key !== key) return idle;
		return feedback.ok ? '✓ Skopiowano' : 'Zaznaczono — skopiuj ręcznie';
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
</script>

<svelte:head><title>UTM — Utrata — Aura HUB</title></svelte:head>

<header class="ul-head" style="--svc: {data.color}">
	<div class="ul-head-band">
		<span class="ul-host">utratadochodu.pl</span>
		<h1 class="page-title">Linki Utrata Dochodu</h1>
	</div>
	<p class="page-subtitle">
		Kopiuj link, który pasuje do miejsca, w które go wklejasz — wtedy raport pokaże, skąd przyszli
		ludzie. Krótki link sam przekierowuje na stronę z parametrami UTM i liczy kliknięcia, więc
		wklejaj krótki. Do posta na konkretny temat zrób osobny link z wariantem
		(<span class="mono">utm_content</span>) w <a href="/utm">generatorze</a>.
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
		Serwis nie ma domeny krótkich linków (<span class="mono">short_base</span>), więc adresy poniżej
		prowadzą przez HUB. Działają, ale niosą domenę panelu zamiast hub.utratadochodu.pl.
	</div>
{/if}

{#if data.destination && data.missingCount > 0}
	<form class="card ul-create" method="POST" action="?/createMissing" use:enhance>
		<p>
			Brakuje <strong>{data.missingCount}</strong> z {data.groups.reduce((n, g) => n + g.items.length, 0)}
			linków zestawu. Przycisk tworzy tylko brakujące — istniejących nie rusza.
		</p>
		<button class="btn btn-primary ul-tap" type="submit">Utwórz brakujące ({data.missingCount})</button>
	</form>
{/if}

{#if data.destination}
	<section class="card ul-mix" aria-labelledby="ul-mix-title" style="--svc: {data.color}">
		<div class="ul-mix-head">
			<h2 id="ul-mix-title">Skąd kliknięcia — 30 dni</h2>
			{#if data.channels && data.channels.total > 0}
				<span class="ul-mix-total">
					<strong>{fmtCount(data.channels.total)}</strong> {clicksWord(data.channels.total)}
				</span>
			{/if}
		</div>
		{#if !data.channels}
			<div class="alert alert-warning">{data.clicksError}</div>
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
						<span class="ul-mix-label">{c.label}</span>
						<strong>{c.percent}%</strong>
						<span class="ul-mix-num">{fmtCount(c.value)}</span>
					</li>
				{/each}
			</ul>
			<p class="ul-mix-note">
				Kliknięcia krótkich linków serwisu spoza archiwum — te same, które liczy raport. Przy każdym
				linku niżej: ile z nich przypada na niego.
			</p>
		{:else}
			<p class="ul-mix-empty">Brak kliknięć w ostatnich 30 dniach.</p>
		{/if}
	</section>
{/if}

<nav class="ul-jump" aria-label="Przejdź do grupy">
	{#each data.groups as group (group.name)}
		<a class="btn btn-ghost ul-tap" href="#{groupId(group.name)}">{group.name}</a>
	{/each}
	<a class="btn btn-ghost ul-tap" href="#pozostale">Pozostałe ({data.otherLinks.length})</a>
</nav>

{#snippet linkBody(link: BrandLinkRow, print: boolean)}
	{#if print}
		<!-- Druk: kod QR jest głównym produktem, adres i kopiowanie schodzą niżej. -->
		<img class="ul-qr" src={qrUrl(link, 320)} alt="Kod QR — {link.label}" width="160" height="160" />
		<div class="ul-actions">
			<button class="btn btn-primary ul-tap ul-copy" type="button" onclick={() => downloadPng(link)}>
				Pobierz kod QR (PNG — obrazek)
			</button>
			<a class="btn btn-ghost ul-tap ul-copy" href="{qrUrl(link)}&pobierz=1" download>
				SVG (do drukarni)
			</a>
		</div>
	{/if}
	<div class="ul-url mono" id="url-{link.id}">{link.copy_short}</div>
	<div class="ul-actions">
		<button
			class="btn ul-tap ul-copy"
			class:btn-primary={!print}
			class:btn-ghost={print}
			type="button"
			onclick={() => copy(link.copy_short, 's' + link.id, 'url-' + link.id)}
		>
			{copyLabel('s' + link.id, '⧉ Kopiuj')}
		</button>
		{#if !print}
			<a class="btn btn-ghost ul-tap" href="{qrUrl(link)}&pobierz=1" download>▦ Kod QR</a>
		{/if}
	</div>
	<details class="ul-full">
		<summary>Długi adres z UTM (bez licznika kliknięć)</summary>
		<div class="ul-url ul-url-full mono" id="full-{link.id}">{link.final_url}</div>
		<button
			class="btn btn-ghost ul-tap"
			type="button"
			onclick={() => copy(link.final_url, 'f' + link.id, 'full-' + link.id)}
		>
			{copyLabel('f' + link.id, '⧉ Kopiuj długi adres')}
		</button>
	</details>
	<div class="ul-clicks">
		Kliknięcia: 7 dni <strong>{fmtCount(link.clicks_7d)}</strong>
		{#if link.clicks_30d != null}· 30 dni <strong>{fmtCount(link.clicks_30d)}</strong>{/if}
		· łącznie <strong>{fmtCount(link.clicks_total)}</strong>
	</div>
{/snippet}

{#each data.groups as group (group.name)}
	<section class="card ul-group" id={groupId(group.name)}>
		<h2 class="ul-group-title">{group.name}</h2>
		<ul class="ul-list">
			{#each group.items as item (item.def.slug)}
				<li class="ul-item">
					<div class="ul-head">
						<strong>{item.def.label}</strong>
						<span class="ul-hint">{item.def.hint}</span>
					</div>
					{#if item.status === 'ok'}
						{@render linkBody(item.link, group.name === PRINT_GROUP)}
					{:else}
						<span class="badge badge-muted">{STATUS_LABELS[item.status]}</span>
						<!-- Bez pola do kopiowania: ten adres dziś nie działa (brakujący daje 404,
						     zajęty prowadzi do innego serwisu), więc nie ułatwiamy wklejenia go. -->
						<p class="ul-pending muted">
							{item.status === 'missing' ? 'Powstanie jako:' : 'Adres z zestawu:'}
							<span class="mono">{shortLinkUrl(data.shortBase, item.def.slug)}</span>
						</p>
						{#if item.status === 'archived'}
							<p class="ul-pending muted">
								Przywróć go w <a href="/utm?archived=1">archiwum generatora</a> — końcówka nie
								wraca do obiegu jako nowy link.
							</p>
						{:else if item.status === 'taken'}
							<p class="ul-pending muted">
								Tę końcówkę ma link innego serwisu — nie wklejaj tego adresu.
							</p>
						{/if}
					{/if}
				</li>
			{/each}
		</ul>
	</section>
{/each}

<section class="card ul-group" id="pozostale">
	<h2 class="ul-group-title">Pozostałe linki do utratadochodu.pl ({data.otherLinks.length})</h2>
	<p class="faint ul-other-intro">
		Linki z generatora spoza zestawu — reklamy, maile, posty z wariantem. Najnowsze na górze.
	</p>
	{#if data.otherLinks.length}
		<ul class="ul-list">
			{#each data.otherLinks as link (link.id)}
				<li class="ul-item">
					<div class="ul-head">
						<strong>{link.label}</strong>
						<span class="ul-hint mono">
							{link.utm_source} / {link.utm_medium} / {link.utm_campaign}{link.utm_content
								? ' / ' + link.utm_content
								: ''}
						</span>
					</div>
					{@render linkBody(link, false)}
				</li>
			{/each}
		</ul>
	{:else}
		<p class="faint">Brak innych linków do tego serwisu.</p>
	{/if}
</section>

<style>
	/* Zakładka jest kopiowana głównie z telefonu: przyciski min. 44 px,
	   adresy łamią się w dowolnym miejscu, żeby nic nie wyjeżdżało w bok. */
	.ul-tap {
		min-height: 44px;
	}

	/* Pasek w kolorze serwisu przy nazwie strony: ten sam, który
	   utratadochodu.pl ma w generatorze i w raporcie. Tylko przy domenie
	   i tytule — przy całym wstępie czytał się jak cytat. */
	.ul-head {
		margin-bottom: var(--space-6);
	}

	.ul-head-band {
		border-left: 4px solid var(--svc);
		padding-left: var(--space-3);
		margin-bottom: var(--space-3);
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
		letter-spacing: 0.04em;
		color: var(--color-text-muted);
		margin-bottom: var(--space-1);
	}

	/* Skąd kliknięcia: jeden cienki pasek 100% w odcieniach koloru serwisu
	   i legenda z liczbami pod spodem, w tej samej kolejności co odcinki.
	   Pasek jest znakiem, nie banerem — 8 px. */
	.ul-mix-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--space-3);
	}

	.ul-mix-head h2 {
		font-size: var(--text-base);
		margin: 0;
	}

	.ul-mix-total {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.ul-mix-total strong {
		color: var(--color-text);
		font-size: var(--text-lg);
	}

	.ul-mix-bar {
		display: flex;
		gap: 2px;
		height: 8px;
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
		margin: var(--space-3) 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-5);
		font-size: var(--text-sm);
		font-variant-numeric: tabular-nums;
	}

	.ul-mix-legend li {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}

	.ul-key {
		display: inline-block;
		width: 12px;
		height: 8px;
		border-radius: 1px;
		flex: none;
	}

	.ul-mix-num {
		color: var(--color-text-muted);
	}

	.ul-mix-note {
		margin: var(--space-3) 0 0;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		max-width: 68ch;
	}

	.ul-mix-empty {
		margin: 0;
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	.ul-create {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-3);
	}

	.ul-jump {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-4);
	}

	/* Skok z przycisków grup nie może chować nagłówka pod przyklejonym paskiem
	   górnym (64 px, a do 900 px — 56 px). */
	.ul-group {
		scroll-margin-top: calc(64px + var(--space-3));
	}

	.ul-group-title {
		font-size: 1.125rem;
		margin-bottom: var(--space-3);
	}

	.ul-other-intro {
		margin-bottom: var(--space-3);
	}

	.ul-list {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.ul-item {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-4) 0;
		border-top: 1px solid var(--color-border);
		min-width: 0;
	}

	.ul-item:first-child {
		border-top: none;
		padding-top: 0;
	}

	/* Plakietka w kolumnowym flexie rozciągnęłaby się na całą szerokość. */
	.ul-item > .badge {
		align-self: flex-start;
	}

	.ul-pending {
		margin: 0;
		font-size: var(--text-sm);
		overflow-wrap: anywhere;
	}

	.ul-head {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.ul-hint {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		overflow-wrap: anywhere;
	}

	.ul-url {
		font-size: 1.05rem;
		padding: var(--space-3);
		background: var(--color-surface-offset);
		border-radius: var(--radius-md);
		overflow-wrap: anywhere;
		word-break: break-word;
		/* Dotknięcie zaznacza cały adres — awaryjna droga, gdy schowek zawiedzie. */
		user-select: all;
		-webkit-user-select: all;
	}

	.ul-url-full {
		font-size: var(--text-sm);
		margin-bottom: var(--space-2);
	}

	.ul-actions {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.ul-copy {
		min-width: 9rem;
		justify-content: center;
		font-size: 1rem;
	}

	.ul-qr {
		width: 160px;
		height: 160px;
		background: #fff;
		border-radius: var(--radius-md);
	}

	.ul-full summary {
		cursor: pointer;
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		/* Wysokość celu dotyku z paddingu — display: flex zgubiłby trójkąt rozwijania. */
		padding: var(--space-3) 0;
	}

	.ul-clicks {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.ul-clicks strong {
		color: var(--color-text);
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

	@media (max-width: 900px) {
		.ul-group {
			scroll-margin-top: calc(56px + var(--space-3));
		}
	}

	@media (max-width: 560px) {
		.ul-copy {
			flex: 1 1 100%;
		}
	}
</style>
