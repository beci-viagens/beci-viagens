"""Busca passagens em milhas saindo do Brasil e alerta em grupo de WhatsApp."""
import json, os, sys, time, tomllib, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

API = "https://seats.aero/partnerapi/availability"
CAB = {"economy": "Y", "premium": "W", "business": "J", "first": "F"}
REG_PT = {"Brasil": "Brasil", "South America": "América do Sul", "North America": "América do Norte",
          "Europe": "Europa", "Africa": "África", "Middle East": "Oriente Médio", "Asia": "Ásia", "Oceania": "Oceania"}
BR = {"GRU","CGH","VCP","GIG","SDU","BSB","CNF","REC","FOR","SSA","POA","CWB","FLN","BEL","MAO","NAT","MCZ",
      "JPA","AJU","THE","SLZ","CGB","CGR","GYN","VIX","IGU","NVT","JOI","LDB","MGF","UDI","RAO","PMW","PVH","RBR","MCP","BVB","PNZ","IOS","BPS","FEN"}
DATA = "data/estado.json"


def get(params, key):
    req = urllib.request.Request(f"{API}?{urllib.parse.urlencode(params)}",
                                 headers={"Partner-Authorization": key, "accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def buscar(cfg, key):
    c = CAB[cfg["cabine"]]
    hoje = date.today()
    for prog in cfg["programas"]:
        cursor = None
        for _ in range(5):  # até 5 páginas por programa
            p = {"source": prog, "cabin": cfg["cabine"], "origin_region": "South America",
                 "start_date": hoje.isoformat(), "end_date": (hoje + timedelta(days=330)).isoformat(), "take": 1000}
            if cursor: p["cursor"] = cursor
            try:
                r = get(p, key)
            except Exception as e:
                print(f"[{prog}] erro: {e}", file=sys.stderr); break
            for a in r.get("data", []):
                rt = a["Route"]
                if rt["OriginAirport"] not in cfg["origens"] or not a.get(f"{c}Available"):
                    continue
                milhas = int(a.get(f"{c}MileageCost") or 0)
                if not milhas: continue
                dst = rt["DestinationAirport"]
                yield {"origem": rt["OriginAirport"], "destino": dst, "data": a["Date"], "milhas": milhas,
                       "taxas": a.get(f"{c}TotalTaxes", 0) / 100, "moeda_taxas": a.get("TaxesCurrency", ""),
                       "direto": bool(a.get(f"{c}Direct")), "assentos": a.get(f"{c}RemainingSeats", 0),
                       "programa": prog, "regiao": "Brasil" if dst in BR else rt["DestinationRegion"],
                       "cias": a.get(f"{c}Airlines", "")}
            cursor = r.get("cursor")
            if not r.get("hasMore"): break
            time.sleep(1)


def demo():
    import random
    random.seed(1)
    dst = [("LIS","Europe"),("MAD","Europe"),("MIA","North America"),("JFK","North America"),("SCL","South America"),
           ("EZE","South America"),("REC","Brasil"),("NRT","Asia"),("DXB","Middle East"),("JNB","Africa")]
    base = {"Brasil":8000,"South America":15000,"North America":35000,"Europe":45000,"Asia":70000,"Middle East":55000,"Africa":45000}
    for o in ["GRU","GIG","BSB"]:
        for d, reg in dst:
            if o == d: continue
            yield {"origem": o, "destino": d, "data": (date.today()+timedelta(days=random.randint(20,300))).isoformat(),
                   "milhas": int(base[reg]*random.uniform(.7,1.5)//500*500), "taxas": random.randint(50,900), "moeda_taxas": "BRL",
                   "direto": random.random()<.4, "assentos": random.randint(1,9), "programa": random.choice(["smiles","azul","american","flyingblue"]),
                   "regiao": reg, "cias": "G3,LA"}


def post(url, data, headers):
    req = urllib.request.Request(url, json.dumps(data).encode(), {"Content-Type": "application/json", **headers})
    urllib.request.urlopen(req, timeout=30)


def whatsapp(txt):
    """Envia para grupo de WhatsApp via Z-API ou Evolution API."""
    grupo = os.getenv("WHATSAPP_GRUPO")
    if os.getenv("ZAPI_INSTANCIA") and grupo:
        post(f'https://api.z-api.io/instances/{os.getenv("ZAPI_INSTANCIA")}/token/{os.getenv("ZAPI_TOKEN")}/send-text',
             {"phone": grupo, "message": txt}, {"Client-Token": os.getenv("ZAPI_CLIENT_TOKEN", "")})
    elif os.getenv("EVOLUTION_URL") and grupo:
        post(f'{os.getenv("EVOLUTION_URL").rstrip("/")}/message/sendText/{os.getenv("EVOLUTION_INSTANCIA")}',
             {"number": grupo, "text": txt}, {"apikey": os.getenv("EVOLUTION_KEY", "")})
    else:
        print(txt)


def main():
    cfg = tomllib.load(open("config.toml", "rb"))
    key = os.getenv("SEATS_AERO_KEY")
    ofertas = list(demo() if "--demo" in sys.argv or not key else buscar(cfg, key))

    # melhor oferta por rota (origem, destino, programa)
    melhor = {}
    for o in ofertas:
        k = (o["origem"], o["destino"], o["programa"])
        if k not in melhor or o["milhas"] < melhor[k]["milhas"]:
            melhor[k] = o
    ofertas = sorted(melhor.values(), key=lambda o: o["milhas"])  # reordenado abaixo
    lim, mil = cfg["limite_reais"], cfg["milheiro"]
    for o in ofertas:
        taxas_brl = o["taxas"] * cfg["cotacao"].get(o["moeda_taxas"], 1)
        o["reais"] = round(o["milhas"] / 1000 * mil.get(o["programa"], 30) + taxas_brl)
        o["promo"] = o["reais"] <= lim.get(o["regiao"], 0)
        o["regiao_pt"] = REG_PT.get(o["regiao"], o["regiao"])

    ofertas.sort(key=lambda o: o["reais"])

    # evita alerta repetido: só realerta se cair 5%+ ou depois de 3 dias
    est = json.load(open(DATA)) if os.path.exists(DATA) else {}
    agora = datetime.now(timezone.utc)
    novas = []
    for o in ofertas:
        if not o["promo"]: continue
        k = f'{o["origem"]}-{o["destino"]}-{o["programa"]}'
        ant = est.get(k)
        if ant and o["milhas"] > ant["milhas"] * .95 and agora - datetime.fromisoformat(ant["em"]) < timedelta(days=3):
            continue
        est[k] = {"milhas": o["milhas"], "em": agora.isoformat()}
        novas.append(o)

    novas = sorted(novas, key=lambda o: o["reais"] / lim.get(o["regiao"], 1))[: cfg["max_alertas_por_execucao"]]
    if novas:
        linhas = ["✈️ *Beci Viagens · Passagens em milhas*\n"]
        for o in novas:
            linhas.append(f'*{o["origem"]} → {o["destino"]}* ({o["regiao_pt"]})\n'
                          f'💎 {o["milhas"]:,} milhas {o["programa"]} + {o["taxas"]:.0f} {o["moeda_taxas"]} taxas\n'
                          f'💰 ≈ R$ {o["reais"]:,} (milheiro balcão)\n'
                          f'📅 {o["data"]} · {"direto" if o["direto"] else "com conexão"} · {o["assentos"]} assento(s)\n'.replace(",", "."))
        whatsapp("\n".join(linhas))

    os.makedirs("data", exist_ok=True)
    json.dump(est, open(DATA, "w"))
    json.dump({"atualizado": agora.isoformat(), "demo": not key or "--demo" in sys.argv, "milheiro": mil, "cotacao": cfg["cotacao"], "ofertas": ofertas[:2000]}, open("docs/ofertas.json", "w"), ensure_ascii=False)
    print(f"{len(ofertas)} rotas, {len(novas)} alertas enviados")


if __name__ == "__main__":
    main()
