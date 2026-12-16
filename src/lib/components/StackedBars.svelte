<script lang="ts">
	/**
	 * Słupki dzienne złożone z serii (np. kliknięcia w podziale na serwisy).
	 *
	 * Słupki rysuje SVG rozciągnięte na szerokość kontenera bez zachowania
	 * proporcji (`preserveAspectRatio="none"`): prostokąt rozciągnięty w jednej
	 * osi nadal jest prostokątem, więc wykres ma stałą wysokość w pikselach i ten
	 * sam układ na telefonie i na monitorze. Tekst (podziałka, daty) jest w HTML,
	 * nie w SVG — inaczej skalowałby się razem ze słupkami i na telefonie miałby
	 * pięć pikseli wysokości.
	 *
	 * Kolor nie jest jedynym nośnikiem: każdy słupek ma podpowiedź z liczbami
	 * dla każdej serii, a legendę z nazwami i sumami pokazuje strona.
	 */
	import { clicksWord, dayLabel, dayTitle, fmtCount, type DailySeries } from '$lib/utm-charts';

	let {
		days,
		series,
		height = 168,
		label,
		empty = 'Brak kliknięć w ostatnich 30 dniach'
	}: {
		days: string[];
		series: DailySeries[];
		height?: number;
		/** Opis wykresu dla czytnika ekranu (bez liczb — liczby dokłada komponent). */
		label: string;
		empty?: string;
	} = $props();

	/** Szerokość jednego dnia w układzie SVG i szczelina między słupkami. */
	const STEP = 10;
	const GAP = 2.4;

	let totals = $derived(days.map((_, i) => series.reduce((sum, s) => sum + (s.values[i] ?? 0), 0)));
	let total = $derived(totals.reduce((a, b) => a + b, 0));
	let max = $derived(Math.max(0, ...totals));

	/** Krok podziałki 1/2/5 × 10^n tak, żeby wyszły dwie–trzy linie. */
	let step = $derived.by(() => {
		if (max <= 0) return 1;
		const raw = max / 3;
		const pow = 10 ** Math.floor(Math.log10(raw));
		const f = raw / pow;
		return Math.max(1, (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * pow);
	});
	let top = $derived(Math.max(step, Math.ceil(max / step) * step));
	let ticks = $derived(Array.from({ length: Math.round(top / step) }, (_, i) => (i + 1) * step));

	/** Daty pod osią: dzisiaj i co tydzień wstecz — pięć podpisów mieści się także na telefonie. */
	let xLabels = $derived(
		days
			.map((day, i) => ({ i, text: i === days.length - 1 ? 'dziś' : dayLabel(day) }))
			.filter(({ i }) => (days.length - 1 - i) % 7 === 0)
	);

	let busiest = $derived(totals.indexOf(max));
	let summary = $derived(
		total
			? `${label}: razem ${fmtCount(total)} ${clicksWord(total)}, najwięcej ${fmtCount(max)} — ${dayTitle(days[busiest])}.`
			: `${label}: ${empty}.`
	);

	function dayDetail(i: number): string {
		const parts = series.filter((s) => s.values[i] > 0).map((s) => `${s.name} ${fmtCount(s.values[i])}`);
		const head = `${dayTitle(days[i])} — ${fmtCount(totals[i])} ${clicksWord(totals[i])}`;
		return parts.length ? `${head}: ${parts.join(', ')}` : head;
	}
</script>

{#if total === 0}
	<p class="sb-empty">{empty}</p>
{:else}
	<figure class="sb" style="--sb-h: {height}px">
		<div class="sb-plot">
			<div class="sb-ticks" aria-hidden="true">
				{#each ticks as t (t)}
					<div class="sb-tick" style="bottom: {(t / top) * 100}%">
						<span>{fmtCount(t)}</span>
					</div>
				{/each}
			</div>
			<svg
				class="sb-svg"
				viewBox="0 0 {days.length * STEP} 100"
				preserveAspectRatio="none"
				role="img"
				aria-label={summary}
			>
				{#each days as day, i (day)}
					{@const x = i * STEP}
					<g class="sb-day">
						<title>{dayDetail(i)}</title>
						<rect class="sb-hit" {x} y="0" width={STEP} height="100" />
						{#each series as s, si (s.key)}
							{@const below = series.slice(0, si).reduce((sum, p) => sum + (p.values[i] ?? 0), 0)}
							{@const v = s.values[i] ?? 0}
							{#if v > 0}
								<rect
									class="sb-seg"
									x={x + GAP / 2}
									y={100 - ((below + v) / top) * 100}
									width={STEP - GAP}
									height={(v / top) * 100}
									style="fill: {s.color}"
								/>
							{/if}
						{/each}
					</g>
				{/each}
			</svg>
		</div>
		<div class="sb-x" aria-hidden="true">
			{#each xLabels as l (l.i)}
				<span style="left: {((l.i + 0.5) / days.length) * 100}%">{l.text}</span>
			{/each}
		</div>
	</figure>
{/if}

<style>
	.sb {
		margin: 0;
		/* Lewy margines na liczby podziałki. */
		padding-left: 2.25rem;
	}

	.sb-plot {
		position: relative;
		height: var(--sb-h);
		border-bottom: 1px solid var(--color-text-faint);
	}

	.sb-svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		display: block;
		overflow: visible;
	}

	.sb-ticks {
		position: absolute;
		inset: 0;
		pointer-events: none;
	}

	.sb-tick {
		position: absolute;
		left: 0;
		right: 0;
		border-top: 1px solid var(--color-border);
	}

	.sb-tick span {
		position: absolute;
		right: calc(100% + 0.5rem);
		top: -0.5rem;
		font-size: var(--text-xs);
		line-height: 1;
		/* Liczby zastępują kolor przy odczycie — muszą mieć kontrast tekstu
		   (4,5:1), więc „muted", a nie „faint". Faint zostaje dla kresek. */
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
		white-space: nowrap;
	}

	.sb-hit {
		fill: transparent;
	}

	/* Najechany dzień dostaje tło — podpowiedź z liczbami pokazuje przeglądarka. */
	.sb-day:hover .sb-hit {
		fill: var(--color-surface-offset);
	}

	/* Cienka szczelina w kolorze tła między odcinkami: dwa sąsiednie serwisy
	   o podobnej jasności nie zlewają się w jeden słupek. */
	.sb-seg {
		stroke: var(--color-surface);
		stroke-width: 1px;
		vector-effect: non-scaling-stroke;
	}

	.sb-x {
		position: relative;
		height: 1.5rem;
		font-size: var(--text-xs);
		color: var(--color-text-muted);
		font-variant-numeric: tabular-nums;
	}

	.sb-x span {
		position: absolute;
		top: 0.35rem;
		transform: translateX(-50%);
		white-space: nowrap;
	}

	/* Ostatni podpis („dziś") stoi przy prawej krawędzi — nie może z niej wyjechać. */
	.sb-x span:last-child {
		transform: translateX(-75%);
	}

	.sb-empty {
		margin: 0;
		padding: var(--space-6) 0;
		font-size: var(--text-sm);
		color: var(--color-text-muted);
	}
</style>
