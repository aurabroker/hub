<script lang="ts">
	import { enhance } from '$app/forms';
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
	let copied = $state('');
	async function copy(value: string, marker: string) {
		try {
			await navigator.clipboard.writeText(value);
			copied = marker;
			setTimeout(() => (copied = copied === marker ? '' : copied), 1500);
		} catch {
			copied = '';
		}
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

	const bitlyLeft = $derived(Math.max(data.bitly.limit - data.bitly.used, 0));
</script>

<svelte:head><title>UTM — linki — Aura HUB</title></svelte:head>

<h1 class="page-title">Generator linków UTM</h1>
<p class="page-subtitle">
	Każdy link do naszych serwisów tagujemy parametrami <span class="mono">utm_*</span>, żeby dało
	się policzyć, co przynosi leady. Wartości wybieraj ze słownika — jedna literówka i kampania
	rozjedzie się w raporcie na dwa wiersze. Zapisany link dostaje krótki adres
	<span class="mono">/l/…</span>, którego kliknięcia liczymy u siebie, oraz kod QR do materiałów
	drukowanych. Serwisy i dopuszczalne wartości ustawiasz w
	<a href="/utm/slowniki">słownikach</a>, a wyniki zobaczysz w
	<a href="/utm/raport">raporcie</a>.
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

<form class="card" method="POST" action="?/create" use:enhance style="border-style: dashed">
	<h3 style="margin-bottom: var(--space-3)">➕ Nowy link</h3>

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

<div class="table-wrap links-head">
	<div class="table-toolbar">
		<h3>{data.filters.showArchived ? 'Archiwum' : 'Linki'} ({data.linkCount})</h3>
		<div style="display: flex; gap: var(--space-2); align-items: center; flex-wrap: wrap">
			<form method="GET" style="display: flex; gap: var(--space-2)">
				<input class="form-input" name="q" value={data.filters.search} placeholder="Szukaj po nazwie, kampanii, adresie" />
				{#if data.filters.showArchived}<input type="hidden" name="archived" value="1" />{/if}
				<button class="btn btn-ghost" type="submit">Szukaj</button>
			</form>
			<a class="btn btn-ghost" href={data.filters.showArchived ? '/utm' : '/utm?archived=1'}>
				{data.filters.showArchived ? 'Pokaż aktywne' : 'Pokaż archiwum'}
			</a>
			{#if data.bitly.configured}
				<form method="POST" action="?/syncBitly" use:enhance>
					<button class="btn btn-ghost" type="submit" title="Pobierz liczniki kliknięć z API Bitly">
						⟳ Statystyki Bitly
					</button>
				</form>
			{/if}
		</div>
	</div>

	<div class="links-head-body">
		{#if data.bitly.configured}
			<span class="faint" style="font-size: var(--text-sm)">
				Bitly: zużyto {data.bitly.used} z {data.bitly.limit} linków w tym miesiącu, zostało {bitlyLeft}.
				Kliknięcia linków Bitly nie przechodzą przez nasze przekierowanie, więc liczy je osobna kolumna.
			</span>
		{:else}
			<span class="faint" style="font-size: var(--text-sm)">
				Bitly nieskonfigurowane — ustaw <span class="mono">BITLY_TOKEN</span>, żeby skracać linki
				przyciskiem. Bez tokenu możesz wkleić krótki link ręcznie w edycji.
			</span>
		{/if}

		{#if data.statsError}
			<div class="alert alert-warning">{data.statsError}</div>
		{/if}

		{#if data.sparkError}
			<span class="faint" style="font-size: var(--text-sm)">{data.sparkError}</span>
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
	<section class="table-wrap service-group" id={group.anchor} style="--svc: {group.color}">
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
		<div class="table-scroll">
			<table class="tbl group-table">
				<colgroup>
					<col style="width: 22%" />
					<col style="width: 24%" />
					<col style="width: 17%" />
					<col style="width: 13%" />
					<col style="width: 24%" />
				</colgroup>
				<thead>
					<tr>
						<th>Nazwa / kampania</th>
						<th>Adres z UTM</th>
						<th>Krótki link</th>
						<th class="num">Kliknięcia</th>
						<th>Akcje</th>
					</tr>
				</thead>
				<tbody>
					{#each group.links as link (link.id)}
						{@const shortUrl = link.short_link}
						<tr>
							<td>
								<strong>{link.label}</strong><br />
								<span class="mono faint" style="font-size: var(--text-sm)">
									{link.utm_source} / {link.utm_medium} / {link.utm_campaign}{link.utm_content
										? ' / ' + link.utm_content
										: ''}
								</span>
								{#if link.notes}<br /><span class="faint" style="font-size: var(--text-sm)">{link.notes}</span>{/if}
							</td>
							<td class="mono" style="max-width: 320px; word-break: break-all; font-size: var(--text-sm)">
								{link.final_url}
							</td>
							<td class="mono" style="font-size: var(--text-sm)">
								{shortUrl}
								{#if link.short_url_external}
									<br /><span class="badge badge-muted">Bitly</span> {link.short_url_external}
								{/if}
							</td>
							<td class="num">
								<strong>{link.clicks_total + (link.bitly_clicks ?? 0)}</strong><br />
								<span class="faint" style="font-size: var(--text-sm)">
									własne {link.clicks_total}{link.bitly_id ? ` · Bitly ${link.bitly_clicks ?? 0}` : ''}
								</span>
								{#if link.last_click_at}
									<br /><span class="faint" style="font-size: var(--text-sm)">{fmtDateTime(link.last_click_at)}</span>
								{/if}
							</td>
							<td>
								<div style="display: flex; gap: 6px; flex-wrap: wrap">
									<button class="btn btn-ghost" type="button" onclick={() => copy(link.final_url, 'f' + link.id)}>
										{copied === 'f' + link.id ? '✓' : '⧉'} Adres
									</button>
									<button class="btn btn-ghost" type="button" onclick={() => copy(link.copy_short, 's' + link.id)}>
										{copied === 's' + link.id ? '✓' : '⧉'} Krótki
									</button>
									<button
										class="btn btn-ghost"
										type="button"
										onclick={() => {
											qrLink = { id: link.id, label: link.label, slug: link.slug };
											qrTarget = 'krotki';
										}}
									>▦ QR</button>
									<button class="btn btn-ghost" type="button" onclick={() => (editing = editing === link.id ? '' : link.id)}>
										✎ Edytuj
									</button>
									{#if data.bitly.configured && !link.bitly_id && !link.archived}
										<form method="POST" action="?/shorten" use:enhance>
											<input type="hidden" name="id" value={link.id} />
											<button class="btn btn-ghost" type="submit" disabled={bitlyLeft <= 0}>
												Skróć w Bitly
											</button>
										</form>
									{/if}
									<form method="POST" action="?/archive" use:enhance>
										<input type="hidden" name="id" value={link.id} />
										<input type="hidden" name="archived" value={link.archived ? '0' : '1'} />
										<button class="btn btn-ghost" type="submit">
											{link.archived ? '↺ Przywróć' : '⌫ Archiwizuj'}
										</button>
									</form>
								</div>

								{#if editing === link.id}
									<form
										method="POST"
										action="?/update"
										use:enhance={() => async ({ update }) => {
											editing = '';
											await update({ reset: false });
										}}
										style="margin-top: var(--space-3)"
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
										<button class="btn btn-primary" type="submit">Zapisz</button>
									</form>
								{/if}
							</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{:else}
	<div class="table-wrap">
		<p class="faint empty-note">
			{#if data.filters.search}
				Nic nie pasuje do „{data.filters.search}”.
			{:else if data.filters.showArchived}
				Archiwum jest puste.
			{:else}
				Brak linków. Utwórz pierwszy powyżej.
			{/if}
		</p>
	</div>
{/each}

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
	/* Nagłówek listy: wyszukiwarka, archiwum, Bitly i skróty do serwisów.
	   Tabele serwisów idą pod nim, każda w osobnej ramce. */
	.links-head {
		margin-bottom: var(--space-4);
	}

	.links-head-body {
		display: flex;
		flex-direction: column;
		gap: var(--space-3);
		padding: var(--space-3) var(--space-5) var(--space-4);
	}

	.group-jump {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
	}

	.group-jump a {
		text-decoration: none;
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

	/* Tabele serwisów stoją jedna pod drugą, więc kolumny mają się zgadzać.
	   Przy table-layout: auto przeglądarka i tak rozdzielała szerokość wg
	   treści i <colgroup> był martwy. Poniżej min-width tabela przewija się
	   w swojej ramce (.table-scroll), strona — nie. */
	.group-table {
		table-layout: fixed;
		min-width: 860px;
	}

	.group-table td {
		overflow-wrap: anywhere;
	}

	.empty-note {
		padding: var(--space-4) var(--space-5);
		margin: 0;
	}
</style>
