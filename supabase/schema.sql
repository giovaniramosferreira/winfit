-- Execute no SQL Editor do projeto Supabase antes de publicar.
create table if not exists public.user_state (
  id uuid primary key references auth.users(id) on delete cascade,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.user_state enable row level security;
drop policy if exists "Users manage their own training state" on public.user_state;
create policy "Users manage their own training state" on public.user_state
  for all to authenticated using (auth.uid() = id) with check (auth.uid() = id);
-- Projetos novos do Supabase não dão estas permissões sozinhos; sem elas o login funciona, mas nada é salvo.
revoke all on public.user_state from anon;
grant select, insert, update, delete on public.user_state to authenticated;
