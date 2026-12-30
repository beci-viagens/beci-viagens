// Configuração do site da Beci Viagens
window.BECI = {
  // WhatsApp da Beci que recebe os pedidos (DDI + DDD + número, só dígitos). Ex.: "5511999998888"
  whatsapp: "5511927484371",
  // Taxas da InfinitePay no cartão, de 1x (à vista) a 12x, em %. Pix é grátis. Os juros são repassados ao cliente.
  // Cartão: % a mais sobre o Pix (lucro extra da Beci), antes dos juros de cada parcela. Igual ao ACRESCIMO_CARTAO do worker.
  acrescimoCartao: 5,
  taxasCartao: [4.20, 6.09, 7.01, 7.91, 8.80, 9.67, 12.59, 13.42, 14.25, 15.06, 15.87, 16.66],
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
  // Bagagem despachada (23 kg): valor de 1 mala, por trecho e por pessoa, por companhia e região (fontes oficiais, dez/2026).
  // A 2ª mala custa 20% a mais. Ajuste aqui quando as companhias mudarem os preços.
  bagagem: {
    LA: { nacional: 160, americaSul: 250, outros: 450 },   // LATAM
    G3: { nacional: 165, americaSul: 300, outros: 450 },   // GOL
    AD: { nacional: 150, americaSul: 170, outros: 330 },   // Azul
    padrao: { nacional: 165, americaSul: 300, outros: 450 } // outras companhias
  },
  pagamento: {
    ativo: true,
    maxParcelas: 12,
  },
};
