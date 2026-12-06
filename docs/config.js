// Configuração do site da Beci Viagens
window.BECI = {
  // WhatsApp da Beci que recebe os pedidos (DDI + DDD + número, só dígitos). Ex.: "5511999998888"
  whatsapp: "5511927484371",
  // Supabase (contas e pedidos). Em supabase.com → Project Settings → API.
  // Deixe vazio para usar o modo demonstração (contas salvas só neste navegador).
  supabaseUrl: "",
  supabaseKey: "", // a chave "anon public" (pode ficar no site; a segurança está nas regras do banco)
  // Prazo informado ao cliente no comprovante
  prazoEmissao: "1 hora",
  worker: "https://white-lake-2600.beciviagens.workers.dev",
  // Pagamento pela InfinitePay (dinheiro na hora). A InfiniteTag fica no servidor (Cloudflare),
  // na variável INFINITEPAY_HANDLE. No cartão a taxa é repassada ao cliente (variável TAXA_CARTAO, %).
  pagamento: {
    ativo: true,
    maxParcelas: 12,
  },
};
