import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Akcja `create` z atrapą klienta Supabase. Sprawdzamy to, czego nie widać
 * w testach funkcji pomocniczych: zajęta własna końcówka kończy się 400 bez
 * losowania zastępczego, a wartość spoza słownika daje ostrzeżenie po zapisie.
 */

type Result = { data?: unknown; error?: unknown };

const db = vi.hoisted(() => ({
	inserts: [] as Record<string, unknown>[],
	insertResults: [] as Result[],
	presets: { data: [], error: null } as Result
}));

/** Zapytanie PostgREST w miniaturze: każda metoda zwraca siebie, await daje wynik tabeli. */
function query(table: string) {
	const result = (): Result => (table === 'utm_presets' ? db.presets : { data: null, error: null });
	const q: Record<string, unknown> = {
		select: () => q,
		in: () => q,
		eq: () => q,
		order: () => q,
		maybeSingle: () => Promise.resolve(result()),
		insert: (row: Record<string, unknown>) => {
			db.inserts.push(row);
			return Promise.resolve(db.insertResults.shift() ?? { error: null });
		},
		then: (resolve: (r: Result) => unknown, reject: (e: unknown) => unknown) =>
			Promise.resolve(result()).then(resolve, reject)
	};
	return q;
}

vi.mock('$lib/server/supabase', () => ({ adminClient: () => ({ from: query }) }));
vi.mock('$env/dynamic/public', () => ({ env: {} }));
vi.mock('$env/dynamic/private', () => ({ env: {} }));

const { actions } = await import('./+page.server');

const PRESETS = [
	{ kind: 'source', value: 'facebook', active: true },
	{ kind: 'source', value: 'instagram', active: true },
	{ kind: 'medium', value: 'social', active: true }
];

const SLUG_TAKEN = {
	code: '23505',
	message: 'duplicate key value violates unique constraint "utm_links_slug_key"'
};

/** Wynik akcji: sukces albo ActionFailure (status + data). */
type CreateResult = { status?: number; data?: { error?: string }; success?: string; warning?: string };

async function create(fields: Record<string, string>): Promise<CreateResult> {
	const body = new FormData();
	const all = { base_url: 'https://utratadochodu.pl/', utm_campaign: 'bio-grudzien', ...fields };
	for (const [key, value] of Object.entries(all)) body.set(key, value);
	const request = new Request('https://hub.auraexpert.pl/utm?/create', { method: 'POST', body });
	const event = { request, locals: { user: null } } as unknown as Parameters<typeof actions.create>[0];
	return (await actions.create(event)) as CreateResult;
}

beforeEach(() => {
	db.inserts.length = 0;
	db.insertResults.length = 0;
	db.presets = { data: PRESETS, error: null };
});

describe('akcja create — własna końcówka', () => {
	it('zajęta końcówka → 400 „Ta końcówka jest już zajęta", jedna próba, bez losowania', async () => {
		db.insertResults.push({ error: SLUG_TAKEN });
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'IG' });

		expect(result.status).toBe(400);
		expect(result.data?.error).toBe('Ta końcówka jest już zajęta');
		expect(db.inserts).toHaveLength(1);
		expect(db.inserts[0].slug).toBe('ig');
	});

	it('wolna końcówka trafia do bazy dokładnie w podanej postaci', async () => {
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'Tatuażysta' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(db.inserts.map((r) => r.slug)).toEqual(['tatuazysta']);
	});

	it('zła końcówka → 400 przed zapisem', async () => {
		const result = await create({ utm_source: 'instagram', utm_medium: 'social', slug: 'a' });

		expect(result.status).toBe(400);
		expect(db.inserts).toHaveLength(0);
	});

	it('bez końcówki kolizja losowego sluga → kolejne losowanie', async () => {
		db.insertResults.push({ error: SLUG_TAKEN });
		const result = await create({ utm_source: 'instagram', utm_medium: 'social' });

		expect(result.success).toBeDefined();
		expect(db.inserts).toHaveLength(2);
		expect(db.inserts[0].slug).not.toBe(db.inserts[1].slug);
	});
});

describe('akcja create — ostrzeżenie słownikowe po zapisie', () => {
	it('fbpage → link powstaje, ostrzeżenie w osobnym polu', async () => {
		const result = await create({ utm_source: 'fbpage', utm_medium: 'social' });

		expect(db.inserts).toHaveLength(1);
		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBe(
			'Link zapisano ze źródłem „fbpage” — w raportach wyląduje osobno obok „facebook”. Jeśli to pomyłka, zarchiwizuj go i utwórz ponownie z wartością ze słownika.'
		);
	});

	it('wartości ze słownika → bez ostrzeżenia', async () => {
		const result = await create({ utm_source: 'Facebook', utm_medium: 'social' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBeUndefined();
	});

	it('nieudany odczyt słownika → bez ostrzeżenia, a nie „wszystko spoza słownika"', async () => {
		db.presets = { data: null, error: { message: 'timeout' } };
		const result = await create({ utm_source: 'facebook', utm_medium: 'social' });

		expect(result.success).toBe('Utworzono link „bio-grudzien”');
		expect(result.warning).toBeUndefined();
	});
});
