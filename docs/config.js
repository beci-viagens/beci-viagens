// Configuração do site da Beci Viagens
window.BECI = {
  // WhatsApp da Beci que recebe os pedidos (DDI + DDD + número, só dígitos). Ex.: "5511999998888"
  whatsapp: "5511927484371",
  // Supabase (contas e pedidos). Em supabase.com → Project Settings → API.
  // Deixe vazio para usar o modo demonstração (contas salvas só neste navegador).
  supabaseUrl: "https://jhiuwieojyhfomzmxcpd.supabase.co",
  supabaseKey: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpoaXV3aWVvanloZm9tem14Y3BkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NzE5NTEsImV4cCI6MjExMjE0Nzk1MX0.S4jvnpQs6f5LfhPNgVUc6v_mSLhldi2F4W8V8q9wgUI", // a chave "anon public" (pode ficar no site; a segurança está nas regras do banco)
  // Prazo informado ao cliente no comprovante
  prazoEmissao: "1 hora",
  worker: "https://white-lake-2600.beciviagens.workers.dev",
  // Pagamento pela InfinitePay (dinheiro na hora). A InfiniteTag fica no servidor (Cloudflare),
  // na variável INFINITEPAY_HANDLE. No cartão a taxa é repassada ao cliente (variável TAXA_CARTAO, %).
  // ativo: false → sem checkout no site: o cliente reserva e finaliza a compra pelo WhatsApp (o código do pagamento continua guardado).
  pagamento: {
    ativo: false,
    maxParcelas: 12,
  },
};
