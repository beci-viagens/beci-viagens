# ✈️ Passagens baratas em milhas

Busca a cada 15 minutos passagens **em milhas** saindo do Brasil (Smiles, Azul, American, United, Aeroplan, Flying Blue...), manda **alerta num grupo de WhatsApp**, mostra o **valor em R$ pelo milheiro médio do balcão** e publica um **painel web** com filtros.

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
2. Em *Settings → Variables*, adicione o secret `SEATS_AERO_KEY`.
3. Copie o endereço do worker (algo como `https://xxx.workers.dev`) e cole em `const WORKER = ""` no arquivo `docs/index.html`.
