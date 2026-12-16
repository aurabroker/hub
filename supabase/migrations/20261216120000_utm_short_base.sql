-- Aura HUB — moduł UTM: krótkie linki pod domeną marki + słownik umiejscowień social.
--
-- `utm_destinations.short_base` to baza krótkich linków serwisu, np.
-- https://hub.utratadochodu.pl (worker workers/linki-utratadochodu, patrz README:
-- „Krótkie linki marki"). NULL = domyślna baza HUB. Stare adresy
-- hub.auraexpert.pl/l/{slug} działają dalej — slugi istniejących linków zostają.
--
-- Aliasów typu fbpage / ig celowo nie dodajemy do słownika: rozjazdy blokuje
-- ostrzeżenie w generatorze, a historii nie przepisujemy.
-- Nie modyfikuje tabel CRM. Nie dotyka autoryzacji ani weryfikacji Supabase.

alter table public.utm_destinations
  add column if not exists short_base text
  check (short_base is null or short_base ~ '^https://[a-z0-9.-]+$');

comment on column public.utm_destinations.short_base is
  'Domena krótkich linków marki, np. https://hub.utratadochodu.pl. NULL = domyślna baza HUB.';

update public.utm_destinations
   set short_base = 'https://hub.utratadochodu.pl', updated_at = now()
 where code = 'utratadochodu' and short_base is null;

-- Umiejscowienia w social media (organic). utm_content = temat / nazwa, bez słownika.
insert into public.utm_presets (kind, value, label, sort_order) values
  ('campaign', 'bio',   'Link w bio (Instagram/TikTok)',             10),
  ('campaign', 'story', 'Relacja — naklejka z linkiem',              20),
  ('campaign', 'reel',  'Reels — link w bio po publikacji',          30),
  ('campaign', 'post',  'Post (Facebook, LinkedIn)',                 40),
  ('campaign', 'dm',    'Wiadomość prywatna',                        50)
on conflict (kind, value) do nothing;
