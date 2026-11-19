-- Mohamed & Sara — Private voice memories + public zaghrouta ranking
-- Run this entire script in Supabase Dashboard > SQL Editor.
-- Visitors do not need accounts. Audio stays private; only guest name, duration and score are public.

create extension if not exists pgcrypto;

-- Private archive: full metadata and the private audio object path.
create table if not exists public.wedding_voice_entries (
  id uuid primary key,
  event_slug text not null default 'mohamed-sara-2027',
  guest_name varchar(60) not null,
  audio_path text not null unique,
  duration_seconds numeric(10,3) not null check (duration_seconds >= 1),
  average_volume numeric(10,6) not null default 0,
  peak_volume numeric(10,6) not null default 0,
  score integer not null default 0 check (score between 0 and 100),
  created_at timestamptz not null default now(),
  constraint wedding_voice_entries_guest_name_not_blank check (length(trim(guest_name)) between 1 and 60),
  constraint wedding_voice_entries_event_slug check (event_slug = 'mohamed-sara-2027'),
  constraint wedding_voice_entries_audio_path check (audio_path like 'mohamed-sara-2027/%')
);

-- Upgrade an earlier private-album database without deleting existing recordings.
alter table public.wedding_voice_entries alter column guest_name type varchar(60);
alter table public.wedding_voice_entries add column if not exists average_volume numeric(10,6) not null default 0;
alter table public.wedding_voice_entries add column if not exists peak_volume numeric(10,6) not null default 0;
alter table public.wedding_voice_entries add column if not exists score integer not null default 0;
alter table public.wedding_voice_entries drop constraint if exists wedding_voice_entries_guest_name_not_blank;
alter table public.wedding_voice_entries add constraint wedding_voice_entries_guest_name_not_blank
  check (length(trim(guest_name)) between 1 and 60);

-- Public ranking only. No audio path or audio playback URL is exposed here.
create table if not exists public.wedding_voice_leaderboard (
  id uuid primary key references public.wedding_voice_entries(id) on delete cascade,
  event_slug text not null,
  guest_name varchar(60) not null,
  duration_seconds numeric(10,3) not null check (duration_seconds >= 1),
  score integer not null check (score between 0 and 100),
  created_at timestamptz not null default now(),
  constraint wedding_voice_leaderboard_event_slug check (event_slug = 'mohamed-sara-2027'),
  constraint wedding_voice_leaderboard_guest_name check (length(trim(guest_name)) between 1 and 60)
);

create table if not exists public.wedding_voice_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

alter table public.wedding_voice_entries enable row level security;
alter table public.wedding_voice_leaderboard enable row level security;
alter table public.wedding_voice_admins enable row level security;

-- Remove public access left over from earlier challenge versions.
revoke all on table public.wedding_voice_entries from anon;
revoke all on table public.wedding_voice_entries from authenticated;
grant select on table public.wedding_voice_entries to authenticated;
revoke insert, update, delete on table public.wedding_voice_leaderboard from anon, authenticated;
grant select on table public.wedding_voice_leaderboard to anon, authenticated;
grant select on table public.wedding_voice_admins to authenticated;

drop policy if exists "Guests can read wedding voice entries" on public.wedding_voice_entries;
drop policy if exists "Allowlisted wedding admins can read memories" on public.wedding_voice_entries;
drop policy if exists "Guests can submit private wedding voice memories" on public.wedding_voice_entries;
drop policy if exists "Guests can submit wedding voice entries" on public.wedding_voice_entries;
drop policy if exists "Wedding admins can read private voice entries" on public.wedding_voice_entries;
drop policy if exists "Wedding admins can read their own allowlist row" on public.wedding_voice_admins;
drop policy if exists "Anyone can view wedding voice ranking" on public.wedding_voice_leaderboard;

create policy "Wedding admins can read private voice entries"
  on public.wedding_voice_entries for select to authenticated
  using (exists (select 1 from public.wedding_voice_admins a where a.user_id = auth.uid()));

create policy "Wedding admins can read their own allowlist row"
  on public.wedding_voice_admins for select to authenticated
  using (user_id = auth.uid());

create policy "Anyone can view wedding voice ranking"
  on public.wedding_voice_leaderboard for select to anon, authenticated
  using (event_slug = 'mohamed-sara-2027');

-- The only guest submission path is this narrow function; it writes both tables together.
create or replace function public.register_wedding_voice_entry(
  p_id uuid,
  p_guest_name text,
  p_audio_path text,
  p_duration_seconds numeric,
  p_average_volume numeric,
  p_peak_volume numeric,
  p_score integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text := trim(coalesce(p_guest_name, ''));
begin
  if p_id is null then raise exception 'Missing entry id'; end if;
  if length(v_name) < 1 or length(v_name) > 60 then raise exception 'Invalid guest name'; end if;
  if p_duration_seconds is null or p_duration_seconds < 1 then raise exception 'Invalid recording duration'; end if;
  if p_score is null or p_score < 0 or p_score > 100 then raise exception 'Invalid score'; end if;
  if p_average_volume is null or p_average_volume < 0 or p_peak_volume is null or p_peak_volume < 0 then
    raise exception 'Invalid microphone levels';
  end if;
  if p_audio_path is null or p_audio_path not like 'mohamed-sara-2027/' || p_id::text || '.%' then
    raise exception 'Invalid audio path';
  end if;
  if not exists (
    select 1 from storage.objects
    where bucket_id = 'wedding-audio' and name = p_audio_path
  ) then
    raise exception 'Audio file was not uploaded';
  end if;

  insert into public.wedding_voice_entries (
    id, event_slug, guest_name, audio_path, duration_seconds,
    average_volume, peak_volume, score
  ) values (
    p_id, 'mohamed-sara-2027', v_name, p_audio_path, p_duration_seconds,
    p_average_volume, p_peak_volume, p_score
  );

  insert into public.wedding_voice_leaderboard (
    id, event_slug, guest_name, duration_seconds, score
  ) values (
    p_id, 'mohamed-sara-2027', v_name, p_duration_seconds, p_score
  );
end;
$$;

revoke all on function public.register_wedding_voice_entry(uuid, text, text, numeric, numeric, numeric, integer) from public;
grant execute on function public.register_wedding_voice_entry(uuid, text, text, numeric, numeric, numeric, integer) to anon, authenticated;

-- Private bucket: guests can upload, but cannot read, list or delete audio files.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'wedding-audio', 'wedding-audio', false, 52428800,
  array['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav']::text[]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Remove upload/read policies from old public-audio versions.
drop policy if exists "Guests can upload wedding voice recordings" on storage.objects;
drop policy if exists "Guests can upload private wedding memories" on storage.objects;
drop policy if exists "Only allowlisted admins can read wedding audio" on storage.objects;
drop policy if exists "Wedding admins can read private wedding audio" on storage.objects;
drop policy if exists "Guests can upload wedding audio memories" on storage.objects;

create policy "Guests can upload wedding audio memories"
  on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'wedding-audio' and name like 'mohamed-sara-2027/%');

create policy "Only wedding admins can read private wedding audio"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'wedding-audio'
    and exists (select 1 from public.wedding_voice_admins a where a.user_id = auth.uid())
  );

-- Keep the public ranking live for all open invitation pages.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'wedding_voice_leaderboard'
  ) then
    alter publication supabase_realtime add table public.wedding_voice_leaderboard;
  end if;
end
$$;

-- Browser uses the Publishable key only. Never expose a Secret / service_role key in HTML.
