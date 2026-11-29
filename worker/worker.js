// Cloudflare Worker (grátis) da Beci Viagens. Guarda as chaves escondidas e faz duas buscas:
//  • ?modo=publico&origem=GRU,CGH&destino=BEL&data=2027-02-12  → voos e preços do dia (Travelpayouts), para os CLIENTES.
//  • ?origem=...&destino=...&data=...                           → milhas (Seats.aero), SÓ para o DONO logado.
//  • ?modo=aovivo&origem=GRU&destino=BEL&data=...&volta=...&pax=2 → preços AO VIVO (Duffel), só com token Live.
// Variáveis no Cloudflare: TRAVELPAYOUTS_TOKEN (secreta), DUFFEL_TOKEN (secreta, Live), SEATS_AERO_KEY (secreta, opcional),
// SUPABASE_URL, SUPABASE_ANON_KEY e SITE (ex.: https://beci-viagens.github.io).
const json = (obj, cors, status = 200) => new Response(JSON.stringify(obj), { status, headers: cors });
const codigos = s => String(s || "").toUpperCase().split(",").map(c => c.trim()).filter(c => /^[A-Z]{3}$/.test(c)).slice(0, 4);

async function buscaPublica(q, env, cors) {
  const ors = codigos(q.get("origem")), des = codigos(q.get("destino")), data = q.get("data") || "";
  if (!ors.length || !des.length || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return json({ erro: "Informe origem, destino e data." }, cors, 400);
  const pares = ors.flatMap(o => des.map(d => [o, d])).slice(0, 8);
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
    voos.push({ origem: d.origin_airport || d.origin, destino: d.destination_airport || d.destination, cias: d.airline, voo: d.flight_number,
      sai: String(d.departure_at).slice(11, 16), duracao: d.duration_to || d.duration || 0, paradas: d.transfers ?? 0,
      preco: Math.round(d.price), visto: busca ? `${busca[3]}-${busca[2]}-${busca[1]}` : null });
  }
  voos.sort((a, b) => a.preco - b.preco);
  return json({ voos: voos.slice(0, 40) }, { ...cors, "Cache-Control": "public, max-age=900" });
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

export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": env.SITE || "*", "Access-Control-Allow-Headers": "Authorization", "Content-Type": "application/json" };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    const q = new URL(req.url).searchParams;
    try {
      const modo = q.get("modo");
      return modo === "aovivo" ? await buscaAoVivo(q, env, cors) : modo === "publico" ? await buscaPublica(q, env, cors) : await buscaMilhas(req, q, env, cors);
    } catch (e) { return json({ erro: "Falha na busca. Tente de novo em instantes.", ...(env.DEBUG ? { detalhe: String(e.stack || e) } : {}) }, cors, 502); }
  },
};
