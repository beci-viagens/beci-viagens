// Cloudflare Worker (grátis) da Beci Viagens. Guarda as chaves escondidas e faz duas buscas:
//  • ?modo=publico&origem=GRU,CGH&destino=BEL&data=2027-02-12  → voos e preços do dia (Travelpayouts), para os CLIENTES.
//  • ?origem=...&destino=...&data=...                           → milhas (Seats.aero), SÓ para o DONO logado.
// Variáveis no Cloudflare: TRAVELPAYOUTS_TOKEN (secreta), SEATS_AERO_KEY (secreta, opcional),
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
      return q.get("modo") === "publico" ? await buscaPublica(q, env, cors) : await buscaMilhas(req, q, env, cors);
    } catch (e) { return json({ erro: "Falha na busca. Tente de novo em instantes." }, cors, 502); }
  },
};
