-- Studley AI reminders. Paste this whole file into the Supabase SQL editor once.
--
-- Safety design: the phone can only INSERT into these tables. It can never read
-- them, so nobody holding the public key can read a device's push endpoint. Each
-- device carries its own random secret, and the sender only acts on reminder rows
-- whose secret matches the subscription they name.

create table if not exists public.push_config (
  id int primary key,
  public_key text not null,
  private_key text not null,
  cron_secret text not null,
  constraint push_config_single check (id = 1)
);
alter table public.push_config enable row level security;
-- No policy: only the service role (the function) touches the key pair.

create or replace view public.push_public as select id, public_key from public.push_config;
grant select on public.push_public to anon, authenticated;

create table if not exists public.push_subscriptions (
  device_id text primary key,
  secret text not null,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  tz text not null default 'Africa/Cairo',
  ua text,
  enabled boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
drop policy if exists push_subs_insert on public.push_subscriptions;
create policy push_subs_insert on public.push_subscriptions for insert to anon with check (true);
drop policy if exists push_subs_update on public.push_subscriptions;
create policy push_subs_update on public.push_subscriptions for update to anon using (true) with check (true);

create table if not exists public.push_reminders (
  id bigserial primary key,
  device_id text not null,
  secret text not null,
  batch text not null,
  day date not null,
  at text not null,
  text text not null,
  minutes int not null default 30,
  tz text not null default 'Africa/Cairo',
  sent boolean not null default false,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists push_reminders_due on public.push_reminders (device_id, day, at) where sent = false;
alter table public.push_reminders enable row level security;
drop policy if exists push_rem_insert on public.push_reminders;
create policy push_rem_insert on public.push_reminders for insert to anon with check (true);
-- No select, update or delete for the app: the sender owns those.

-- The app writes with the publishable key, as the anon role. Tables made by hand in
-- SQL have no grants, so without these the phone's save fails silently.
-- Insert only, never select or update: an upsert would make PostgREST ask for
-- SELECT on the table, which would expose every device endpoint.
grant insert on public.push_subscriptions to anon, authenticated;
grant insert on public.push_reminders to anon, authenticated;
grant usage, select on sequence public.push_reminders_id_seq to anon, authenticated;

create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.unschedule('studley-reminders') where exists (select 1 from cron.job where jobname = 'studley-reminders');
select cron.schedule(
  'studley-reminders',
  '* * * * *',
  $$
  select net.http_post(
    url := 'https://jmtvcbyovuqsuxotbnoy.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', (select cron_secret from public.push_config where id = 1)
    ),
    body := '{}'::jsonb
  );
  $$
);
