-- Mohamed & Sara — RSVP + QR tickets, gifts (InstaPay receipts), guest photos.
-- Run once in Supabase > SQL Editor. Safe next to supabase_setup_voice_competition.sql (all names start with wedding_).
create table if not exists public.wedding_settings(id int primary key default 1 check(id=1), capacity int not null default 400, max_party int not null default 6, rsvp_open bool not null default true);
insert into public.wedding_settings default values on conflict do nothing;
update public.wedding_settings set capacity=400 where id=1; -- hall limit: 400 people total
create table if not exists public.wedding_staff(user_id uuid primary key references auth.users(id) on delete cascade, role text not null default 'gate' check(role in ('admin','gate')));
create table if not exists public.wedding_guests(id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  full_name text not null check(char_length(full_name) between 2 and 80), phone text not null unique check(char_length(phone) between 8 and 20),
  attending bool not null, party_size int not null default 1 check(party_size between 0 and 20),
  code text not null unique default substr(replace(gen_random_uuid()::text,'-',''),1,20), admitted int not null default 0, admitted_at timestamptz);
create table if not exists public.wedding_gifts(id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  full_name text not null check(char_length(full_name) between 2 and 80), amount numeric, receipt_path text, received bool not null default false);
create table if not exists public.wedding_photos(id uuid primary key default gen_random_uuid(), created_at timestamptz default now(),
  uploader text not null check(char_length(uploader) between 2 and 80), path text not null unique, bytes int);
alter table public.wedding_settings enable row level security; alter table public.wedding_staff enable row level security;
alter table public.wedding_guests enable row level security; alter table public.wedding_gifts enable row level security; alter table public.wedding_photos enable row level security;

-- staff = door accounts (role gate) + admins (role admin, or anyone already in wedding_voice_admins)
create or replace function public.wedding_is_staff(admin_only bool default false) returns bool language sql stable security definer set search_path='' as $$
  select exists(select 1 from public.wedding_staff s where s.user_id=auth.uid() and (not admin_only or s.role='admin'))
      or exists(select 1 from public.wedding_voice_admins a where a.user_id=auth.uid()) $$;

drop policy if exists wedding_staff_self on public.wedding_staff; create policy wedding_staff_self on public.wedding_staff for select to authenticated using(user_id=auth.uid());
drop policy if exists wedding_settings_admin on public.wedding_settings; create policy wedding_settings_admin on public.wedding_settings for all to authenticated using(public.wedding_is_staff(true)) with check(public.wedding_is_staff(true));
drop policy if exists wedding_guests_read on public.wedding_guests; create policy wedding_guests_read on public.wedding_guests for select to authenticated using(public.wedding_is_staff());
drop policy if exists wedding_guests_admin on public.wedding_guests; create policy wedding_guests_admin on public.wedding_guests for all to authenticated using(public.wedding_is_staff(true)) with check(public.wedding_is_staff(true));
drop policy if exists wedding_gifts_in on public.wedding_gifts; create policy wedding_gifts_in on public.wedding_gifts for insert to anon, authenticated with check(received=false);
drop policy if exists wedding_gifts_admin on public.wedding_gifts; create policy wedding_gifts_admin on public.wedding_gifts for all to authenticated using(public.wedding_is_staff(true)) with check(public.wedding_is_staff(true));
drop policy if exists wedding_photos_in on public.wedding_photos; create policy wedding_photos_in on public.wedding_photos for insert to anon, authenticated with check(true);
drop policy if exists wedding_photos_admin on public.wedding_photos; create policy wedding_photos_admin on public.wedding_photos for all to authenticated using(public.wedding_is_staff(true)) with check(public.wedding_is_staff(true));

create or replace function public.wedding_seats_left() returns int language sql stable security definer set search_path=public as $$
  select s.capacity - coalesce((select sum(party_size) from wedding_guests where attending),0)::int from wedding_settings s $$;

create or replace function public.wedding_submit_rsvp(p_name text,p_phone text,p_attending bool,p_party int) returns json language plpgsql security definer set search_path=public as $$
declare s wedding_settings; g wedding_guests; v_left int; ph text := regexp_replace(p_phone,'\D','','g');
begin
  select * into s from wedding_settings;
  if not s.rsvp_open then return json_build_object('error','closed'); end if;
  if exists(select 1 from wedding_guests where phone=ph) then return json_build_object('error','duplicate'); end if;
  if p_attending then
    p_party := least(greatest(p_party,1), s.max_party);
    perform pg_advisory_xact_lock(1);
    v_left := wedding_seats_left();
    if v_left<=0 then return json_build_object('error','full'); end if;
    if p_party > v_left then return json_build_object('error','limited','left',v_left); end if;
  else p_party := 0; end if;
  insert into wedding_guests(full_name,phone,attending,party_size) values(trim(p_name),ph,p_attending,p_party) returning * into g;
  return json_build_object('code',g.code,'name',g.full_name,'party',g.party_size,'attending',g.attending);
end $$;

create or replace function public.wedding_scan_ticket(p_code text, p_admit int default 0) returns json language plpgsql security definer set search_path=public as $$
declare g wedding_guests;
begin
  if not public.wedding_is_staff() then raise exception 'forbidden'; end if;
  select * into g from wedding_guests where code=p_code for update;
  if not found then return json_build_object('state','invalid'); end if;
  if not g.attending then return json_build_object('state','declined','name',g.full_name); end if;
  if p_admit>0 and g.admitted<g.party_size then
    update wedding_guests set admitted=least(party_size,admitted+p_admit), admitted_at=now() where id=g.id returning * into g;
  end if;
  return json_build_object('state',case when g.admitted>=g.party_size then 'used' else 'valid' end,'name',g.full_name,'party',g.party_size,'admitted',g.admitted,'at',g.admitted_at);
end $$;

revoke all on function public.wedding_submit_rsvp, public.wedding_scan_ticket from public;
grant execute on function public.wedding_seats_left, public.wedding_submit_rsvp to anon, authenticated;
grant execute on function public.wedding_scan_ticket to authenticated;

-- private buckets: guests can only upload; only staff can read/delete
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types) values
 ('wedding-photos','wedding-photos',false,10485760,array['image/jpeg','image/png','image/webp','image/heic']::text[]),
 ('wedding-receipts','wedding-receipts',false,5242880,array['image/jpeg','image/png','image/webp','image/heic']::text[])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit, allowed_mime_types=excluded.allowed_mime_types;
drop policy if exists wedding_up_guests on storage.objects; create policy wedding_up_guests on storage.objects for insert to anon, authenticated with check(bucket_id in ('wedding-photos','wedding-receipts'));
drop policy if exists wedding_rd_staff on storage.objects; create policy wedding_rd_staff on storage.objects for select to authenticated using(bucket_id in ('wedding-photos','wedding-receipts') and public.wedding_is_staff(true));
drop policy if exists wedding_del_staff on storage.objects; create policy wedding_del_staff on storage.objects for delete to authenticated using(bucket_id in ('wedding-photos','wedding-receipts') and public.wedding_is_staff(true));

-- Door account: create the user in Auth > Users, then:
-- insert into public.wedding_staff(user_id,role) select id,'gate' from auth.users where email='DOOR_EMAIL';
-- (Your existing wedding_voice_admins account already works as admin.)
