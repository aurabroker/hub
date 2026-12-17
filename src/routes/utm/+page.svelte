<script lang="ts">
	import { enhance } from '$app/forms';
	import { tick } from 'svelte';
	import Sparkline from '$lib/components/Sparkline.svelte';
	import { fmtDateTime } from '$lib/ud/format';
	import {
		buildUtmUrl,
		outOfDictionary,
		parseCustomSlug,
		resolveShortBase,
		shortLinkUrl,
		slugifyUtm
	} from '$lib/utm';
	import { BRAND_SET_NOTES } from '$lib/utm-brand-set';
	import { clicksWord, fmtCount } from '$lib/utm-charts';
	import type { ActionData, PageServerData } from './$types';

	let { data, form }: { data: PageServerData; form: ActionData } = $props();

	// --- Generator: stan formularza i podgląd adresu na żywo -----------------
	let destinationId = $state('');
	let path = $state('');
	let source = $state('');
	let medium = $state('');
	let campaign = $state('');
	let content = $state('');
	let term = $state('');
	let extraParams = $state('');
	let label = $state('');
	let customSlug = $state('');

	const chosen = $derived(data.destinations.find((d) => d.id === destinationId));

	// Ostrzeżenia „spoza słownika" — tylko podpowiedź, zapis nie jest blokowany.
	const sourceWarning = $derived(outOfDictionary('source', source, data.presets));
	const mediumWarning = $derived(outOfDictionary('medium', medium, data.presets));

	/** Własna końcówka po normalizacji i podgląd krótkiego adresu (z domeną marki serwisu). */
	const customSlugCheck = $derived(parseCustomSlug(customSlug));
	const customSlugPreview = $derived(
		customSlugCheck.ok && customSlugCheck.slug
			? shortLinkUrl(resolveShortBase(chosen, data.shortBase), customSlugCheck.slug)
			: ''
	);

	/** Adres bazowy: serwis ze słownika plus opcjonalna ścieżka dopisana ręcznie. */
	const baseUrl = $derived.by(() => {
		if (!chosen) return '';
		const root = String(chosen.base_url).replace(/\/+$/, '');
		const suffix = path.trim();
		if (!suffix) return root;
		return suffix.startsWith('/') ? root + suffix : `${root}/${suffix}`;
	});

	const preview = $derived(
		baseUrl && slugifyUtm(source) && slugifyUtm(medium) && slugifyUtm(campaign)
			? buildUtmUrl(baseUrl, {
					source,
					medium,
					campaign,
					content,
					term,
					extra: parseExtra(extraParams)
				})
			: ''
	);

	function parseExtra(raw: string): Record<string, string> {
		const out: Record<string, string> = {};
		for (const line of raw.split('\n')) {
			const idx = line.indexOf('=');
			if (idx <= 0) continue;
			const key = line.slice(0, idx).trim();
			const value = line.slice(idx + 1).trim();
			if (key && value) out[key] = value;
		}
		return out;
	}

	function presets(kind: string) {
		return data.presets.filter((p) => p.kind === kind);
	}

	// --- Kopiowanie do schowka ----------------------------------------------
	// Jak na zakładce Utrata: schowek, potem stara droga (execCommand), a na
	// końcu adres odsłonięty pod wierszem i zaznaczony do ręcznego skopiowania.
	// Potwierdzenie idzie w etykiecie Kopiuj i w komunikacie na dole ekranu —
	// kopia z menu „⋯" nie może potwierdzać się w menu, które się zamyka.
	let feedback = $state<{ key: string; ok: boolean } | null>(null);
	let toast = $state('');
	/** Wiersz, pod którym pokazujemy adres do ręcznego skopiowania. */
	let revealed = $state<{ id: string; value: string; what: string } | null>(null);
	let feedbackTimer: ReturnType<typeof setTimeout> | undefined;

	async function copy(value: string, key: string, linkId: string, what: string) {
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
		if (ok) {
			if (revealed?.id === linkId) revealed = null;
		} else {
			revealed = { id: linkId, value, what };
			await tick();
			selectElement(`reveal-${linkId}`);
		}
		feedback = { key, ok };
		toast = ok
			? `Skopiowano ${what}`
			: `Schowek niedostępny — ${what} jest zaznaczony pod wierszem, skopiuj go ręcznie`;
		clearTimeout(feedbackTimer);
		feedbackTimer = setTimeout(
			() => {
				feedback = null;
				toast = '';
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

	function copyLabel(key: string): string {
		if (feedback?.key !== key) return 'Kopiuj';
		return feedback.ok ? 'Skopiowano' : 'Zaznaczono';
	}

	// --- Kod QR --------------------------------------------------------------
	let qrLink = $state<{ id: string; label: string; slug: string } | null>(null);
	let qrTarget = $state<'krotki' | 'pelny'>('krotki');
	const qrSrc = $derived(qrLink ? `/utm/qr/${qrLink.id}?cel=${qrTarget}&px=512` : '');

	/**
	 * PNG składamy w przeglądarce z pobranego SVG — dzięki temu serwer nie musi
	 * mieć kodera PNG, a operator dostaje plik gotowy do wklejenia w ulotkę.
	 */
	async function downloadPng(size = 1024) {
		if (!qrLink) return;
		const response = await fetch(`/utm/qr/${qrLink.id}?cel=${qrTarget}&px=${size}`);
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
		a.download = `qr-${qrLink.slug}.png`;
		a.click();
	}

	let editing = $state('');

	/**
	 * Formularz „Nowy link" jest zwinięty — lista jest tym, po co się tu
	 * przychodzi. Otwiera się sam po błędzie zapisu (wartości zostają w polach)
	 * i z adresu ?nowy=1 (np. z zakładki Utrata).
	 */
	const generatorOpen = $derived(Boolean(form?.error) || Boolean(data.filters.newLink));

	/** Adres do pokazania bez „https://" — w wierszu liczy się końcówka. */
	function bare(url: string): string {
		return url.replace(/^https?:\/\//, '');
	}

	/** Notatka zestawu marki stoi przy 16 linkach Utraty — nie powtarzamy jej w wierszach. */
	function rowNote(notes: string | null | undefined): string {
		const note = (notes ?? '').trim();
		return note === BRAND_SET_NOTES ? '' : note;
	}

	function clicksTitle(link: {
		clicks_total: number;
		bitly_id?: string | null;
		bitly_clicks?: number | null;
		last_click_at?: string | null;
	}): string {
		const parts = [`własne ${link.clicks_total}`];
		if (link.bitly_id) parts.push(`Bitly ${link.bitly_clicks ?? 0}`);
		if (link.last_click_at) parts.push(`ostatnie ${fmtDateTime(link.last_click_at)}`);
		return `Kliknięcia od początku: ${parts.join(', ')}`;
	}

	// --- Menu „⋯" przy wierszu (natywne <details>) ---------------------------
	function closeMenu(event: Event) {
		const menu = (event.currentTarget as HTMLElement).closest('details');
		if (!menu) return;
		menu.open = false;
		menu.querySelector('summary')?.focus({ preventScroll: true });
	}

	/** Menu przy ostatnich wierszach otwiera się w górę, gdy w dół nie mieści się na ekranie. */
	let menuUp = $state('');
	function placeMenu(event: Event, id: string) {
		const menu = event.currentTarget as HTMLDetailsElement;
		if (!menu.open) {
			if (menuUp === id) menuUp = '';
			return;
		}
		const pop = menu.querySelector('.lk-pop');
		if (!pop) return;
		const below = menu.getBoundingClientRect().bottom + 4 + pop.getBoundingClientRect().height;
		const above = menu.getBoundingClientRect().top - 4 - pop.getBoundingClientRect().height;
		menuUp = below > window.innerHeight && above > 0 ? id : menuUp === id ? '' : menuUp;
	}

	function closeMenusOutside(event: MouseEvent) {
		for (const menu of document.querySelectorAll<HTMLDetailsElement>('details.lk-menu[open]')) {
			if (!menu.contains(event.target as Node)) menu.open = false;
		}
	}

	function closeMenusOnEscape(event: KeyboardEvent) {
		if (event.key !== 'Escape') return;
		for (const menu of document.querySelectorAll<HTMLDetailsElement>('details.lk-menu[open]')) {
			menu.open = false;
			menu.querySelector('summary')?.focus();
		}
	}

	const bitlyLeft = $derived(Math.max(data.bitly.limit - data.bitly.used, 0));
</script>

<svelte:head><title>UTM — linki — Aura HUB</title></svelte:head>
<svelte:window onclick={closeMenusOutside} onkeydown={closeMenusOnEscape} />

<div class="utm-page">

<h1 class="page-title">Generator linków UTM</h1>
<p class="page-subtitle">
	Każdy link do naszych serwisów tagujemy parametrami <span class="mono">utm_*</span>, żeby raport
	pokazał, co przynosi leady. Wartości bierz ze <a href="/utm/slowniki">słownika</a> — literówka
	rozbija kampanię na dwa wiersze. Wyniki są w <a href="/utm/raport">raporcie</a>.
</p>

{#if form?.error}
	<div class="alert alert-error">{form.error}</div>
{/if}
{#if form?.success}
	<div class="alert alert-success">{form.success}</div>
{/if}
{#if form && 'warning' in form && form.warning}
	<div class="alert alert-warning">{form.warning}</div>
{/if}

<details class="gen" open={generatorOpen}>
	<summary class="gen-summary">
		<span class="btn btn-primary gen-toggle">
			<span class="gen-closed"><span aria-hidden="true">+</span> Nowy link</span>
			<span class="gen-opened">Zwiń formularz</span>
		</span>
		<span class="gen-hint">Serwis, źródło, medium i kampania — krótki adres i kod QR powstają same.</span>
	</summary>
	<form class="gen-form" method="POST" action="?/create" use:enhance>

		<div class="form-row">
			<div class="form-field">
				<label class="form-label" for="destination">Serwis</label>
				<select class="form-select" id="destination" name="destination_id" bind:value={destinationId} required>
					<option value="">— wybierz serwis —</option>
					{#each data.destinations as destination (destination.id)}
						<option value={destination.id}>{destination.name} · {destination.base_url}</option>
					{/each}
				</select>
			</div>
			<div class="form-field">
				<label class="form-label" for="path">Podstrona (opcjonalnie)</label>
				<input class="form-input mono" id="path" bind:value={path} placeholder="/oferta-grupowe" />
				<span class="form-hint">Puste = strona główna serwisu.</span>
			</div>
		</div>
		<input type="hidden" name="base_url" value={baseUrl} />

		<div class="form-row">
			<div class="form-field">
				<label class="form-label" for="source">Źródło · utm_source</label>
				<input class="form-input mono" id="source" name="utm_source" list="lista-source" bind:value={source} required />
				<datalist id="lista-source">
					{#each presets('source') as preset (preset.id)}
						<option value={preset.value}>{preset.label}</option>
					{/each}
				</datalist>
				{#if sourceWarning}
					<span class="form-hint form-hint-warning">⚠ {sourceWarning}</span>
				{/if}
			</div>
			<div class="form-field">
				<label class="form-label" for="medium">Medium · utm_medium</label>
				<input class="form-input mono" id="medium" name="utm_medium" list="lista-medium" bind:value={medium} required />
				<datalist id="lista-medium">
					{#each presets('medium') as preset (preset.id)}
						<option value={preset.value}>{preset.label}</option>
					{/each}
				</datalist>
				{#if mediumWarning}
					<span class="form-hint form-hint-warning">⚠ {mediumWarning}</span>
				{/if}
			</div>
			<div class="form-field">
				<label class="form-label" for="campaign">Kampania · utm_campaign</label>
				<input
					class="form-input mono"
					id="campaign"
					name="utm_campaign"
					list="lista-campaign"
					bind:value={campaign}
					placeholder="np. wiosna-2026-grupowe"
					required
				/>
				<datalist id="lista-campaign">
					{#each presets('campaign') as preset (preset.id)}
						<option value={preset.value}>{preset.label}</option>
					{/each}
				</datalist>
			</div>
		</div>

		<div class="form-row">
			<div class="form-field">
				<label class="form-label" for="content">Wariant · utm_content</label>
				<input class="form-input mono" id="content" name="utm_content" bind:value={content} placeholder="np. baner-a" />
				<span class="form-hint">Rozróżnia kreacje w tej samej kampanii.</span>
			</div>
			<div class="form-field">
				<label class="form-label" for="term">Słowo kluczowe · utm_term</label>
				<input class="form-input mono" id="term" name="utm_term" bind:value={term} />
			</div>
			<div class="form-field">
				<label class="form-label" for="category">Sekcja wysyłki (opcjonalnie)</label>
				<select class="form-select" id="category" name="category_id">
					<option value="">— brak —</option>
					{#each data.categories as category (category.id)}
						<option value={category.id}>{category.name}</option>
					{/each}
				</select>
			</div>
		</div>

		<div class="form-row">
			<div class="form-field">
				<label class="form-label" for="label">Nazwa robocza</label>
				<input class="form-input" id="label" name="label" bind:value={label} placeholder="np. FB baner A — grupowe" />
				<span class="form-hint">Puste = nazwa kampanii.</span>
			</div>
			<div class="form-field">
				<label class="form-label" for="extra">Dodatkowe parametry</label>
				<textarea
					class="form-textarea mono"
					id="extra"
					name="extra_params"
					rows="2"
					bind:value={extraParams}
					placeholder="gad_campaignid=123"
				></textarea>
				<span class="form-hint">Po jednym w linii, w formacie klucz=wartość.</span>
			</div>
			<div class="form-field">
				<label class="form-label" for="notes">Notatka</label>
				<input class="form-input" id="notes" name="notes" />
			</div>
		</div>

		<div class="form-row">
			<div class="form-field">
				<label class="form-label" for="slug">Własna końcówka (opcjonalnie)</label>
				<input class="form-input mono" id="slug" name="slug" bind:value={customSlug} placeholder="np. ig, tatuazysta" />
				{#if !customSlugCheck.ok}
					<span class="form-hint form-hint-error">{customSlugCheck.error}</span>
				{:else if customSlugPreview}
					<span class="form-hint">Krótki adres: <span class="mono">{customSlugPreview}</span></span>
				{:else}
					<span class="form-hint">
						Puste = losowa końcówka. Po zapisaniu nie da się jej zmienić — link mógł trafić do obiegu.
					</span>
				{/if}
			</div>
		</div>

		<div class="form-field" style="margin-bottom: var(--space-4)">
			<span class="form-label">Podgląd adresu</span>
			{#if preview}
				<div class="mono" style="word-break: break-all; padding: var(--space-3); background: var(--surface-2, rgba(127,127,127,0.08)); border-radius: 6px">
					{preview}
				</div>
				<span class="form-hint">
					Wartości są normalizowane: polskie znaki na ASCII, wielkie litery na małe, spacje na myślnik.
				</span>
			{:else}
				<div class="faint" style="padding: var(--space-3)">
					Wybierz serwis oraz uzupełnij źródło, medium i kampanię.
				</div>
			{/if}
		</div>

		<!-- Zła własna końcówka blokuje zapis (serwer i tak zwróci 400); ostrzeżenia słownikowe nie. -->
		<button class="btn btn-primary" type="submit" disabled={!preview || !customSlugCheck.ok}>Zapisz link</button>
	</form>
</details>

<div class="table-wrap links-head">
	<div class="table-toolbar links-toolbar">
		<h3>{data.filters.showArchived ? 'Archiwum' : 'Linki'} ({data.linkCount})</h3>
		<form class="links-search" method="GET">
			<input
				class="form-input"
				name="q"
				value={data.filters.search}
				placeholder="Szukaj po nazwie, kampanii, adresie"
				aria-label="Szukaj linków"
			/>
			{#if data.filters.showArchived}<input type="hidden" name="archived" value="1" />{/if}
			<button class="btn btn-ghost" type="submit">Szukaj</button>
		</form>
		<a class="btn btn-ghost links-archive" href={data.filters.showArchived ? '/utm' : '/utm?archived=1'}>
			{data.filters.showArchived ? 'Pokaż aktywne' : 'Pokaż archiwum'}
		</a>
	</div>

	<div class="links-head-body" class:is-empty={!data.statsError && !data.sparkError && data.linkGroups.length <= 1}>
		{#if data.statsError}
			<div class="alert alert-warning">{data.statsError}</div>
		{/if}

		{#if data.sparkError}
			<span class="links-note">{data.sparkError}</span>
		{/if}

		{#if data.linkGroups.length > 1}
			<nav class="group-jump" aria-label="Przejdź do serwisu">
				{#each data.linkGroups as group (group.key)}
					<a class="chip-filter" href="#{group.anchor}" style="--svc: {group.color}">
						<span class="swatch" aria-hidden="true"></span>{group.name}
						<span class="faint">{group.links.length}</span>
					</a>
				{/each}
			</nav>
		{/if}
	</div>
</div>

{#each data.linkGroups as group (group.key)}
	<section class="table-wrap service-group lk-group" id={group.anchor} style="--svc: {group.color}">
		<div class="table-toolbar">
			<h3>
				{group.name}{#if group.host}<span class="group-host"> · {group.host}</span>{/if}
				<span class="faint">({group.links.length})</span>
			</h3>
			{#if group.clicks30 !== null}
				<div class="group-spark">
					{#if group.spark}
						<Sparkline
							data={group.spark}
							color={group.color}
							width={120}
							height={24}
							yMax={data.sparkMax}
							label="{group.name}: kliknięcia dziennie, ostatnie {data.chartDays} dni"
						/>
					{/if}
					<span class="group-spark-num">
						<strong>{fmtCount(group.clicks30)}</strong>
						{clicksWord(group.clicks30)} / {data.chartDays} dni
					</span>
				</div>
			{/if}
		</div>
		<table class="tbl lk-table">
			<colgroup>
				<col />
				<col class="lk-col-short" />
				<col class="lk-col-num" />
				<col class="lk-col-actions" />
			</colgroup>
			<thead>
				<tr>
					<th>Nazwa i kampania</th>
					<th>Krótki link</th>
					<th class="num">Kliknięcia</th>
					<th><span class="sr-only">Akcje</span></th>
				</tr>
			</thead>
			<tbody>
				{#each group.links as link (link.id)}
					{@const note = rowNote(link.notes)}
					{@const viaBitly = Boolean(link.short_url_external) && link.copy_short === link.short_url_external}
					{@const other = link.copy_short !== link.short_link ? link.short_link : link.short_url_external}
					<tr class="lk-row">
						<td class="lk-name-cell">
							<span class="lk-name" title={link.final_url}>{link.label}</span>
							<span class="lk-sub mono">
								{link.utm_source} / {link.utm_medium} / {link.utm_campaign}{link.utm_content
									? ' / ' + link.utm_content
									: ''}
							</span>
							{#if note}
								<span class="lk-sub lk-note" title={note}>{note}</span>
							{/if}
						</td>
						<td class="lk-short-cell">
							<!-- Na górze to, co kopiuje Kopiuj (copy_short), pod spodem drugi adres. -->
							<span class="lk-url" title={link.copy_short}>
								{#if viaBitly}<span class="badge badge-muted">Bitly</span>{/if}
								<span class="mono">{bare(link.copy_short)}</span>
							</span>
							{#if other}
								<span class="lk-sub lk-bitly" title={other}>
									{#if viaBitly}nasz:{:else}<span class="badge badge-muted">Bitly</span>{/if}
									<span class="mono">{bare(other)}</span>
								</span>
							{/if}
						</td>
						<td class="num lk-num-cell" title={clicksTitle(link)}>
							<strong>{fmtCount(link.clicks_total + (link.bitly_clicks ?? 0))}</strong>
							<span class="lk-sub">30 dni {fmtCount(link.clicks_30d ?? 0)}</span>
						</td>
						<td class="lk-actions-cell">
							<div class="lk-actions">
								<button
									class="btn btn-primary lk-copy"
									type="button"
									title="Kopiuj {link.copy_short}"
									onclick={() =>
										copy(link.copy_short, 's' + link.id, link.id, viaBitly ? 'link Bitly' : 'krótki link')}
								>
									{copyLabel('s' + link.id)}
								</button>
								<button
									class="btn btn-ghost lk-icon"
									type="button"
									aria-label="Kod QR — {link.label}"
									title="Kod QR"
									onclick={() => {
										qrLink = { id: link.id, label: link.label, slug: link.slug };
										qrTarget = 'krotki';
									}}
								>QR</button>
								<details class="lk-menu" class:up={menuUp === link.id} ontoggle={(e) => placeMenu(e, link.id)}>
									<summary class="btn btn-ghost lk-icon" aria-label="Więcej akcji — {link.label}" title="Więcej akcji">
										<span aria-hidden="true">⋯</span>
									</summary>
									<div class="lk-pop">
										<button
											class="lk-item"
											type="button"
											onclick={(e) => {
												closeMenu(e);
												copy(link.final_url, 'f' + link.id, link.id, 'pełny adres z UTM');
											}}
										>
											Kopiuj pełny adres z UTM
										</button>
										{#if link.copy_short !== link.short_link}
											<button
												class="lk-item"
												type="button"
												onclick={(e) => {
													closeMenu(e);
													copy(link.short_link, 'l' + link.id, link.id, 'nasz krótki link');
												}}
											>
												Kopiuj nasz krótki link (bez Bitly)
											</button>
										{/if}
										<button
											class="lk-item"
											type="button"
											onclick={(e) => {
												editing = editing === link.id ? '' : link.id;
												closeMenu(e);
											}}
										>
											Edytuj
										</button>
										{#if data.bitly.configured && !link.bitly_id && !link.archived}
											<form method="POST" action="?/shorten" use:enhance>
												<input type="hidden" name="id" value={link.id} />
												<button
													class="lk-item"
													type="submit"
													disabled={bitlyLeft <= 0}
													title="Bitly: zostało {bitlyLeft} z {data.bitly.limit} skrótów w tym miesiącu"
												>
													Skróć w Bitly
												</button>
											</form>
										{/if}
										<form method="POST" action="?/archive" use:enhance>
											<input type="hidden" name="id" value={link.id} />
											<input type="hidden" name="archived" value={link.archived ? '0' : '1'} />
											<button class="lk-item" type="submit">
												{link.archived ? 'Przywróć' : 'Archiwizuj'}
											</button>
										</form>
									</div>
								</details>
							</div>
						</td>
					</tr>
					{#if revealed && revealed.id === link.id}
						<tr class="lk-reveal-row">
							<td colspan="4">
								<div class="lk-reveal">
									<span class="lk-reveal-label">Schowek niedostępny — skopiuj {revealed.what} ręcznie:</span>
									<span class="mono" id="reveal-{link.id}">{revealed.value}</span>
									<button
										class="btn btn-ghost lk-reveal-close"
										type="button"
										aria-label="Zamknij"
										title="Zamknij"
										onclick={() => (revealed = null)}>×</button
									>
								</div>
							</td>
						</tr>
					{/if}
					{#if editing === link.id}
						<tr class="lk-edit-row">
							<td colspan="4">
								<form
									class="lk-edit"
									method="POST"
									action="?/update"
									use:enhance={() => async ({ update }) => {
										editing = '';
										await update({ reset: false });
									}}
								>
									<input type="hidden" name="id" value={link.id} />
									<div class="form-field">
										<label class="form-label" for="label-{link.id}">Nazwa robocza</label>
										<input class="form-input" id="label-{link.id}" name="label" value={link.label} />
									</div>
									<div class="form-field">
										<label class="form-label" for="notes-{link.id}">Notatka</label>
										<input class="form-input" id="notes-{link.id}" name="notes" value={link.notes ?? ''} />
									</div>
									<div class="form-field">
										<label class="form-label" for="cat-{link.id}">Sekcja wysyłki</label>
										<select class="form-select" id="cat-{link.id}" name="category_id">
											<option value="">— brak —</option>
											{#each data.categories as category (category.id)}
												<option value={category.id} selected={category.id === link.category_id}>{category.name}</option>
											{/each}
										</select>
									</div>
									<div class="form-field">
										<label class="form-label" for="ext-{link.id}">Krótki link zewnętrzny (Bitly)</label>
										<input
											class="form-input mono"
											id="ext-{link.id}"
											name="short_url_external"
											value={link.short_url_external ?? ''}
											placeholder="https://bit.ly/…"
										/>
										<span class="form-hint">Wklej ręcznie, jeśli skracasz w panelu Bitly.</span>
									</div>
									<div class="lk-edit-actions">
										<button class="btn btn-primary" type="submit">Zapisz</button>
										<button class="btn btn-ghost" type="button" onclick={() => (editing = '')}>Anuluj</button>
									</div>
								</form>
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	</section>
{:else}
	<div class="table-wrap">
		<p class="faint empty-note">
			{#if data.filters.search}
				Nic nie pasuje do „{data.filters.search}”.
			{:else if data.filters.showArchived}
				Archiwum jest puste.
			{:else}
				Brak linków. Utwórz pierwszy przyciskiem „Nowy link”.
			{/if}
		</p>
	</div>
{/each}

<!-- Bitly to rzadka czynność administracyjna — pod listą, nie nad nią. -->
<div class="links-foot">
	{#if data.bitly.configured}
		<span class="links-note">
			Bitly: zużyto {data.bitly.used} z {data.bitly.limit} skrótów w tym miesiącu, zostało {bitlyLeft}.
		</span>
		<form method="POST" action="?/syncBitly" use:enhance>
			<button class="btn btn-ghost" type="submit" title="Pobierz liczniki kliknięć z API Bitly">
				⟳ Statystyki Bitly
			</button>
		</form>
	{:else}
		<span class="links-note">
			Bitly nieskonfigurowane — ustaw <span class="mono">BITLY_TOKEN</span>, żeby skracać linki
			przyciskiem. Bez tokenu wkleisz skrót ręcznie w edycji.
		</span>
	{/if}
</div>

</div>

<div class="lk-toast-region" role="status" aria-live="polite">
	{#if toast}<div class="lk-toast" class:is-warn={feedback && !feedback.ok}>{toast}</div>{/if}
</div>

{#if qrLink}
	<div
		class="modal-overlay"
		role="button"
		tabindex="0"
		aria-label="Zamknij podgląd kodu QR"
		onclick={() => (qrLink = null)}
		onkeydown={(e) => e.key === 'Escape' && (qrLink = null)}
	>
		<div class="modal" role="dialog" aria-modal="true" onclick={(e) => e.stopPropagation()} onkeydown={() => {}} tabindex="-1">
			<div class="modal-header"><h3 class="modal-title">Kod QR — {qrLink.label}</h3></div>
			<div class="modal-body" style="text-align: center">
				<img src={qrSrc} alt="Kod QR" style="width: 260px; height: 260px; background: #fff; border-radius: 6px" />
				<div class="form-field" style="margin-top: var(--space-4); text-align: left">
					<span class="form-label">Dokąd prowadzi kod</span>
					<label style="display: flex; gap: 8px; align-items: center">
						<input type="radio" bind:group={qrTarget} value="krotki" />
						Przez nasz krótki link — kliknięcia liczone w HUB
					</label>
					<label style="display: flex; gap: 8px; align-items: center">
						<input type="radio" bind:group={qrTarget} value="pelny" />
						Prosto na adres z UTM — bez licznika w HUB
					</label>
				</div>
			</div>
			<div class="modal-footer" style="display: flex; gap: var(--space-2); flex-wrap: wrap">
				<a class="btn btn-ghost" href="{qrSrc}&pobierz=1" download>Pobierz SVG</a>
				<button class="btn btn-ghost" type="button" onclick={() => downloadPng(1024)}>Pobierz PNG</button>
				<button class="btn btn-primary" type="button" onclick={() => (qrLink = null)}>Zamknij</button>
			</div>
		</div>
	</div>
{/if}

<style>
	/* Lista do codziennego kopiowania nie rozciąga się na cały szeroki monitor.
	   Układ wiersza zależy od szerokości treści (kontener), nie okna: przy
	   pasku bocznym okno 1024 px daje liście ok. 700 px. */
	.utm-page {
		max-width: 66rem;
		container: utm / inline-size;
	}

	/* --- Nowy link: zwinięty formularz nad listą ------------------------- */
	.gen {
		margin-bottom: var(--space-5);
	}

	.gen[open] {
		background: var(--color-surface);
		border: 1px dashed var(--color-border);
		border-radius: var(--radius-lg);
		padding: var(--space-4) var(--space-5) var(--space-5);
	}

	.gen-summary {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--space-2) var(--space-3);
		cursor: pointer;
		list-style: none;
	}

	.gen-summary::-webkit-details-marker {
		display: none;
	}

	.gen-summary:focus-visible {
		outline: none;
	}

	.gen-summary:focus-visible .gen-toggle {
		outline: 2px solid var(--color-accent);
		outline-offset: 2px;
	}

	.gen[open] .gen-summary {
		margin-bottom: var(--space-4);
	}

	.gen[open] .gen-toggle {
		background: transparent;
		color: var(--color-text);
		border-color: var(--color-border);
	}

	.gen-opened,
	.gen[open] .gen-closed {
		display: none;
	}

	.gen[open] .gen-opened {
		display: inline;
	}

	.gen-hint {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}

	/* Nagłówek listy: wyszukiwarka, archiwum, Bitly i skróty do serwisów.
	   Tabele serwisów idą pod nim, każda w osobnej ramce. */
	.links-head {
		margin-bottom: var(--space-4);
	}

	.links-toolbar h3 {
		margin-right: auto;
	}

	.links-search {
		display: flex;
		gap: var(--space-2);
	}

	.links-search .form-input {
		width: 18rem;
		min-width: 0;
	}

	.links-head-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-2);
		padding: var(--space-3) var(--space-5);
	}

	.links-head-body.is-empty {
		display: none;
	}

	.links-head:has(.links-head-body.is-empty) .links-toolbar {
		border-bottom: none;
	}

	.links-note {
		font-size: var(--text-xs);
		color: var(--color-text-muted);
	}

	.links-foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-2) var(--space-3);
		margin-top: calc(-1 * var(--space-2));
		margin-bottom: var(--space-6);
	}

	.links-foot .btn {
		min-height: 30px;
		padding: 0 var(--space-3);
		font-size: var(--text-xs);
	}

	.group-jump {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.group-jump a {
		text-decoration: none;
		flex: none;
	}

	/* Kliknięcia serwisu z 30 dni w nagłówku grupy: kształt (sparkline) i liczba.
	   Pasek grupy i kolory — wspólne style .service-group w src/app.css. */
	.group-spark {
		display: flex;
		align-items: center;
		gap: var(--space-3);
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.group-spark-num strong {
		color: var(--color-text);
	}

	/* --- Tabela linków: jeden link = jeden wiersz ------------------------ */
	/* Menu „⋯" wystaje poza ramkę przy ostatnim wierszu — ramka grupy nie może go przycinać. */
	.lk-group {
		overflow: visible;
	}

	.lk-group .table-toolbar {
		padding-top: var(--space-3);
		padding-bottom: var(--space-3);
	}

	.lk-table {
		table-layout: fixed;
	}

	/* Krótki link ma stałą kolumnę na cały adres z końcówką; nazwa bierze resztę. */
	.lk-col-short {
		width: 19.5rem;
	}

	.lk-col-num {
		width: 6.5rem;
	}

	.lk-col-actions {
		width: 14.5rem;
	}

	/* Nagłówki zdaniem, nie wersalikami — jak reszta tej strony. */
	.lk-table th {
		text-transform: none;
		letter-spacing: 0;
		font-size: var(--text-xs);
		padding-top: var(--space-2);
		padding-bottom: var(--space-2);
	}

	/* Kolumny są wspólne dla wszystkich serwisów, więc nagłówek widać tylko nad
	   pierwszą tabelą; dalsze zostają dla czytników ekranu. */
	.lk-group ~ .lk-group .lk-table thead {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0, 0, 0, 0);
		white-space: nowrap;
	}

	.lk-table td {
		padding-top: var(--space-2);
		padding-bottom: var(--space-2);
		vertical-align: middle;
	}

	.lk-name,
	.lk-sub,
	.lk-url {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.lk-name {
		font-weight: 600;
		line-height: 1.35;
	}

	.lk-sub {
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		line-height: 1.35;
	}

	/* Źródło / medium / kampania / wariant: jedyne miejsce, które rozróżnia
	   dwa linki tej samej kampanii — kolor „muted" (kontrast AA), nie „faint". */
	.lk-sub.mono {
		font-size: var(--text-xs);
	}

	.lk-note {
		font-style: italic;
	}

	.lk-url {
		font-size: 0.8125rem;
	}

	.lk-url .mono,
	.lk-bitly .mono {
		font-size: 1em;
	}

	.lk-url,
	.lk-bitly {
		display: flex;
		align-items: center;
		gap: 6px;
		min-width: 0;
	}

	.lk-bitly {
		margin-top: 2px;
	}

	.lk-url .mono,
	.lk-bitly .mono {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		min-width: 0;
	}

	.lk-url .badge,
	.lk-bitly .badge {
		flex: none;
		padding: 0 6px;
		font-size: 0.6875rem;
		text-transform: none;
		letter-spacing: 0;
	}

	.lk-num-cell strong {
		display: block;
		font-variant-numeric: tabular-nums;
	}

	.lk-actions {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-1);
	}

	.lk-copy,
	.lk-icon {
		flex: none;
		min-height: 32px;
		padding: 0 var(--space-3);
	}

	/* Stała szerokość: „Kopiuj" → „Skopiowano" nie przesuwa sąsiadów. */
	.lk-copy {
		width: 6.75rem;
	}

	.lk-icon {
		width: 2.5rem;
		padding: 0;
		font-size: var(--text-xs);
		font-weight: 600;
	}

	.lk-menu {
		position: relative;
	}

	.lk-menu summary {
		list-style: none;
		font-size: var(--text-base);
		line-height: 1;
	}

	.lk-menu summary::-webkit-details-marker {
		display: none;
	}

	.lk-menu[open] summary {
		background: var(--color-surface-offset);
	}

	.lk-menu.up .lk-pop {
		top: auto;
		bottom: calc(100% + 4px);
	}

	.lk-pop {
		position: absolute;
		right: 0;
		top: calc(100% + 4px);
		z-index: 20;
		min-width: 15rem;
		padding: var(--space-1);
		background: var(--color-surface);
		border: 1px solid var(--color-border);
		border-radius: var(--radius-md);
		box-shadow: 0 10px 24px -12px rgba(15, 23, 42, 0.35);
	}

	.lk-item {
		display: block;
		width: 100%;
		padding: var(--space-2) var(--space-3);
		border: 0;
		border-radius: var(--radius-sm);
		background: transparent;
		color: var(--color-text);
		font: inherit;
		font-size: var(--text-sm);
		text-align: left;
		cursor: pointer;
	}

	.lk-item:hover:not(:disabled),
	.lk-item:focus-visible {
		background: var(--color-surface-offset);
	}

	.lk-item:disabled {
		color: var(--color-text-faint);
		cursor: not-allowed;
	}

	.lk-edit-row td,
	.lk-reveal-row td {
		background: var(--color-surface-offset);
	}

	.lk-reveal {
		position: relative;
		padding-right: 2.75rem;
		font-size: var(--text-xs);
		overflow-wrap: anywhere;
	}

	.lk-reveal .mono {
		font-size: 1em;
		user-select: all;
		-webkit-user-select: all;
	}

	.lk-reveal-label {
		display: block;
		color: var(--color-text-muted);
	}

	.lk-reveal-close {
		position: absolute;
		top: 50%;
		right: 0;
		transform: translateY(-50%);
		width: 2rem;
		min-height: 2rem;
		padding: 0;
		font-size: var(--text-base);
		line-height: 1;
	}

	/* Potwierdzenie kopiowania — także po kopii z menu „⋯", które się zamyka. */
	.lk-toast-region {
		position: fixed;
		left: 50%;
		bottom: var(--space-5);
		transform: translateX(-50%);
		z-index: 70;
		width: max-content;
		max-width: calc(100vw - 2 * var(--space-4));
		pointer-events: none;
	}

	.lk-toast {
		padding: var(--space-2) var(--space-4);
		border-radius: var(--radius-md);
		background: var(--color-text);
		color: var(--color-surface);
		font-size: var(--text-sm);
		box-shadow: 0 10px 24px -12px rgba(15, 23, 42, 0.45);
	}

	.lk-toast.is-warn {
		background: var(--color-warning);
		color: #1c1917;
	}

	.lk-edit {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: 0 var(--space-4);
		align-items: start;
		padding: var(--space-2) 0;
	}

	.lk-edit-actions {
		display: flex;
		gap: var(--space-2);
		align-self: center;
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

	.empty-note {
		padding: var(--space-4) var(--space-5);
		margin: 0;
	}

	/* --- Średnia szerokość: dwa wiersze na link ---------------------------
	   Poniżej ok. 60rem kolumna nazwy w tabeli zeszłaby poniżej 20rem i każdy
	   wiersz Utraty czytałby się „UD — In…". Wtedy: nazwa i liczba na górze,
	   krótki link (cały) i przyciski pod spodem. */
	@container utm (width < 60rem) {
		.lk-table,
		.lk-table tbody {
			display: block;
		}

		.lk-table thead,
		.lk-table colgroup {
			display: none;
		}

		.links-search .form-input {
			width: 13rem;
		}

		.lk-row {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto auto;
			grid-template-areas:
				'name num actions'
				'short num actions';
			gap: var(--space-1) var(--space-4);
			align-items: center;
			padding: var(--space-3) var(--space-4);
			border-bottom: 1px solid var(--color-border);
		}

		.lk-table tbody tr:last-child {
			border-bottom: none;
		}

		.lk-row td {
			display: block;
			padding: 0;
			border: 0;
			min-width: 0;
		}

		.lk-table tbody tr:hover td {
			background: none;
		}

		.lk-name-cell {
			grid-area: name;
		}

		.lk-num-cell {
			grid-area: num;
		}

		.lk-short-cell {
			grid-area: short;
		}

		.lk-actions-cell {
			grid-area: actions;
		}

		/* Nic nie ucinamy — w tej szerokości dłuższa nazwa łamie się na dwie linie. */
		.lk-name,
		.lk-sub,
		.lk-url .mono {
			white-space: normal;
			overflow-wrap: anywhere;
		}

		.lk-edit-row,
		.lk-reveal-row {
			display: block;
		}

		.lk-edit-row td,
		.lk-reveal-row td {
			display: block;
			padding: var(--space-3) var(--space-4);
		}
	}

	/* --- Telefon: karta, tekst się łamie zamiast ucinać ------------------- */
	@container utm (width < 34rem) {
		.lk-row {
			grid-template-columns: minmax(0, 1fr) auto;
			grid-template-areas:
				'name num'
				'short short'
				'actions actions';
		}

		.lk-num-cell {
			align-self: start;
		}

		.lk-actions-cell {
			margin-top: var(--space-1);
		}

		.lk-actions {
			justify-content: flex-start;
		}

		.lk-copy {
			flex: 1 1 auto;
			width: auto;
		}

		.lk-copy,
		.lk-icon {
			min-height: 44px;
		}

		.lk-icon {
			width: 44px;
		}

		/* Tytuł i archiwum w jednej linii, wyszukiwarka pod nimi na całą szerokość. */
		.links-search {
			order: 2;
			flex: 1 1 100%;
		}

		.links-search .form-input {
			flex: 1 1 auto;
			width: auto;
		}

		.links-archive {
			order: 1;
		}

		.links-toolbar {
			padding: var(--space-3) var(--space-4);
		}

		.links-head-body {
			padding: var(--space-2) var(--space-4) var(--space-3);
		}

		.group-jump {
			flex-wrap: nowrap;
			overflow-x: auto;
			scrollbar-width: none;
		}

		.group-jump a {
			min-height: 36px;
		}

		.gen-hint {
			display: none;
		}
	}

	@media (pointer: coarse) {
		.lk-copy,
		.lk-icon {
			min-height: 44px;
		}
	}
</style>
