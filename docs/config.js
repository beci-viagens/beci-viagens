// Configuração do site da Beci Viagens
window.BECI = {
  // WhatsApp da Beci que recebe os pedidos (DDI + DDD + número, só dígitos). Ex.: "5511999998888"
  whatsapp: "",
  // Supabase (contas e pedidos). Em supabase.com → Project Settings → API.
  // Deixe vazio para usar o modo demonstração (contas salvas só neste navegador).
  supabaseUrl: "",
  supabaseKey: "", // a chave "anon public" (pode ficar no site; a segurança está nas regras do banco)
  // Prazo informado ao cliente no comprovante
  prazoEmissao: "1 hora",
  // Pagamento (Asaas). O cliente paga as taxas: a Beci recebe sempre o valor cheio da passagem.
  // Confirmar as taxas reais quando a conta Asaas for aberta.
  pagamento: {
    pixTaxaReais: 1.99,          // repassada ao cliente (ex.: R$ 1.000 → cliente paga R$ 1.001,99)
    cartaoTaxaFixa: 0.49,        // por transação
    cartaoTaxa: { 1: 2.99, 6: 3.49, 12: 3.99 },   // % até 1x, até 6x, até 12x
    antecipacaoMes: 1.25,        // % ao mês por parcela antecipada (dinheiro em até 2 dias úteis)
    maxParcelas: 12,
  },
};
