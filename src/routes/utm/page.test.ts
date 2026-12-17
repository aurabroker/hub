import { render } from "svelte/server";
import { describe, expect, it } from "vitest";
import Page from "./+page.svelte";

/** Generator /utm: lista jako jeden wiersz na link, akcje rzadkie w menu „⋯". */

type Link = Record<string, unknown> & { id: string };

function link(id: string, extra: Record<string, unknown> = {}): Link {
  return {
    id,
    slug: id,
    label: `Link ${id}`,
    final_url: `https://utratadochodu.pl/?utm_source=facebook&utm_medium=social&utm_campaign=${id}`,
    short_link: `https://hub.utratadochodu.pl/l/${id}`,
    copy_short: `https://hub.utratadochodu.pl/l/${id}`,
    brand_short: true,
    short_url_external: null,
    bitly_id: null,
    bitly_clicks: 0,
    utm_source: "facebook",
    utm_medium: "social",
    utm_campaign: id,
    utm_content: null,
    notes: null,
    category_id: null,
    archived: false,
    clicks_total: 12,
    clicks_7d: 3,
    clicks_30d: 7,
    last_click_at: null,
    ...extra,
  };
}

function renderPage(
  opts: {
    links?: Link[];
    form?: unknown;
    newLink?: boolean;
    bitly?: boolean;
    archived?: boolean;
  } = {},
) {
  const links = opts.links ?? [
    link("fb-post"),
    link("ads1", {
      short_url_external: "https://bit.ly/3xYz",
      bitly_id: "b1",
      bitly_clicks: 4,
      copy_short: "https://bit.ly/3xYz",
      brand_short: false,
    }),
  ];
  const data = {
    linkCount: links.length,
    linkGroups: [
      {
        key: "d-ud",
        anchor: "serwis-utratadochodu",
        name: "Utrata dochodu",
        host: "utratadochodu.pl",
        color: "var(--svc-utratadochodu)",
        links,
        clicks30: 10,
        spark: [1, 2, 3, 4],
      },
    ],
    chartDays: 30,
    sparkMax: 4,
    sparkError: null,
    statsError: null,
    destinations: [],
    presets: [],
    categories: [],
    shortBase: "https://hub.auraexpert.pl",
    bitly: { configured: opts.bitly ?? true, used: 2, limit: 10 },
    filters: {
      showArchived: opts.archived ?? false,
      search: "",
      newLink: opts.newLink ?? false,
    },
    userId: "u1",
  };
  return render(Page, { props: { data, form: opts.form ?? null } as never })
    .body;
}

function text(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/[ \t\n]+/g, " ");
}

const rows = (html: string) =>
  html
    .split('<tr class="lk-row')
    .slice(1)
    .map((r) => r.slice(0, r.indexOf("</tr>")));

describe("generator /utm — lista linków", () => {
  const html = renderPage();

  it("jeden wiersz na link: nazwa, krótki link, kliknięcia, Kopiuj, QR i menu", () => {
    const [first, second] = rows(html);
    expect(rows(html)).toHaveLength(2);
    expect(text(first)).toContain("Link fb-post");
    expect(text(first)).toContain("facebook / social / fb-post");
    expect(text(first)).toContain("hub.utratadochodu.pl/l/fb-post");
    expect(first.match(/>\s*Kopiuj\s*</g)).toHaveLength(1);
    expect(first).toMatch(/>QR</);
    // Pełny adres z UTM nie jest kolumną — jest w podpowiedzi nazwy i w menu.
    expect(first).toContain(
      'title="https://utratadochodu.pl/?utm_source=facebook&amp;utm_medium=social&amp;utm_campaign=fb-post"',
    );
    expect(html).not.toMatch(/<th[^>]*>Adres z UTM<\/th>/);
    // Kliknięcia: łącznie (własne + Bitly) i 30 dni.
    expect(text(first)).toMatch(/12 30 dni 7/);
    expect(text(second)).toMatch(/16 30 dni 7/);
  });

  it('menu „⋯": pełny adres z UTM, Edytuj, Skróć w Bitly, Archiwizuj', () => {
    const first = rows(html)[0];
    const menu = first.slice(first.indexOf('<details class="lk-menu'));
    const t = text(menu);
    expect(t).toContain("Kopiuj pełny adres z UTM");
    expect(t).toContain("Edytuj");
    expect(t).toContain("Skróć w Bitly");
    expect(t).toContain("Archiwizuj");
    expect(menu).toContain('action="?/archive"');
    expect(menu).toContain('action="?/shorten"');
  });

  it('link z Bitly: na górze adres, który kopiuje Kopiuj (Bitly), nasz pod spodem; bez „Skróć"', () => {
    const second = rows(html)[1];
    const short = second.slice(second.indexOf('lk-short-cell'));
    const t = text(short);
    // Widać to, co trafi do schowka: bit.ly na górze, nasz adres jako drugi.
    expect(t.indexOf("Bitly bit.ly/3xYz")).toBeGreaterThan(-1);
    expect(t.indexOf("bit.ly/3xYz")).toBeLessThan(
      t.indexOf("nasz: hub.utratadochodu.pl/l/ads1"),
    );
    expect(second).not.toContain('action="?/shorten"');
    expect(text(second)).toContain("Kopiuj nasz krótki link (bez Bitly)");
    expect(second).toContain('title="Kopiuj https://bit.ly/3xYz"');
  });

  it('archiwum: w menu „Przywróć"', () => {
    const archived = renderPage({
      links: [link("old", { archived: true })],
      archived: true,
    });
    const t = text(rows(archived)[0]);
    expect(t).toContain("Przywróć");
    expect(t).not.toContain("Archiwizuj");
    expect(t).not.toContain("Skróć w Bitly");
  });

  it("nagłówki kolumn zdaniem", () => {
    expect(html).toMatch(/<th[^>]*>Nazwa i kampania<\/th>/);
    expect(html).toMatch(/<th[^>]*>Krótki link<\/th>/);
  });
});

describe('generator /utm — formularz „Nowy link"', () => {
  const tag = (html: string) =>
    html.match(/<details class="gen[^"]*"[^>]*>/)?.[0] ?? "";

  it("domyślnie zwinięty, formularz zapisu w środku", () => {
    const html = renderPage();
    expect(tag(html)).not.toMatch(/\sopen/);
    expect(html.indexOf('<details class="gen')).toBeLessThan(
      html.indexOf('action="?/create"'),
    );
    expect(text(html)).toContain("Nowy link");
  });

  it("otwarty po błędzie akcji — wartości i komunikat zostają widoczne", () => {
    const html = renderPage({ form: { error: "Ta końcówka jest już zajęta" } });
    expect(tag(html)).toMatch(/\sopen/);
    expect(text(html)).toContain("Ta końcówka jest już zajęta");
  });

  it("otwarty z ?nowy=1", () => {
    expect(tag(renderPage({ newLink: true }))).toMatch(/\sopen/);
  });

  it("po sukcesie zwinięty, komunikat nad listą", () => {
    const html = renderPage({ form: { success: "Zapisano link" } });
    expect(tag(html)).not.toMatch(/\sopen/);
    expect(html.indexOf("Zapisano link")).toBeLessThan(
      html.indexOf('<details class="gen'),
    );
  });
});

describe("generator /utm — kopiowanie, notatki i Bitly", () => {
  it("notatka linku widoczna w wierszu; notatka zestawu marki pomijana", () => {
    const html = renderPage({
      links: [
        link("zus", { notes: "Link w 1. komentarzu" }),
        link("ig-bio", { notes: "Zestaw linków marki (/utm/utrata)" }),
      ],
    });
    const [zus, ig] = rows(html);
    expect(text(zus)).toContain("Link w 1. komentarzu");
    expect(ig).not.toContain("Zestaw linków marki");
    expect(ig).not.toContain("lk-note");
  });

  it("potwierdzenie kopiowania poza menu: region aria-live na stronie, bez etykiety w menu", () => {
    const html = renderPage();
    expect(html).toMatch(/class="lk-toast-region[^"]*" role="status" aria-live="polite"/);
    expect(html).not.toContain("✓ Skopiowano");
  });

  it("Bitly pod listą: licznik skrótów i odświeżanie statystyk za ostatnią grupą", () => {
    const html = renderPage();
    const foot = html.indexOf('class="links-foot');
    expect(foot).toBeGreaterThan(html.lastIndexOf('class="lk-row'));
    expect(html.indexOf('action="?/syncBitly"')).toBeGreaterThan(foot);
    expect(text(html.slice(foot))).toContain("zużyto 2 z 10 skrótów");
  });
});
