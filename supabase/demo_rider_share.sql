-- ============================================================================
-- Demo: "De Voorbeeldband" met vier riders, om de rider-link te laten zien.
--
-- Link na het draaien:  https://www.h-orbit.nl/riders/4b3210bfeb26b1e9a8d25c409c4d606f
--
-- De band is privé (is_public = false) en heeft geen leden, dus hij komt
-- nergens in BandSpace, zoeken of profielen voor. De bestanden staan in
-- public/demo/riders/ op de site zelf.
--
-- Veilig om opnieuw te draaien. Opruimen: zie onderaan.
-- ============================================================================

begin;

insert into public.bands (id, name, slug, description, genre, location, image_url, is_public)
values ('d3e0a000-0000-4000-8000-000000000001', 'De Voorbeeldband', 'demo-voorbeeldband',
        'Demoband om de gedeelde rider-pagina te laten zien.', 'Pop', 'Utrecht',
        'https://www.h-orbit.nl/H-orbit-logo.png', false)
on conflict (id) do update set name = excluded.name, image_url = excluded.image_url, is_public = false;

insert into public.band_riders (id, band_id, type, title, description, is_share_enabled) values
  ('d3e0a000-0000-4000-8000-000000000011', 'd3e0a000-0000-4000-8000-000000000001', 'technical',
   'Technical Rider 2026',
   E'5 muzikanten + eigen FOH-technicus. Showduur 60–75 min.\nOpbouw 20 min · soundcheck 45 min · afbouw 15 min.\nVolledige specificaties in de PDF hieronder.',
   true),
  ('d3e0a000-0000-4000-8000-000000000012', 'd3e0a000-0000-4000-8000-000000000001', 'stage_plot',
   'Stageplot',
   'Minimale podiumgrootte 8 × 6 m, drumriser 2 × 2 m (40 cm hoog). 4 monitormixen.',
   true),
  ('d3e0a000-0000-4000-8000-000000000013', 'd3e0a000-0000-4000-8000-000000000001', 'input_list',
   'Inputlijst',
   E'1  Kick in — Beta 91\n2  Kick out — D112\n3  Snare top — SM57\n4  Snare bottom — e604\n5  Hi-hat — SM81\n6  Tom — e604\n7  Floor tom — e604\n8  Overheads L/R — 2× C414\n9  Bas — DI\n10 Gitaar — SM57\n11–12 (reserve)\n13–14 Keys L/R — 2× DI\n15 Leadzang — Beta 58 (eigen)\n16 Backing vocals — SM58',
   true),
  ('d3e0a000-0000-4000-8000-000000000014', 'd3e0a000-0000-4000-8000-000000000001', 'hospitality',
   'Hospitality rider',
   E'Afsluitbare kleedkamer voor 6 personen met spiegel en stroom.\nWarme maaltijd voor 6 personen (2 vegetarisch, 1 glutenvrij) uiterlijk 1,5 uur voor showtijd.\nOp het podium: 12 flesjes water, 6 handdoeken.\nParkeerplek voor 1 bus vlakbij de laaddeur.\nGastenlijst: 4 personen.',
   true)
on conflict (id) do update set title = excluded.title, description = excluded.description,
  type = excluded.type, is_share_enabled = true;

insert into public.band_rider_files (id, rider_id, file_url, file_name, file_type, size_bytes) values
  ('d3e0a000-0000-4000-8000-000000000021', 'd3e0a000-0000-4000-8000-000000000011',
   'https://www.h-orbit.nl/demo/riders/technical-rider-2026.pdf', 'Technical Rider 2026.pdf', 'application/pdf', 36560),
  ('d3e0a000-0000-4000-8000-000000000022', 'd3e0a000-0000-4000-8000-000000000012',
   'https://www.h-orbit.nl/demo/riders/stageplot.svg', 'Stageplot.svg', 'image/svg+xml', 4325)
on conflict (id) do nothing;

insert into public.band_rider_shares (band_id, token)
values ('d3e0a000-0000-4000-8000-000000000001', '4b3210bfeb26b1e9a8d25c409c4d606f')
on conflict (band_id) do update set token = excluded.token;

commit;

-- Opruimen (verwijdert band, riders, bestanden-rijen en de link in één keer):
--   delete from public.bands where id = 'd3e0a000-0000-4000-8000-000000000001';
