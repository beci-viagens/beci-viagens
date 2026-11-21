# ✈️ Passagens baratas em milhas

Busca a cada 4 horas passagens **em milhas** saindo do Brasil (Smiles, Azul, American, United, Aeroplan, Flying Blue...), manda **alerta num grupo de WhatsApp**, mostra o **valor em R$ pelo milheiro médio do balcão** e publica um **painel web** com filtros.

## Como ligar (uns 10 minutos)
1. **Chave de milhas:** assine o Seats.aero Pro (cerca de US$ 10 por mês) em seats.aero. Depois vá em *Settings → API* e copie a chave.
2. **WhatsApp (grupo):** a API oficial do WhatsApp não envia para grupos, então use a **Z-API** (z-api.io, serviço brasileiro pago, com teste grátis). Crie uma instância, leia o QR Code com o WhatsApp que está no grupo e copie *ID da instância*, *Token* e *Client-Token*. O ID do grupo (algo como `120363...-group`) aparece na lista de chats da Z-API.
   - Alternativa grátis: **Evolution API**, que você mesmo hospeda (secrets `EVOLUTION_URL`, `EVOLUTION_INSTANCIA`, `EVOLUTION_KEY`).
3. **GitHub:** crie um repositório e envie esta pasta. Em *Settings → Secrets → Actions*, crie `SEATS_AERO_KEY`, `WHATSAPP_GRUPO`, `ZAPI_INSTANCIA`, `ZAPI_TOKEN` e `ZAPI_CLIENT_TOKEN`.
4. **Painel:** em *Settings → Pages*, escolha a branch `main`, pasta `/docs`.
5. Em *Actions*, rode "Alertas de passagens em milhas" uma vez para testar.

**Atualize o preço do milheiro** em `[milheiro]` no `config.toml`. Ali também ficam os limites em R$ por região, os aeroportos e os programas.
Para testar no computador sem chave: `python passagens.py --demo`
