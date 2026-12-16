<script lang="ts">
	import { fmtDateTime } from '$lib/ud/format';
	import type { PageServerData } from './$types';

	let { data }: { data: PageServerData } = $props();

	/** Kliknięcia na leada. Bez kliknięć nie liczymy nic — dzielenie przez zero. */
	function conversion(clicks: number, leads: number): string {
		if (!clicks) return '—';
		return `${((leads / clicks) * 100).toFixed(1)}%`;
	}

	/**
	 * Rozjazd wart wyjaśnienia: ruch z kampanii jest, kliknięć nie ma.
	 * Znaczy to, że w reklamie użyto pełnego adresu z `utm_*` zamiast krótkiego
	 * linku — czyli licznik kliknięć nie ma czego liczyć, a kampania działa.
	 */
	let clicksMissing = $derived(data.totals.entries > 0 && data.totals.clicks === 0);

	/** Kolor serwisu z palety --data-1…6 — ten sam co w generatorze; „Inne adresy" szare. */
	function toneStyle(tone: number | null): string {
		return tone ? `--tone: var(--data-${tone})` : '--tone: var(--color-text-faint)';
	}
</script>

<svelte:head><title>Raport UTM — Aura HUB</title></svelte:head>

<h1 class="page-title">Skuteczność kampanii</h1>
<p class="page-subtitle">
	Trzy liczniki mierzą trzy różne rzeczy. <strong>Kliknięcia</strong> to przejścia przez własny
	przekierownik <span class="mono">/l/</span> oraz skróty Bitly (te trzeba pobrać przyciskiem
	„Statystyki Bitly” w <a href="/utm">generatorze</a>). <strong>Wejścia</strong> to odsłony, które
	faktycznie doszły na stronę z parametrami <span class="mono">utm_*</span> — liczy je
	<a href="/analityka">analityka</a>, niezależnie od tego, jaką drogą ktoś przyszedł.
	<strong>Leady</strong> pochodzą z tabeli atrybucji, którą zasilają formularze na landingach.
</p>

<div class="kpi-grid">
	<div class="kpi-card">
		<div class="kpi-label">Kampanie</div>
		<div class="kpi-value">{data.totals.campaigns}</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Kliknięcia</div>
		<div class="kpi-value">{data.totals.clicks}</div>
		<div class="kpi-sub">własne przekierowanie plus Bitly</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Wejścia na stronę</div>
		<div class="kpi-value">{data.totals.entries}</div>
		<div class="kpi-sub">z analityki, ostatnie {data.entriesRangeLabel}</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Leady z atrybucją</div>
		<div class="kpi-value">{data.totals.attributions}</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Konwersja</div>
		<div class="kpi-value">{conversion(data.totals.clicks, data.totals.leads)}</div>
		<div class="kpi-sub">leady na kliknięcie</div>
	</div>
</div>

{#if data.entriesError}
	<div class="alert alert-warning">{data.entriesError}</div>
{/if}

{#if clicksMissing}
	<div class="alert alert-warning">
		<strong>Kliknięć zero, a ruch z kampanii jest — to nie jest błąd raportu.</strong>
		Licznik kliknięć zapisuje wyłącznie przejścia przez krótki link
		<span class="mono">/l/{'{'}slug{'}'}</span>. Jeśli w reklamie albo w poście wklejono pełny adres
		z parametrami <span class="mono">utm_*</span>, ruch idzie prosto na stronę i przekierownik nie ma
		czego policzyć. Kolumna „Wejścia” pokazuje wtedy prawdę: kampania działa.
		Chcesz mieć kliknięcia w raporcie — użyj w kampanii krótkiego linku z generatora.
	</div>
{/if}

{#if data.totals.attributions === 0}
	<div class="alert alert-warning">
		Tabela atrybucji jest pusta. Ruch liczy się poprawnie, ale dopóki formularze na
		landingach nie wyślą parametrów UTM na endpoint
		<span class="mono">/api/webhooks/utm-attribution</span>, kolumna „Leady” zostanie na zerze.
		Instrukcja wdrożenia jest w README, w sekcji o module UTM.
	</div>
{/if}

{#if data.groups.length > 1}
	<nav class="group-jump" aria-label="Przejdź do serwisu">
		{#each data.groups as group (group.key)}
			<a class="chip-filter" href="#{group.anchor}" style={toneStyle(group.tone)}>
				<span class="tone-dot" aria-hidden="true"></span>{group.name}
				<span class="faint">{group.items.length}</span>
			</a>
		{/each}
	</nav>
{/if}

{#each data.groups as group (group.key)}
	<section class="table-wrap service-group" id={group.anchor} style={toneStyle(group.tone)}>
		<div class="table-toolbar">
			<h3>
				<span class="tone-dot" aria-hidden="true"></span>{group.name}{#if group.host}<span class="group-host"> · {group.host}</span>{/if}
				<span class="faint">({group.items.length})</span>
			</h3>
			<div class="group-totals">
				<span>kliknięcia <strong>{group.totals.clicks}</strong></span>
				<span>wejścia <strong>{group.totals.entries}</strong></span>
				<span>leady <strong>{group.totals.leads}</strong></span>
				<span>konwersja <strong>{conversion(group.totals.clicks, group.totals.leads)}</strong></span>
			</div>
		</div>
		<div class="table-scroll">
			<table class="tbl group-table">
				<colgroup>
					<col style="width: 16%" />
					<col style="width: 14.5%" />
					<col style="width: 6%" />
					<col style="width: 10%" />
					<col style="width: 10%" />
					<col style="width: 7%" />
					<col style="width: 8.5%" />
					<col style="width: 7%" />
					<col style="width: 11%" />
					<col style="width: 10%" />
				</colgroup>
				<thead>
					<tr>
						<th>Kampania</th>
						<th>Źródło / medium</th>
						<th class="num">Linki</th>
						<th class="num">Kliknięcia własne</th>
						<th class="num">Kliknięcia Bitly</th>
						<th class="num">Razem</th>
						<th class="num">Wejścia<br /><span class="faint" style="font-weight: 400">{data.entriesRangeLabel}</span></th>
						<th class="num">Leady</th>
						<th class="num">Konwersja</th>
						<th>Ostatnie kliknięcie</th>
					</tr>
				</thead>
				<tbody>
					{#each group.items as row (`${row.utm_campaign}|${row.utm_source}|${row.utm_medium}`)}
						<tr>
							<td>
								<span class="cell-main">{row.utm_campaign ?? '—'}</span>
								{#if row.only_in_traffic}
									<span class="cell-sub" title="Tej kampanii nie ma w bibliotece linków — adres sklejono poza generatorem">
										spoza generatora
									</span>
								{:else if row.linked_in}
									<span
										class="cell-sub"
										title="Link z tymi parametrami jest w generatorze, ale nie dla tego serwisu — ruch albo lead przyszedł na tę domenę"
									>
										link w: {row.linked_in.join(', ')}
									</span>
								{/if}
							</td>
							<td class="mono" style="font-size: var(--text-sm)">{row.utm_source ?? '—'} / {row.utm_medium ?? '—'}</td>
							<td class="num">{row.links}</td>
							<td class="num">{row.clicks_own}</td>
							<td class="num">{row.clicks_bitly}</td>
							<td class="num"><strong>{row.clicks_total}</strong></td>
							<td class="num" class:entries-only={row.entries > 0 && row.clicks_total === 0}>
								{row.entries}
							</td>
							<td class="num">{row.leads}</td>
							<td class="num">{conversion(row.clicks_total, row.leads)}</td>
							<td>{row.last_click_at ? fmtDateTime(row.last_click_at) : '—'}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{:else}
	<div class="table-wrap">
		<div class="table-toolbar"><h3>Kampanie</h3></div>
		<p class="faint empty-note">Brak danych. Utwórz linki w generatorze.</p>
	</div>
{/each}

<div class="table-wrap">
	<div class="table-toolbar"><h3>Ostatnie leady z atrybucją</h3></div>
	<div class="table-scroll">
		<table class="tbl">
			<colgroup>
				<col style="width: 13%" />
				<col style="width: 20%" />
				<col style="width: 16%" />
				<col style="width: 15%" />
				<col style="width: 14%" />
				<col style="width: 22%" />
			</colgroup>
			<thead>
				<tr><th>Kiedy</th><th>Kontakt</th><th>Serwis</th><th>Kampania</th><th>Źródło / medium</th><th>Landing</th></tr>
			</thead>
			<tbody>
				{#each data.recent as row (row.id)}
					<tr>
						<td>{fmtDateTime(row.created_at)}</td>
						<td>
							{row.email ?? '—'}
							{#if row.company_id}
								<br /><a class="mono faint" style="font-size: var(--text-sm)" href="/clients/{row.company_id}">
									karta klienta #{row.company_id}
								</a>
							{/if}
						</td>
						<td style={toneStyle(row.service_tone)}>
							<span class="service-name"><span class="tone-dot" aria-hidden="true"></span>{row.service}</span>
							{#if row.service_host}<span class="cell-sub mono">{row.service_host}</span>{/if}
						</td>
						<td>{row.utm_campaign ?? '—'}</td>
						<td class="mono" style="font-size: var(--text-sm)">{row.utm_source ?? '—'} / {row.utm_medium ?? '—'}</td>
						<td class="mono" style="font-size: var(--text-sm); word-break: break-all">
							{row.landing_url ?? '—'}
						</td>
					</tr>
				{:else}
					<tr><td colspan="6" class="faint">Brak zapisanych źródeł leadów.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
</div>

<style>
	/* Wejścia bez ani jednego kliknięcia to najczęstszy powód zdziwienia przy
	   tym raporcie. Kolor wskazuje wiersz, którego dotyczy wyjaśnienie u góry. */
	.entries-only {
		color: var(--data-4);
		font-weight: 600;
	}

	.group-jump {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-2);
		margin-bottom: var(--space-4);
	}

	.group-jump a {
		text-decoration: none;
	}

	/* Jedna ramka na serwis; kolor paska z lewej i kropki w nagłówku jest
	   ten sam co w generatorze linków. */
	.service-group {
		border-left: 3px solid var(--tone);
		margin-bottom: var(--space-5);
		/* Pasek górny jest przyklejony — bez jego wysokości skok z chipa
		   chował nagłówek grupy (nazwę serwisu i domenę) pod paskiem. */
		scroll-margin-top: calc(var(--topbar-h) + var(--space-4));
	}

	.service-group h3 {
		display: flex;
		align-items: baseline;
		gap: 6px;
		flex-wrap: wrap;
	}

	.tone-dot {
		display: inline-block;
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--tone);
		flex: none;
		align-self: center;
	}

	.group-host {
		font-weight: 400;
		color: var(--color-text-muted);
	}

	.group-totals {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-4);
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.group-totals strong {
		color: var(--color-text);
	}

	.service-name {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-weight: 600;
	}

	/* Tabele serwisów stoją jedna pod drugą, więc kolumny mają się zgadzać:
	   table-layout: fixed, żeby <colgroup> rządził szerokością, a nie treść.
	   Dziesięć kolumn liczbowych nie mieści się w ramce przy domyślnym odstępie,
	   więc komórki są ciaśniejsze, a długie nagłówki łamią się na dwie linie.
	   Poniżej min-width tabela przewija się w swojej ramce, strona — nie. */
	.group-table {
		table-layout: fixed;
		/* Przy tej szerokości najdłuższe słowo nagłówka („KLIKNIĘCIA",
		   „KONWERSJA") mieści się w swojej kolumnie; 940 px to też szerokość
		   ramki przy ekranie 1280 px, więc tam tabela się nie przewija. */
		min-width: 940px;
	}

	.group-table th,
	.group-table td {
		padding-left: var(--space-2);
		padding-right: var(--space-2);
	}

	.group-table td {
		overflow-wrap: anywhere;
	}

	/* Nagłówki łamią się na spacjach („Kliknięcia / własne"), nigdy w słowie. */
	.group-table th {
		white-space: normal;
	}

	.group-table th:first-child,
	.group-table td:first-child {
		padding-left: var(--space-4);
	}

	.empty-note {
		padding: var(--space-4) var(--space-5);
		margin: 0;
	}
</style>
