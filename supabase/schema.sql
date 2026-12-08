create extension if not exists pgcrypto with schema extensions;

-- 1. Tabel profil akun terdaftar (tanpa password)
create table if not exists public.elibrary_users (
  id text primary key,
  username text not null unique,
  name text not null,
  auth_json jsonb not null,
  profile_json jsonb not null,
  created_at timestamptz not null default now()
);

-- 2. Tabel kredensial terpisah (terkunci penuh dari akses baca browser)
create table if not exists public.elibrary_user_credentials (
  user_id text primary key references public.elibrary_users(id) on delete cascade,
  password_hash text not null,
  created_at timestamptz not null default now()
);

-- 3. Tabel riwayat rating buku (RL feedback)
create table if not exists public.elibrary_rl_feedback (
  id bigint generated always as identity primary key,
  user_id text not null,
  competency_id text not null,
  competency_name text not null,
  book_id text not null,
  book_title text not null,
  rating smallint not null check (rating between 1 and 5),
  reward numeric(4,2) not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_elibrary_users_created_at
  on public.elibrary_users (created_at desc);

create index if not exists idx_elibrary_rl_feedback_created_at
  on public.elibrary_rl_feedback (created_at desc);

create index if not exists idx_elibrary_rl_feedback_user_id
  on public.elibrary_rl_feedback (user_id, created_at desc);

-- Aktifkan RLS di semua tabel
alter table public.elibrary_users enable row level security;
alter table public.elibrary_user_credentials enable row level security;
alter table public.elibrary_rl_feedback enable row level security;

-- Policy tabel profil
drop policy if exists "elibrary_users_select" on public.elibrary_users;
create policy "elibrary_users_select"
  on public.elibrary_users for select
  to anon, authenticated
  using (true);

drop policy if exists "elibrary_users_delete" on public.elibrary_users;
create policy "elibrary_users_delete"
  on public.elibrary_users for delete
  to anon, authenticated
  using (true);

-- Policy tabel rating buku
drop policy if exists "elibrary_rl_feedback_select" on public.elibrary_rl_feedback;
create policy "elibrary_rl_feedback_select"
  on public.elibrary_rl_feedback for select
  to anon, authenticated
  using (true);

drop policy if exists "elibrary_rl_feedback_insert" on public.elibrary_rl_feedback;
create policy "elibrary_rl_feedback_insert"
  on public.elibrary_rl_feedback for insert
  to anon, authenticated
  with check (rating between 1 and 5);

drop policy if exists "elibrary_rl_feedback_delete" on public.elibrary_rl_feedback;
create policy "elibrary_rl_feedback_delete"
  on public.elibrary_rl_feedback for delete
  to anon, authenticated
  using (true);

-- Fungsi RPC Registrasi (hash password pakai bcrypt di server)
create or replace function public.register_elibrary_user(
  p_id text,
  p_username text,
  p_name text,
  p_password text,
  p_auth_json jsonb,
  p_profile_json jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uname text := lower(trim(p_username));
begin
  if length(v_uname) < 3 then
    raise exception 'Username minimal 3 karakter.';
  end if;
  if length(coalesce(p_password, '')) < 4 then
    raise exception 'Password minimal 4 karakter.';
  end if;

  insert into public.elibrary_users (id, username, name, auth_json, profile_json)
  values (p_id, v_uname, trim(p_name), p_auth_json, p_profile_json);

  insert into public.elibrary_user_credentials (user_id, password_hash)
  values (p_id, extensions.crypt(p_password, extensions.gen_salt('bf')));

  return jsonb_build_object(
    'id', p_id,
    'username', v_uname,
    'auth_json', p_auth_json,
    'profile_json', p_profile_json
  );
end;
$$;

-- Fungsi RPC Login (verifikasi bcrypt di server tanpa membuka hash)
create or replace function public.login_elibrary_user(
  p_username text,
  p_password text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uname text := lower(trim(p_username));
  v_user record;
  v_hash text;
begin
  select u.id, u.auth_json, u.profile_json, c.password_hash
    into v_user
  from public.elibrary_users u
  join public.elibrary_user_credentials c on c.user_id = u.id
  where u.username = v_uname
  limit 1;

  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;

  v_hash := v_user.password_hash;
  if extensions.crypt(coalesce(p_password, ''), v_hash) <> v_hash then
    return jsonb_build_object('status', 'invalid_password');
  end if;

  return jsonb_build_object(
    'status', 'ok',
    'auth_json', v_user.auth_json,
    'profile_json', v_user.profile_json
  );
end;
$$;

grant usage on schema public to anon, authenticated;
grant select, delete on public.elibrary_users to anon, authenticated;
grant select, insert, delete on public.elibrary_rl_feedback to anon, authenticated;
grant usage, select on sequence public.elibrary_rl_feedback_id_seq to anon, authenticated;
grant execute on function public.register_elibrary_user(text, text, text, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.login_elibrary_user(text, text) to anon, authenticated;
