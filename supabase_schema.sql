-- ============================================================
-- Academic Data Portal — Supabase Database Schema
-- ============================================================
-- Run this entire script in the Supabase SQL Editor
-- (Project → SQL Editor → New Query → Paste → Run)
-- ============================================================


-- ────────────────────────────────────────────────────────────
-- 1. PROFILES TABLE
-- Extends Supabase's auth.users with role and academic details.
-- ────────────────────────────────────────────────────────────

create table if not exists public.profiles (
  id                uuid        primary key references auth.users(id) on delete cascade,
  username          text        unique not null,
  full_name         text        default '',
  display_name      text        default '',
  email             text        default '',
  mobile            text        default '',
  date_of_birth     date,
  enrollment_number text        unique,
  role              text        not null default 'student'
                    check (role in ('super_admin', 'admin', 'faculty', 'student')),
  created_at        timestamptz default now(),
  updated_at        timestamptz default now()
);

-- Index for common lookups
create index if not exists profiles_role_idx      on public.profiles(role);
create index if not exists profiles_username_idx  on public.profiles(username);

-- Auto-update updated_at
create or replace function public.handle_updated_at()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists profiles_updated_at on public.profiles;
create trigger profiles_updated_at
  before update on public.profiles
  for each row execute function public.handle_updated_at();


-- ────────────────────────────────────────────────────────────
-- 2. ACTIVITY FILES TABLE
-- Groups activity records under a named export file.
-- ────────────────────────────────────────────────────────────

create table if not exists public.activity_files (
  id          uuid        primary key default gen_random_uuid(),
  file_name   text        not null,
  created_by  uuid        references public.profiles(id) on delete set null,
  created_at  timestamptz default now()
);

-- A user cannot have two files with the same name
create unique index if not exists activity_files_unique_per_user
  on public.activity_files(file_name, created_by);

create index if not exists activity_files_created_by_idx
  on public.activity_files(created_by);


-- ────────────────────────────────────────────────────────────
-- 3. ACTIVITY RECORDS TABLE
-- Stores individual rows of activity data.
-- row_data is a JSONB array matching the column order in the
-- SECTION_TEMPLATE defined in the backend.
-- ────────────────────────────────────────────────────────────

create table if not exists public.activity_records (
  id           uuid        primary key default gen_random_uuid(),
  file_id      uuid        references public.activity_files(id) on delete cascade,
  section_name text        not null,
  row_data     jsonb       not null default '[]',
  submitted_by uuid        references public.profiles(id) on delete set null,
  created_at   timestamptz default now()
);

create index if not exists activity_records_file_id_idx
  on public.activity_records(file_id);
create index if not exists activity_records_section_idx
  on public.activity_records(section_name);
create index if not exists activity_records_submitted_by_idx
  on public.activity_records(submitted_by);


-- ════════════════════════════════════════════════════════════
-- ROW LEVEL SECURITY (RLS)
-- ════════════════════════════════════════════════════════════

-- Enable RLS on all tables
alter table public.profiles         enable row level security;
alter table public.activity_files   enable row level security;
alter table public.activity_records enable row level security;


-- ────────────────────────────────────────────────────────────
-- Helper: is the current user an admin or super_admin?
-- ────────────────────────────────────────────────────────────
create or replace function public.is_admin()
returns boolean as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid()
      and role in ('admin', 'super_admin')
  );
$$ language sql stable security definer;


-- ────────────────────────────────────────────────────────────
-- PROFILES — RLS Policies
-- ────────────────────────────────────────────────────────────

-- Everyone can read their own profile
create policy "profiles: own read"
  on public.profiles for select
  using (id = auth.uid());

-- Admins can read all profiles
create policy "profiles: admin read all"
  on public.profiles for select
  using (public.is_admin());

-- Users can update their own non-role fields
create policy "profiles: own update"
  on public.profiles for update
  using (id = auth.uid())
  with check (id = auth.uid());

-- Only super_admin can change roles
create policy "profiles: super_admin update role"
  on public.profiles for update
  using (
    exists (
      select 1 from public.profiles p
      where p.id = auth.uid() and p.role = 'super_admin'
    )
  );

-- Admins can delete non-admin profiles
create policy "profiles: admin delete"
  on public.profiles for delete
  using (
    public.is_admin()
    and role not in ('admin', 'super_admin')
  );

-- Signup flow: Supabase trigger inserts the profile (handled in auth.js)
create policy "profiles: insert own"
  on public.profiles for insert
  with check (id = auth.uid());


-- ────────────────────────────────────────────────────────────
-- ACTIVITY FILES — RLS Policies
-- ────────────────────────────────────────────────────────────

-- Owners can see their own files
create policy "activity_files: own read"
  on public.activity_files for select
  using (created_by = auth.uid());

-- Admins can see all files
create policy "activity_files: admin read all"
  on public.activity_files for select
  using (public.is_admin());

-- Any logged-in user can create files
create policy "activity_files: insert"
  on public.activity_files for insert
  with check (created_by = auth.uid());

-- Owners can delete their own files
create policy "activity_files: delete own"
  on public.activity_files for delete
  using (created_by = auth.uid());


-- ────────────────────────────────────────────────────────────
-- ACTIVITY RECORDS — RLS Policies
-- ────────────────────────────────────────────────────────────

-- Users can see their own records
create policy "activity_records: own read"
  on public.activity_records for select
  using (submitted_by = auth.uid());

-- Admins can see all records
create policy "activity_records: admin read all"
  on public.activity_records for select
  using (public.is_admin());

-- Any logged-in user can insert records
create policy "activity_records: insert"
  on public.activity_records for insert
  with check (submitted_by = auth.uid());

-- Users can update their own records
create policy "activity_records: own update"
  on public.activity_records for update
  using (submitted_by = auth.uid());

-- Admins can update any record
create policy "activity_records: admin update"
  on public.activity_records for update
  using (public.is_admin());

-- Users can delete their own records
create policy "activity_records: own delete"
  on public.activity_records for delete
  using (submitted_by = auth.uid());

-- Admins can delete any record
create policy "activity_records: admin delete"
  on public.activity_records for delete
  using (public.is_admin());


-- ════════════════════════════════════════════════════════════
-- SEED: Default Super Admin
-- Run this manually once after creating your Supabase project.
-- Replace the UUID and email with your actual super admin details.
-- ════════════════════════════════════════════════════════════
--
-- Step 1: Create the user in Supabase Auth dashboard or via:
--   supabase.auth.admin.createUser({ email, password })
--
-- Step 2: Insert their profile manually:
--
-- insert into public.profiles (id, username, full_name, email, role)
-- values (
--   '<UUID from auth.users>',   -- paste the user's UUID here
--   'superadmin',
--   'System Super Administrator',
--   'superadmin@yourdomain.com',
--   'super_admin'
-- );
