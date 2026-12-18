-- ============================================================================
-- Leesbare rider-links: /riders/de-voorbeeldband-k7m3qx i.p.v. 32 hex-tekens
--
-- Vorm: <naam>-<code>. De naam is leesbaar (standaard de bandnaam, de band kan
-- hem aanpassen), de code van 6 tekens maakt de link onraadbaar — zonder code
-- kon iedereen de riders van elke band opvragen door de naam te raden, en
-- riders bevatten vaak telefoonnummers en e-mailadressen.
--
-- Bestaande links blijven werken: de oude token gaat naar legacy_token en
-- wordt nog steeds herkend. Pas als de band zelf "Link aanpassen" gebruikt,
-- vervalt de oude link (zoals bij vernieuwen hoort).
--
-- Een hernoemde band houdt zijn link — de naam in de link verandert alleen
-- als de band dat zelf doet. Vereist band_rider_share_migration.sql.
-- Draaien in Supabase Dashboard → SQL Editor. Veilig om opnieuw te draaien.
-- ============================================================================

begin;

alter table public.band_rider_shares add column if not exists legacy_token text unique;

-- "De Vóórbeeldband!" → "de-voorbeeldband" (max 40 tekens, nooit leeg).
create or replace function public.rider_share_slug(p_name text)
returns text
language sql immutable
as $$
  select coalesce(nullif(trim(both '-' from left(regexp_replace(
    translate(lower(coalesce(p_name, '')),
      'àáâãäåèéêëìíîïòóôõöùúûüýÿñçø', 'aaaaaaeeeeiiiiooooouuuuyynco'),
    '[^a-z0-9]+', '-', 'g'), 40)), ''), 'band');
$$;

-- Nieuwe unieke token <slug>-<6 tekens>. Tekenset zonder 0/o/1/l/i.
create or replace function public.new_rider_share_token(p_name text)
returns text
language plpgsql volatile
set search_path = public, extensions
as $$
declare
  v_chars constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v_slug  text := public.rider_share_slug(p_name);
  v_bytes bytea;
  v_code  text;
  v_token text;
begin
  loop
    v_bytes := gen_random_bytes(6);
    v_code := '';
    for i in 0..5 loop
      v_code := v_code || substr(v_chars, 1 + (get_byte(v_bytes, i) % length(v_chars)), 1);
    end loop;
    v_token := v_slug || '-' || v_code;
    exit when not exists (
      select 1 from band_rider_shares where token = v_token or legacy_token = v_token
    );
  end loop;
  return v_token;
end;
$$;
revoke execute on function public.new_rider_share_token(text) from public, anon, authenticated;

-- Bestaande (hex-)links omzetten; de oude blijft via legacy_token werken.
update public.band_rider_shares s
set legacy_token = s.token,
    token = public.new_rider_share_token(b.name)
from public.bands b
where b.id = s.band_id
  and s.legacy_token is null
  and s.token ~ '^[0-9a-f]{32}$';

-- De demo krijgt een vaste, nette link.
update public.band_rider_shares
set token = 'de-voorbeeldband-demo'
where band_id = 'd3e0a000-0000-4000-8000-000000000001'
  and not exists (select 1 from public.band_rider_shares where token = 'de-voorbeeldband-demo');

-- Token ophalen (bij de eerste keer aanmaken, in de nieuwe vorm).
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

  select token into v_token from band_rider_shares where band_id = p_band_id;
  if v_token is null then
    insert into band_rider_shares (band_id, token)
    select p_band_id, public.new_rider_share_token(b.name) from bands b where b.id = p_band_id
    on conflict (band_id) do nothing;
    select token into v_token from band_rider_shares where band_id = p_band_id;
  end if;
  return v_token;
end;
$$;
revoke execute on function public.get_band_rider_share_token(uuid) from public, anon;
grant execute on function public.get_band_rider_share_token(uuid) to authenticated;

-- Link aanpassen/vernieuwen, optioneel met een eigen naam. Oude link (ook een
-- eventuele legacy-link) werkt daarna niet meer.
drop function if exists public.regenerate_band_rider_share_token(uuid);
create or replace function public.regenerate_band_rider_share_token(p_band_id uuid, p_name text default null)
returns text
language plpgsql security definer
set search_path = public
as $$
declare
  v_name  text;
  v_token text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not public.is_band_rider_manager(p_band_id) then raise exception 'not_authorized'; end if;

  select coalesce(nullif(trim(p_name), ''), b.name) into v_name from bands b where b.id = p_band_id;
  v_token := public.new_rider_share_token(v_name);

  insert into band_rider_shares (band_id, token) values (p_band_id, v_token)
  on conflict (band_id) do update set token = excluded.token, legacy_token = null, created_at = now();
  return v_token;
end;
$$;
revoke execute on function public.regenerate_band_rider_share_token(uuid, text) from public, anon;
grant execute on function public.regenerate_band_rider_share_token(uuid, text) to authenticated;

-- Publiek: herkent de nieuwe én de oude link.
create or replace function public.get_public_band_riders(p_token text)
returns jsonb
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_token  text := lower(trim(coalesce(p_token, '')));
  v_result jsonb;
begin
  if length(v_token) < 8 then return null; end if;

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
  where s.token = v_token or s.legacy_token = v_token;

  return v_result;
end;
$$;
grant execute on function public.get_public_band_riders(text) to anon, authenticated;

commit;
