import { describe, expect, it } from 'vitest';
import { UTRATA_LINKS, brandLinkLabel } from '$lib/utm-brand-set';
import { buildBrandSetView, linksWord, type BrandLinkRow } from '$lib/utm-brand-view';

function row(slug: string, extra: Partial<BrandLinkRow> = {}): BrandLinkRow {
	return {
		id: `id-${slug}`,
		slug,
		label: `Link ${slug}`,
		final_url: `https://utratadochodu.pl/?utm_source=x&s=${slug}`,
		short_link: `https://hub.utratadochodu.pl/l/${slug}`,
		copy_short: `https://hub.utratadochodu.pl/l/${slug}`,
		brand_short: true,
		utm_source: 'facebook',
		utm_medium: 'social',
		utm_campaign: 'post',
		utm_content: null,
		created_at: '2026-12-16T10:00:00.000Z',
		clicks_7d: 0,
		clicks_total: 0,
		...extra
	};
}

describe('buildBrandSetView', () => {
	it('grupy w kolejności zestawu, pozycje w kolejności definicji', () => {
		const view = buildBrandSetView({ defs: UTRATA_LINKS, links: [], setSlugRows: [] });
		expect(view.groups.map((g) => g.name)).toEqual(['Instagram', 'Facebook', 'TikTok', 'LinkedIn', 'Druk']);
		expect(view.groups[1].items.map((i) => i.def.slug)).toEqual(['fb-bio', 'fb-post', 'fb-story', 'fb-dm']);
		expect(view.groups.flatMap((g) => g.items)).toHaveLength(UTRATA_LINKS.length);
	});

	it('pusta baza → wszystkie brakujące', () => {
		const view = buildBrandSetView({ defs: UTRATA_LINKS, links: [], setSlugRows: [] });
		expect(view.missingCount).toBe(UTRATA_LINKS.length);
		expect(view.blockedCount).toBe(0);
		expect(view.groups.flatMap((g) => g.items).every((i) => i.status === 'missing' && !i.link)).toBe(true);
	});

	it('istniejący link trafia do swojej pozycji, brakujące zostają brakujące', () => {
		const fbPost = row('fb-post', { clicks_7d: 3, clicks_total: 9 });
		const view = buildBrandSetView({
			defs: UTRATA_LINKS,
			links: [fbPost],
			setSlugRows: [{ slug: 'fb-post', archived: false }]
		});
		const item = view.groups[1].items[1];
		expect(item.status).toBe('ok');
		expect(item.link).toBe(fbPost);
		expect(view.missingCount).toBe(UTRATA_LINKS.length - 1);
		expect(view.otherLinks).toEqual([]);
	});

	it('zarchiwizowany slug → „archived", nie liczy się do brakujących', () => {
		const view = buildBrandSetView({
			defs: UTRATA_LINKS,
			links: [],
			setSlugRows: [{ slug: 'fb-dm', archived: true }]
		});
		const item = view.groups[1].items.find((i) => i.def.slug === 'fb-dm');
		expect(item?.status).toBe('archived');
		expect(item?.link).toBeNull();
		expect(view.missingCount).toBe(UTRATA_LINKS.length - 1);
		expect(view.blockedCount).toBe(1);
	});

	it('slug zajęty przez aktywny link innego serwisu → „taken"', () => {
		const view = buildBrandSetView({
			defs: UTRATA_LINKS,
			links: [],
			setSlugRows: [{ slug: 'ulotka', archived: false }]
		});
		expect(view.groups[4].items[0].status).toBe('taken');
		expect(view.missingCount).toBe(UTRATA_LINKS.length - 1);
	});

	it('pozostałe linki: spoza zestawu, od najnowszego', () => {
		const old = row('abc1234', { created_at: '2026-10-01T08:00:00.000Z' });
		const fresh = row('xyz9876', { created_at: '2026-12-01T08:00:00.000Z' });
		const view = buildBrandSetView({
			defs: UTRATA_LINKS,
			links: [old, row('ig-bio'), fresh],
			setSlugRows: [{ slug: 'ig-bio', archived: false }]
		});
		expect(view.otherLinks.map((l) => l.slug)).toEqual(['xyz9876', 'abc1234']);
		expect(view.groups[0].items[0].status).toBe('ok');
	});
});

describe('zestaw UTRATA_LINKS', () => {
	it('slugi są unikalne i pasują do wzorca końcówek', () => {
		const slugs = UTRATA_LINKS.map((d) => d.slug);
		expect(new Set(slugs).size).toBe(slugs.length);
		for (const slug of slugs) expect(slug).toMatch(/^[a-z0-9][a-z0-9-]{1,39}$/);
	});

	it('każda pozycja ma własny komplet utm_* (inaczej baza odrzuci drugą jako duplikat)', () => {
		const params = UTRATA_LINKS.map((d) => `${d.source}/${d.medium}/${d.campaign}`);
		expect(new Set(params).size).toBe(params.length);
	});

	it('LinkedIn: profil, Polecane, strona firmowa, post, artykuł i wiadomość', () => {
		expect(UTRATA_LINKS.filter((d) => d.group === 'LinkedIn').map((d) => d.slug)).toEqual([
			'li-bio',
			'li-polecane',
			'li-firma',
			'li-post',
			'li-artykul',
			'li-dm'
		]);
		expect(UTRATA_LINKS.filter((d) => d.group === 'LinkedIn').every((d) => d.source === 'linkedin' && d.medium === 'social')).toBe(true);
	});

	it('nazwa robocza jak w bazie', () => {
		expect(brandLinkLabel({ group: 'Facebook', label: 'Post' })).toBe('UD — Facebook: Post');
	});
});

describe('linksWord', () => {
	it('odmiana', () => {
		expect([1, 2, 4, 5, 12, 13, 22, 25].map((n) => `${n} ${linksWord(n)}`)).toEqual([
			'1 link',
			'2 linki',
			'4 linki',
			'5 linków',
			'12 linków',
			'13 linków',
			'22 linki',
			'25 linków'
		]);
	});
});
