/**
 * Gotowe zestawy krótkich linków marek — do skopiowania w bio, relacje,
 * posty, wiadomości i na ulotki: Utrata Dochodu (zakładka /utm/utrata)
 * i Aura Consulting (/utm/auraconsulting, niżej). Brakujące linki z listy
 * tworzy przycisk „Utwórz brakujące” zakładki.
 *
 * Końcówka (slug) jest stała: raz wklejony w bio albo wydrukowany adres
 * hub.utratadochodu.pl/l/{slug} nie może się zmienić. Dokładanie pozycji
 * jest bezpieczne, zmiana istniejącej — nie (link mógł trafić do obiegu).
 *
 * utm_content zostaje pusty: to linki stałe, bez tematu konkretnego posta.
 */

export interface BrandLinkDef {
	slug: string;
	group: string;
	label: string;
	hint: string;
	source: string;
	medium: string;
	campaign: string;
}

/** Kod serwisu w utm_destinations, do którego prowadzi zestaw. */
export const UTRATA_DESTINATION_CODE = 'utratadochodu';

export const UTRATA_LINKS: readonly BrandLinkDef[] = [
	{ slug: 'ig-bio', group: 'Instagram', label: 'Link w bio', hint: 'Profil → Edytuj profil → Linki', source: 'instagram', medium: 'social', campaign: 'bio' },
	{ slug: 'ig-story', group: 'Instagram', label: 'Relacja — naklejka z linkiem', hint: 'Naklejka „Link” w relacji', source: 'instagram', medium: 'social', campaign: 'story' },
	{ slug: 'ig-reel', group: 'Instagram', label: 'Rolka — link w bio po publikacji', hint: 'Podmień link w bio na czas promocji rolki', source: 'instagram', medium: 'social', campaign: 'reel' },
	{ slug: 'ig-dm', group: 'Instagram', label: 'Wiadomość prywatna', hint: 'Odpowiedzi w DM', source: 'instagram', medium: 'social', campaign: 'dm' },
	{ slug: 'fb-bio', group: 'Facebook', label: 'Link na stronie (Informacje)', hint: 'Strona → Informacje → Witryna', source: 'facebook', medium: 'social', campaign: 'bio' },
	{ slug: 'fb-post', group: 'Facebook', label: 'Post', hint: 'Link w treści posta lub w komentarzu', source: 'facebook', medium: 'social', campaign: 'post' },
	{ slug: 'fb-story', group: 'Facebook', label: 'Relacja', hint: 'Naklejka z linkiem w relacji', source: 'facebook', medium: 'social', campaign: 'story' },
	{ slug: 'fb-dm', group: 'Facebook', label: 'Messenger', hint: 'Odpowiedzi w Messengerze', source: 'facebook', medium: 'social', campaign: 'dm' },
	{ slug: 'tt-bio', group: 'TikTok', label: 'Link w bio', hint: 'Profil → Edytuj profil → Witryna', source: 'tiktok', medium: 'social', campaign: 'bio' },
	{ slug: 'li-bio', group: 'LinkedIn', label: 'Link na profilu', hint: 'Profil → Informacje kontaktowe → Witryna', source: 'linkedin', medium: 'social', campaign: 'bio' },
	{ slug: 'li-polecane', group: 'LinkedIn', label: 'Sekcja „Polecane”', hint: 'Profil → Dodaj sekcję → Polecane → Link', source: 'linkedin', medium: 'social', campaign: 'polecane' },
	{ slug: 'li-firma', group: 'LinkedIn', label: 'Strona firmowa', hint: 'Strona firmy → Edytuj stronę → Witryna i przycisk', source: 'linkedin', medium: 'social', campaign: 'firma' },
	{ slug: 'li-post', group: 'LinkedIn', label: 'Post', hint: 'Link w treści posta lub w pierwszym komentarzu', source: 'linkedin', medium: 'social', campaign: 'post' },
	{ slug: 'li-artykul', group: 'LinkedIn', label: 'Artykuł lub newsletter', hint: 'Link w treści artykułu albo wydania newslettera', source: 'linkedin', medium: 'social', campaign: 'artykul' },
	{ slug: 'li-dm', group: 'LinkedIn', label: 'Wiadomość prywatna', hint: 'Odpowiedzi w wiadomościach', source: 'linkedin', medium: 'social', campaign: 'dm' },
	{ slug: 'ulotka', group: 'Druk', label: 'Ulotka / wizytówka — kod QR', hint: 'Pobierz kod QR przy linku', source: 'qr', medium: 'print', campaign: 'ulotka' }
];

/** Notatka zapisywana przy linkach tworzonych przyciskiem „Utwórz brakujące”. */
export const BRAND_SET_NOTES = 'Zestaw linków marki (/utm/utrata)';

/**
 * Nazwa robocza linku z zestawu, np. „UD — Facebook: Post”. Prefiks mówi,
 * której marki to link (UD — Utrata Dochodu, AC — Aura Consulting).
 */
export function brandLinkLabel(def: Pick<BrandLinkDef, 'group' | 'label'>, prefix = 'UD'): string {
	return `${prefix} — ${def.group}: ${def.label}`;
}

// --- Aura Consulting (/utm/auraconsulting) -----------------------------------

/**
 * Zestaw linków marki Aura Consulting. Adresy niosą domenę marki:
 * hub.auraconsulting.pl/l/{slug} (short_base serwisu, worker
 * `auraconsulting-linki` w workers/linki-auraconsulting/).
 *
 * Przestrzeń slugów /l/ jest wspólna dla wszystkich marek — `li-bio` i inne
 * końcówki zajmuje już zestaw Utraty — stąd prefiks `ac-`. Te same zasady co
 * wyżej: końcówka raz wpuszczona do obiegu się nie zmienia, nowe pozycje
 * dopisujemy na końcu.
 */
export const AURACONSULTING_DESTINATION_CODE = 'auraconsulting';

/**
 * Adres docelowy zestawu. W słownikach serwis ma https://auraconsulting.pl,
 * ale apex odpowiada 301 na www — link od razu na www oszczędza
 * przekierowanie (i pomiar nie liczy go dwa razy).
 */
export const AURACONSULTING_BASE_URL = 'https://www.auraconsulting.pl/';

export const AURACONSULTING_LINKS: readonly BrandLinkDef[] = [
	{ slug: 'ac-li-bio', group: 'LinkedIn', label: 'Link na profilu', hint: 'Profil → Informacje kontaktowe → Witryna', source: 'linkedin', medium: 'social', campaign: 'bio' },
	{ slug: 'ac-li-polecane', group: 'LinkedIn', label: 'Sekcja „Polecane”', hint: 'Profil → Dodaj sekcję → Polecane → Link', source: 'linkedin', medium: 'social', campaign: 'polecane' },
	{ slug: 'ac-li-firma', group: 'LinkedIn', label: 'Strona firmowa', hint: 'Strona firmy → Edytuj stronę → Witryna i przycisk', source: 'linkedin', medium: 'social', campaign: 'firma' },
	{ slug: 'ac-li-post', group: 'LinkedIn', label: 'Post', hint: 'Link w treści posta lub w pierwszym komentarzu', source: 'linkedin', medium: 'social', campaign: 'post' },
	{ slug: 'ac-li-artykul', group: 'LinkedIn', label: 'Artykuł lub newsletter', hint: 'Link w treści artykułu albo wydania newslettera', source: 'linkedin', medium: 'social', campaign: 'artykul' },
	{ slug: 'ac-li-dm', group: 'LinkedIn', label: 'Wiadomość prywatna', hint: 'Odpowiedzi w wiadomościach', source: 'linkedin', medium: 'social', campaign: 'dm' },
	{ slug: 'ac-email-podpis', group: 'E-mail', label: 'Podpis w mailu', hint: 'Stopka/podpis w programie pocztowym', source: 'email', medium: 'email', campaign: 'podpis' },
	{ slug: 'ac-wizytowka', group: 'Druk', label: 'Wizytówka / ulotka — kod QR', hint: 'Pobierz kod QR przy linku', source: 'qr', medium: 'print', campaign: 'wizytowka' }
];

/** Notatka przy linkach zestawu Aura Consulting („Utwórz brakujące”). */
export const AURACONSULTING_SET_NOTES = 'Zestaw linków marki (/utm/auraconsulting)';
