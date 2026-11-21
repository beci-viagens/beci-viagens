-- Beci Viagens: WhatsApp automático a cada cadastro e a cada pedido.
-- Rode DEPOIS do schema.sql, em Supabase → SQL Editor → Run.
-- Usa a Z-API (a mesma dos alertas). As credenciais ficam numa tabela que o site não consegue ler.

create extension if not exists pg_net;

create table if not exists config_whatsapp (
  id int primary key default 1 check (id = 1),
  zapi_instancia text, zapi_token text, zapi_client_token text,
  numero_beci text,                     -- quem recebe os avisos, ex.: 5511999998888
  boas_vindas boolean default true,     -- manda também uma mensagem de boas-vindas ao cliente
  aviso_pedido boolean default true     -- avisa a Beci a cada pedido novo
);
alter table config_whatsapp enable row level security;  -- sem políticas: ninguém lê pelo site

-- Deixa só os dígitos e coloca 55 quando o número vier sem DDI
create or replace function public.so_digitos(t text) returns text language sql immutable as $$
  select case when length(regexp_replace(coalesce(t, ''), '\D', '', 'g')) between 10 and 11
              then '55' || regexp_replace(t, '\D', '', 'g')
              else regexp_replace(coalesce(t, ''), '\D', '', 'g') end
$$;

create or replace function public.enviar_whatsapp(numero text, texto text) returns void
language plpgsql security definer set search_path = public as $$
declare c config_whatsapp;
begin
  select * into c from config_whatsapp where id = 1;
  if c.zapi_instancia is null or coalesce(numero, '') = '' then return; end if;
  perform net.http_post(
    url     := 'https://api.z-api.io/instances/' || c.zapi_instancia || '/token/' || c.zapi_token || '/send-text',
    body    := jsonb_build_object('phone', so_digitos(numero), 'message', texto),
    headers := jsonb_build_object('Content-Type', 'application/json', 'Client-Token', coalesce(c.zapi_client_token, ''))
  );
end $$;
revoke execute on function public.enviar_whatsapp(text, text) from public, anon, authenticated;

-- Novo cadastro: avisa a Beci e dá boas-vindas ao cliente
create or replace function public.ao_novo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
declare c config_whatsapp;
begin
  select * into c from config_whatsapp where id = 1;
  perform enviar_whatsapp(c.numero_beci,
    '🆕 *Novo cadastro no site*' || chr(10) || chr(10) ||
    '👤 ' || coalesce(new.nome, '—') || chr(10) ||
    '📱 ' || coalesce(new.telefone, '—') || chr(10) ||
    '✉️ ' || coalesce(new.email, '—') || chr(10) || chr(10) ||
    'Chamar: https://wa.me/' || so_digitos(new.telefone));
  if coalesce(c.boas_vindas, true) and new.papel = 'cliente' then
    perform enviar_whatsapp(new.telefone,
      'Olá, ' || split_part(coalesce(new.nome, ''), ' ', 1) || '! 👋 Seja bem-vindo(a) à *Beci Viagens*.' || chr(10) || chr(10) ||
      'Seu cadastro está feito. Quando gostar de uma oferta no site, é só clicar em "Quero esta oferta" que a gente cuida do resto. ✈️');
  end if;
  return new;
end $$;
drop trigger if exists whatsapp_cadastro on perfis;
create trigger whatsapp_cadastro after insert on perfis for each row execute function public.ao_novo_perfil();

-- Novo pedido: avisa a Beci com o resumo
create or replace function public.ao_novo_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare c config_whatsapp;
begin
  select * into c from config_whatsapp where id = 1;
  if coalesce(c.aviso_pedido, true) then
    perform enviar_whatsapp(c.numero_beci,
      '🧾 *Pedido nº ' || new.id || '*' || chr(10) || chr(10) ||
      '✈️ ' || coalesce(new.oferta->>'origem', '?') || ' → ' || coalesce(new.oferta->>'destino', '?') || chr(10) ||
      coalesce(new.oferta->>'resumo', '') || chr(10) ||
      '👤 ' || coalesce(new.nome, '—') || ' · 📱 ' || coalesce(new.telefone, '—') || chr(10) ||
      '👨‍👩‍👧 ' || new.adultos || ' adulto(s), ' || new.criancas || ' criança(s), ' || new.bebes || ' bebê(s)' || chr(10) ||
      '📅 Ida ' || coalesce(to_char(new.data_ida, 'DD/MM/YYYY'), '—') ||
        coalesce(' · Volta ' || to_char(new.data_volta, 'DD/MM/YYYY'), ' · só ida') ||
        case when new.flexivel then ' (flexível)' else '' end || chr(10) ||
      '💺 ' || coalesce(new.classe, '') || ' · 🧳 ' || coalesce(new.bagagem, '') ||
      case when coalesce(new.obs, '') <> '' then chr(10) || '📝 ' || new.obs else '' end || chr(10) || chr(10) ||
      'Chamar: https://wa.me/' || so_digitos(new.telefone));
  end if;
  return new;
end $$;
drop trigger if exists whatsapp_pedido on pedidos;
create trigger whatsapp_pedido after insert on pedidos for each row execute function public.ao_novo_pedido();

-- PREENCHA com seus dados da Z-API e o número que recebe os avisos, e rode esta parte:
-- insert into config_whatsapp (id, zapi_instancia, zapi_token, zapi_client_token, numero_beci)
-- values (1, 'SUA_INSTANCIA', 'SEU_TOKEN', 'SEU_CLIENT_TOKEN', '5511999998888')
-- on conflict (id) do update set zapi_instancia = excluded.zapi_instancia, zapi_token = excluded.zapi_token,
--   zapi_client_token = excluded.zapi_client_token, numero_beci = excluded.numero_beci;
