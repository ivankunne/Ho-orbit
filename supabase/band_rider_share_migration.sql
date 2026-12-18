-- ============================================================================
-- Eén deel-link voor álle riders van een band: /riders/<token>
--
-- Naast de bestaande link per rider (/rider/<token>) kan een band nu één link
-- naar festivals/organisatoren sturen die al hun riders toont (technisch,
-- hospitality, stageplot, …). Geen account nodig, geen andere pagina's.
--
-- De token staat in een eigen tabel en níet op `bands`: wie een band mag
-- lezen, mag nog niet de deel-link zien. Alleen owner/admin van de band kan de
-- token opvragen of vernieuwen (via de RPC's hieronder). Een anonieme bezoeker
-- komt alleen via get_public_band_riders() binnen, en ziet dan uitsluitend de
-- riders met is_share_enabled = true en hun bestanden.
--
-- Vereist band_riders_migration.sql. Draaien in Supabase Dashboard → SQL
-- Editor. Veilig om opnieuw te draaien.
-- ============================================================================

begin;

create table if not exists public.band_rider_shares (
  band_id     uuid        primary key references public.bands(id) on delete cascade,
  token       text        not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at  timestamptz not null default now()
);

alter table public.band_rider_shares enable row level security;
-- Geen policies: alleen de security-definer functies hieronder komen erbij.
revoke all on public.band_rider_shares from anon, authenticated;

-- Owner/admin van de band?
create or replace function public.is_band_rider_manager(p_band_id uuid)
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from band_members
    where band_id = p_band_id and user_id = auth.uid()
      and role in ('owner', 'admin') and status = 'active'
  );
$$;
revoke execute on function public.is_band_rider_manager(uuid) from public, anon;

-- Token ophalen (en bij de eerste keer aanmaken). Alleen owner/admin.
create or replace function public.get_band_rider_share_token(p_band_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  v_token text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_band_rider_manager(p_band_id) then raise exception 'not_authorized'; end if;

  insert into band_rider_shares (band_id) values (p_band_id)
  on conflict (band_id) do nothing;

  select token into v_token from band_rider_shares where band_id = p_band_id;
  return v_token;
end;
$$;
revoke execute on function public.get_band_rider_share_token(uuid) from public, anon;
grant execute on function public.get_band_rider_share_token(uuid) to authenticated;

-- Nieuwe token: de oude link werkt daarna niet meer.
create or replace function public.regenerate_band_rider_share_token(p_band_id uuid)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  v_token text := replace(gen_random_uuid()::text, '-', '');
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_band_rider_manager(p_band_id) then raise exception 'not_authorized'; end if;

  insert into band_rider_shares (band_id, token) values (p_band_id, v_token)
  on conflict (band_id) do update set token = excluded.token, created_at = now();
  return v_token;
end;
$$;
revoke execute on function public.regenerate_band_rider_share_token(uuid) from public, anon;
grant execute on function public.regenerate_band_rider_share_token(uuid) to authenticated;

-- Publiek: de band (naam + foto) en zijn gedeelde riders met bestanden.
-- Niets anders — geen leden, geen agenda, geen id's van gebruikers.
create or replace function public.get_public_band_riders(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_result jsonb;
begin
  if p_token is null or length(p_token) < 16 then return null; end if;

  select jsonb_build_object(
    'band_name', b.name,
    'band_image_url', b.image_url,
    'riders', coalesce((
      select jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'type', r.type,
          'title', r.title,
          'description', r.description,
          'files', coalesce((
            select jsonb_agg(
              jsonb_build_object('id', f.id, 'file_url', f.file_url, 'file_name', f.file_name,
                                 'file_type', f.file_type, 'size_bytes', f.size_bytes)
              order by f.created_at)
            from band_rider_files f where f.rider_id = r.id
          ), '[]'::jsonb)
        )
        order by array_position(
          array['technical', 'stage_plot', 'input_list', 'lighting', 'hospitality', 'other'], r.type),
          r.created_at
      )
      from band_riders r
      where r.band_id = b.id and r.is_share_enabled = true
    ), '[]'::jsonb)
  ) into v_result
  from band_rider_shares s join bands b on b.id = s.band_id
  where s.token = p_token;

  return v_result;
end;
$$;
grant execute on function public.get_public_band_riders(text) to anon, authenticated;

commit;
