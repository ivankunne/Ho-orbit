-- ============================================================================
-- client_errors — fouten die gebruikers in de app tegenkomen
--
-- De app meldt fouten (crashes, mislukte acties, aanmeldproblemen) aan de
-- edge function report-error. Die slaat ze hier op en stuurt admins een
-- push + e-mail — maximaal één melding per soort fout per uur.
--
-- Alleen de edge function schrijft (service-role key, omzeilt RLS); er is
-- bewust géén insert-policy, zodat niemand vanuit de browser rijen kan
-- toevoegen of lezen. Admins kunnen lezen (voor een latere lijst in /admin).
-- Rijen ouder dan 90 dagen ruimt de function zelf op.
--
-- Draaien in Supabase Dashboard → SQL Editor. Veilig om opnieuw te draaien.
-- ============================================================================

begin;

create table if not exists public.client_errors (
  id          bigint generated always as identity primary key,
  created_at  timestamptz not null default now(),
  source      text not null,          -- bv. 'crash', 'signup', 'toast', 'confirm-link'
  message     text not null,
  detail      text,                   -- stack trace / extra context
  url         text,
  user_agent  text,
  user_id     uuid references auth.users(id) on delete set null,
  fingerprint text not null,          -- groepeert dezelfde fout
  ip_hash     text,                   -- gehasht, alleen voor de spamlimiet
  alerted     boolean not null default false
);

create index if not exists client_errors_fingerprint_idx on public.client_errors (fingerprint, created_at desc);
create index if not exists client_errors_ip_idx          on public.client_errors (ip_hash, created_at desc);
create index if not exists client_errors_created_idx     on public.client_errors (created_at desc);

alter table public.client_errors enable row level security;

drop policy if exists "Admins lezen client errors" on public.client_errors;
create policy "Admins lezen client errors"
  on public.client_errors for select to authenticated
  using (public.is_admin());

commit;
