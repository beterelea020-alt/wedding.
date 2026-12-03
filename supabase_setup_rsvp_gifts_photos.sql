-- =============================================================================
-- Mohamed & Sara — RSVP tickets, gifts (نقطة), guest photos, door scanner
-- =============================================================================
-- Run once in Supabase > SQL Editor (safe to re-run).
-- Every object starts with "wedding_" so it never collides with other projects
-- or with supabase_setup_voice_competition.sql.
--
-- Who can do what
--   guests (anon)    : register an RSVP, read how many seats are left,
--                      send a gift, upload photos / receipts.  Nothing else.
--   door staff       : look up and admit tickets, search guests by name.
--   admin            : everything (read guests / gifts / photos / files, edit settings).
-- =============================================================================


-- 1. Tables ------------------------------------------------------------------

-- Single-row settings. Capacity is counted in people, not in bookings.
create table if not exists public.wedding_settings (
  id          int  primary key default 1 check (id = 1),
  capacity    int  not null default 400,
  max_party   int  not null default 6,
  rsvp_open   bool not null default true
);
insert into public.wedding_settings default values on conflict do nothing;
update public.wedding_settings set capacity = 400 where id = 1;

-- Door staff and admins (admins are also anyone listed in wedding_voice_admins).
create table if not exists public.wedding_staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role    text not null default 'gate' check (role in ('admin', 'gate'))
);

-- One row per registration. `code` is the secret inside the guest's QR.
create table if not exists public.wedding_guests (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz default now(),
  full_name   text not null check (char_length(full_name) between 2 and 80),
  phone       text not null unique check (char_length(phone) between 8 and 20),
  attending   bool not null,
  party_size  int  not null default 1 check (party_size between 0 and 20),
  code        text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 20),
  admitted    int  not null default 0,
  admitted_at timestamptz
);

-- Gifts: who sent it, how, a message, and the transfer screenshot.
create table if not exists public.wedding_gifts (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz default now(),
  full_name    text not null check (char_length(full_name) between 2 and 80),
  amount       numeric,
  method       text check (method in ('instapay', 'vodafone', 'bank')),
  message      text check (char_length(message) <= 600),
  receipt_path text,
  received     bool not null default false
);
-- Columns added after the first version of this file; no-ops on a fresh install.
alter table public.wedding_gifts add column if not exists method  text check (method in ('instapay', 'vodafone', 'bank'));
alter table public.wedding_gifts add column if not exists message text check (char_length(message) <= 600);

-- Photos guests upload for the couple.
create table if not exists public.wedding_photos (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz default now(),
  uploader    text not null check (char_length(uploader) between 2 and 80),
  path        text not null unique,
  bytes       int
);

alter table public.wedding_settings enable row level security;
alter table public.wedding_staff    enable row level security;
alter table public.wedding_guests   enable row level security;
alter table public.wedding_gifts    enable row level security;
alter table public.wedding_photos   enable row level security;


-- 2. Who counts as staff ------------------------------------------------------
-- admin_only = false : door staff, admins and the existing zaghrouta admins
-- admin_only = true  : admins only
-- plpgsql (not sql) so this still works if wedding_voice_admins does not exist yet.

create or replace function public.wedding_is_staff(admin_only bool default false)
returns bool
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.wedding_staff s
    where s.user_id = auth.uid() and (not admin_only or s.role = 'admin')
  ) then
    return true;
  end if;

  return coalesce(
    (select true from public.wedding_voice_admins a where a.user_id = auth.uid() limit 1),
    false
  );
exception
  when undefined_table then return false;
end
$$;


-- 3. Row-level security policies ---------------------------------------------

drop policy if exists wedding_staff_self on public.wedding_staff;
create policy wedding_staff_self on public.wedding_staff
  for select to authenticated using (user_id = auth.uid());

drop policy if exists wedding_settings_admin on public.wedding_settings;
create policy wedding_settings_admin on public.wedding_settings
  for all to authenticated
  using (public.wedding_is_staff(true)) with check (public.wedding_is_staff(true));

-- Door staff may read guests (name search); only admins may change them.
drop policy if exists wedding_guests_read on public.wedding_guests;
create policy wedding_guests_read on public.wedding_guests
  for select to authenticated using (public.wedding_is_staff());

drop policy if exists wedding_guests_admin on public.wedding_guests;
create policy wedding_guests_admin on public.wedding_guests
  for all to authenticated
  using (public.wedding_is_staff(true)) with check (public.wedding_is_staff(true));

-- Guests may only INSERT gifts / photos; they can never read them back.
drop policy if exists wedding_gifts_insert on public.wedding_gifts;
drop policy if exists wedding_gifts_in on public.wedding_gifts;
create policy wedding_gifts_insert on public.wedding_gifts
  for insert to anon, authenticated with check (received = false);

drop policy if exists wedding_gifts_admin on public.wedding_gifts;
create policy wedding_gifts_admin on public.wedding_gifts
  for all to authenticated
  using (public.wedding_is_staff(true)) with check (public.wedding_is_staff(true));

drop policy if exists wedding_photos_insert on public.wedding_photos;
drop policy if exists wedding_photos_in on public.wedding_photos;
create policy wedding_photos_insert on public.wedding_photos
  for insert to anon, authenticated with check (true);

drop policy if exists wedding_photos_admin on public.wedding_photos;
create policy wedding_photos_admin on public.wedding_photos
  for all to authenticated
  using (public.wedding_is_staff(true)) with check (public.wedding_is_staff(true));


-- 4. Functions the website calls ---------------------------------------------

-- Seats still free (capacity minus everyone already booked).
create or replace function public.wedding_seats_left()
returns int
language sql stable security definer
set search_path = public
as $$
  select s.capacity - coalesce((select sum(party_size) from wedding_guests where attending), 0)::int
  from wedding_settings s
$$;

-- What the RSVP form needs to know up front: seats left, the per-booking limit
-- (wedding_settings.max_party) and whether registration is still open.
create or replace function public.wedding_public_info()
returns json
language sql stable security definer
set search_path = public
as $$
  select json_build_object('left', wedding_seats_left(), 'max_party', s.max_party, 'open', s.rsvp_open)
  from wedding_settings s
$$;

-- Registers a guest and returns their ticket code.
-- Replies: { code, name, party, attending }
--      or  { error: 'closed' | 'duplicate' | 'full' | 'limited', left? }
-- 'limited' means "only `left` seats remain, your party is too big".
create or replace function public.wedding_submit_rsvp(
  p_name text, p_phone text, p_attending bool, p_party int
)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  v_settings wedding_settings;
  v_guest    wedding_guests;
  v_seats   int;
  v_phone   text := regexp_replace(p_phone, '\D', '', 'g');
begin
  select * into v_settings from wedding_settings;

  if not v_settings.rsvp_open then
    return json_build_object('error', 'closed');
  end if;

  -- A phone number can register once. (Returning the old ticket here would let
  -- anyone who knows the number take it over.)
  if exists (select 1 from wedding_guests where wedding_guests.phone = v_phone) then
    return json_build_object('error', 'duplicate');
  end if;

  if p_attending then
    p_party := least(greatest(p_party, 1), v_settings.max_party);

    -- Serialise bookings so two guests cannot take the last seats together.
    perform pg_advisory_xact_lock(1);
    v_seats := wedding_seats_left();
    if v_seats <= 0 then
      return json_build_object('error', 'full');
    end if;
    if p_party > v_seats then
      return json_build_object('error', 'limited', 'left', v_seats);
    end if;
  else
    p_party := 0;
  end if;

  insert into wedding_guests (full_name, phone, attending, party_size)
  values (trim(p_name), v_phone, p_attending, p_party)
  returning * into v_guest;

  return json_build_object(
    'code', v_guest.code, 'name', v_guest.full_name,
    'party', v_guest.party_size, 'attending', v_guest.attending
  );
end
$$;

-- Door scanner. p_admit = 0 only looks the ticket up; p_admit > 0 lets that many people in.
-- State: valid | used | invalid | declined
create or replace function public.wedding_scan_ticket(p_code text, p_admit int default 0)
returns json
language plpgsql security definer
set search_path = public
as $$
declare
  v_guest wedding_guests;
begin
  if not public.wedding_is_staff() then
    raise exception 'forbidden';
  end if;

  select * into v_guest from wedding_guests where code = p_code for update;
  if not found then
    return json_build_object('state', 'invalid');
  end if;
  if not v_guest.attending then
    return json_build_object('state', 'declined', 'name', v_guest.full_name);
  end if;

  if p_admit > 0 and v_guest.admitted < v_guest.party_size then
    update wedding_guests
       set admitted = least(party_size, admitted + p_admit), admitted_at = now()
     where id = v_guest.id
    returning * into v_guest;
  end if;

  return json_build_object(
    'state',    case when v_guest.admitted >= v_guest.party_size then 'used' else 'valid' end,
    'name',     v_guest.full_name,
    'party',    v_guest.party_size,
    'admitted', v_guest.admitted,
    'at',       v_guest.admitted_at
  );
end
$$;

revoke all on function public.wedding_submit_rsvp, public.wedding_scan_ticket from public;
grant execute on function public.wedding_seats_left, public.wedding_public_info, public.wedding_submit_rsvp to anon, authenticated;
grant execute on function public.wedding_scan_ticket to authenticated;


-- 5. File storage (private buckets) ------------------------------------------
-- Guests can upload only; staff read and delete.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('wedding-photos',   'wedding-photos',   false, 10485760, array['image/jpeg','image/png','image/webp','image/heic']::text[]),
  ('wedding-receipts', 'wedding-receipts', false,  5242880, array['image/jpeg','image/png','image/webp','image/heic']::text[])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists wedding_up_guests on storage.objects;
create policy wedding_up_guests on storage.objects
  for insert to anon, authenticated
  with check (bucket_id in ('wedding-photos', 'wedding-receipts'));

drop policy if exists wedding_rd_staff on storage.objects;
create policy wedding_rd_staff on storage.objects
  for select to authenticated
  using (bucket_id in ('wedding-photos', 'wedding-receipts') and public.wedding_is_staff(true));

drop policy if exists wedding_del_staff on storage.objects;
create policy wedding_del_staff on storage.objects
  for delete to authenticated
  using (bucket_id in ('wedding-photos', 'wedding-receipts') and public.wedding_is_staff(true));


-- 6. Door account (run separately) -------------------------------------------
-- Create the user in Authentication > Users, then replace the email and run:
--
--   insert into public.wedding_staff (user_id, role)
--   select id, 'gate' from auth.users where email = 'DOOR_EMAIL';
--
-- Your existing zaghrouta admin account already works as admin.
