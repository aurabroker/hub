<script lang="ts">
	import StackedBars from '$lib/components/StackedBars.svelte';
	import { fmtDateTime } from '$lib/ud/format';
	import { clicksWord, fmtCount, fmtPercent } from '$lib/utm-charts';
	import type { PageServerData } from './$types';

	let { data }: { data: PageServerData } = $props();

	/** Kliknięcia na leada. Bez kliknięć nie liczymy nic — dzielenie przez zero. */
	function conversion(clicks: number, leads: number): string {
		if (!clicks) return '—';
		return fmtPercent(leads / clicks);
	}

	/**
	 * Rozjazd wart wyjaśnienia: ruch z kampanii jest, kliknięć nie ma.
	 * Znaczy to, że w reklamie użyto pełnego adresu z `utm_*` zamiast krótkiego
	 * linku — czyli licznik kliknięć nie ma czego liczyć, a kampania działa.
	 */
	let clicksMissing = $derived(data.totals.entries > 0 && data.totals.clicks === 0);

	/**
	 * Legenda wykresu i zarazem skróty do tabel: każda grupa z tej strony
	 * plus serwisy, które mają kliknięcia, a tabeli nie — te bez skoku.
	 * Kolejność jak w słupku: od serwisu z największą liczbą kliknięć (podstawa
	 * słupka), serwisy bez kliknięć na końcu. Gdy kliknięć nie udało się
	 * wczytać, liczb nie ma wcale (null) — zero byłoby nieprawdą.
	 */
	let legend = $derived.by(() => {
		const byKey = new Map((data.daily?.series ?? []).map((s) => [s.key, s]));
		const known = data.daily !== null;
		const items: { key: string; name: string; color: string; href: string; clicks: number | null }[] =
			data.groups.map((g) => ({
				key: g.key,
				name: g.name,
				color: g.color,
				href: `#${g.anchor}`,
				clicks: known ? (byKey.get(g.key)?.total ?? 0) : null
			}));
		for (const s of data.daily?.series ?? []) {
			if (!items.some((i) => i.key === s.key)) {
				items.push({ key: s.key, name: s.name, color: s.color, href: '', clicks: s.total });
			}
		}
		return known ? items.sort((a, b) => (b.clicks ?? 0) - (a.clicks ?? 0)) : items;
	});

	/**
	 * Kolejność warstw w słupku: serwis z największą liczbą kliknięć na dole,
	 * jako stała podstawa — jego dzienne wahania czyta się wtedy jak zwykły
	 * wykres słupkowy, a mniejsze serwisy dokładają się na wierzchu.
	 */
	let stacked = $derived([...(data.daily?.series ?? [])].sort((a, b) => b.total - a.total));

	/**
	 * Jedna skala pasków „kliknięcia → wejścia" na całą stronę: tabele stoją
	 * jedna pod drugą, więc oko porównuje paski także między serwisami. Skala
	 * liniowa — pierwiastek ściągnąłby różnicę między kliknięciami a wejściami,
	 * a pokazanie tej różnicy jest jedynym powodem, dla którego pasek istnieje.
	 */
	let flowMax = $derived(
		Math.max(1, ...data.groups.flatMap((g) => g.items.map((r) => Math.max(r.clicks_30d, r.entries))))
	);

	/** Szerokość paska w procentach; niezerowa wartość ma zawsze widoczną kreskę. */
	function pct(value: number, max: number): string {
		if (value <= 0) return '0%';
		return `max(3px, ${((value / max) * 100).toFixed(1)}%)`;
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
		<div class="kpi-value">{fmtCount(data.totals.campaigns)}</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Kliknięcia</div>
		<div class="kpi-value">{fmtCount(data.totals.clicks)}</div>
		<div class="kpi-sub">od początku, własne przekierowanie plus Bitly</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Wejścia na stronę</div>
		<div class="kpi-value">{fmtCount(data.totals.entries)}</div>
		<div class="kpi-sub">z analityki, ostatnie {data.entriesRangeLabel}</div>
	</div>
	<div class="kpi-card">
		<div class="kpi-label">Leady z atrybucją</div>
		<div class="kpi-value">{fmtCount(data.totals.attributions)}</div>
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

<section class="card daily-card" aria-labelledby="daily-title">
	<div class="daily-head">
		<h2 id="daily-title">Kliknięcia dziennie — ostatnie {data.chartDays} dni</h2>
		{#if data.daily}
			<span class="daily-total">
				<strong>{fmtCount(data.daily.total)}</strong> {clicksWord(data.daily.total)}
			</span>
		{/if}
	</div>
	{#if data.dailyError}
		<div class="alert alert-warning">{data.dailyError}</div>
	{:else if data.daily}
		<StackedBars
			days={data.daily.days}
			series={stacked}
			label="Kliknięcia dziennie w podziale na serwisy, ostatnie {data.chartDays} dni"
		/>
	{/if}
	{#if legend.length}
		<nav class="legend" aria-label="Serwisy — przejdź do tabeli">
			{#each legend as item (item.key)}
				{#if item.href}
					<a class="legend-item" class:is-zero={item.clicks === 0} href={item.href} style="--svc: {item.color}">
						<span class="swatch" aria-hidden="true"></span>{item.name}
						{#if item.clicks !== null}<span class="legend-num">{fmtCount(item.clicks)}</span>{/if}
					</a>
				{:else}
					<span class="legend-item" class:is-zero={item.clicks === 0} style="--svc: {item.color}">
						<span class="swatch" aria-hidden="true"></span>{item.name}
						{#if item.clicks !== null}<span class="legend-num">{fmtCount(item.clicks)}</span>{/if}
					</span>
				{/if}
			{/each}
		</nav>
	{/if}
	<p class="daily-note">
		Tylko kliknięcia krótkich linków <span class="mono">/l/</span> spoza archiwum, dzień według
		czasu warszawskiego. Bitly podaje same sumy, bez podziału na dni, więc tu go nie ma.
	</p>
</section>

{#each data.groups as group (group.key)}
	<section class="table-wrap service-group" id={group.anchor} style="--svc: {group.color}">
		<div class="table-toolbar">
			<h3>
				{group.name}{#if group.host}<span class="group-host"> · {group.host}</span>{/if}
				<span class="faint">({group.items.length})</span>
			</h3>
			<div class="group-totals">
				<span>kliknięcia od początku <strong>{fmtCount(group.totals.clicks)}</strong></span>
				{#if data.daily}
					<span>w {data.chartDays} dni <strong>{fmtCount(group.totals.clicks_30d)}</strong></span>
				{/if}
				<span>wejścia w {data.entriesRangeLabel} <strong>{fmtCount(group.totals.entries)}</strong></span>
				<span>leady <strong>{fmtCount(group.totals.leads)}</strong></span>
				<span>konwersja <strong>{conversion(group.totals.clicks, group.totals.leads)}</strong></span>
			</div>
		</div>
		<div class="table-scroll">
			<table class="tbl group-table">
				<colgroup>
					<col style="width: 16%" />
					<col style="width: 14%" />
					<col style="width: 6%" />
					<col style="width: 11%" />
					<col style="width: 9%" />
					<col style="width: 14%" />
					<col style="width: 7%" />
					<col style="width: 10%" />
					<col style="width: 13%" />
				</colgroup>
				<thead>
					<tr>
						<th>Kampania</th>
						<th>Źródło / medium</th>
						<th class="num">Linki</th>
						<th class="num">Kliknięcia<span class="th-sub">od początku</span></th>
						<th class="num">Wejścia<span class="th-sub">{data.entriesRangeLabel}</span></th>
						<th>
							<span class="flow-key"><span class="flow-key-clicks"></span>klik.<span class="flow-key-entries"></span>wejścia</span>
							<span class="th-sub">{data.chartDays} dni</span>
						</th>
						<th class="num">Leady</th>
						<th class="num">Konwersja</th>
						<th class="col-last">Ostatnie kliknięcie</th>
					</tr>
				</thead>
				<tbody>
					{#each group.items as row (`${row.utm_campaign}|${row.utm_source}|${row.utm_medium}`)}
						{@const entriesOnly = row.entries > 0 && row.clicks_total === 0}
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
							<td class="num">{fmtCount(row.links)}</td>
							<td class="num">
								<strong>{fmtCount(row.clicks_total)}</strong>
								{#if row.clicks_bitly}
									<span class="cell-sub">własne {fmtCount(row.clicks_own)} · Bitly {fmtCount(row.clicks_bitly)}</span>
								{:else if entriesOnly}
									<!-- Wiersz, którego dotyczy wyjaśnienie „Kliknięć zero, a ruch jest". -->
									<span class="cell-sub">bez krótkiego linku</span>
								{/if}
							</td>
							<td class="num" class:entries-only={entriesOnly}>{fmtCount(row.entries)}</td>
							<td>
								{#if data.daily}
									<div
										class="flow"
										title="W {data.chartDays} dni: kliknięcia własne {row.clicks_30d}, wejścia {row.entries}"
										aria-label="W {data.chartDays} dni: kliknięcia własne {row.clicks_30d}, wejścia {row.entries}"
										role="img"
									>
										<span class="flow-clicks" style="width: {pct(row.clicks_30d, flowMax)}"></span>
										<span class="flow-entries" style="width: {pct(row.entries, flowMax)}"></span>
									</div>
								{:else}
									<span class="faint">—</span>
								{/if}
							</td>
							<td class="num">{fmtCount(row.leads)}</td>
							<td class="num">{conversion(row.clicks_total, row.leads)}</td>
							<td class="col-last">{row.last_click_at ? fmtDateTime(row.last_click_at) : '—'}</td>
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
						<td style="--svc: {row.service_color}">
							<span class="service-name"><span class="swatch" aria-hidden="true"></span>{row.service}</span>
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
	   tym raporcie. Wiersz wyróżnia waga liczby i dopisek „bez krótkiego linku"
	   przy kliknięciach — bez barwy, bo barwa w tym module znaczy „serwis". */
	.entries-only {
		font-weight: 600;
		color: var(--color-text);
	}

	/* Okno licznika pod nazwą kolumny, zwykłym krojem — żeby „od początku"
	   i „30 dni" stały obok siebie czytelnie. */
	.th-sub {
		display: block;
		font-weight: 400;
		text-transform: none;
		letter-spacing: 0;
		color: var(--color-text-muted);
	}

	/* Wykres dzienny: karta nad tabelami, bo to pierwsze pytanie — „czy
	   kampanie w ogóle żyją i który serwis ciągnie ruch". */
	.daily-card {
		padding-bottom: var(--space-4);
	}

	.daily-head {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--space-3);
		flex-wrap: wrap;
		margin-bottom: var(--space-4);
	}

	.daily-head h2 {
		font-size: var(--text-base);
		margin: 0;
	}

	.daily-total {
		font-size: var(--text-sm);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.daily-total strong {
		color: var(--color-text);
		font-size: var(--text-lg);
	}

	.daily-note {
		margin: var(--space-3) 0 0;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		max-width: 68ch;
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

	/* Kliknięcia → wejścia: dwa paski jeden pod drugim, oba z ostatnich 30 dni
	   (własne kliknięcia /l/ i wejścia z analityki), w jednej skali dla całej
	   strony. Pełny = kliknięcia, obrys = wejścia; różnica długości to ludzie,
	   którzy odpadli między kliknięciem a stroną (albo wejścia z adresu
	   wklejonego bez krótkiego linku). Liczby stoją obok w swoich kolumnach —
	   pasek pokazuje proporcję, nie wartość. */
	.flow {
		display: flex;
		flex-direction: column;
		gap: 3px;
		padding-top: 4px;
	}

	.flow span {
		display: block;
		height: 7px;
		border-radius: 1px;
	}

	.flow-clicks,
	.flow-key-clicks {
		background: var(--svc);
	}

	/* Wejścia jako obrys w pełnym kolorze serwisu: barwy serwisów mają
	   co najmniej 3:1 do tła, więc pasek jest czytelny w obu motywach —
	   rozjaśnione wypełnienie znikało na białym tle. */
	.flow-entries,
	.flow-key-entries {
		background: transparent;
		box-shadow: inset 0 0 0 1.5px var(--svc);
	}

	/* Klucz paska małymi literami: wersalikami „KLIK. WEJŚCIA" zlewało się
	   z sąsiednim „LEADY" w jedno zdanie. */
	.flow-key {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		white-space: nowrap;
		text-transform: none;
		letter-spacing: 0;
		font-weight: 400;
		color: var(--color-text);
	}

	.flow-key span {
		display: inline-block;
		width: 12px;
		height: 7px;
		border-radius: 1px;
		--svc: var(--color-text-muted);
	}

	.flow-key-entries {
		margin-left: 4px;
	}

	/* Tabele serwisów stoją jedna pod drugą, więc kolumny mają się zgadzać:
	   table-layout: fixed, żeby <colgroup> rządził szerokością, a nie treść.
	   Dziewięć kolumn nie mieści się w ramce przy domyślnym odstępie,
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

	/* Prawostronna „Konwersja" i lewostronne „Ostatnie kliknięcie" stykały
	   się w nagłówku w jedno słowo. */
	.group-table .col-last {
		padding-left: var(--space-4);
	}

	.empty-note {
		padding: var(--space-4) var(--space-5);
		margin: 0;
	}
</style>
