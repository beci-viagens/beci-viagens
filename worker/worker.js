// Cloudflare Worker (grátis) da Beci Viagens. Guarda as chaves escondidas e faz duas buscas:
//  • ?modo=publico&origem=GRU,CGH&destino=BEL&data=2027-02-12  → voos e preços do dia (Travelpayouts), para os CLIENTES.
//  • ?origem=...&destino=...&data=...                           → milhas (Seats.aero), SÓ para o DONO logado.
//  • ?modo=aovivo&origem=GRU&destino=BEL&data=...&volta=...&pax=2 → preços AO VIVO (Duffel), só com token Live.
// Variáveis no Cloudflare: TRAVELPAYOUTS_TOKEN (secreta), SEATS_AERO_KEY (secreta: liga os voos por milhas na pesquisa do cliente),
// INFINITEPAY_HANDLE (InfiniteTag, sem $) e TAXA_CARTAO (opcional, padrão 4.2) para o pagamento,
// SERPAPI_KEY (secreta: preço de mercado do Google Voos), DUFFEL_TOKEN (secreta, Live), MARGEM (opcional, padrão 15), DESCONTO (% abaixo do mercado, padrão 3), MARGEM_MIN (padrão 5),
// SUPABASE_URL, SUPABASE_ANON_KEY e SITE (ex.: https://beci-viagens.github.io).
const json = (obj, cors, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });
const codigos = s => String(s || "").toUpperCase().split(",").map(c => c.trim()).filter(c => /^[A-Z]{3}$/.test(c)).slice(0, 4);

// ---------- Preço de venda a partir das MILHAS (Seats.aero), sem revelar milhas ao cliente ----------
// Milheiro: preços fixos da Beci + cotação do Balcão de Milhas (com folga de R$ 1) + reservas.
const MIL_FIXO = { smiles: 16, azul: 14, latampass: 25 };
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
      ["american", "aadvantage"], ["flyingblue", "flying blue"], ["delta", "delta"], ["united", "united"], ["aeroplan", "aeroplan"], ["lifemiles", "lifemiles"], ["qatar", "qatar"]];
    for (const pr of m ? JSON.parse(m[1]).programas || [] : []) {
      const n = (pr.nome || "").toLowerCase(), k = nomes.find(([, x]) => n.includes(x));
      if (k && pr.milheiro && !v["_" + k[0]]) { v[k[0]] = +pr.milheiro + 1; v["_" + k[0]] = 1; }
    }
  } catch (e) {}
  Object.assign(v, MIL_FIXO); MIL = { em: Date.now(), v }; return v;
}
async function voosEmMilhas(ors, des, data, env, ate) {   // ate: último dia (para buscar um período de uma vez)
  if (!env.SEATS_AERO_KEY) return [];
  const janela = +(env.FRESCOR_MIN || 1440) * 6e4;   // só vagas vistas pelo Seats.aero nas últimas 24 h (cada voo leva a hora em que foi visto)
  const reserva = Math.max(janela, +(env.FRESCOR_RESERVA_MIN || 0) * 6e4);   // nunca mostra voo visto há mais de 24 h
  const u = new URL("https://seats.aero/partnerapi/search");
  u.search = new URLSearchParams({ origin_airport: ors.join(","), destination_airport: des.join(","), start_date: data, end_date: ate || data,
    cabins: "economy", include_trips: "true", take: "500" });
  const cache = caches.default, chave = new Request(u.toString().replace("seats.aero", "cache.beci.local"));
  let r = await cache.match(chave);
  if (!r) {   // todas as páginas (o Seats.aero devolve no máximo 500 por vez)
    const dados = [];
    for (let pag = 0, cursor = null; pag < 4; pag++) {
      if (cursor) u.searchParams.set("cursor", cursor);
      const res = await fetch(u, { headers: { "Partner-Authorization": env.SEATS_AERO_KEY, accept: "application/json" } });
      if (!res.ok) { if (!pag) return []; break; }
      const jj = await res.json(); dados.push(...(jj.data || []));
      if (!jj.hasMore || !jj.cursor) break; cursor = jj.cursor;
    }
    r = new Response(JSON.stringify({ data: dados }), { headers: { "Cache-Control": "public, max-age=300" } });   // 5 min: sempre o mais novo do Seats.aero
    await cache.put(chave, r.clone());
  }
  const j = await r.json(), mil = await milheiros(), margem = +(env.MARGEM || 15), melhor = new Map();
  for (const a of j.data || []) for (const t of a.AvailabilityTrips || []) {
    const dia = String(t.DepartsAt || "").slice(0, 10);
    if ((t.Cabin || "economy") !== "economy" || dia < data || dia > (ate || data)) continue;
    let prog = t.Source || a.Source; prog = { latam: "latampass", copa: "connectmiles" }[prog] || prog;   // todos os programas do Seats.aero
    if (prog === "azul" && String(t.Carriers || "").split(",").some(c => c.trim() && c.trim() !== "AD")) prog = "azul_mundo";
    if (!t.MileageCost) continue;
    const milh = mil[prog] || +(env.MILHEIRO_PADRAO || 100);   // programa sem cotação: milheiro alto, para nunca vender abaixo do custo
    const visto = t.UpdatedAt || a.UpdatedAt;
    const idade = visto ? Date.now() - Date.parse(visto) : Infinity;
    if (idade > reserva) continue;   // muito antiga: nunca mostra
    const velho = idade > janela;     // mais de 24 h: só entra se não houver nada fresco
    const moeda = t.TaxesCurrency || a.TaxesCurrency || (/^(smiles|azul|azul_mundo|livelo)$/.test(prog) ? "BRL" : "USD");
    const taxa = await emReais((t.TotalTaxes || 0) / 100, moeda);
    if (taxa == null) continue;
    const custo = Math.round(t.MileageCost / 1000 * milh + taxa), preco = Math.ceil(custo * (1 + margem / 100) / 10) * 10;
    const voo = String(t.FlightNumbers || "").replace(/\s/g, "").replace(/,/g, " + ");
    const k = voo + t.DepartsAt;
    const ant = melhor.get(k);
    if (!ant || (ant.velho && !velho) || (!!ant.velho === velho && ant.preco > preco)) melhor.set(k, { ...(velho ? { velho: true } : {}), origem: t.OriginAirport, destino: t.DestinationAirport,
      cias: [...new Set(String(t.Carriers || "").split(",").map(c => c.trim()).filter(Boolean))].join(","),
      voo, dia, sai: String(t.DepartsAt).slice(11, 16), duracao: t.TotalDuration || 0, paradas: t.Stops || 0, preco, custo, visto, beci: true,
      _int: { programa: prog, milhas: t.MileageCost, taxas: Math.round(taxa), milheiro: milh, custo } });
  }
  return [...melhor.values()];
}

// ---------- Voos em MILHAS AO VIVO (Economilha): busca na hora, direto nos programas ----------
// Variáveis no Cloudflare: ECONOMILHA_KEY (secreta: com ela, o site mostra SÓ voos ao vivo da Economilha no lugar do Seats.aero),
// ECONOMILHA_PROGRAMAS (padrão SMILES,LATAM,AZUL), ECONOMILHA_CACHE_MIN (padrão 15: guarda cada busca 15 min para economizar créditos),
// ECONOMILHA_MAX_PARES (padrão 3: no máximo 3 pares de aeroportos por busca), ECONOMILHA_CLUBE=1 (usa as tarifas do Clube Smiles).
// Custo: 1 crédito por programa em cada trecho (ex.: Smiles + LATAM + Azul = 3 créditos por trecho).
const ECO_PROG = { SMILES: "smiles", SMILES_CONCIERGE: "smiles", LATAM: "latampass", AZUL: "azul", AZUL_INTERLINE: "azul_mundo", TAP: "tap",
  TAP_STAR_ALLIANCE: "tap", AADVANTAGE: "american", AIRCANADA: "aeroplan", COPA: "connectmiles", DELTA: "delta", TURKISH: "turkish", QANTAS: "qantas",
  JETBLUE: "jetblue", AEROMEXICO: "aeromexico", ETIHAD: "etihad", ALASKA: "alaska", VIRGIN_ATLANTIC: "virginatlantic", FINNAIR: "finnair", LIVELO: "livelo", ESFERA: "esfera" };
async function buscaEconomilha(o, d, data, prog, env) {
  const corpo = { airlineLoyalty: [prog], priceType: "MILES", tripType: "ONE_WAY", cabinType: "ECONOMY", origin: o, destination: d,
    departureDate: data, passengers: { adults: 1 }, responseFormat: "PARSED" };
  const cache = caches.default, chave = new Request(`https://cache.beci.local/eco/${prog}/${o}-${d}/${data}`);
  const r0 = await cache.match(chave);
  if (r0) return r0.json();
  const res = await fetch("https://api.economilha.com/flights/search", { method: "POST", body: JSON.stringify(corpo),
    headers: { "x-api-key": env.ECONOMILHA_KEY, Accept: "application/vnd.economilha.v1+json", "Content-Type": "application/json" } }).catch(() => null);
  if (!res?.ok) return null;
  const j = await res.json(), it = j.results?.[0];
  if (!it?.success) return null;   // falha do programa (não gasta crédito): não guarda, tenta de novo na próxima busca
  const out = { visto: new Date().toISOString(), flights: it.flights || [] };
  await cache.put(chave, new Response(JSON.stringify(out), { headers: { "Cache-Control": "public, max-age=" + 60 * +(env.ECONOMILHA_CACHE_MIN || 15) } }));
  return out;
}
async function voosEconomilha(ors, des, data, env) {
  const progs = String(env.ECONOMILHA_PROGRAMAS || "SMILES,LATAM,AZUL").split(",").map(x => x.trim().toUpperCase()).filter(x => ECO_PROG[x]);
  const pares = ors.flatMap(o => des.map(d => [o, d])).filter(([o, d]) => o !== d).slice(0, +(env.ECONOMILHA_MAX_PARES || 3));
  const mil = await milheiros(), margem = +(env.MARGEM || 15), melhor = new Map();
  const res = await Promise.all(pares.flatMap(([o, d]) => progs.map(async p => [p, await buscaEconomilha(o, d, data, p, env).catch(() => null)])));
  for (const [p, r] of res) for (const f of r?.flights || []) {
    const prog = ECO_PROG[p], milh = mil[prog] || +(env.MILHEIRO_PADRAO || 100);
    let fare = null, custo = Infinity;
    for (const t of f.fares || []) {
      if (!(t.miles > 0) || (t.cabin && t.cabin !== "ECONOMY") || t.money > 0) continue;   // só tarifa paga toda em milhas (+ taxas), cabine econômica
      if (/CLUB/.test(t.fareType || "") && env.ECONOMILHA_CLUBE !== "1") continue;      // tarifa do Clube Smiles: só se a Beci for assinante (ECONOMILHA_CLUBE=1)
      const c = Math.round(t.miles / 1000 * milh + (t.totalMoney || 0));
      if (c < custo) { custo = c; fare = t; }
    }
    if (!fare || String(f.departureDate).slice(0, 10) !== data) continue;
    const legs = f.legs || [], voo = legs.map(l => l.airlineCode + l.flightNumber).join(" + ") || f.flightCode || "";
    const preco = Math.ceil(custo * (1 + margem / 100) / 10) * 10, k = voo + f.departureDate;
    if (melhor.has(k) && melhor.get(k).custo <= custo) continue;
    melhor.set(k, { origem: f.origin, destino: f.destination, cias: [...new Set(legs.map(l => l.airlineCode))].join(",") || p.slice(0, 2),
      voo, dia: data, sai: String(f.departureDate).slice(11, 16), duracao: f.durationMinutes || 0, paradas: f.stops || 0, preco, custo, visto: r.visto, beci: true, aoVivo: true,
      ...(fare.totalMoney ? {} : { confirmar: true }),   // sem taxa na resposta (ex.: Smiles internacional): taxa a confirmar
      _int: { programa: prog, milhas: fare.miles, taxas: Math.round(fare.totalMoney || 0), milheiro: milh, custo } });
  }
  return [...melhor.values()];
}

// Preço de MERCADO ao vivo, voo a voo (Duffel: direto das companhias, os mesmos voos do Skyscanner).
// Só usa token Live (ou teste=1 para testes internos), para o cliente nunca ver voos fictícios.
async function mercadoAoVivo(ors, des, data, env, teste) {
  const tok = env.DUFFEL_TOKEN || "";
  if (!tok.startsWith("duffel_live_") && !teste) return [];
  const pares = ors.slice(0, 3).flatMap(o => des.slice(0, 2).map(d => [o, d])).slice(0, 4), out = new Map();
  await Promise.all(pares.map(async ([o, d]) => {
    const r = await fetch("https://api.duffel.com/air/offer_requests?return_offers=true&supplier_timeout=12000", { method: "POST",
      headers: { Authorization: "Bearer " + tok, "Duffel-Version": "v2", Accept: "application/json", "Content-Type": "application/json" },
      body: JSON.stringify({ data: { slices: [{ origin: o, destination: d, departure_date: data }], passengers: [{ type: "adult" }], cabin_class: "economy" } }) }).catch(() => null);
    if (!r?.ok) return;
    for (const of of (await r.json()).data?.offers || []) {
      const g = of.slices[0].segments, a = g[0], z = g[g.length - 1];
      const voo = g.map(x => (x.marketing_carrier?.iata_code || "") + x.marketing_carrier_flight_number).join(" + ");
      const preco = await emReais(+of.total_amount, of.total_currency); if (preco == null) continue;
      const k = voo + a.departing_at.slice(0, 16);
      if (!out.has(k) || out.get(k).preco > preco) out.set(k, { origem: a.origin.iata_code, destino: z.destination.iata_code,
        cias: [...new Set(g.map(x => x.operating_carrier?.iata_code || x.marketing_carrier?.iata_code))].join(","), voo,
        sai: a.departing_at.slice(11, 16), duracao: minutos(of.slices[0].duration), paradas: g.length - 1, preco: Math.round(preco), visto: new Date().toISOString().slice(0, 10), aoVivo: true });
    }
  }));
  return [...out.values()];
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

// Datas próximas com preço ATUAL (visto hoje ou ontem): uma consulta ao Seats.aero para o período inteiro
// + Travelpayouts do(s) mês(es). Devolve o menor preço de cada dia.
async function datasComPreco(q, env, cors) {
  const ors = codigos(q.get("origem")), des = codigos(q.get("destino")), data = q.get("data") || "", jan = Math.min(15, +q.get("janela") || 10);
  if (!ors.length || !des.length || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return json({ erro: "Informe origem, destino e data." }, cors, 400);
  const d0 = Date.parse(data + "T12:00:00Z"), hoje = new Date().toISOString().slice(0, 10), iso = ms => new Date(ms).toISOString().slice(0, 10);
  const mes = /^\d{4}-\d{2}$/.test(q.get("mes") || "") ? q.get("mes") : "";   // calendário: o mês inteiro
  const ini = mes ? [mes + "-01", hoje].sort()[1] : [iso(d0 - jan * 864e5), hoje].sort()[1];
  const fim = mes ? iso(Date.UTC(+mes.slice(0, 4), +mes.slice(5, 7), 0)) : iso(d0 + jan * 864e5);
  if (mes && fim < hoje) return json({ datas: [] }, cors);
  const porDia = new Map(), anota = (dia, preco) => { if (dia >= ini && dia <= fim && (mes || dia !== data) && (!porDia.has(dia) || porDia.get(dia) > preco)) porDia.set(dia, preco); };
  const todosM = await voosEmMilhas(ors, des, ini, env, fim).catch(() => []), diaFresco = new Set(todosM.filter(v => !v.velho).map(v => v.dia));
  for (const v of todosM) if (!v.velho || !diaFresco.has(v.dia)) anota(v.dia, v.preco);   // no dia com vaga fresca, só ela conta
  if (mes) return json({ mes, datas: [...porDia].map(([dia, preco]) => ({ dia, preco })).sort((a, b) => a.dia.localeCompare(b.dia)) }, { ...cors, "Cache-Control": "public, max-age=300" });
  const datas = [...porDia].map(([dia, preco]) => ({ dia, preco })).sort((a, b) => Math.abs(Date.parse(a.dia) - d0) - Math.abs(Date.parse(b.dia) - d0));
  return json({ datas: datas.slice(0, 8) }, { ...cors, "Cache-Control": "public, max-age=300" });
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
const ehDono = (req, env) => !!env.DONO_CHAVE && req.headers.get("X-Dono") === env.DONO_CHAVE;
// Dono logado no site (Supabase, papel admin): vê milhas, programa, taxas, custo e lucro de cada voo
async function ehAdmin(req, env) {
  const tok = (req.headers.get("Authorization") || "").replace("Bearer ", "");
  if (!tok || !env.SUPABASE_URL) return false;
  const sb = path => fetch(env.SUPABASE_URL + path, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + tok } });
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
async function buscaPublica(q, env, cors, dono = false, req = null) {
  const ors = codigos(q.get("origem")), des = codigos(q.get("destino")), data = q.get("data") || "";
  if (!ors.length || !des.length || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return json({ erro: "Informe origem, destino e data." }, cors, 400);
  // Economilha (ao vivo) só na pesquisa do cliente (com "busca"); calendário e datas próximas não gastam créditos
  const aoVivo = !!(env.ECONOMILHA_KEY && q.get("busca"));
  if (aoVivo && !dono && req && !(await podeBuscar(req, q, env))) return json({ limite: true, voos: [], max: +(env.BUSCAS_POR_DIA || 3) }, { ...cors, "Cache-Control": "no-store" });
  const pares = ors.flatMap(o => des.map(d => [o, d])).slice(0, 8);
  const milhas = (aoVivo ? voosEconomilha : voosEmMilhas)(ors, des, data, env).catch(() => []), google = mercadoGoogle(ors, des, data, env).catch(() => []);
  const resp = await Promise.all(pares.map(async ([o, d]) => {
    const u = new URL("https://api.travelpayouts.com/aviasales/v3/prices_for_dates");
    u.search = new URLSearchParams({ origin: o, destination: d, departure_at: data, one_way: "true", unique: "false",
      sorting: "price", direct: "false", currency: "brl", market: "br", limit: "30", page: "1" });
    const r = await fetch(u, { headers: { "X-Access-Token": env.TRAVELPAYOUTS_TOKEN } });
    return r.ok ? (await r.json()).data || [] : [];
  }));
  const vistos = new Set(), voos = [];
  for (const d of resp.flat()) {
    const k = `${d.airline}${d.flight_number}${d.departure_at}`;
    if (vistos.has(k) || !String(d.departure_at).startsWith(data)) continue;
    vistos.add(k);
    const busca = /search_date=(\d{2})(\d{2})(\d{4})/.exec(d.link || "");
    const vistoTP = busca ? Date.UTC(+busca[3], +busca[2] - 1, +busca[1]) : 0;
    const atrasado = !vistoTP || Date.now() - vistoTP > (+(env.MERCADO_MAX_DIAS ?? 1) + 1) * 864e5;   // visto antes de ontem: não serve para comparar
    if (atrasado) continue;
    voos.push({ origem: d.origin_airport || d.origin, destino: d.destination_airport || d.destination, cias: d.airline, voo: d.flight_number,
      sai: String(d.departure_at).slice(11, 16), duracao: d.duration_to || d.duration || 0, paradas: d.transfers ?? 0,
      preco: Math.round(d.price), visto: busca ? `${busca[3]}-${busca[2]}-${busca[1]}` : null });
  }
  // Voo que a Beci emite por milhas tem prioridade (preço garantido sem prejuízo); os demais ficam com o preço de mercado
  const vivo = await mercadoAoVivo(ors, des, data, env, q.get("teste") === "1").catch(() => []);
  const chaveVoo = v => String(v.voo).split(" + ")[0].replace(/^([A-Z0-9]{2})(\d+)$/, (m, c, n) => c + (+n));
  for (const v of voos) v.voo = `${v.cias}${v.voo}`;                       // Travelpayouts: "AD" + "4840" → "AD4840"
  const doMercado = new Map();
  const goo = await google;   // Google Voos (do momento) tem prioridade; sem ele, usa o Travelpayouts
  for (const v of [...(goo.length ? goo : voos), ...vivo]) { const k = chaveVoo(v); if (!doMercado.has(k) || v.aoVivo || doMercado.get(k).preco > v.preco) doMercado.set(k, v); }
  const todasM = await milhas, temFresco = todasM.some(v => !v.velho);
  const daBeci = temFresco ? todasM.filter(v => !v.velho) : todasM, ja = new Set(daBeci.map(chaveVoo));   // sem vaga fresca: usa a mais recente (até 14 dias)
  // Compete com o mercado: mesmo voo um pouco mais barato (DESCONTO %, mín. R$ 10), nunca abaixo de custo + MARGEM_MIN %
  const merc = new Map([...doMercado].map(([k, v]) => [k, v.preco]));
  const desc = +(env.DESCONTO || 3), mmin = +(env.MARGEM_MIN || 5);
  for (const v of daBeci) {
    const m = merc.get(chaveVoo(v));
    if (m) { const alvo = Math.floor(Math.min(m * (1 - desc / 100), m - 10) / 10) * 10, piso = Math.ceil(v.custo * (1 + mmin / 100) / 10) * 10;
      if (alvo < piso) { v.fora = true; continue; }   // abaixo do Skyscanner daria prejuízo: não mostra
      v.preco = alvo; v.mercado = m; }   // sempre abaixo do mercado (Skyscanner): DESCONTO %, mín. R$ 10
  }
  const beci = daBeci.filter(v => !v.fora);
  for (const v of beci) { if (v.velho) v.confirmar = true; /* visto há mais de 24 h: preço a confirmar */ delete v.custo; delete v.velho; /* o custo nunca vai para o cliente; milhas só para o dono */ if (dono) v.interno = { ...v._int, lucro: v.preco - v._int.custo }; delete v._int; }
  for (const v of beci) delete v.aoVivo;
  const todos = env.SO_MILHAS === "0" ? [...beci, ...vivo.filter(v => !ja.has(chaveVoo(v)))] : beci;   // padrão: só os voos em milhas (os que a Beci emite)
  todos.sort((a, b) => a.preco - b.preco);
  return json({ voos: todos.slice(0, 80) }, { ...cors, "Cache-Control": dono || aoVivo ? "no-store" : "public, max-age=120", Vary: "X-Dono" });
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
  const sb = path => fetch(env.SUPABASE_URL + path, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + tok } });
  const ru = tok ? await sb("/auth/v1/user") : null, user = ru?.ok ? await ru.json() : null;
  const perfil = user ? (await (await sb(`/rest/v1/perfis?select=papel&id=eq.${user.id}`)).json())[0] : null;
  if (perfil?.papel !== "admin") return json({ erro: "Acesso restrito ao dono." }, cors, 403);
  if (!q.get("origem") || !q.get("destino") || !q.get("data")) return json({ erro: "faltam origem, destino ou data" }, cors, 400);
  const api = new URL("https://seats.aero/partnerapi/search");
  api.search = new URLSearchParams({
    origin_airport: q.get("origem"), destination_airport: q.get("destino"),
    start_date: q.get("data"), end_date: q.get("data"), cabins: q.get("cabine") || "economy",
    include_trips: "true", only_direct_flights: q.get("direto") === "1" ? "true" : "false", take: "500",
  });
  const r = await fetch(api, { headers: { "Partner-Authorization": env.SEATS_AERO_KEY, accept: "application/json" } });
  if (!r.ok) return json({ erro: `Seats.aero respondeu ${r.status}` }, cors, 502);
  const j = await r.json(), voos = [];
  for (const a of j.data || []) for (const t of a.AvailabilityTrips || []) voos.push({
    programa: t.Source || a.Source, voos: t.FlightNumbers, cias: t.Carriers, sai: t.DepartsAt, chega: t.ArrivesAt,
    origem: t.OriginAirport || a.Route?.OriginAirport, destino: t.DestinationAirport || a.Route?.DestinationAirport,
    paradas: t.Stops, duracao: t.TotalDuration, milhas: t.MileageCost, taxas: (t.TotalTaxes || 0) / 100,
    moeda: t.TaxesCurrency || a.TaxesCurrency, assentos: t.RemainingSeats, cabine: t.Cabin,
  });
  return json({ voos }, cors);
}

// ---------- Pagamento (InfinitePay Checkout Integrado) ----------
// Variáveis: INFINITEPAY_HANDLE (a InfiniteTag da Beci, sem o "$"), TAXA_CARTAO (% repassada no cartão, padrão 4.2).
const SITE_URL = env => (env.SITE || "https://beci-viagens.github.io") + "/beci-viagens/";
async function criarPagamento(req, env, cors) {
  if (!env.INFINITEPAY_HANDLE) return json({ erro: "Pagamento ainda não configurado." }, cors, 503);
  const b = await req.json().catch(() => ({}));
  const valor = +b.valor, metodo = b.metodo === "cartao" ? "cartao" : "pix";
  if (!/^BECI-\d{1,9}$/.test(b.codigo || "") || !(valor > 0 && valor < 200000)) return json({ erro: "Pedido inválido." }, cors, 400);
  const total = metodo === "cartao" ? valor / (1 - (+(env.TAXA_CARTAO || 4.2)) / 100) : valor;   // no cartão o cliente paga a taxa
  const corpo = { handle: env.INFINITEPAY_HANDLE, order_nsu: `${b.codigo}-${metodo}`,
    redirect_url: SITE_URL(env) + "?pagamento=1",
    items: [{ quantity: 1, price: Math.round(total * 100), description: String(b.descricao || "Passagem aérea").slice(0, 200) }] };
  if (b.nome) corpo.customer = { name: String(b.nome).slice(0, 80), ...(b.email ? { email: String(b.email) } : {}),
    ...(b.telefone ? { phone_number: "+" + (String(b.telefone).replace(/\D/g, "").length <= 11 ? "55" : "") + String(b.telefone).replace(/\D/g, "") } : {}) };
  const r = await fetch("https://api.checkout.infinitepay.io/links", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(corpo) });
  const j = await r.json().catch(() => ({}));
  const url = j.url || j.link || j.checkout_url || j.data?.url;
  if (!r.ok || !url) return json({ erro: "Não foi possível gerar o pagamento.", ...(env.DEBUG ? { detalhe: j } : {}) }, cors, 502);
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
      if (modo === "datas") return await datasComPreco(q, env, cors);
      if (modo === "pagar" && req.method === "POST") return await criarPagamento(req, env, cors);
      if (modo === "email" && req.method === "POST") return await avisarEmail(req, env, cors);
      if (modo === "dono") return await infoDono(req, env, cors);
      if (modo === "verificar") return await verificarPagamento(q, env, cors);
      return modo === "aovivo" ? await buscaAoVivo(q, env, cors) : modo === "publico" ? await buscaPublica(q, env, cors, ehDono(req, env) || await ehAdmin(req, env).catch(() => false), req) : await buscaMilhas(req, q, env, cors);
    } catch (e) { return json({ erro: "Falha na busca. Tente de novo em instantes.", ...(env.DEBUG ? { detalhe: String(e.stack || e) } : {}) }, cors, 502); }
  },
};
