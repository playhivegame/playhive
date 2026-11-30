-- Play Hive Complete Production Schema for Supabase (PostgreSQL + Realtime + RLS)
-- Safe for both fresh initialization and idempotent migration of existing Supabase projects.
create extension if not exists "pgcrypto";

-- ==========================================
-- 1. PROFILES, IDENTITY & CREDENTIALS
-- ==========================================
create table if not exists public.profiles (
  id text primary key default gen_random_uuid()::text,
  auth_user_id uuid unique references auth.users(id) on delete set null,
  username text unique not null,
  email text unique,
  phone text unique,
  auth_provider text not null default 'local' check (auth_provider in ('local', 'google', 'guest')),
  google_id text unique,
  is_guest boolean not null default false,
  role text not null default 'player' check (role in ('player', 'moderator', 'admin')),
  status text not null default 'active' check (status in ('active', 'deactivated', 'suspended', 'banned')),
  avatar_id text not null default 'bee_ace',
  bio text not null default '',
  country text not null default 'Global',
  platform text not null default 'web' check (platform in ('web', 'android', 'desktop')),
  xp integer not null default 0 check (xp >= 0),
  level integer not null default 1 check (level >= 1),
  coins integer not null default 100 check (coins >= 0),
  subscription text not null default 'free' check (subscription in ('free', 'premium')),
  cosmetics_owned text[] not null default array['frame_honeycomb'],
  equipped_frame text not null default 'frame_honeycomb',
  stats jsonb not null default '{"matchesPlayed":0,"wins":0,"losses":0,"draws":0,"winStreak":0,"bestStreak":0}'::jsonb,
  achievements text[] not null default '{}',
  last_daily_claim_at timestamptz,
  online_status text not null default 'offline' check (online_status in ('online', 'in_lobby', 'in_match', 'offline')),
  total_play_time_sec integer not null default 0 check (total_play_time_sec >= 0),
  last_active_at timestamptz not null default now(),
  session_count integer not null default 1 check (session_count >= 1),
  active_dates text[] not null default '{}',
  is_retained boolean not null default false,
  family_group_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Idempotent migration guards if public.profiles already existed
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists auth_provider text not null default 'local';
alter table public.profiles add column if not exists google_id text;
alter table public.profiles add column if not exists country text not null default 'Global';
alter table public.profiles add column if not exists total_play_time_sec integer not null default 0;
alter table public.profiles add column if not exists last_active_at timestamptz not null default now();
alter table public.profiles add column if not exists session_count integer not null default 1;
alter table public.profiles add column if not exists active_dates text[] not null default '{}';
alter table public.profiles add column if not exists is_retained boolean not null default false;
alter table public.profiles add column if not exists family_group_id text;

do $$
begin
  alter table public.profiles drop constraint if exists profiles_status_check;
  alter table public.profiles add constraint profiles_status_check check (status in ('active', 'deactivated', 'suspended', 'banned'));
  alter table public.profiles drop constraint if exists profiles_auth_provider_check;
  alter table public.profiles add constraint profiles_auth_provider_check check (auth_provider in ('local', 'google', 'guest'));
exception when others then null;
end $$;

create unique index if not exists idx_profiles_google_id on public.profiles (google_id) where google_id is not null;
create unique index if not exists idx_profiles_phone on public.profiles (phone) where phone is not null;
create index if not exists idx_profiles_country on public.profiles (country);

-- Normalize blank phone to NULL (so Google / guest accounts never collide on unique phone) and blank country to 'Global'
create or replace function public.normalize_profile_contact_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.phone is not null and length(trim(new.phone)) = 0 then
    new.phone := null;
  elsif new.phone is not null then
    new.phone := left(trim(new.phone), 32);
  end if;

  if new.country is null or length(trim(new.country)) = 0 then
    new.country := 'Global';
  else
    new.country := left(trim(new.country), 60);
  end if;

  return new;
end;
$$;

drop trigger if exists trg_normalize_profile_contact_fields on public.profiles;
create trigger trg_normalize_profile_contact_fields
  before insert or update on public.profiles
  for each row execute function public.normalize_profile_contact_fields();

-- Server-only credentials & password reset tables (strictly RLS-locked to service_role)
create table if not exists public.user_credentials (
  user_id text primary key references public.profiles(id) on delete cascade,
  username text not null,
  email text unique not null,
  phone text,
  password_hash text,
  password_salt text,
  google_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.user_credentials add column if not exists phone text;

create table if not exists public.password_reset_tokens (
  email text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  code_hash text not null,
  attempts integer not null default 0 check (attempts >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- ==========================================
-- 2. GAME CATALOG
-- ==========================================
create table if not exists public.games (
  id text primary key,
  slug text unique not null,
  title text not null,
  tagline text not null default '',
  description text not null default '',
  category text not null default 'Arcade' check (category in ('Strategy', 'Board', 'Arcade', 'Action', 'Puzzle')),
  min_players integer not null default 2 check (min_players >= 1),
  max_players integer not null default 4 check (max_players >= min_players),
  cover_image text not null default '',
  published boolean not null default true,
  featured boolean not null default false,
  source_type text not null default 'builtin' check (source_type in ('builtin', 'external')),
  supports_spectators boolean not null default true,
  supports_bots boolean not null default true,
  external_config jsonb,
  stats jsonb not null default '{"activeRooms":0,"totalMatches":0}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ==========================================
-- 3. TOURNAMENTS & APPROVAL REGISTRATIONS
-- ==========================================
create table if not exists public.tournaments (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  game_id text not null references public.games(id) on delete cascade,
  game_title text not null default '',
  description text not null default '',
  terms_and_conditions text not null default '',
  visibility text not null default 'global' check (visibility in ('global', 'private')),
  private_code text,
  active_room_id text,
  status text not null default 'REGISTRATION' check (status in ('REGISTRATION', 'IN_PROGRESS', 'COMPLETED')),
  max_participants integer not null default 64 check (max_participants >= 2 and max_participants <= 200000),
  players_per_match integer not null default 4 check (players_per_match >= 2 and players_per_match <= 8),
  total_rounds integer not null default 1 check (total_rounds >= 1),
  current_round integer not null default 0 check (current_round >= 0),
  prize_coins integer not null default 1000 check (prize_coins >= 0),
  prize_xp integer not null default 500 check (prize_xp >= 0),
  entry_type text not null default 'free' check (entry_type in ('free', 'premium')),
  starts_at timestamptz not null,
  matches jsonb not null default '[]'::jsonb,
  champion_id text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Idempotent migration guards for 1k-100k 4-player pod tournaments
alter table public.tournaments add column if not exists players_per_match integer not null default 4;
alter table public.tournaments add column if not exists total_rounds integer not null default 1;
alter table public.tournaments add column if not exists current_round integer not null default 0;
do $$
begin
  alter table public.tournaments drop constraint if exists tournaments_max_participants_check;
  alter table public.tournaments add constraint tournaments_max_participants_check
    check (max_participants >= 2 and max_participants <= 200000);
exception when others then null;
end $$;

create table if not exists public.tournament_participants (
  tournament_id text not null references public.tournaments(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  username text not null,
  avatar_id text not null default 'bee_ace',
  seed integer not null default 1,
  eliminated boolean not null default false,
  points integer not null default 0,
  approval_status text not null default 'pending' check (approval_status in ('pending', 'approved', 'rejected')),
  accepted_terms_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (tournament_id, user_id)
);

-- Normalized 1k-100k Bracket Pods (up to 4 players per Ludo match pod, 1 single winner advances)
create table if not exists public.tournament_matches (
  id text primary key default gen_random_uuid()::text,
  tournament_id text not null references public.tournaments(id) on delete cascade,
  round integer not null check (round >= 1),
  pod_index integer not null default 1 check (pod_index >= 1),
  player_ids text[] not null default '{}',
  player_a_id text references public.profiles(id) on delete set null,
  player_b_id text references public.profiles(id) on delete set null,
  winner_id text references public.profiles(id) on delete set null,
  status text not null default 'pending' check (status in ('pending', 'active', 'completed')),
  room_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ==========================================
-- 4. UNIFIED ROOM MANAGER, PARTICIPANTS, JOIN REQUESTS & LIVE COMMENTS
-- ==========================================
create table if not exists public.rooms (
  id text primary key default gen_random_uuid()::text,
  code text unique not null,
  game_id text not null references public.games(id) on delete cascade,
  game_title text not null default '',
  host_id text not null references public.profiles(id) on delete cascade,
  is_public boolean not null default true,
  max_players integer not null default 2 check (max_players >= 2 and max_players <= 8),
  ludo_play_mode text check (ludo_play_mode in ('solo', 'team')),
  ludo_time_mode text check (ludo_time_mode in ('classic', 'quick', 'rush')),
  lifecycle text not null default 'WAITING_FOR_PLAYERS' check (
    lifecycle in (
      'WAITING_FOR_PLAYERS',
      'PLAYERS_JOINING',
      'READY_CHECK',
      'GAME_STARTED',
      'GAME_COMPLETED',
      'RESULTS_AND_REWARDS'
    )
  ),
  viewer_count integer not null default 0 check (viewer_count >= 0),
  tournament_id text references public.tournaments(id) on delete set null,
  tournament_match_id text,
  tournament_visibility text check (tournament_visibility in ('global', 'private')),
  entry_fee_usdt numeric(14, 2) not null default 0 check (entry_fee_usdt >= 0),
  platform_fee_pct numeric(5, 2) not null default 10 check (platform_fee_pct >= 0 and platform_fee_pct <= 50),
  escrow_pool_usdt numeric(14, 2) not null default 0 check (escrow_pool_usdt >= 0),
  winning_prize_usdt numeric(14, 2) not null default 0 check (winning_prize_usdt >= 0),
  paid_entry_user_ids text[] not null default '{}',
  approved_user_ids text[] not null default '{}',
  escrow_settled boolean not null default false,
  paused boolean not null default false,
  winner_ids text[] not null default '{}',
  game_state jsonb,
  expires_at timestamptz not null,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.rooms add column if not exists tournament_match_id text;
alter table public.rooms add column if not exists entry_fee_usdt numeric(14, 2) not null default 0;
alter table public.rooms add column if not exists platform_fee_pct numeric(5, 2) not null default 10;
alter table public.rooms add column if not exists escrow_pool_usdt numeric(14, 2) not null default 0;
alter table public.rooms add column if not exists winning_prize_usdt numeric(14, 2) not null default 0;
alter table public.rooms add column if not exists paid_entry_user_ids text[] not null default '{}';
alter table public.rooms add column if not exists approved_user_ids text[] not null default '{}';
alter table public.rooms add column if not exists escrow_settled boolean not null default false;

-- Pro-Only Paid Private Match Join Requests & Approvals
create table if not exists public.room_join_requests (
  id text primary key default gen_random_uuid()::text,
  room_id text not null references public.rooms(id) on delete cascade,
  user_id text not null references public.profiles(id) on delete cascade,
  username text not null,
  avatar_id text not null default 'bee_ace',
  equipped_frame text not null default 'frame_honeycomb',
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  requested_at timestamptz not null default now(),
  responded_at timestamptz,
  unique (room_id, user_id)
);

-- Note: user_id intentionally does not FK to profiles because HiveBot seats use deterministic bot_* IDs.
create table if not exists public.room_participants (
  room_id text not null references public.rooms(id) on delete cascade,
  user_id text not null,
  username text not null,
  avatar_id text not null default 'bee_ace',
  equipped_frame text not null default 'frame_honeycomb',
  platform text not null default 'web' check (platform in ('web', 'android', 'desktop')),
  is_host boolean not null default false,
  is_ready boolean not null default false,
  is_bot boolean not null default false,
  is_spectator boolean not null default false,
  connected boolean not null default true,
  disconnected_at timestamptz,
  seat_index integer not null default 0,
  team_id text check (team_id in ('A', 'B')),
  score integer not null default 0,
  joined_at timestamptz not null default now(),
  primary key (room_id, user_id)
);

create table if not exists public.match_comments (
  id text primary key default gen_random_uuid()::text,
  room_id text not null references public.rooms(id) on delete cascade,
  author_id text not null,
  author_name text not null,
  author_role text not null default 'visitor' check (author_role in ('visitor', 'player', 'admin')),
  text text not null check (char_length(text) between 1 and 280),
  reply_to_id text references public.match_comments(id) on delete set null,
  reply_to_name text,
  reply_to_text text,
  created_at timestamptz not null default now()
);

-- ==========================================
-- 5. MATCH HISTORY & LEADERBOARDS
-- ==========================================
create table if not exists public.match_history (
  id text primary key default gen_random_uuid()::text,
  room_id text references public.rooms(id) on delete set null,
  game_id text not null references public.games(id) on delete cascade,
  game_title text not null,
  players jsonb not null default '[]'::jsonb,
  duration_sec integer not null default 0 check (duration_sec >= 0),
  flagged_suspicious boolean not null default false,
  completed_at timestamptz not null default now()
);

-- ==========================================
-- 6. SOCIAL, INVITATIONS, FAMILY, CHAT, NOTIFICATIONS & MODERATION
-- ==========================================
create table if not exists public.friends (
  user_id text not null references public.profiles(id) on delete cascade,
  friend_id text not null references public.profiles(id) on delete cascade,
  requester_id text not null references public.profiles(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id),
  check (user_id <> friend_id)
);

create table if not exists public.room_invitations (
  id text primary key default gen_random_uuid()::text,
  room_id text not null references public.rooms(id) on delete cascade,
  room_code text not null,
  game_id text not null references public.games(id) on delete cascade,
  game_title text not null,
  from_user_id text not null references public.profiles(id) on delete cascade,
  from_username text not null,
  to_user_id text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.chat_messages (
  id text primary key default gen_random_uuid()::text,
  channel text not null default 'global',
  sender_id text not null,
  sender_name text not null,
  sender_role text not null default 'player' check (sender_role in ('player', 'moderator', 'admin')),
  text text not null check (char_length(text) between 1 and 500),
  flagged boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.family_members (
  id text primary key default gen_random_uuid()::text,
  family_group_id text not null,
  owner_user_id text not null references public.profiles(id) on delete cascade,
  member_user_id text references public.profiles(id) on delete set null,
  name text not null,
  relationship text not null default 'Relative' check (relationship in ('Parent', 'Spouse', 'Sibling', 'Child', 'Cousin', 'Relative')),
  contact_or_handle text not null default '',
  avatar_id text not null default 'bee_ace',
  is_registered boolean not null default false,
  status text not null default 'accepted' check (status in ('pending', 'accepted')),
  added_at timestamptz not null default now()
);

alter table public.family_members add column if not exists status text not null default 'accepted';

create table if not exists public.notifications (
  id text primary key default gen_random_uuid()::text,
  audience text not null check (audience in ('user', 'admin')),
  recipient_user_id text not null,
  category text not null check (category in ('announcement', 'invite', 'friend', 'tournament', 'match', 'moderation', 'system')),
  priority text not null default 'info' check (priority in ('info', 'important', 'alert')),
  title text not null,
  message text not null,
  created_by_name text,
  target_view text check (target_view in ('arcade', 'rooms', 'tournaments', 'social', 'profile', 'admin')),
  read_by text[] not null default '{}',
  deleted_by text[] not null default '{}',
  meta jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.admin_announcements (
  id text primary key default gen_random_uuid()::text,
  title text not null,
  message text not null,
  target_type text not null default 'global' check (target_type in ('global', 'personal')),
  target_user_ids text[] not null default '{}',
  target_usernames text[] not null default '{}',
  priority text not null default 'important' check (priority in ('info', 'important', 'alert')),
  created_by_id text not null references public.profiles(id) on delete cascade,
  created_by_name text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.moderation_reports (
  id text primary key default gen_random_uuid()::text,
  reporter_id text not null references public.profiles(id) on delete cascade,
  reporter_name text not null,
  target_user_id text not null references public.profiles(id) on delete cascade,
  target_username text not null,
  reason text not null,
  context text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now()
);

-- ==========================================
-- 7. SUBSCRIPTIONS, CRYPTO PAYMENTS, CMS & SETTINGS
-- ==========================================
create table if not exists public.payment_transactions (
  id text primary key default gen_random_uuid()::text,
  user_id text not null references public.profiles(id) on delete cascade,
  username text not null,
  plan text not null check (plan in ('premium_monthly', 'premium_annual', 'coin_pack', 'coin_pack_500', 'coin_pack_1500')),
  amount_usd numeric(10, 2) not null check (amount_usd >= 0),
  payment_method text not null default 'card' check (payment_method in ('card', 'crypto')),
  crypto_currency text check (crypto_currency in ('USDT')),
  crypto_network text,
  crypto_amount text,
  wallet_address text,
  sender_address text,
  tx_hash text unique,
  admin_note text,
  reviewed_by text references public.profiles(id) on delete set null,
  reviewed_at timestamptz,
  status text not null default 'completed' check (status in ('pending', 'completed', 'rejected', 'refunded')),
  created_at timestamptz not null default now()
);

-- Idempotent migration guards for public.payment_transactions
alter table public.payment_transactions add column if not exists payment_method text not null default 'card';
alter table public.payment_transactions add column if not exists crypto_currency text;
alter table public.payment_transactions add column if not exists crypto_network text;
alter table public.payment_transactions add column if not exists crypto_amount text;
alter table public.payment_transactions add column if not exists wallet_address text;
alter table public.payment_transactions add column if not exists sender_address text;
alter table public.payment_transactions add column if not exists tx_hash text;
alter table public.payment_transactions add column if not exists admin_note text;
alter table public.payment_transactions add column if not exists reviewed_by text references public.profiles(id) on delete set null;
alter table public.payment_transactions add column if not exists reviewed_at timestamptz;
alter table public.payment_transactions add column if not exists on_chain_verified boolean not null default false;
alter table public.payment_transactions add column if not exists confirmations integer not null default 0;
alter table public.payment_transactions add column if not exists block_number bigint;
alter table public.payment_transactions add column if not exists explorer_url text;
alter table public.payment_transactions add column if not exists verification_message text;

do $$
begin
  alter table public.payment_transactions drop constraint if exists payment_transactions_plan_check;
  alter table public.payment_transactions add constraint payment_transactions_plan_check
    check (plan in ('premium_monthly', 'premium_annual', 'coin_pack', 'coin_pack_500', 'coin_pack_1500'));
  alter table public.payment_transactions drop constraint if exists payment_transactions_status_check;
  alter table public.payment_transactions add constraint payment_transactions_status_check
    check (status in ('pending', 'completed', 'rejected', 'refunded'));
  alter table public.payment_transactions drop constraint if exists payment_transactions_payment_method_check;
  alter table public.payment_transactions add constraint payment_transactions_payment_method_check
    check (payment_method in ('card', 'crypto'));
  alter table public.payment_transactions drop constraint if exists payment_transactions_crypto_currency_check;
  alter table public.payment_transactions add constraint payment_transactions_crypto_currency_check
    check (crypto_currency is null or crypto_currency in ('USDT'));
exception when others then null;
end $$;

create unique index if not exists idx_payment_transactions_tx_hash on public.payment_transactions (lower(tx_hash)) where tx_hash is not null;

-- Multi-Chain USDT-Only Wallets (User + Admin Treasury)
create table if not exists public.usdt_wallets (
  owner_id text primary key, -- user profile id or 'admin_treasury'
  owner_username text not null,
  currency text not null default 'USDT' check (currency = 'USDT'),
  active_chain text not null default 'TRC20' check (active_chain in ('TRC20', 'ERC20', 'BEP20', 'POLYGON', 'ARBITRUM', 'SOL', 'TON')),
  address text not null,
  chain_addresses jsonb not null default '{}'::jsonb,
  balance_usdt numeric(14, 2) not null default 0 check (balance_usdt >= 0),
  total_received_usdt numeric(14, 2) not null default 0 check (total_received_usdt >= 0),
  total_sent_usdt numeric(14, 2) not null default 0 check (total_sent_usdt >= 0),
  has_wallet_password boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.usdt_wallets add column if not exists has_wallet_password boolean not null default false;

-- Server-only wallet password hashes (zero public PostgREST policies)
create table if not exists public.wallet_credentials (
  owner_id text primary key,
  password_hash text not null,
  password_salt text not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.usdt_transfers (
  id text primary key default gen_random_uuid()::text,
  transfer_type text not null check (transfer_type in ('p2p_send', 'purchase_auto', 'deposit_external', 'admin_send', 'admin_withdraw', 'treasury_topup', 'match_entry', 'match_prize', 'match_refund')),
  chain text not null check (chain in ('TRC20', 'ERC20', 'BEP20', 'POLYGON', 'ARBITRUM', 'SOL', 'TON')),
  network_label text not null,
  currency text not null default 'USDT' check (currency = 'USDT'),
  amount_usdt numeric(14, 2) not null check (amount_usdt > 0),
  from_owner_id text not null,
  from_username text not null,
  from_address text not null,
  to_owner_id text not null,
  to_username text not null,
  to_address text not null,
  tx_hash text not null unique,
  note text,
  plan_id text,
  status text not null default 'completed' check (status in ('pending', 'completed', 'rejected')),
  reviewed_by text,
  reviewed_at timestamptz,
  on_chain_verified boolean not null default false,
  confirmations integer not null default 0,
  block_number bigint,
  explorer_url text,
  verification_message text,
  created_at timestamptz not null default now()
);

alter table public.usdt_transfers add column if not exists on_chain_verified boolean not null default false;
alter table public.usdt_transfers add column if not exists confirmations integer not null default 0;
alter table public.usdt_transfers add column if not exists block_number bigint;
alter table public.usdt_transfers add column if not exists explorer_url text;
alter table public.usdt_transfers add column if not exists verification_message text;

do $$
begin
  alter table public.usdt_transfers drop constraint if exists usdt_transfers_transfer_type_check;
  alter table public.usdt_transfers add constraint usdt_transfers_transfer_type_check
    check (transfer_type in ('p2p_send', 'purchase_auto', 'deposit_external', 'admin_send', 'admin_withdraw', 'treasury_topup', 'match_entry', 'match_prize', 'match_refund'));
exception when others then null;
end $$;

create table if not exists public.cms_pages (
  id text primary key default gen_random_uuid()::text,
  slug text unique not null,
  title text not null,
  meta_title text not null,
  meta_description text not null default '',
  published boolean not null default true,
  sections jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);

-- Public-safe settings only (NO client secrets or private keys)
create table if not exists public.site_settings (
  id integer primary key default 1 check (id = 1),
  seo_config jsonb not null default '{}'::jsonb,
  payment_public_config jsonb not null default '{"showPaymentMethods":true,"cryptoEnabled":true,"standardEnabled":true,"autoValidateWalletPurchase":true,"privateMatchFeePct":10,"activeChain":"TRC20","cryptoInstructions":"","wallets":[]}'::jsonb,
  google_auth_public_config jsonb not null default '{"enabled":false,"allowSignup":true}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.site_settings add column if not exists payment_public_config jsonb not null default '{"showPaymentMethods":true,"cryptoEnabled":true,"standardEnabled":true,"autoValidateWalletPurchase":true,"privateMatchFeePct":10,"activeChain":"TRC20","cryptoInstructions":"","wallets":[]}'::jsonb;
alter table public.site_settings add column if not exists google_auth_public_config jsonb not null default '{"enabled":false,"allowSignup":true}'::jsonb;

-- Private admin/server secrets table (strictly locked by RLS to service_role)
create table if not exists public.admin_secrets (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- ==========================================
-- 8. INDEXES FOR REALTIME & QUERIES
-- ==========================================
create index if not exists idx_profiles_xp on public.profiles (xp desc);
create index if not exists idx_profiles_role on public.profiles (role);
create index if not exists idx_profiles_status on public.profiles (status);
create index if not exists idx_profiles_country on public.profiles (country);
create index if not exists idx_profiles_last_active on public.profiles (last_active_at desc);
create index if not exists idx_rooms_code on public.rooms (code);
create index if not exists idx_rooms_public_lifecycle on public.rooms (is_public, lifecycle);
create index if not exists idx_rooms_paid_open on public.rooms (entry_fee_usdt, lifecycle) where entry_fee_usdt > 0;
create index if not exists idx_rooms_expires_at on public.rooms (expires_at);
create index if not exists idx_room_participants_user on public.room_participants (user_id);
create index if not exists idx_room_join_requests_room on public.room_join_requests (room_id, status, requested_at desc);
create index if not exists idx_room_join_requests_user on public.room_join_requests (user_id, requested_at desc);
create index if not exists idx_match_comments_room_created on public.match_comments (room_id, created_at asc);
create index if not exists idx_tournaments_visibility on public.tournaments (visibility, private_code);
create index if not exists idx_tournament_participants_status on public.tournament_participants (tournament_id, approval_status, eliminated, seed);
create index if not exists idx_tournament_matches_round_pod on public.tournament_matches (tournament_id, round, pod_index);
create index if not exists idx_tournament_matches_status on public.tournament_matches (tournament_id, round, status);
create index if not exists idx_tournament_matches_player_ids on public.tournament_matches using gin (player_ids);
create index if not exists idx_match_history_completed on public.match_history (completed_at desc);
create index if not exists idx_chat_messages_channel_created on public.chat_messages (channel, created_at desc);
create index if not exists idx_room_invitations_to_user on public.room_invitations (to_user_id, created_at desc);
create index if not exists idx_family_members_group on public.family_members (family_group_id, added_at desc);
create index if not exists idx_family_members_owner on public.family_members (owner_user_id);
create index if not exists idx_notifications_recipient_created on public.notifications (audience, recipient_user_id, created_at desc);
create index if not exists idx_admin_announcements_created on public.admin_announcements (created_at desc);
create index if not exists idx_moderation_reports_status on public.moderation_reports (status, created_at desc);
create index if not exists idx_payment_transactions_user on public.payment_transactions (user_id, created_at desc);
create index if not exists idx_payment_transactions_status on public.payment_transactions (status, created_at desc);
create index if not exists idx_usdt_wallets_address on public.usdt_wallets (lower(address));
create index if not exists idx_usdt_transfers_from on public.usdt_transfers (from_owner_id, created_at desc);
create index if not exists idx_usdt_transfers_to on public.usdt_transfers (to_owner_id, created_at desc);
create index if not exists idx_usdt_transfers_status on public.usdt_transfers (status, created_at desc);

-- ==========================================
-- 9. TRIGGERS & SECURITY-DEFINER AUTH HELPERS
-- ==========================================
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_user_credentials_updated_at on public.user_credentials;
create trigger trg_user_credentials_updated_at
  before update on public.user_credentials
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_games_updated_at on public.games;
create trigger trg_games_updated_at
  before update on public.games
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_tournaments_updated_at on public.tournaments;
create trigger trg_tournaments_updated_at
  before update on public.tournaments
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_tournament_matches_updated_at on public.tournament_matches;
create trigger trg_tournament_matches_updated_at
  before update on public.tournament_matches
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_rooms_updated_at on public.rooms;
create trigger trg_rooms_updated_at
  before update on public.rooms
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_cms_pages_updated_at on public.cms_pages;
create trigger trg_cms_pages_updated_at
  before update on public.cms_pages
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_site_settings_updated_at on public.site_settings;
create trigger trg_site_settings_updated_at
  before update on public.site_settings
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_admin_secrets_updated_at on public.admin_secrets;
create trigger trg_admin_secrets_updated_at
  before update on public.admin_secrets
  for each row execute function public.touch_updated_at();

drop trigger if exists trg_usdt_wallets_updated_at on public.usdt_wallets;
create trigger trg_usdt_wallets_updated_at
  before update on public.usdt_wallets
  for each row execute function public.touch_updated_at();

create or replace function public.current_profile_id()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select id from public.profiles
  where auth_user_id = auth.uid() or id = auth.uid()::text
  limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where (auth_user_id = auth.uid() or id = auth.uid()::text)
      and role in ('admin', 'moderator')
      and status = 'active'
  );
$$;

create or replace function public.is_pro_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles p
    where (p.auth_user_id = auth.uid() or p.id = auth.uid()::text)
      and p.status = 'active'
      and p.is_guest = false
      and (p.subscription = 'premium' or p.role in ('admin', 'moderator'))
  );
$$;

create or replace function public.is_room_member(target_room_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.room_participants rp
    where rp.room_id = target_room_id
      and rp.user_id = public.current_profile_id()
  );
$$;

create or replace function public.can_view_room(target_room_id text)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.rooms r
    where r.id = target_room_id
      and (
        (
          coalesce(r.entry_fee_usdt, 0) > 0
          and public.is_pro_member()
          and (
            public.is_admin()
            or r.host_id = public.current_profile_id()
            or public.is_room_member(r.id)
            or public.current_profile_id() = any(r.approved_user_ids)
            or r.lifecycle in ('WAITING_FOR_PLAYERS', 'PLAYERS_JOINING', 'READY_CHECK')
          )
        )
        or (
          coalesce(r.entry_fee_usdt, 0) = 0
          and (
            r.is_public = true
            or r.host_id = public.current_profile_id()
            or public.is_room_member(r.id)
            or public.is_admin()
          )
        )
      )
  );
$$;

-- Prevent non-admin browser clients from tampering with economy, rank, or status columns via PostgREST
create or replace function public.protect_profile_authoritative_fields()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.xp is distinct from old.xp
     or new.level is distinct from old.level
     or new.coins is distinct from old.coins
     or new.subscription is distinct from old.subscription
     or new.cosmetics_owned is distinct from old.cosmetics_owned
     or new.stats is distinct from old.stats
     or new.achievements is distinct from old.achievements
     or new.total_play_time_sec is distinct from old.total_play_time_sec
     or new.session_count is distinct from old.session_count
     or new.active_dates is distinct from old.active_dates
     or new.is_retained is distinct from old.is_retained
  then
    raise exception 'Protected profile fields can only be updated by server or administrator';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_profile_fields on public.profiles;
create trigger trg_protect_profile_fields
  before update on public.profiles
  for each row execute function public.protect_profile_authoritative_fields();

-- Prevent browser clients from mutating USDT wallet balances or active chain directly
create or replace function public.protect_usdt_wallet_balances()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.role() = 'service_role' or public.is_admin() then
    return new;
  end if;

  if new.balance_usdt is distinct from old.balance_usdt
     or new.total_received_usdt is distinct from old.total_received_usdt
     or new.total_sent_usdt is distinct from old.total_sent_usdt
     or new.active_chain is distinct from old.active_chain
     or new.owner_id is distinct from old.owner_id
  then
    raise exception 'USDT wallet balances and active chain can only be modified by server or administrator';
  end if;

  return new;
end;
$$;

drop trigger if exists trg_protect_usdt_wallet on public.usdt_wallets;
create trigger trg_protect_usdt_wallet
  before update on public.usdt_wallets
  for each row execute function public.protect_usdt_wallet_balances();

-- Public-safe views (strip PII & secrets for non-friend / public discovery)
create or replace view public.public_profiles with (security_barrier = true) as
  select
    id,
    username,
    is_guest,
    role,
    status,
    avatar_id,
    bio,
    country,
    platform,
    xp,
    level,
    equipped_frame,
    stats,
    achievements,
    online_status,
    created_at
  from public.profiles
  where status = 'active';

create or replace view public.public_games with (security_barrier = true) as
  select
    id,
    slug,
    title,
    tagline,
    description,
    category,
    min_players,
    max_players,
    cover_image,
    published,
    featured,
    source_type,
    supports_spectators,
    supports_bots,
    case
      when external_config is null then null
      else (external_config - 'webhookSecret')
    end as external_config,
    stats,
    created_at,
    updated_at
  from public.games
  where published = true;

-- ==========================================
-- 10. ROW LEVEL SECURITY (RLS) & POLICIES
-- ==========================================
alter table public.profiles enable row level security;
alter table public.user_credentials enable row level security;
alter table public.password_reset_tokens enable row level security;
alter table public.games enable row level security;
alter table public.tournaments enable row level security;
alter table public.tournament_participants enable row level security;
alter table public.tournament_matches enable row level security;
alter table public.rooms enable row level security;
alter table public.room_participants enable row level security;
alter table public.room_join_requests enable row level security;
alter table public.match_comments enable row level security;
alter table public.match_history enable row level security;
alter table public.friends enable row level security;
alter table public.room_invitations enable row level security;
alter table public.family_members enable row level security;
alter table public.chat_messages enable row level security;
alter table public.notifications enable row level security;
alter table public.admin_announcements enable row level security;
alter table public.moderation_reports enable row level security;
alter table public.payment_transactions enable row level security;
alter table public.usdt_wallets enable row level security;
alter table public.wallet_credentials enable row level security;
alter table public.usdt_transfers enable row level security;
alter table public.cms_pages enable row level security;
alter table public.site_settings enable row level security;
alter table public.admin_secrets enable row level security;

-- Profiles: owners, accepted friends, and admins can view full profile (email/country); public discovery uses public_profiles view
drop policy if exists "profiles_select_all" on public.profiles;
drop policy if exists "profiles_select_scoped" on public.profiles;
create policy "profiles_select_scoped" on public.profiles
  for select using (
    auth_user_id = auth.uid()
    or id = auth.uid()::text
    or public.is_admin()
    or exists (
      select 1 from public.friends f
      where f.status = 'accepted'
        and (
          (f.user_id = public.current_profile_id() and f.friend_id = profiles.id)
          or (f.friend_id = public.current_profile_id() and f.user_id = profiles.id)
        )
    )
  );

drop policy if exists "profiles_insert_self" on public.profiles;
create policy "profiles_insert_self" on public.profiles
  for insert with check (
    (auth_user_id = auth.uid() or id = auth.uid()::text)
    and role = 'player'
    and status = 'active'
    and subscription = 'free'
    and coins = 100
    and xp = 0
  );

drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin" on public.profiles
  for update using (auth_user_id = auth.uid() or id = auth.uid()::text or public.is_admin())
  with check (
    public.is_admin()
    or (
      (auth_user_id = auth.uid() or id = auth.uid()::text)
      and role = 'player'
    )
  );

-- Games: public reads use public_games view or direct admin; disallow anon reading raw external_config secrets directly
drop policy if exists "games_select_published" on public.games;
create policy "games_select_published" on public.games
  for select using (
    (published = true and source_type = 'builtin')
    or public.is_admin()
  );

drop policy if exists "games_admin_all" on public.games;
create policy "games_admin_all" on public.games
  for all using (public.is_admin()) with check (public.is_admin());

-- Tournaments: global visible to all; private visible to participants/admins
drop policy if exists "tournaments_select_visible" on public.tournaments;
create policy "tournaments_select_visible" on public.tournaments
  for select using (
    visibility = 'global'
    or public.is_admin()
    or exists (
      select 1 from public.tournament_participants tp
      where tp.tournament_id = tournaments.id
        and tp.user_id = public.current_profile_id()
    )
  );

drop policy if exists "tournaments_admin_all" on public.tournaments;
create policy "tournaments_admin_all" on public.tournaments
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "tournament_participants_select" on public.tournament_participants;
create policy "tournament_participants_select" on public.tournament_participants
  for select using (
    approval_status = 'approved'
    or user_id = public.current_profile_id()
    or public.is_admin()
  );

drop policy if exists "tournament_participants_insert_self" on public.tournament_participants;
create policy "tournament_participants_insert_self" on public.tournament_participants
  for insert with check (
    (user_id = public.current_profile_id() and approval_status = 'pending')
    or public.is_admin()
  );

drop policy if exists "tournament_participants_admin_update" on public.tournament_participants;
create policy "tournament_participants_admin_update" on public.tournament_participants
  for update using (public.is_admin());

drop policy if exists "tournament_matches_select" on public.tournament_matches;
create policy "tournament_matches_select" on public.tournament_matches
  for select using (
    public.is_admin()
    or exists (
      select 1 from public.tournaments t
      where t.id = tournament_matches.tournament_id
        and (
          t.visibility = 'global'
          or exists (
            select 1 from public.tournament_participants tp
            where tp.tournament_id = t.id
              and tp.user_id = public.current_profile_id()
          )
        )
    )
  );

drop policy if exists "tournament_matches_admin_all" on public.tournament_matches;
create policy "tournament_matches_admin_all" on public.tournament_matches
  for all using (public.is_admin()) with check (public.is_admin());

-- Rooms, Participants & Pro Join Requests (strict Pro-only access for paid rooms)
drop policy if exists "rooms_select_public_or_member" on public.rooms;
create policy "rooms_select_public_or_member" on public.rooms
  for select using (
    (
      coalesce(entry_fee_usdt, 0) > 0
      and public.is_pro_member()
      and (
        public.is_admin()
        or host_id = public.current_profile_id()
        or public.is_room_member(rooms.id)
        or public.current_profile_id() = any(approved_user_ids)
        or lifecycle in ('WAITING_FOR_PLAYERS', 'PLAYERS_JOINING', 'READY_CHECK')
      )
    )
    or (
      coalesce(entry_fee_usdt, 0) = 0
      and (
        is_public = true
        or host_id = public.current_profile_id()
        or public.is_room_member(rooms.id)
        or public.is_admin()
      )
    )
  );

drop policy if exists "rooms_insert_auth" on public.rooms;
create policy "rooms_insert_auth" on public.rooms
  for insert with check (
    (host_id = public.current_profile_id() or public.is_admin())
    and (coalesce(entry_fee_usdt, 0) = 0 or (is_public = false and public.is_pro_member()))
  );

drop policy if exists "rooms_update_host_or_admin" on public.rooms;
create policy "rooms_update_host_or_admin" on public.rooms
  for update using (host_id = public.current_profile_id() or public.is_admin());

drop policy if exists "rooms_delete_host_or_admin" on public.rooms;
create policy "rooms_delete_host_or_admin" on public.rooms
  for delete using (host_id = public.current_profile_id() or public.is_admin());

drop policy if exists "room_participants_select" on public.room_participants;
create policy "room_participants_select" on public.room_participants
  for select using (public.can_view_room(room_participants.room_id));

drop policy if exists "room_participants_manage_self" on public.room_participants;
create policy "room_participants_manage_self" on public.room_participants
  for all using (
    user_id = public.current_profile_id()
    or public.is_admin()
  )
  with check (
    user_id = public.current_profile_id()
    or public.is_admin()
  );

drop policy if exists "room_join_requests_select" on public.room_join_requests;
create policy "room_join_requests_select" on public.room_join_requests
  for select using (
    public.is_admin()
    or user_id = public.current_profile_id()
    or exists (
      select 1 from public.rooms r
      where r.id = room_join_requests.room_id
        and r.host_id = public.current_profile_id()
    )
  );

drop policy if exists "room_join_requests_insert_pro" on public.room_join_requests;
create policy "room_join_requests_insert_pro" on public.room_join_requests
  for insert with check (
    public.is_pro_member()
    and user_id = public.current_profile_id()
    and status = 'pending'
    and exists (
      select 1 from public.rooms r
      where r.id = room_join_requests.room_id
        and coalesce(r.entry_fee_usdt, 0) > 0
        and r.lifecycle in ('WAITING_FOR_PLAYERS', 'PLAYERS_JOINING', 'READY_CHECK')
    )
  );

drop policy if exists "room_join_requests_update_host_or_admin" on public.room_join_requests;
create policy "room_join_requests_update_host_or_admin" on public.room_join_requests
  for update using (
    public.is_admin()
    or exists (
      select 1 from public.rooms r
      where r.id = room_join_requests.room_id
        and r.host_id = public.current_profile_id()
    )
  );

-- Match Comments
drop policy if exists "match_comments_select" on public.match_comments;
create policy "match_comments_select" on public.match_comments
  for select using (public.can_view_room(match_comments.room_id));

drop policy if exists "match_comments_insert" on public.match_comments;
create policy "match_comments_insert" on public.match_comments
  for insert with check (
    public.is_admin()
    or (
      public.can_view_room(match_comments.room_id)
      and (
        not exists (
          select 1 from public.rooms r
          where r.id = match_comments.room_id
            and r.tournament_visibility = 'global'
        )
        or exists (
          select 1 from public.room_participants rp
          where rp.room_id = match_comments.room_id
            and rp.user_id = public.current_profile_id()
            and rp.is_spectator = false
        )
      )
    )
  );

-- Match History
drop policy if exists "match_history_select" on public.match_history;
create policy "match_history_select" on public.match_history
  for select using (true);

drop policy if exists "match_history_admin" on public.match_history;
create policy "match_history_admin" on public.match_history
  for all using (public.is_admin()) with check (public.is_admin());

-- Friends, Invitations & Family Zone
drop policy if exists "friends_member" on public.friends;
create policy "friends_member" on public.friends
  for all using (
    user_id = public.current_profile_id()
    or friend_id = public.current_profile_id()
    or public.is_admin()
  )
  with check (
    user_id = public.current_profile_id()
    or requester_id = public.current_profile_id()
    or public.is_admin()
  );

drop policy if exists "room_invitations_member" on public.room_invitations;
create policy "room_invitations_member" on public.room_invitations
  for all using (
    from_user_id = public.current_profile_id()
    or to_user_id = public.current_profile_id()
    or public.is_admin()
  )
  with check (
    from_user_id = public.current_profile_id()
    or public.is_admin()
  );

drop policy if exists "family_members_circle" on public.family_members;
create policy "family_members_circle" on public.family_members
  for all using (
    owner_user_id = public.current_profile_id()
    or member_user_id = public.current_profile_id()
    or exists (
      select 1 from public.profiles p
      where p.id = public.current_profile_id()
        and p.family_group_id = family_members.family_group_id
    )
    or public.is_admin()
  )
  with check (
    owner_user_id = public.current_profile_id()
    or public.is_admin()
  );

-- Notifications (strict audience & user-ownership isolation)
drop policy if exists "notifications_select_scoped" on public.notifications;
create policy "notifications_select_scoped" on public.notifications
  for select using (
    (audience = 'admin' and public.is_admin())
    or (
      audience = 'user'
      and (
        recipient_user_id = 'all'
        or recipient_user_id = public.current_profile_id()
      )
    )
  );

drop policy if exists "notifications_admin_manage" on public.notifications;
create policy "notifications_admin_manage" on public.notifications
  for all using (public.is_admin()) with check (public.is_admin());

-- Admin Announcements
drop policy if exists "admin_announcements_admin_all" on public.admin_announcements;
create policy "admin_announcements_admin_all" on public.admin_announcements
  for all using (public.is_admin()) with check (public.is_admin());

-- Chat Messages
drop policy if exists "chat_messages_select" on public.chat_messages;
create policy "chat_messages_select" on public.chat_messages
  for select using (
    channel = 'global'
    or public.is_room_member(chat_messages.channel)
    or exists (
      select 1 from public.profiles p
      where p.id = public.current_profile_id()
        and p.family_group_id is not null
        and chat_messages.channel = ('family:' || p.family_group_id)
    )
    or public.is_admin()
  );

drop policy if exists "chat_messages_insert_auth" on public.chat_messages;
create policy "chat_messages_insert_auth" on public.chat_messages
  for insert with check (sender_id = public.current_profile_id() or public.is_admin());

drop policy if exists "chat_messages_admin_delete" on public.chat_messages;
create policy "chat_messages_admin_delete" on public.chat_messages
  for delete using (public.is_admin());

-- Moderation Reports
drop policy if exists "reports_select_own_or_admin" on public.moderation_reports;
create policy "reports_select_own_or_admin" on public.moderation_reports
  for select using (reporter_id = public.current_profile_id() or public.is_admin());

drop policy if exists "reports_insert_auth" on public.moderation_reports;
create policy "reports_insert_auth" on public.moderation_reports
  for insert with check (reporter_id = public.current_profile_id() or public.is_admin());

drop policy if exists "reports_admin_update" on public.moderation_reports;
create policy "reports_admin_update" on public.moderation_reports
  for update using (public.is_admin());

-- Payment Transactions: user sees own & can only submit pending crypto payments; admins manage/approve/refund all
drop policy if exists "transactions_select_own_or_admin" on public.payment_transactions;
create policy "transactions_select_own_or_admin" on public.payment_transactions
  for select using (user_id = public.current_profile_id() or public.is_admin());

drop policy if exists "transactions_insert_pending_crypto" on public.payment_transactions;
create policy "transactions_insert_pending_crypto" on public.payment_transactions
  for insert with check (
    public.is_admin()
    or (
      user_id = public.current_profile_id()
      and payment_method = 'crypto'
      and status = 'pending'
      and tx_hash is not null
    )
  );

drop policy if exists "transactions_admin_all" on public.payment_transactions;
create policy "transactions_admin_all" on public.payment_transactions
  for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists "transactions_admin_delete" on public.payment_transactions;
create policy "transactions_admin_delete" on public.payment_transactions
  for delete using (public.is_admin());

-- USDT Wallets & Transfers RLS (strict owner/admin read, server/admin balance mutations)
drop policy if exists "usdt_wallets_select_own_or_admin" on public.usdt_wallets;
create policy "usdt_wallets_select_own_or_admin" on public.usdt_wallets
  for select using (owner_id = public.current_profile_id() or public.is_admin());

drop policy if exists "usdt_wallets_admin_all" on public.usdt_wallets;
create policy "usdt_wallets_admin_all" on public.usdt_wallets
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "usdt_transfers_select_scoped" on public.usdt_transfers;
create policy "usdt_transfers_select_scoped" on public.usdt_transfers
  for select using (
    from_owner_id = public.current_profile_id()
    or to_owner_id = public.current_profile_id()
    or public.is_admin()
  );

drop policy if exists "usdt_transfers_admin_all" on public.usdt_transfers;
create policy "usdt_transfers_admin_all" on public.usdt_transfers
  for all using (public.is_admin()) with check (public.is_admin());

-- CMS & Public Site Settings
drop policy if exists "cms_pages_select_published" on public.cms_pages;
create policy "cms_pages_select_published" on public.cms_pages
  for select using (published = true or public.is_admin());

drop policy if exists "cms_pages_admin_all" on public.cms_pages;
create policy "cms_pages_admin_all" on public.cms_pages
  for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "site_settings_select_all" on public.site_settings;
create policy "site_settings_select_all" on public.site_settings
  for select using (true);

drop policy if exists "site_settings_admin_all" on public.site_settings;
create policy "site_settings_admin_all" on public.site_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- ==========================================
-- 10B. ADMIN TEAM & NEVER-LOSE PROTECTION
-- ==========================================
create table if not exists public.admin_team_members (
  id text primary key default gen_random_uuid()::text,
  user_id text,
  email text,
  phone text,
  label text,
  never_lose boolean not null default true,
  created_by text references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint admin_team_members_identifier_required check (
    nullif(trim(coalesce(user_id, '')), '') is not null
    or nullif(trim(coalesce(email, '')), '') is not null
    or nullif(trim(coalesce(phone, '')), '') is not null
  )
);

create index if not exists idx_admin_team_user_id on public.admin_team_members (lower(user_id)) where user_id is not null;
create index if not exists idx_admin_team_email on public.admin_team_members (lower(email)) where email is not null;
create index if not exists idx_admin_team_phone on public.admin_team_members (phone) where phone is not null;

alter table public.admin_team_members enable row level security;

drop policy if exists "admin_team_members_admin_all" on public.admin_team_members;
create policy "admin_team_members_admin_all" on public.admin_team_members
  for all using (public.is_admin()) with check (public.is_admin());

-- ==========================================
-- 10C. SERVER SESSIONS (SERVICE_ROLE ONLY)
-- ==========================================
create table if not exists public.server_sessions (
  token text primary key,
  user_id text not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create index if not exists idx_server_sessions_user on public.server_sessions (user_id);
create index if not exists idx_server_sessions_expires on public.server_sessions (expires_at);

alter table public.server_sessions enable row level security;

-- Seed singleton public settings row safely
insert into public.site_settings (id) values (1) on conflict (id) do nothing;

-- ==========================================
-- 11. SUPABASE REALTIME PUBLICATION (IDEMPOTENT)
-- ==========================================
do $$
declare
  tbl text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach tbl in array array[
      'rooms',
      'room_participants',
      'room_join_requests',
      'tournament_matches',
      'match_comments',
      'chat_messages',
      'notifications',
      'payment_transactions',
      'usdt_wallets',
      'usdt_transfers',
      'site_settings'
    ] loop
      if not exists (
        select 1 from pg_publication_tables
        where pubname = 'supabase_realtime'
          and schemaname = 'public'
          and tablename = tbl
      ) then
        execute format('alter publication supabase_realtime add table public.%I', tbl);
      end if;
    end loop;
  end if;
end $$;
