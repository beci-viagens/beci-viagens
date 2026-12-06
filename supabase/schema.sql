-- Beci Viagens: contas e pedidos. Cole tudo em Supabase → SQL Editor → Run.

create table if not exists perfis (
  id uuid primary key references auth.users on delete cascade,
  email text, nome text, telefone text,
  papel text not null default 'cliente' check (papel in ('cliente','admin')),
  criado_em timestamptz default now()
);

create table if not exists pedidos (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references perfis(id) on delete cascade,
  oferta jsonb, nome text, telefone text,
  adultos int default 1, criancas int default 0, bebes int default 0,
  data_ida date, data_volta date, flexivel boolean default false,
  classe text, bagagem text, obs text,
  status text not null default 'novo',
  criado_em timestamptz default now()
);

-- Cria o perfil automaticamente no cadastro
-- E-mails dos donos: quem se cadastrar com um destes e-mails já entra como dono (admin).
create table if not exists donos (email text primary key);
alter table donos enable row level security;  -- sem políticas: o site não lê
-- insert into donos (email) values ('email-do-dono@exemplo.com');   ← coloque o seu e-mail e rode

create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, email, nome, telefone, papel)
  values (new.id, new.email, new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'telefone',
          case when exists (select 1 from donos where lower(email) = lower(new.email)) then 'admin' else 'cliente' end);
  return new;
end $$;
drop trigger if exists ao_cadastrar on auth.users;
create trigger ao_cadastrar after insert on auth.users for each row execute function public.novo_usuario();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfis where id = auth.uid() and papel = 'admin')
$$;

-- Segurança: cliente vê só o que é dele; o dono (admin) vê tudo.
alter table perfis enable row level security;
alter table pedidos enable row level security;

drop policy if exists perfis_ler on perfis;
create policy perfis_ler on perfis for select using (id = auth.uid() or is_admin());
drop policy if exists perfis_admin on perfis;
create policy perfis_admin on perfis for update using (is_admin());

drop policy if exists pedidos_ler on pedidos;
create policy pedidos_ler on pedidos for select using (user_id = auth.uid() or is_admin());
drop policy if exists pedidos_criar on pedidos;
create policy pedidos_criar on pedidos for insert with check (user_id = auth.uid());
drop policy if exists pedidos_admin on pedidos;
create policy pedidos_admin on pedidos for update using (is_admin());

-- Depois de criar SUA conta no site, rode esta linha com o seu e-mail para virar dono:
-- update perfis set papel = 'admin' where email = 'seu-email@exemplo.com';

-- Dados internos do robô (milhas, programas, milheiro, custos). Só o dono lê.
-- O robô grava usando a chave "service_role" (secret SUPABASE_SERVICE_KEY no GitHub).
create table if not exists interno (id int primary key, dados jsonb, atualizado timestamptz);
alter table interno enable row level security;
drop policy if exists interno_admin on interno;
create policy interno_admin on interno for select using (is_admin());

-- Cotação por pedido (preço definido pelo dono em cada caso). Serve também de histórico para a sugestão de preço.
alter table pedidos add column if not exists custo numeric;         -- custo total do pedido (milhas + taxas)
alter table pedidos add column if not exists preco_final numeric;   -- preço total cotado ao cliente
alter table pedidos add column if not exists programa text;         -- programa usado para emitir
alter table pedidos add column if not exists cotado_em timestamptz;
alter table pedidos add column if not exists conferido boolean default false;  -- dono conferiu no programa antes de enviar

-- Dados para emissão (titular e passageiros) — 2026-12
alter table perfis add column if not exists nascimento date;
alter table perfis add column if not exists cpf text;
alter table perfis add column if not exists rg text;
alter table pedidos add column if not exists passageiros jsonb;
create or replace function public.novo_usuario() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, email, nome, telefone, nascimento, cpf, rg, papel)
  values (new.id, new.email, new.raw_user_meta_data->>'nome', new.raw_user_meta_data->>'telefone',
          nullif(new.raw_user_meta_data->>'nascimento', '')::date, new.raw_user_meta_data->>'cpf', new.raw_user_meta_data->>'rg',
          case when exists (select 1 from donos where lower(email) = lower(new.email)) then 'admin' else 'cliente' end);
  return new;
end $$;

-- Pagamento confirmado (gravado pelo servidor da Beci quando a InfinitePay confirma)
alter table pedidos add column if not exists pago_valor numeric;
alter table pedidos add column if not exists pago_metodo text;
alter table pedidos add column if not exists pago_parcelas int;
alter table pedidos add column if not exists pago_em timestamptz;

-- Segurança (2026-12): cliente só cria pedido "novo" sem pagamento/cotação; funções internas fechadas
drop policy if exists pedidos_criar on pedidos;
create policy pedidos_criar on pedidos for insert with check (
  user_id = auth.uid() and status = 'novo' and pago_em is null and pago_valor is null
  and custo is null and preco_final is null and coalesce(conferido, false) = false);
revoke execute on function public.novo_usuario() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.novo_usuario() to supabase_auth_admin;
