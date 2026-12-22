-- Execute no SQL Editor depois de schema.sql e antes de publicar a função "billing".
-- RLS ligado e nenhuma política: o navegador não lê nem grava. Só a função, com a chave secreta.
create table if not exists public.subscriptions (
  preapproval_id text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('pending', 'authorized', 'paused', 'cancelled')),
  amount_cents integer not null check (amount_cents > 0),
  terms_version text not null,
  accepted_at timestamptz not null,
  start_at timestamptz,
  authorized_at timestamptz,
  next_payment_at timestamptz,
  first_payment_id text,
  first_payment_at timestamptz,
  paid_until timestamptz,
  withdrawn_at timestamptz,
  synced_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists subscriptions_user_idx on public.subscriptions (user_id);
alter table public.subscriptions enable row level security;
revoke all on public.subscriptions from anon, authenticated;
grant select, insert, update, delete on public.subscriptions to service_role;

-- Acesso sem cobrança (você, família, testes). Exemplo, trocando o e-mail:
-- insert into public.courtesy_access (user_id, until)
--   select id, '2027-12-31' from auth.users where email = 'pessoa@exemplo.com';
create table if not exists public.courtesy_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  until timestamptz not null
);
alter table public.courtesy_access enable row level security;
revoke all on public.courtesy_access from anon, authenticated;
grant select, insert, update, delete on public.courtesy_access to service_role;
