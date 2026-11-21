// Cloudflare Worker (grátis): repassa a busca ao Seats.aero sem expor sua chave no site.
// Variáveis: SEATS_AERO_KEY (secreta), SUPABASE_URL, SUPABASE_ANON_KEY e SITE (ex.: https://seuusuario.github.io).
// Só responde para quem está logado com conta de DONO (papel admin) no site.
export default {
  async fetch(req, env) {
    const cors = { "Access-Control-Allow-Origin": env.SITE || "*", "Access-Control-Allow-Headers": "Authorization", "Content-Type": "application/json" };
    if (req.method === "OPTIONS") return new Response(null, { headers: cors });
    // Confere se quem pede é o dono
    const tok = (req.headers.get("Authorization") || "").replace("Bearer ", "");
    const sb = (path) => fetch(env.SUPABASE_URL + path, { headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: "Bearer " + tok } });
    const ru = tok ? await sb("/auth/v1/user") : null, user = ru?.ok ? await ru.json() : null;
    const perfil = user ? (await (await sb(`/rest/v1/perfis?select=papel&id=eq.${user.id}`)).json())[0] : null;
    if (perfil?.papel !== "admin") return new Response(JSON.stringify({ erro: "Acesso restrito ao dono." }), { status: 403, headers: cors });
    const u = new URL(req.url), q = u.searchParams;
    if (!q.get("origem") || !q.get("destino") || !q.get("data"))
      return new Response(JSON.stringify({ erro: "faltam origem, destino ou data" }), { status: 400, headers: cors });
    const api = new URL("https://seats.aero/partnerapi/search");
    api.search = new URLSearchParams({
      origin_airport: q.get("origem"), destination_airport: q.get("destino"),
      start_date: q.get("data"), end_date: q.get("data"), cabins: q.get("cabine") || "economy",
      include_trips: "true", only_direct_flights: q.get("direto") === "1" ? "true" : "false", take: "500",
    });
    const r = await fetch(api, { headers: { "Partner-Authorization": env.SEATS_AERO_KEY, accept: "application/json" } });
    if (!r.ok) return new Response(JSON.stringify({ erro: `Seats.aero respondeu ${r.status}` }), { status: 502, headers: cors });
    const j = await r.json();
    const voos = [];
    for (const a of j.data || []) for (const t of a.AvailabilityTrips || []) voos.push({
      programa: t.Source || a.Source, voos: t.FlightNumbers, cias: t.Carriers, sai: t.DepartsAt, chega: t.ArrivesAt,
      origem: t.OriginAirport || a.Route?.OriginAirport, destino: t.DestinationAirport || a.Route?.DestinationAirport,
      paradas: t.Stops, duracao: t.TotalDuration, milhas: t.MileageCost, taxas: (t.TotalTaxes || 0) / 100,
      moeda: t.TaxesCurrency || a.TaxesCurrency, assentos: t.RemainingSeats, cabine: t.Cabin,
    });
    return new Response(JSON.stringify({ voos }), { headers: cors });
  },
};
