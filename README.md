# ✈️ Passagens baratas em milhas

Busca a cada 30 minutos passagens **em milhas** saindo do Brasil (Smiles, Azul, American, United, Aeroplan, Flying Blue...), manda **alerta num grupo de WhatsApp**, mostra o **valor em R$ pelo milheiro médio do balcão** e publica um **painel web** com filtros.

## Como ligar (uns 10 minutos)
1. **Chave de milhas:** assine o Seats.aero Pro (cerca de US$ 10 por mês) em seats.aero. Depois vá em *Settings → API* e copie a chave.
2. **WhatsApp (grupo):** a API oficial do WhatsApp não envia para grupos, então use a **Z-API** (z-api.io, serviço brasileiro pago, com teste grátis). Crie uma instância, leia o QR Code com o WhatsApp que está no grupo e copie *ID da instância*, *Token* e *Client-Token*. O ID do grupo (algo como `120363...-group`) aparece na lista de chats da Z-API.
   - Alternativa grátis: **Evolution API**, que você mesmo hospeda (secrets `EVOLUTION_URL`, `EVOLUTION_INSTANCIA`, `EVOLUTION_KEY`).
3. **GitHub:** crie um repositório e envie esta pasta. Em *Settings → Secrets → Actions*, crie `SEATS_AERO_KEY`, `WHATSAPP_GRUPO`, `ZAPI_INSTANCIA`, `ZAPI_TOKEN` e `ZAPI_CLIENT_TOKEN`.
4. **Painel:** em *Settings → Pages*, escolha a branch `main`, pasta `/docs`.
5. Em *Actions*, rode "Alertas de passagens em milhas" uma vez para testar.

**Milheiro automático:** cole o link da página de cotações do Balcão de Milhas em `balcao_url` no `config.toml` (ou no secret `BALCAO_URL`). A cada execução o robô lê a página e atualiza o milheiro de cada programa: Smiles, LATAM Pass, Azul, Azul pelo Mundo, Iberia, TAP, Qatar, Delta e outros. Se a leitura falhar, ele usa os valores reserva de `[milheiro]`. Resgates da Azul em companhias parceiras usam o milheiro "Azul pelo Mundo". Ali também ficam os limites em R$ por região, os aeroportos e os programas.
Para testar no computador sem chave: `python passagens.py --demo`

## Aba "Buscar": fale e o app acha
Fale no microfone 🎤 ou escreva, por exemplo: *"Tabitha, São Paulo para Belém dia 15 de dezembro de manhã"*.
O app entende a origem, o destino, a data, o horário ("de manhã", "depois das 14h", "às 10h"), o número de pessoas, se o voo é "direto" e se a classe é "executiva".
Ele mostra cada voo com número, horário, milhas, programa e valor em R$ (calculado pelo milheiro), do mais barato ao mais caro.

Para ligar (grátis, uns 5 minutos):
1. Crie uma conta em cloudflare.com, vá em *Workers → Create*, cole o conteúdo de `worker/worker.js` e clique em *Deploy*.
2. Em *Settings → Variables*, adicione `SEATS_AERO_KEY` (secreta), `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SITE` (o endereço do seu site). O worker só responde para a conta de dono.
3. Copie o endereço do worker (algo como `https://xxx.workers.dev`) e cole em `const WORKER = ""` no arquivo `docs/index.html`.

## Contas (cliente e dono) e pedidos pelo WhatsApp
- **Cliente:** cria a conta (nome, WhatsApp, e-mail e senha), clica em uma oferta, preenche o pedido (pessoas, datas, classe, bagagem, observações) e envia. O pedido fica salvo, e o WhatsApp da Beci abre com a mensagem pronta. O cliente acompanha tudo na aba "Meus pedidos".
- **Dono:** a aba "Painel" mostra todos os pedidos, permite mudar o status (Novo, Em cotação, Cotação enviada, Fechado, Perdido) e tem um botão para chamar o cliente no WhatsApp.

Para ligar (grátis, uns 10 minutos):
1. Crie um projeto em supabase.com. Em *SQL Editor*, cole e rode o arquivo `supabase/schema.sql`.
2. Em *Project Settings → API*, copie a *Project URL* e a chave *anon public* para o arquivo `docs/config.js`. Coloque ali também o WhatsApp da Beci, em `whatsapp` (ex.: `5511999998888`).
3. Em *Authentication → URL Configuration*, coloque o endereço do seu site.
4. Crie sua conta no site e rode no *SQL Editor*: `update perfis set papel = 'admin' where email = 'seu-email';`. Pronto: você vira dono.

Sem o Supabase configurado, o site funciona em **modo demonstração**: as contas ficam só no navegador. Um e-mail que começa com "admin" vira dono.

## O que o cliente vê × o que só o dono vê
- **Público (site e grupo de clientes no WhatsApp):** destino, data, voo direto ou com conexão, e o **preço de venda** (custo + `margem_percentual` do `config.toml`). Nada de milhas, programas ou milheiro, nem no arquivo `docs/ofertas.json`.
- **Dono (logado como admin):** em cada oferta aparecem milhas, programa, custo e lucro, além do milheiro do dia. A aba Buscar (que mostra voos em milhas) é só do dono. No Painel, cada pedido mostra o custo real.
- Os dados internos ficam na tabela `interno` do Supabase, que só o dono consegue ler. Configure no GitHub os secrets `SUPABASE_URL` e `SUPABASE_SERVICE_KEY` (a chave *service_role*, que nunca vai no site).
- **Alerta interno opcional:** com o secret `WHATSAPP_INTERNO` (seu número ou um grupo só seu), você recebe as mesmas promoções com milhas, custo e lucro.
- **Repositório privado:** o código mostra como o robô funciona. Por isso, recomendo deixar o repositório do GitHub **privado** e publicar o site pelo Cloudflare Pages, que aceita repositório privado de graça.

## WhatsApp automático a cada cadastro e pedido
Quando alguém se cadastra no site, chegam duas mensagens sozinhas, enviadas pelo banco de dados via Z-API, sem o cliente clicar em nada:
- **Para a Beci:** "🆕 Novo cadastro", com nome, WhatsApp, e-mail e um link para chamar o cliente.
- **Para o cliente:** uma mensagem de boas-vindas da Beci Viagens. Dá para desligar com `boas_vindas = false`.

A cada **pedido novo**, a Beci também recebe automaticamente o resumo completo (rota, pessoas, datas, classe, bagagem, observações).

Para ligar: depois do `schema.sql`, rode `supabase/whatsapp.sql` no *SQL Editor* do Supabase. No fim do arquivo, preencha os dados da Z-API e o número da Beci. As credenciais ficam numa tabela que o site não consegue ler.

## Cotação por cliente e preço que aprende
- No **Painel**, cada pedido tem uma área de cotação: **custo total** (já vem preenchido pelo robô e pode ser editado), **preço final** daquele cliente, **margem e lucro na hora**, além do botão **"Enviar cotação ao cliente"** pelo WhatsApp.
- A **sugestão de preço** aprende com o seu histórico. Ela olha as cotações **fechadas** e **perdidas** parecidas e dá mais peso ao mesmo cliente (3), à mesma rota (2), à mesma região (1) e à mesma companhia (1). Se você perdeu vendas parecidas com margem menor, a sugestão baixa. O motivo e o nível de confiança aparecem ao lado.
- O preço das ofertas no site continua sendo o "a partir de", com a `margem_percentual` padrão.

## Conta do dono
- **Site real:** no Supabase, rode `insert into donos (email) values ('seu-email');` e depois **cadastre-se no site com esse e-mail**. A conta já nasce como dono.
- **Demonstração:** entre com **dono@beciviagens.com.br** e a senha **beci2026**.
