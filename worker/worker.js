// Cloudflare Worker (grátis) da Beci Viagens. Guarda as chaves escondidas. TODOS os voos vêm da Economilha (ao vivo):
//  • ?modo=publico&origem=GRU,CGH&destino=BEL&data=2027-02-12&busca=...  → voos e preços de venda, para os CLIENTES (3 pesquisas/dia).
//  • ?origem=...&destino=...&data=...                                     → milhas e taxas de cada voo, SÓ para o DONO logado.
// Variáveis no Cloudflare: ECONOMILHA_KEY (secreta: os voos em milhas e o preço em dinheiro das companhias), SERPAPI_KEY (opcional: Google Voos), MARGEM (opcional, padrão 15), BUSCAS_POR_DIA (padrão 3),
// INFINITEPAY_HANDLE (InfiniteTag, sem $), TAXA_CARTAO (opcional, padrão 4.2) e TAXAS_CARTAO (opcional: 12 taxas, 1x…12x, separadas por vírgula),
// SUPABASE_URL, SUPABASE_ANON_KEY e SITE (ex.: https://beci-viagens.github.io).
const json = (obj, cors, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });
const codigos = s => String(s || "").toUpperCase().split(",").map(c => c.trim()).filter(c => /^[A-Z]{3}$/.test(c)).slice(0, 4);

// ---------- Preço de venda a partir das MILHAS (Economilha), sem revelar milhas ao cliente ----------
// Milheiro: cotação do Balcão de Milhas (sem folga) + reservas.
const MIL_FIXO = { smiles: 16, azul: 14.5, latampass: 25 };   // só se o Balcão de Milhas não responder
const MIL_RESERVA = { azul_mundo: 13.27, tap: 48, iberia: 53, american: 91, united: 76, aeroplan: 85, lifemiles: 75, flyingblue: 75, delta: 70,
  qatar: 60, emirates: 100, etihad: 80, turkish: 95, alaska: 96, virginatlantic: 75, aeromexico: 84, jetblue: 41, velocity: 51, ethiopian: 90,
  connectmiles: 58, british: 60, qantas: 80, lufthansa: 100, finnair: 60, singapore: 92, eurobonus: 50, saudia: 40, jal: 88, asiamiles: 93, eva: 85,
  porter: 70, spirit: 40, frontier: 40, livelo: +(globalThis.MILHEIRO_LIVELO || 35) };   // Livelo: ajuste com o preço que a Beci paga
let MIL = { em: 0, v: {} };
async function milheiros() {
  if (Date.now() - MIL.em < 6 * 3600e3 && Object.keys(MIL.v).length) return MIL.v;
  const v = { ...MIL_RESERVA };
  try {
    const html = await (await fetch("https://balcaodemilhas.com/", { headers: { "User-Agent": "Mozilla/5.0" } })).text();
    const m = /<script[^>]*id="cotacoes-milhas"[^>]*>([\s\S]*?)<\/script>/.exec(html);
    const nomes = [["azul_mundo", "azul pelo mundo"], ["latampass", "latam"], ["smiles", "smiles"], ["azul", "azul"], ["iberia", "iberia"], ["tap", "tap"],
      ["american", "aadvantage"], ["flyingblue", "flying blue"], ["delta", "skymiles"], ["united", "mileageplus"], ["aeroplan", "aeroplan"], ["lifemiles", "lifemiles"], ["qatar", "privilege club"],
      ["finnair", "finnair"], ["alaska", "mileage plan"], ["virginatlantic", "flying club"], ["connectmiles", "connectmiles"], ["british", "executive club"]];
    for (const pr of m ? JSON.parse(m[1]).programas || [] : []) {
      const n = (pr.nome || "").toLowerCase(), k = nomes.find(([, x]) => n.includes(x));
      if (k && pr.milheiro && !v["_" + k[0]]) { v[k[0]] = +pr.milheiro + +(globalThis.FOLGA_MILHEIRO || 0); v["_" + k[0]] = 1; }
    }
  } catch (e) {}
  for (const k in MIL_FIXO) if (!v["_" + k]) v[k] = MIL_FIXO[k];   // o custo segue o Balcão de Milhas; o fixo é só reserva
  MIL = { em: Date.now(), v }; return v;
}

// ---------- Voos em MILHAS AO VIVO (Economilha): busca na hora, direto nos programas ----------
// Variáveis no Cloudflare: ECONOMILHA_KEY (secreta: com ela, o site mostra SÓ voos ao vivo da Economilha),
// ECONOMILHA_PROGRAMAS_NAC (voos nacionais, padrão SMILES,LATAM: Azul desligada por enquanto), ECONOMILHA_PROGRAMAS (internacionais, padrão: todos menos Azul), ECONOMILHA_CACHE_MIN (padrão 15: guarda cada busca 15 min para economizar créditos),
// ECONOMILHA_MAX_PARES (padrão 3: no máximo 3 pares de aeroportos por busca), ECONOMILHA_CLUBE=1 (usa as tarifas do Clube Smiles).
// Custo: 1 crédito por programa em cada trecho (ex.: Smiles + LATAM + Azul = 3 créditos por trecho).
const ECO_PROG = { SMILES: "smiles", SMILES_CONCIERGE: "smiles", LATAM: "latampass", AZUL: "azul", AZUL_INTERLINE: "azul_mundo", TAP: "tap",
  TAP_STAR_ALLIANCE: "tap", AADVANTAGE: "american", AIRCANADA: "aeroplan", COPA: "connectmiles", DELTA: "delta", TURKISH: "turkish", QANTAS: "qantas",
  JETBLUE: "jetblue", AEROMEXICO: "aeromexico", ETIHAD: "etihad", ALASKA: "alaska", VIRGIN_ATLANTIC: "virginatlantic", FINNAIR: "finnair", LIVELO: "livelo", ESFERA: "esfera" };
async function buscaEconomilha(o, d, data, prog, env, tipo = "MILES") {
  const corpo = { airlineLoyalty: [prog], priceType: tipo, tripType: "ONE_WAY", cabinType: "ECONOMY", origin: o, destination: d,
    departureDate: data, passengers: { adults: 1 }, responseFormat: "PARSED" };
  const cache = caches.default, chave = new Request(`https://cache.beci.local/eco/${tipo}/${prog}/${o}-${d}/${data}`);
  const r0 = await cache.match(chave);
  if (r0) return r0.json();
  const res = await fetch("https://api.economilha.com/flights/search", { method: "POST", body: JSON.stringify(corpo),
    headers: { "x-api-key": env.ECONOMILHA_KEY, Accept: "application/vnd.economilha.v1+json", "Content-Type": "application/json" },
    signal: AbortSignal.timeout(+(tipo == "CASH" ? env.ECONOMILHA_TIMEOUT_MERCADO || 9 : env.ECONOMILHA_TIMEOUT || 20) * 1000) }).catch(() => null);   // preço da companhia: no máx. 9 s; programa lento (ex.: AAdvantage ~20 s) não segura a busca
  if (!res?.ok) return null;
  const j = await res.json(), it = j.results?.[0];
  if (!it?.success) return null;   // falha do programa (não gasta crédito): não guarda, tenta de novo na próxima busca
  const out = { visto: new Date().toISOString(), flights: it.flights || [] };
  await cache.put(chave, new Response(JSON.stringify(out), { headers: { "Cache-Control": "public, max-age=" + 60 * +(env.ECONOMILHA_CACHE_MIN || 15) } }));
  return out;
}
// Aeroportos do Brasil: trecho nacional pesquisa só Smiles, LATAM Pass e Azul (rápido); internacional, todos os programas
const AERO_BR = new Set("AAXAFLAIRAJUAPQAQAARUATMAUXBATBAUBAZBELBFHBGXBJPBNUBPGBPSBRABSBBVBBVHBVSBYOBZCCACCAFCAUCAWCCICCMCCXCDJCFBCFCCFOCGBCGHCGRCIZCKSCLNCLVCMGCMPCNFCPQCPVCQACQSCRQCWBCXJCZSDIQDMTDOUDTIERMERNFBAFBEFENFLBFLNFORFRCGELGIGGJMGNMGPBGRPGRUGUJGUZGVRGYNHUWIGUIMPIOSIPNIRZITAITBITPITRIZAJCBJCRJDFJDOJIAJJGJOIJPAJPRJRNJTCJUALAJLAZLBRLDBLECLIPMABMAOMBZMCPMCZMEAMEUMGFMIIMNXMOCMQHMTGMVFMVSNATNPRNVPNVTOALOIAOLCOPSORXOYKPAVPBQPCSPETPFBPGZPHBPINPLLPLUPMGPMWPNBPNZPOAPOJPOOPPBPPYPVHQCJQHPQIGQNVQPSQSCRAORBBRBRRDCRECREZRIAROORVDSDUSFKSJKSJLSJPSLZSMTSNZSODSQXSRASSASSZSTMSTZSXOSXXTBTTECTFFTFLTGQTHETJLTMTTOWTRQTURTXFUBAUBTUDIUMUUNAURGVAGVALVCPVDCVIXVLPXAP".match(/.../g));
["SAO", "RIO", "BHZ"].forEach(c => AERO_BR.add(c));   // código da cidade (todos os aeroportos): a Economilha aceita e cobra 1 crédito só
const nacional = (ors, des) => [...ors, ...des].every(c => AERO_BR.has(c));
function ecoTodos(ors, des, data, env) {   // uma busca por programa e par de aeroportos, em paralelo
  if (!env.ECONOMILHA_KEY) return Promise.resolve([]);
  // Azul desligada por enquanto (economia de créditos): para voltar, ECONOMILHA_PROGRAMAS_NAC=SMILES,LATAM,AZUL e AZUL_DESLIGADA=0
  const semAzul = env.AZUL_DESLIGADA !== "0" ? x => !/^AZUL/.test(x) : () => true;
  const lista = nacional(ors, des) ? env.ECONOMILHA_PROGRAMAS_NAC || "SMILES,LATAM" : env.ECONOMILHA_PROGRAMAS || ["SMILES", "LATAM", "TAP", "AADVANTAGE", "AIRCANADA"].filter(semAzul).join(",")   /* internacional: 5 principais (≈10 créditos por ida e volta) */;
  const progs = String(lista).split(",").map(x => x.trim().toUpperCase()).filter(x => ECO_PROG[x]);
  const pares = ors.flatMap(o => des.map(d => [o, d])).filter(([o, d]) => o !== d).slice(0, +(env.ECONOMILHA_MAX_PARES || 3));
  return Promise.all(pares.flatMap(([o, d]) => progs.map(async p => [p, await buscaEconomilha(o, d, data, p, env).catch(() => null)])));
}
// Preço de MERCADO direto das companhias (LATAM, Azul e Gol em dinheiro, ao vivo, pela Economilha): 1 crédito por companhia por trecho.
// ECONOMILHA_MERCADO (padrão LATAM,AZUL,GOL; vazio desliga).
async function mercadoCompanhias(ors, des, data, env) {
  if (!env.ECONOMILHA_KEY) return [];
  // Preço em dinheiro das companhias DESLIGADO por padrão (economia de créditos): o preço de venda é custo + MARGEM (15%).
  // Para voltar a comparar com a companhia: ECONOMILHA_MERCADO=LATAM,GOL (ou LATAM,AZUL,GOL)
  const cias = String(env.ECONOMILHA_MERCADO ?? "").split(",").map(x => x.trim().toUpperCase()).filter(x => ["LATAM", "AZUL", "GOL"].includes(x));
  const pares = ors.flatMap(o => des.map(d => [o, d])).filter(([o, d]) => o !== d).slice(0, +(env.ECONOMILHA_MAX_PARES || 3)), out = [];
  const res = await Promise.all(pares.flatMap(([o, d]) => cias.map(c => buscaEconomilha(o, d, data, c, env, "CASH").catch(() => null))));
  for (const r of res) for (const f of r?.flights || []) {
    const vals = (f.fares || []).filter(t => (!t.cabin || t.cabin === "ECONOMY") && t.totalMoney > 0).map(t => t.totalMoney);
    if (!vals.length) continue;
    out.push({ voo: (f.legs || []).map(l => l.airlineCode + l.flightNumber).join(" + ") || f.flightCode, preco: Math.round(Math.min(...vals)) });
  }
  return out;
}
const tarifaOk = (t, env) => t.miles > 0 && (!t.cabin || t.cabin === "ECONOMY") && !(t.money > 0) && (!/CLUB/.test(t.fareType || "") || env.ECONOMILHA_CLUBE === "1");
// Milheiro que a Beci paga (por trecho, conforme as milhas do trecho). Programas fora daqui usam o Balcão de Milhas.
// LATAM Pass: R$ 25 a partir de 35 mil milhas, R$ 26 abaixo. Smiles: R$ 16 a partir de 30 mil milhas, R$ 16,50 abaixo.
const MIL_MISTO = { smiles: 0.5, latampass: 1 };   // adicional no milheiro quando ida e volta são de programas diferentes
const FAIXA_MIL = { latampass: [35000, 25, 26], smiles: [30000, 16, 16.5] };   // [a partir de N milhas, milheiro, milheiro abaixo]
function milheiroBeci(prog, milhas) {
  const f = FAIXA_MIL[prog]; return f ? (milhas >= f[0] ? f[1] : f[2]) : 0;
}
// POST ?modo=combo {refs:[ida, volta]}: programas diferentes → milheiro + MIL_MISTO; MESMO programa somando a faixa (ex.: LATAM 22 mil + 22 mil ≥ 35 mil)
// → recalcula os dois trechos com o milheiro mais barato e devolve os preços novos (e os refs cifrados novos, para o lucro do pedido).
async function precoCombo(req, env, cors) {
  const b = await req.json().catch(() => ({})), refs = Array.isArray(b.refs) ? b.refs.slice(0, 2) : [];
  if (refs.length !== 2 || !env.SUPABASE_SERVICE_KEY) return json({}, cors);
  const x = await Promise.all(refs.map(r => decifrar(r, env).catch(() => null)));
  if (!x[0] || !x[1]) return json({}, cors);
  const mesmo = x[0].programa === x[1].programa, f = FAIXA_MIL[x[0].programa];
  let milh;   // milheiro de cada trecho, ou null = não muda
  if (mesmo) {
    if (!f || x[0].milhas + x[1].milhas < f[0]) return json({}, cors);
    milh = () => f[1];
  } else {
    // ida e volta em programas diferentes: milheiro de baixo + adicional (Smiles 16,50 + 0,50 = 17; LATAM 26 + 1 = 27)
    milh = t => FAIXA_MIL[t.programa] ? FAIXA_MIL[t.programa][2] + (MIL_MISTO[t.programa] || 0) : null;
  }
  const novo = [], adm = await ehAdmin(req, env).catch(() => false);   // dono logado: devolve também custo e lucro novos
  for (const t of x) {
    const m = milh(t), custo = m ? Math.round(t.milhas / 1000 * m + (t.taxas || 0)) : t.custo;
    if (!m || custo === t.custo || (mesmo && custo > t.custo)) { novo.push({ preco: t.preco, ref: null }); continue; }
    const p = precoVenda(custo, undefined, env);
    novo.push({ ...p, ref: await cifrar({ ...t, milheiro: m, custo, preco: p.preco }, env),
      ...(adm ? { interno: { programa: t.programa, milhas: t.milhas, taxas: t.taxas, milheiro: m, custo, lucro: p.preco - custo } } : {}) });
  }
  return novo.some(n => n.ref) ? json({ trechos: novo }, { ...cors, "Cache-Control": "no-store" }) : json({}, cors);
}
async function voosEconomilha(ors, des, data, env) {
  const mil = await milheiros(), margem = +(env.MARGEM || 6), melhor = new Map();
  const res = await ecoTodos(ors, des, data, env);
  for (const [p, r] of res) for (const f of r?.flights || []) {
    const prog = ECO_PROG[p];
    let fare = null, custo = Infinity, milh = 0;
    for (const t of f.fares || []) {
      if (!tarifaOk(t, env)) continue;   // só tarifa paga toda em milhas (+ taxas), econômica; Clube Smiles só com ECONOMILHA_CLUBE=1
      const m = milheiroBeci(prog, t.miles) || mil[prog] || +(env.MILHEIRO_PADRAO || 100);
      const c = Math.round(t.miles / 1000 * m + (t.totalMoney || 0));
      if (c < custo) { custo = c; fare = t; milh = m; }
    }
    if (!fare || String(f.departureDate).slice(0, 10) !== data) continue;
    const legs = f.legs || [], voo = legs.map(l => l.airlineCode + l.flightNumber).join(" + ") || f.flightCode || "";
    const preco = Math.ceil(custo * (1 + margem / 100) / 10) * 10, k = voo + f.departureDate;
    if (melhor.has(k) && melhor.get(k).custo <= custo) continue;
    melhor.set(k, { origem: f.origin, destino: f.destination, cias: [...new Set(legs.map(l => l.airlineCode))].join(",") || p.slice(0, 2),
      voo, dia: data, sai: String(f.departureDate).slice(11, 16), chega: String(f.arrivalDate || "").slice(11, 16),
      chegaDias: f.arrivalDate ? Math.round((Date.parse(String(f.arrivalDate).slice(0, 10)) - Date.parse(data)) / 864e5) : 0, duracao: f.durationMinutes || 0, paradas: f.stops || 0, preco, custo, visto: r.visto, beci: true, aoVivo: true,
      ...(fare.totalMoney ? {} : { confirmar: true }),   // sem taxa na resposta (ex.: Smiles internacional): taxa a confirmar
      _int: { programa: prog, milhas: fare.miles, taxas: Math.round(fare.totalMoney || 0), milheiro: milh, custo } });
  }
  return [...melhor.values()];
}




// Quais programas emitem cada companhia (para o dono saber por onde emitir quando o preço veio do mercado)
const STAR = ["aeroplan", "united", "lifemiles", "turkish"];
const EMITE_POR = {
  G3: ["smiles"], H2: ["smiles"], DT: ["smiles"], AT: ["smiles"], LA: ["latampass", "delta"], JJ: ["latampass", "delta"], "4M": ["latampass", "delta"], LP: ["latampass", "delta"], XL: ["latampass", "delta"],
  AD: ["azul"], TP: ["tap", "azul_mundo", ...STAR], UA: ["united", "azul_mundo", ...STAR], CM: ["connectmiles", "united", "aeroplan", "lifemiles"],
  AV: ["lifemiles", "united", "aeroplan", "turkish"], AC: ["aeroplan", "united", "lifemiles"], TK: ["turkish", "aeroplan", "united", "lifemiles"],
  LH: ["lufthansa", ...STAR], LX: ["lufthansa", ...STAR], OS: ["lufthansa", ...STAR], ET: ["ethiopian", ...STAR], SQ: ["singapore", ...STAR], NH: ["ana", ...STAR], A3: ["aegean", "aeroplan", "united"],
  AA: ["american", "qatar", "british", "iberia", "alaska"], IB: ["iberia", "qatar", "british", "american", "alaska"], BA: ["british", "iberia", "qatar", "american", "alaska"],
  QR: ["qatar", "british", "iberia", "american", "alaska"], AY: ["finnair", "qatar", "british", "american", "alaska"], AS: ["alaska", "american"],
  CX: ["cathay", "alaska", "american", "british", "qatar"], JL: ["jal", "alaska", "american", "british"], QF: ["qantas", "alaska", "american", "british"],
  AF: ["flyingblue", "delta", "virginatlantic"], KL: ["flyingblue", "delta", "virginatlantic"], DL: ["delta", "flyingblue", "virginatlantic"],
  AM: ["aeromexico", "flyingblue", "delta"], UX: ["suma", "flyingblue", "delta"], VS: ["virginatlantic", "flyingblue", "delta"],
  EK: ["emirates", "qantas"], EY: ["etihad", "american"], AR: ["delta", "flyingblue", "aeromexico"],
};
// Chave pública (anon) do Supabase: a mesma que está no site; usada só para conferir quem está logado
const SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImpoaXV3aWVvanloZm9tem14Y3BkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY1NzE5NTEsImV4cCI6MjExMjE0Nzk1MX0.S4jvnpQs6f5LfhPNgVUc6v_mSLhldi2F4W8V8q9wgUI";
const ehDono = (req, env) => !!env.DONO_CHAVE && req.headers.get("X-Dono") === env.DONO_CHAVE;
// Dono logado no site (Supabase, papel admin): vê milhas, programa, taxas, custo e lucro de cada voo
async function ehAdmin(req, env) {
  const tok = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!tok || !env.SUPABASE_URL) return false;
  const sb = path => fetch(env.SUPABASE_URL + path, { headers: { apikey: env.SUPABASE_ANON_KEY || SB_ANON, Authorization: "Bearer " + tok } });
  const ru = await sb("/auth/v1/user").catch(() => null), user = ru?.ok ? await ru.json() : null;
  const perfil = user ? (await (await sb(`/rest/v1/perfis?select=papel&id=eq.${user.id}`)).json().catch(() => []))[0] : null;
  return perfil?.papel === "admin";
}
async function infoDono(req, env, cors) {
  if (!ehDono(req, env)) return json({ erro: "Chave do dono incorreta." }, cors, 401);
  return json({ ok: true, milheiros: await milheiros(), emite_por: EMITE_POR, margem_min: +(env.MARGEM_MIN || 5) }, { ...cors, "Cache-Control": "no-store" });
}

// Limite de pesquisas AO VIVO por cliente (cada uma gasta créditos da Economilha): BUSCAS_POR_DIA (padrão 3) por IP, a cada 24 h.
// Ida e volta da mesma pesquisa contam como UMA (o site manda o mesmo "busca" nas duas); repetir a mesma pesquisa não conta de novo.
async function podeBuscar(req, q, env) {
  const id = String(q.get("busca") || "").slice(0, 80), lim = +(env.BUSCAS_POR_DIA || 3);
  const ip = req.headers.get("CF-Connecting-IP") || "x", dia = new Date().toISOString().slice(0, 10);
  const cache = caches.default, chave = new Request(`https://cache.beci.local/limite/${encodeURIComponent(ip)}/${dia}`);
  const ids = await cache.match(chave).then(r => r ? r.json() : []).catch(() => []);
  if (ids.includes(id)) return true;
  if (ids.length >= lim) return false;
  await cache.put(chave, new Response(JSON.stringify([...ids, id]), { headers: { "Cache-Control": "public, max-age=86400" } }));
  return true;
}
// Preço de MERCADO pelo Google Voos (SerpApi): preço do momento, companhias + agências (o mais parecido com o Skyscanner).
// Variável no Cloudflare: SERPAPI_KEY (secreta). Guarda cada rota/dia por GOOGLE_CACHE_MIN (padrão 180 min) para economizar buscas.
async function mercadoGoogle(ors, des, data, env) {
  if (!env.SERPAPI_KEY) return [];
  const u = new URL("https://serpapi.com/search.json");
  u.search = new URLSearchParams({ engine: "google_flights", departure_id: ors.join(","), arrival_id: des.join(","), outbound_date: data,
    type: "2", currency: "BRL", hl: "pt-BR", gl: "br", adults: "1", travel_class: "1" });
  const cache = caches.default, chave = new Request("https://cache.beci.local/google?" + u.searchParams.toString());
  let r = await cache.match(chave);
  if (!r) {
    u.searchParams.set("api_key", env.SERPAPI_KEY);
    const res = await fetch(u).catch(() => null);
    if (!res?.ok) return [];
    r = new Response(await res.text(), { headers: { "Cache-Control": "public, max-age=" + 60 * +(env.GOOGLE_CACHE_MIN || 180) } });
    await cache.put(chave, r.clone());
  }
  const j = await r.json().catch(() => ({})), out = [], hoje = new Date().toISOString();
  for (const of of [...(j.best_flights || []), ...(j.other_flights || [])]) {
    const g = of.flights || []; if (!g.length || !(of.price > 0)) continue;
    const a = g[0], z = g[g.length - 1], cia = s => String(s.flight_number || "").replace(/\s/g, "");
    out.push({ origem: a.departure_airport?.id, destino: z.arrival_airport?.id, cias: [...new Set(g.map(x => cia(x).slice(0, 2)))].join(","),
      voo: g.map(cia).join(" + "), sai: String(a.departure_airport?.time || "").slice(11, 16), duracao: of.total_duration || 0,
      paradas: g.length - 1, preco: Math.round(of.price), visto: hoje, google: true });
  }
  return out;
}

// ---------- Preço de venda: custo (milhas × milheiro do Balcão + taxas) + margem, SEMPRE abaixo do preço da companhia ----------
// Taxas da InfinitePay por nº de parcelas (Pix grátis). No cartão, o cliente paga a taxa da parcela escolhida, então o lucro é o mesmo.
// Regra: parcelando no MESMO nº de vezes que a companhia parcela sem juros (Azul 6x nac./10x intern., LATAM 4x, Gol 3x),
// o cliente paga pelo menos R$ 30 (ABAIXO_GOOGLE) a menos que na companhia. O Pix fica ainda mais barato.
// Margem muito alta (> SURPRESA_SE %, padrão 40): desconto que surpreende (SURPRESA %, padrão 10, abaixo da companhia), sem descer de
// MARGEM_SURPRESA % de lucro (padrão 30). Se nem com MARGEM_MIN % (padrão 10) dá para ficar abaixo, o voo não aparece.
const TAXAS_IP = [4.20, 6.09, 7.01, 7.91, 8.80, 9.67, 12.59, 13.42, 14.25, 15.06, 15.87, 16.66];   // 1x (à vista) … 12x
const PARC_CIA = { AD: [6, 10], LA: [4, 4], JJ: [4, 4], G3: [3, 3] };                             // [nacional, internacional] sem juros
const teto10 = x => Math.ceil(x / 10) * 10, piso10 = x => Math.floor(x / 10) * 10;
function precoVenda(custo, mercado, env, nParc = 1) {
  const tx = String(env.TAXAS_CARTAO || "").split(",").map(Number).filter(x => x > 0).length == 12 ? String(env.TAXAS_CARTAO).split(",").map(Number) : TAXAS_IP;
  const fat = n => 1 - tx[n - 1] / 100, acr = 1 + +(env.ACRESCIMO_CARTAO ?? 6) / 100, parcelas = pix => tx.map((_, i) => Math.ceil(pix * acr / fat(i + 1) * 100) / 100);   // total em 1x…12x (Pix + acréscimo + taxa da parcela)
  const fim = (pix, extra = {}) => { const p = parcelas(pix); return { preco: pix, parcelas: p, cartao: p[11], ...extra }; };
  // Sem preço da companhia: lucro de cada trecho = o maior entre LUCRO_MIN (padrão R$ 40) e MARGEM % do custo (padrão 6%): Pix barato, como os grandes sites
  if (!mercado) return fim(teto10(custo + Math.max(+(env.LUCRO_MIN ?? 40), custo * +(env.MARGEM || 6) / 100)));
  const f = nParc ? fat(nParc) : 1, pisoPix = teto10(custo * (1 + +(env.MARGEM_MIN ?? 10) / 100));
  let pix = piso10((mercado - +(env.ABAIXO_GOOGLE || 30)) * f);   // em nParc vezes: ≥ R$ 30 abaixo da companhia
  // Não dá para ficar abaixo da companhia com lucro: o voo NÃO some; vai com a margem mínima e fica mais para baixo na lista
  if (pix < pisoPix) return fim(pisoPix, { mercado, parcComp: nParc, acima: pisoPix >= mercado });
  if ((pix - custo) / custo > +(env.SURPRESA_SE || 40) / 100) {
    const surpresa = piso10(mercado * (1 - +(env.SURPRESA || 10) / 100) * f);
    pix = Math.min(pix, Math.max(surpresa, teto10(custo * (1 + +(env.MARGEM_SURPRESA || 30) / 100))));
  }
  return fim(pix, { mercado, parcComp: nParc });
}
const chaveVoo = v => String(v.voo).split(" + ").map(x => x.replace(/\s/g, "").replace(/^([A-Z0-9]{2})0*(\d+)$/, "$1$2")).join("+");

async function buscaPublica(q, env, cors, dono = false, req = null) {
  const ors = codigos(q.get("origem")), des = codigos(q.get("destino")), data = q.get("data") || "";
  if (!ors.length || !des.length || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return json({ erro: "Informe origem, destino e data." }, cors, 400);
  // Só Economilha (ao vivo). Sem "busca" (chamadas que não são a pesquisa do cliente) não gasta créditos.
  if (!q.get("busca")) return json({ voos: [] }, cors);
  if (!dono && req && !(await podeBuscar(req, q, env))) return json({ limite: true, voos: [], max: +(env.BUSCAS_POR_DIA || 3) }, { ...cors, "Cache-Control": "no-store" });
  // Mercado: preço em dinheiro direto da companhia (prioridade); Google Voos só se houver SERPAPI_KEY e a companhia não tiver o voo
  const [eco, cia, goo] = await Promise.all([voosEconomilha(ors, des, data, env).catch(() => []), mercadoCompanhias(ors, des, data, env).catch(() => []), mercadoGoogle(ors, des, data, env).catch(() => [])]);
  const merc = new Map(), poe = L => { for (const v of L) { const k = chaveVoo(v); if (!merc.has(k) || merc.get(k) > v.preco) merc.set(k, v.preco); } };
  poe(cia); const doGoogle = new Map(); for (const v of goo) { const k = chaveVoo(v); if (!merc.has(k) && (!doGoogle.has(k) || doGoogle.get(k) > v.preco)) doGoogle.set(k, v.preco); }
  for (const [k, p] of doGoogle) merc.set(k, p);
  const beci = [];
  const nac = nacional(ors, des);
  for (const v of eco) {
    const cia = String(v.cias).split(",")[0], n = env.COMPARAR_PARCELADO === "0" ? 0 : (PARC_CIA[cia] || [1, 1])[nac ? 0 : 1];   // parcelas sem juros da companhia (outras: à vista); COMPARAR_PARCELADO=0 compara só o Pix
    const p = precoVenda(v.custo, merc.get(chaveVoo(v)), env, n); if (!p) continue; Object.assign(v, p); beci.push(v);
  }
  for (const v of beci) {   // o custo nunca vai aberto para o cliente: segue cifrado em "ref" (só o worker abre) para gravar o lucro do pedido
    if (env.SUPABASE_SERVICE_KEY) v.ref = await cifrar({ ...v._int, preco: v.preco, voo: v.voo, dia: v.dia }, env).catch(() => undefined);
    delete v.custo; delete v.aoVivo; if (dono) v.interno = { ...v._int, lucro: v.preco - v._int.custo }; delete v._int; }
  beci.sort((a, b) => (a.acima ? 1 : 0) - (b.acima ? 1 : 0) || a.preco - b.preco);   // igual ou mais caro que a companhia: no fim
  return json({ voos: beci.slice(0, 80) }, { ...cors, "Cache-Control": "no-store" });
}

// Preços AO VIVO direto das companhias (Duffel). Só usa token Live, para o cliente nunca ver voos de teste.
let CAMBIO = { em: 0, v: {} };
async function emReais(valor, moeda) {
  if (moeda === "BRL") return valor;
  if (Date.now() - CAMBIO.em > 6 * 3600e3 || !CAMBIO.v[moeda]) {
    const r = await fetch(`https://api.frankfurter.app/latest?from=${moeda}&to=BRL`).then(r => r.json()).catch(() => null);
    if (r?.rates?.BRL) { CAMBIO.v[moeda] = r.rates.BRL; CAMBIO.em = Date.now(); }
  }
  return CAMBIO.v[moeda] ? valor * CAMBIO.v[moeda] : null;
}
const minutos = iso => { const m = /PT(?:(\d+)H)?(?:(\d+)M)?/.exec(iso || ""); return m ? (+m[1] || 0) * 60 + (+m[2] || 0) : 0; };
async function buscaAoVivo(q, env, cors) {
  if (env.SO_ECONOMILHA !== "0") return json({ erro: "ao vivo desligado" }, cors, 404);   // só Economilha
  const tok = env.DUFFEL_TOKEN || "";
  if (!tok.startsWith("duffel_live_") && q.get("teste") !== "1") return json({ erro: "ao vivo desligado" }, cors, 404);
  const or = codigos(q.get("origem"))[0], de = codigos(q.get("destino"))[0], data = q.get("data"), volta = q.get("volta"), pax = Math.min(9, Math.max(1, +q.get("pax") || 1));
  if (!or || !de || !/^\d{4}-\d{2}-\d{2}$/.test(data || "")) return json({ erro: "Informe origem, destino e data." }, cors, 400);
  const slices = [{ origin: or, destination: de, departure_date: data }];
  if (/^\d{4}-\d{2}-\d{2}$/.test(volta || "")) slices.push({ origin: de, destination: or, departure_date: volta });
  const r = await fetch("https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=15000", { method: "POST",
    headers: { Authorization: "Bearer " + tok, "Duffel-Version": "v2", Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify({ data: { slices, passengers: Array.from({ length: pax }, () => ({ type: "adult" })), cabin_class: "economy" } }) });
  if (!r.ok) return json({ erro: "Falha na busca ao vivo." }, cors, 502);
  const j = await r.json(), vistos = new Set(), ofertas = [];
  for (const o of (j.data?.offers || []).sort((a, b) => +a.total_amount - +b.total_amount)) {
    const trechos = o.slices.map(s => { const g = s.segments, a = g[0], z = g[g.length - 1];
      return { origem: a.origin.iata_code, destino: z.destination.iata_code, dia: a.departing_at.slice(0, 10), sai: a.departing_at.slice(11, 16), chega: z.arriving_at.slice(11, 16),
        cias: [...new Set(g.map(x => x.operating_carrier?.iata_code || x.marketing_carrier?.iata_code))].join(","),
        voo: g.map(x => (x.marketing_carrier?.iata_code || "") + x.marketing_carrier_flight_number).join(" + "), paradas: g.length - 1, duracao: minutos(s.duration) }; });
    const chave = trechos.map(t => t.voo + t.dia).join("|");
    if (vistos.has(chave)) continue; vistos.add(chave);
    const total = await emReais(+o.total_amount, o.total_currency); if (total == null) continue;
    const bag = (o.slices[0].segments[0].passengers || []).flatMap(p => p.baggages || []).some(b => b.type === "checked" && b.quantity > 0);
    ofertas.push({ total: Math.round(total), por_pessoa: Math.round(total / pax), bagagem: bag, trechos });
    if (ofertas.length >= 30) break;
  }
  return json({ fonte: "ao_vivo", teste: !j.data?.live_mode, ofertas }, cors);
}

async function buscaMilhas(req, q, env, cors) {
  // Confere se quem pede é o dono
  const tok = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  const sb = path => fetch(env.SUPABASE_URL + path, { headers: { apikey: env.SUPABASE_ANON_KEY || SB_ANON, Authorization: "Bearer " + tok } });
  const ru = tok ? await sb("/auth/v1/user") : null, user = ru?.ok ? await ru.json() : null;
  const perfil = user ? (await (await sb(`/rest/v1/perfis?select=papel&id=eq.${user.id}`)).json())[0] : null;
  if (perfil?.papel !== "admin") return json({ erro: "Acesso restrito ao dono." }, cors, 403);
  if (!q.get("origem") || !q.get("destino") || !q.get("data")) return json({ erro: "faltam origem, destino ou data" }, cors, 400);
  // Busca do dono: Economilha ao vivo (Smiles, LATAM, Azul...), com milhas e taxas de cada voo
  const ors = codigos(q.get("origem")), des = codigos(q.get("destino")), voos = [];
  for (const [p, r] of await ecoTodos(ors, des, q.get("data"), env)) for (const f of r?.flights || []) {
    const t = (f.fares || []).filter(t => tarifaOk(t, env)).sort((a, b) => a.miles - b.miles)[0]; if (!t) continue;
    const legs = f.legs || [];
    voos.push({ programa: ECO_PROG[p], voos: legs.map(l => l.airlineCode + l.flightNumber).join(", ") || f.flightCode, cias: [...new Set(legs.map(l => l.airlineCode))].join(","),
      sai: f.departureDate, chega: f.arrivalDate, origem: f.origin, destino: f.destination, paradas: f.stops || 0, duracao: f.durationMinutes || 0,
      milhas: t.miles, taxas: t.totalMoney || 0, moeda: "BRL", assentos: f.availableSeats ?? 0, cabine: "economy" });
  }
  if (q.get("direto") === "1") voos.splice(0, voos.length, ...voos.filter(v => !v.paradas));
  return json({ voos }, cors);
}

// ---------- Pagamento (InfinitePay Checkout Integrado) ----------
// Variáveis: INFINITEPAY_HANDLE (a InfiniteTag da Beci, sem o "$"), TAXA_CARTAO (% repassada no cartão, padrão 4.2).
const SITE_URL = env => (env.SITE || "https://beci-viagens.github.io") + "/beci-viagens/";
// ---------- Custo e lucro de cada pedido (só o dono vê) ----------
// O custo de cada voo vai para o site cifrado (AES-GCM com chave derivada da SUPABASE_SERVICE_KEY): o cliente não consegue ler nem alterar.
async function chaveCusto(env) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("beci-custo:" + env.SUPABASE_SERVICE_KEY));
  return crypto.subtle.importKey("raw", d, "AES-GCM", false, ["encrypt", "decrypt"]);
}
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const deB64u = s => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
async function cifrar(obj, env) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await chaveCusto(env), new TextEncoder().encode(JSON.stringify({ ...obj, em: Date.now() })));
  return b64u(iv) + "." + b64u(c);
}
async function decifrar(ref, env) {
  const [iv, c] = String(ref || "").split(".");
  return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: deB64u(iv) }, await chaveCusto(env), deB64u(c))));
}
// POST ?modo=custo {id, bagagem}: lê o pedido no banco, abre o custo dos voos escolhidos e grava em pedidos_interno (uma vez por pedido)
async function gravarCusto(req, env, cors) {
  if (!env.SUPABASE_SERVICE_KEY || !env.SUPABASE_URL) return json({ ok: false }, cors);
  const b = await req.json().catch(() => ({})), id = parseInt(b.id);
  if (!(id > 0)) return json({ erro: "Pedido inválido." }, cors, 400);
  const K = env.SUPABASE_SERVICE_KEY;   // chave nova (sb_secret_...) vai só no apikey; a antiga (JWT eyJ...) também no Authorization
  const H = { apikey: K, ...(K.startsWith("eyJ") ? { Authorization: "Bearer " + K } : {}), "Content-Type": "application/json" };
  const rp = await fetch(`${env.SUPABASE_URL}/rest/v1/pedidos?id=eq.${id}&select=id,oferta,adultos,criancas,criado_em`, { headers: H });
  const p = rp.ok ? (await rp.json().catch(() => []))[0] : null;
  if (!p) return json({ ok: false, motivo: rp.ok ? "pedido não encontrado" : "banco " + rp.status }, cors);
  if (Date.now() - Date.parse(p.criado_em) > 72 * 36e5) return json({ ok: false, motivo: "pedido antigo" }, cors);   // só pedidos recentes
  const tr = p.oferta?.trechos || [], det = [];
  for (const t of tr) { const x = await decifrar(t.ref, env).catch(() => null);
    if (!x || x.voo !== t.voo || x.dia !== t.dia) return json({ ok: false, motivo: "custo do voo " + (t.voo || "?") + " ausente" }, cors);   // voo trocado ou sem custo: o dono preenche à mão
    det.push({ voo: x.voo, dia: x.dia, programa: x.programa, milhas: x.milhas, taxas: x.taxas, milheiro: x.milheiro, custo: x.custo, preco: x.preco }); }
  if (!det.length) return json({ ok: false, motivo: "sem trechos" }, cors);
  const pessoas = Math.max(1, (+p.adultos || 0) + (+p.criancas || 0));
  const custo = det.reduce((a, x) => a + x.custo, 0) * pessoas, venda = det.reduce((a, x) => a + x.preco, 0) * pessoas;
  const bagagem = Math.max(0, Math.min(+b.bagagem || 0, 20000));   // bagagem: repassada pelo preço da companhia (não entra no lucro)
  const r = await fetch(`${env.SUPABASE_URL}/rest/v1/pedidos_interno`, { method: "POST", headers: { ...H, Prefer: "resolution=ignore-duplicates" },
    body: JSON.stringify({ pedido_id: id, custo, venda, bagagem, lucro: venda - custo, pessoas, detalhes: det }) });
  return json({ ok: r.ok, ...(r.ok ? {} : { motivo: "gravar " + r.status }) }, cors);
}

// ---------- Avisos para o dono: carrinho, compra quase concluída e pagamento (e-mail + sininho no Painel) ----------
// Grava na tabela "avisos" do Supabase (só o dono lê) e manda e-mail pelo Resend para EMAIL_DONO. AVISO_EMAIL_CARRINHO=0 desliga só o e-mail do carrinho.
async function umaVez(chave, seg) {   // evita aviso repetido (mesmo carrinho/pedido) por "seg" segundos
  const c = caches.default, k = new Request("https://cache.beci.local/aviso/" + encodeURIComponent(chave));
  if (await c.match(k)) return false;
  await c.put(k, new Response("1", { headers: { "Cache-Control": "public, max-age=" + seg } })); return true;
}
async function registrarAviso(env, tipo, titulo, detalhe, html) {
  const sk = env.SUPABASE_SERVICE_KEY, tarefas = [];
  if (env.SUPABASE_URL && sk) tarefas.push(fetch(`${env.SUPABASE_URL}/rest/v1/avisos`, { method: "POST",
    headers: { apikey: sk, ...(sk.startsWith("eyJ") ? { Authorization: "Bearer " + sk } : {}), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ tipo, titulo: titulo.slice(0, 200), detalhe }) }).catch(() => {}));
  if (env.RESEND_KEY && env.EMAIL_DONO && html && !(tipo == "carrinho" && String(env.AVISO_EMAIL_CARRINHO) === "0"))
    tarefas.push(fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + env.RESEND_KEY, "Content-Type": "application/json" },
      body: JSON.stringify({ from: env.EMAIL_REMETENTE || "Site Beci Viagens <onboarding@resend.dev>", to: [env.EMAIL_DONO], subject: titulo.slice(0, 200), html }) }).catch(() => {}));
  await Promise.all(tarefas);
}
const cartaoAviso = (cab, cor, linhas) => `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;max-width:600px">
  <h2 style="color:${cor};margin:0 0 8px">${cab}</h2><table>${linhas.filter(x => x[1]).map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#777">${k}</td><td><b>${v}</b></td></tr>`).join("")}</table>
  <p style="color:#999;font-size:12px">Aviso automático do site da Beci Viagens · veja todos no sininho 🔔 do seu Painel.</p></div>`;
async function avisoCarrinho(req, env, cors) {
  const b = await req.json().catch(() => ({})), of = b.of || {}, c = b.cliente || {};
  const iata = x => /^[A-Z]{3}$/.test(x) ? x : "", o = iata(of.origem), d = iata(of.destino);
  if (!o || !d) return json({ erro: "Aviso inválido." }, cors, 400);
  const ip = req.headers.get("CF-Connecting-IP") || "?";
  if (!await umaVez(`car/${ip}/${o}${d}/${of.data}/${of.volta || ""}`, 1800)) return json({ ok: true, repetido: true }, cors);
  {   // trava abuso: no máximo 12 avisos de carrinho por hora do mesmo IP
    const c = caches.default, k = new Request(`https://cache.beci.local/aviso/carip/${encodeURIComponent(ip)}/${Math.floor(Date.now() / 3600e3)}`);
    const n = +(await (await c.match(k))?.text() || 0); if (n >= 12) return json({ ok: true }, cors);
    await c.put(k, new Response(String(n + 1), { headers: { "Cache-Control": "public, max-age=3600" } }));
  }
  const pes = Math.max(1, Math.min(9, +of.pessoas || 1)), valor = +of.valor > 0 && +of.valor < 200000 ? +of.valor * pes : null;
  const det = { origem: o, destino: d, cidade: h(of.cidade), ida: of.data, volta: of.volta || null, voo: h(of.resumo), pessoas: pes, valor,
    nome: h(c.nome).slice(0, 80) || null, email: h(c.email).slice(0, 120) || null, telefone: h(c.telefone).slice(0, 30) || null };
  const titulo = `🛒 Adicionou ao carrinho · ${o}→${d} · ida ${dataBR(of.data)}${valor ? " · " + brl(valor) : ""}`;
  await registrarAviso(env, "carrinho", titulo, det, cartaoAviso("Alguém adicionou uma viagem ao carrinho", "#7a1730", [
    ["Viagem", `${o} → ${d}${det.cidade ? " · " + det.cidade : ""}`], ["Datas", `ida ${dataBR(of.data)}${of.volta ? " · volta " + dataBR(of.volta) : " · só ida"}`],
    ["Voo", det.voo], ["Pessoas", pes], ["Valor no Pix", valor ? brl(valor) : ""], ["Cliente", [det.nome, det.email, det.telefone].filter(Boolean).join(" · ") || "visitante sem login"]]));
  return json({ ok: true }, cors);
}
async function criarPagamento(req, env, cors) {
  if (!env.INFINITEPAY_HANDLE) return json({ erro: "Pagamento ainda não configurado." }, cors, 503);
  const b = await req.json().catch(() => ({}));
  const valor = +b.valor, metodo = b.metodo === "cartao" ? "cartao" : "pix";
  if (!/^BECI-\d{1,9}$/.test(b.codigo || "") || !(valor > 0 && valor < 200000)) return json({ erro: "Pedido inválido." }, cors, 400);
  // Cartão: ACRESCIMO_CARTAO % a mais que o Pix (padrão 3%); os juros de cada parcela a InfinitePay soma no checkout (repasse de taxas)
  const acr = +(env.ACRESCIMO_CARTAO ?? 6);
  // Com a API Key da InfinitePay (INFINITEPAY_API_KEY): UM link com o preço do cartão e desconto no Pix, então o cliente paga certo
  // seja qual for o meio escolhido na tela da InfinitePay (Pix = preço do Pix; cartão = +ACRESCIMO_CARTAO % + juros da parcela).
  const comDesconto = !!env.INFINITEPAY_API_KEY;
  // A taxa da InfinitePay no crédito (TAXA_CARTAO, padrão 4,2%) é SEMPRE do cliente: preço do cartão = Pix × (1 + acréscimo) ÷ (1 − taxa),
  // então você recebe o Pix + ACRESCIMO_CARTAO % limpo; os juros das parcelas a InfinitePay soma por cima (repasse).
  const fator = (1 + acr / 100) / (1 - +(env.TAXA_CARTAO ?? 4.2) / 100);
  const total = comDesconto || metodo === "cartao" ? Math.round(valor * fator * 100) / 100 : valor;
  const corpo = { handle: env.INFINITEPAY_HANDLE, order_nsu: `${b.codigo}-${metodo}`,
    redirect_url: SITE_URL(env) + "?pagamento=1",
    items: [{ quantity: 1, price: Math.round(total * 100), description: String(b.descricao || "Passagem aérea").slice(0, 200) }] };
  if (comDesconto) corpo.options = { assured_installments: 0, require_delivery_address: false, discounts: { pix: Math.ceil((1 - 1 / fator) * 1e4) / 100 } };
  if (b.nome) corpo.customer = { name: String(b.nome).slice(0, 80), ...(b.email ? { email: String(b.email) } : {}),
    ...(b.telefone ? { phone_number: "+" + (String(b.telefone).replace(/\D/g, "").length <= 11 ? "55" : "") + String(b.telefone).replace(/\D/g, "") } : {}) };
  const r = await fetch("https://api.checkout.infinitepay.io/links", { method: "POST", headers: { "Content-Type": "application/json", ...(comDesconto ? { "X-Api-Key": env.INFINITEPAY_API_KEY } : {}) }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  const url = j.url || j.link || j.checkout_url || j.data?.url;
  if (!r.ok || !url) return json({ erro: "Não foi possível gerar o pagamento.", ...(env.DEBUG ? { detalhe: j } : {}) }, cors, 502);
  if (await umaVez("chk/" + b.codigo, 3 * 3600)) {   // compra quase concluída: abriu o pagamento e ainda não pagou
    const tel = String(b.telefone || "").replace(/\D/g, ""), wa = tel ? (tel.length <= 11 ? "55" : "") + tel : "";
    await registrarAviso(env, "checkout", `⏳ Quase comprou · ${b.codigo} · ${brl(valor)} no Pix · ${h(b.nome).slice(0, 40)}`,
      { codigo: b.codigo, valor, metodo, nome: h(b.nome).slice(0, 80), telefone: h(b.telefone).slice(0, 30), email: h(b.email).slice(0, 120), descricao: h(b.descricao) },
      cartaoAviso(`Compra quase concluída · ${h(b.codigo)}`, "#b26a00", [["Cliente", h(b.nome)], ["Telefone", h(b.telefone)], ["E-mail", h(b.email)],
        ["Viagem", h(b.descricao)], ["Valor", `${brl(valor)} no Pix${metodo == "cartao" ? " (escolheu cartão)" : ""}`],
        ["Situação", "Abriu o pagamento e ainda <u>não pagou</u>. Se não chegar o aviso de pago, chame no WhatsApp."],
        ["WhatsApp", wa ? `<a href="https://wa.me/${wa}">abrir conversa</a>` : ""]]));
  }
  return json({ url, total: Math.round(total * 100) / 100 }, cors);
}
async function verificarPagamento(q, env, cors) {
  const corpo = { handle: env.INFINITEPAY_HANDLE, order_nsu: q.get("order_nsu"), transaction_nsu: q.get("transaction_nsu"), slug: q.get("slug") };
  if (!corpo.handle || !corpo.order_nsu) return json({ erro: "Dados do pagamento incompletos." }, cors, 400);
  const r = await fetch("https://api.checkout.infinitepay.io/payment_check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  return json({ pago: !!j.paid, valor: (j.amount || 0) / 100, valor_pago: (j.paid_amount || 0) / 100, parcelas: j.installments || 1, metodo: j.capture_method || null }, cors);
}

// ---------- Aviso por e-mail para a Beci (Resend) ----------
// Variáveis: RESEND_KEY (secreta) e EMAIL_DONO (o e-mail usado no cadastro do Resend).
const h = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])).slice(0, 300);
const dataBR = s => s ? String(s).slice(0, 10).split("-").reverse().join("/") : "—";
const brl = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
async function avisarEmail(req, env, cors) {
  const b = await req.json().catch(() => ({})), p = b.pedido || {}, of = p.oferta || {};
  if (!/^BECI-\d{1,9}$/.test(b.codigo || "")) return json({ erro: "Pedido inválido." }, cors, 400);
  let pago = null;
  if (!b.order_nsu) return json({ erro: "Só avisamos pedidos pagos." }, cors, 400);
  {   // só envia se a InfinitePay confirmar o pagamento
    if (!String(b.order_nsu).startsWith(b.codigo)) return json({ erro: "Pedido inválido." }, cors, 400);
    const r = await fetch("https://api.checkout.infinitepay.io/payment_check", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handle: env.INFINITEPAY_HANDLE, order_nsu: b.order_nsu, transaction_nsu: b.transaction_nsu, slug: b.slug }) });
    const j = await r.json().catch(() => ({}));
    if (!j.paid) return json({ erro: "Pagamento não confirmado." }, cors, 400);
    pago = { valor: (j.paid_amount || j.amount || 0) / 100, parcelas: j.installments || 1, metodo: j.capture_method === "pix" ? "Pix" : "Cartão" };
  }
  // Marca o pedido como pago no painel do dono (Supabase), se configurado
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) await fetch(`${env.SUPABASE_URL}/rest/v1/pedidos?id=eq.${+b.codigo.slice(5)}`, { method: "PATCH",
    headers: { apikey: env.SUPABASE_SERVICE_KEY, ...(env.SUPABASE_SERVICE_KEY.startsWith("eyJ") ? { Authorization: "Bearer " + env.SUPABASE_SERVICE_KEY } : {}), "Content-Type": "application/json", Prefer: "return=minimal" },
    body: JSON.stringify({ status: "pago", pago_valor: pago.valor, pago_metodo: pago.metodo, pago_parcelas: pago.parcelas, pago_em: new Date().toISOString() }) }).catch(() => {});
  if (await umaVez("pago/" + b.codigo, 86400)) await registrarAviso(env, "pago", `✅ Pago · ${b.codigo} · ${brl(pago.valor)} no ${pago.metodo} · ${of.origem || ""}→${of.destino || ""}`,
    { codigo: b.codigo, valor: pago.valor, metodo: pago.metodo, parcelas: pago.parcelas, origem: h(of.origem), destino: h(of.destino), ida: p.data_ida, volta: p.data_volta, nome: h(p.nome), telefone: h(p.telefone) }, null);   // o e-mail completo sai logo abaixo
  else return json({ ok: true, repetido: true }, cors);
  if (!env.RESEND_KEY || !env.EMAIL_DONO) return json({ ok: true, email: false }, cors);
  const pax = (Array.isArray(p.passageiros) ? p.passageiros : []).slice(0, 20);
  const rota = `${h(of.origem)} → ${h(of.destino)}`;
  const assunto = `${pago ? "✅ PAGO" : "🆕 Novo pedido"} ${b.codigo} · ${of.origem || ""}→${of.destino || ""} · ida ${dataBR(p.data_ida)} · ${pax.length || 1} passageiro(s)${pago ? " · " + brl(pago.valor) : ""}`;
  const linha = (k, v) => v ? `<tr><td style="padding:4px 10px 4px 0;color:#777">${k}</td><td style="padding:4px 0"><b>${v}</b></td></tr>` : "";
  const html = `<div style="font-family:Arial,sans-serif;font-size:14px;color:#222;max-width:640px">
    <h2 style="color:#7a1730;margin:0 0 6px">${pago ? "Pagamento confirmado" : "Novo pedido no site"} · ${h(b.codigo)}</h2>
    ${pago ? `<p style="background:#e8f7ee;padding:10px;border-radius:8px">💰 <b>${brl(pago.valor)}</b> pago no ${pago.metodo}${pago.parcelas > 1 ? " em " + pago.parcelas + "x" : ""} (confirmado na InfinitePay). Emitir em até 1 hora.</p>` : ""}
    <table>${linha("Viagem", rota + (of.cidade ? " · " + h(of.cidade) : ""))}${linha("Datas", `ida ${dataBR(p.data_ida)}${p.data_volta ? " · volta " + dataBR(p.data_volta) : " · só ida"}`)}
      ${linha("Voo", h(of.resumo))}${linha("Valor", b.total ? brl(b.total) : "")}${linha("Classe / bagagem", [h(p.classe), h(p.bagagem)].filter(Boolean).join(" · "))}
      ${linha("Titular", `${h(p.nome)} · ${h(p.telefone)}`)}${linha("Observações", h(p.obs))}</table>
    <h3 style="margin:16px 0 6px">Passageiros para emissão (${pax.length})</h3>
    ${pax.map((x, i) => `<div style="border:1px solid #ddd;border-radius:8px;padding:8px 10px;margin:0 0 6px"><b>${i + 1}. ${h(x.nome)}</b> <span style="color:#777">(${h(x.tipo)})</span><br>
      Nascimento: <b>${dataBR(x.nascimento)}</b> · CPF: <b>${h(x.cpf)}</b>${x.rg ? ` · RG: <b>${h(x.rg)}</b>` : ""}<br>${h(x.telefone)} · ${h(x.email)}</div>`).join("") || "<p>—</p>"}
    <p style="color:#999;font-size:12px">Enviado automaticamente pelo site da Beci Viagens.</p></div>`;
  const r = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + env.RESEND_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: env.EMAIL_REMETENTE || "Site Beci Viagens <onboarding@resend.dev>", to: [env.EMAIL_DONO], subject: assunto.slice(0, 200), html,
      ...(pax[0]?.email ? { reply_to: String(pax[0].email).slice(0, 120) } : {}) }) });
  return r.ok ? json({ ok: true }, cors) : json({ erro: "Falha ao enviar e-mail." }, cors, 502);
}

export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": env.SITE || "*", "Access-Control-Allow-Headers": "Authorization", "Content-Type": "application/json" };
    cors["Access-Control-Allow-Headers"] = "Authorization, Content-Type, X-Dono"; cors["Access-Control-Allow-Methods"] = "GET, POST, OPTIONS";
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const q = new URL(req.url).searchParams;
    try {
      const modo = q.get("modo");
      if (modo === "datas") return json({ datas: [] }, cors);   // só Economilha: calendário de preços desligado (gastaria créditos demais)
      if (modo === "pagar" && req.method === "POST") return await criarPagamento(req, env, cors);
      if (modo === "custo" && req.method === "POST") return await gravarCusto(req, env, cors);
      if (modo === "combo" && req.method === "POST") return await precoCombo(req, env, cors);
      if (modo === "email" && req.method === "POST") return await avisarEmail(req, env, cors);
      if (modo === "aviso" && req.method === "POST") return await avisoCarrinho(req, env, cors);
      if (modo === "dono") return await infoDono(req, env, cors);
      if (modo === "verificar") return await verificarPagamento(q, env, cors);
      return modo === "aovivo" ? await buscaAoVivo(q, env, cors) : modo === "publico" ? await buscaPublica(q, env, cors, ehDono(req, env) || await ehAdmin(req, env).catch(() => false), req) : await buscaMilhas(req, q, env, cors);
    } catch (e) { return json({ erro: "Falha na busca. Tente de novo em instantes.", ...(env.DEBUG ? { detalhe: String(e.stack || e) } : {}) }, cors, 502); }
  },
};
