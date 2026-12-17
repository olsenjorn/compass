-- Besøksnotater og bilder per kunde, skrevet i kundekortet (også fra mobil under besøket).
-- Tilgang følger kundene: den som ser kunden (eget område via RLS på kunder) ser notatene og bildene.
create table if not exists public.kunde_notat (
  id uuid primary key default gen_random_uuid(),
  kundenr text not null references public.kunder(kundenr) on delete cascade,
  tekst text not null default '' check (length(tekst) <= 5000),
  bilder text[] not null default '{}' check (cardinality(bilder) <= 12),
  laget_av text not null default lower(auth.jwt() ->> 'email'),
  laget timestamptz not null default now(),
  endret timestamptz
);
create index if not exists kunde_notat_kunde on public.kunde_notat (kundenr, laget desc);
alter table public.kunde_notat enable row level security;
grant select, insert, update, delete on public.kunde_notat to authenticated;

create policy "notat: lese" on public.kunde_notat for select to authenticated
  using (exists (select 1 from public.kunder k where k.kundenr = kunde_notat.kundenr));
create policy "notat: skrive egne" on public.kunde_notat for insert to authenticated
  with check (laget_av = lower((select auth.jwt() ->> 'email'))
    and exists (select 1 from public.kunder k where k.kundenr = kunde_notat.kundenr));
create policy "notat: endre egne" on public.kunde_notat for update to authenticated
  using (laget_av = lower((select auth.jwt() ->> 'email')))
  with check (laget_av = lower((select auth.jwt() ->> 'email')));
create policy "notat: slette egne eller som leder" on public.kunde_notat for delete to authenticated
  using (laget_av = lower((select auth.jwt() ->> 'email'))
    or exists (select 1 from public.tilgang t where t.epost = lower((select auth.jwt() ->> 'email')) and t.rolle in ('admin', 'leder')));
create policy "krev tofaktor" on public.kunde_notat as restrictive for all to authenticated
  using (public.mfa_ok()) with check (public.mfa_ok());

-- Bilder: privat bøtte, sti <kundenr>/<uuid>.jpg, maks 5 MB, bare bilder
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kundebilder', 'kundebilder', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create policy "kundebilder: lese" on storage.objects for select to authenticated
  using (bucket_id = 'kundebilder' and public.mfa_ok()
    and exists (select 1 from public.kunder k where k.kundenr = (storage.foldername(name))[1]));
create policy "kundebilder: laste opp" on storage.objects for insert to authenticated
  with check (bucket_id = 'kundebilder' and public.mfa_ok()
    and exists (select 1 from public.kunder k where k.kundenr = (storage.foldername(name))[1]));
create policy "kundebilder: slette egne" on storage.objects for delete to authenticated
  using (bucket_id = 'kundebilder' and owner_id = (select auth.uid())::text);
