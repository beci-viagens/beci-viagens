"""Busca (a cada 15 min, em rodízio) passagens em milhas saindo do Brasil e alerta em grupo de WhatsApp."""
import json, os, sys, time, tomllib, urllib.parse, urllib.request
from datetime import date, datetime, timedelta, timezone

API = "https://seats.aero/partnerapi/availability"
CAB = {"economy": "Y", "premium": "W", "business": "J", "first": "F"}
REG_PT = {"Brasil": "Brasil", "South America": "América do Sul", "North America": "América do Norte",
          "Europe": "Europa", "Africa": "África", "Middle East": "Oriente Médio", "Asia": "Ásia", "Oceania": "Oceania"}
BR = {"GRU","CGH","VCP","GIG","SDU","BSB","CNF","REC","FOR","SSA","POA","CWB","FLN","BEL","MAO","NAT","MCZ",
      "JPA","AJU","THE","SLZ","CGB","CGR","GYN","VIX","IGU","NVT","JOI","LDB","MGF","UDI","RAO","PMW","PVH","RBR","MCP","BVB","PNZ","IOS","BPS","FEN"}
DATA = "data/estado.json"
CACHE = "data/cache.json"


def get(params, key):
    req = urllib.request.Request(f"{API}?{urllib.parse.urlencode(params)}",
                                 headers={"Partner-Authorization": key, "accept": "application/json"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def buscar_programa(prog, cfg, key, max_consultas):
    """Busca um programa. Devolve (ofertas, consultas_usadas, deu_certo)."""
    c, hoje, cursor, ofertas, usadas = CAB[cfg["cabine"]], date.today(), None, [], 0
    while usadas < min(5, max_consultas):
        p = {"source": prog, "cabin": cfg["cabine"], "origin_region": "South America",
             "start_date": hoje.isoformat(), "end_date": (hoje + timedelta(days=330)).isoformat(), "take": 1000}
        if cursor: p["cursor"] = cursor
        usadas += 1
        try:
            r = get(p, key)
        except Exception as e:
            print(f"[{prog}] não suportado ou erro no Seats.aero: {e}", file=sys.stderr)
            return ofertas, usadas, False
        for a in r.get("data", []):
            rt = a["Route"]
            if rt["OriginAirport"] not in cfg["origens"] or not a.get(f"{c}Available"):
                continue
            milhas = int(a.get(f"{c}MileageCost") or 0)
            if not milhas: continue
            dst = rt["DestinationAirport"]
            ofertas.append({"origem": rt["OriginAirport"], "destino": dst, "data": a["Date"], "milhas": milhas,
                   "taxas": a.get(f"{c}TotalTaxes", 0) / 100, "moeda_taxas": a.get("TaxesCurrency", ""),
                   "direto": bool(a.get(f"{c}Direct")), "assentos": a.get(f"{c}RemainingSeats", 0),
                   "programa": prog, "regiao": "Brasil" if dst in BR else rt["DestinationRegion"],
                   "cias": a.get(f"{c}Airlines", "")})
        cursor = r.get("cursor")
        if not r.get("hasMore"): break
        time.sleep(1)
    return ofertas, usadas, True


def buscar(cfg, key):
    """Rodízio: a cada execução atualiza os programas com dados mais antigos, dentro do limite
    de consultas, e devolve o cache completo (dados de até 24 h)."""
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    agora = datetime.now(timezone.utc)
    velho = lambda prog: datetime.fromisoformat(cache[prog]["em"]) if prog in cache else datetime.min.replace(tzinfo=timezone.utc)
    resta = cfg.get("consultas_por_execucao", 10)
    for prog in sorted(cfg["programas"], key=velho):
        if resta <= 0: break
        if cache.get(prog, {}).get("erro") and agora - velho(prog) < timedelta(hours=24):
            continue  # programa não suportado: tenta de novo só amanhã
        ofs, usadas, ok = buscar_programa(prog, cfg, key, resta)
        resta -= usadas
        cache[prog] = {"em": agora.isoformat(), "ofertas": ofs, "erro": not ok}
        print(f"[{prog}] {len(ofs)} ofertas ({usadas} consulta(s))")
    os.makedirs("data", exist_ok=True)
    json.dump(cache, open(CACHE, "w"))
    return [o for prog, v in cache.items() if prog in cfg["programas"] and not v["erro"]
            and agora - datetime.fromisoformat(v["em"]) < timedelta(hours=24) for o in v["ofertas"]]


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
                   "direto": random.random()<.4, "assentos": random.randint(1,9), "programa": random.choice(["smiles","azul","latampass","iberia","qatar","delta","tap","american","flyingblue"]),
                   "regiao": reg, "cias": random.choice(["AD","AD,TP","G3","LA","IB","QR","DL"])}


# Nomes como aparecem no Balcão de Milhas -> chave do [milheiro]. Os mais específicos primeiro.
APELIDOS = [("azul_mundo", ["azul pelo mundo", "azul mundo", "azul internacional"]),
    ("latampass", ["latam pass", "latampass", "latam"]), ("smiles", ["smiles", "gol"]),
    ("azul", ["tudoazul", "azul fidelidade", "azul"]), ("iberia", ["iberia plus", "iberia"]),
    ("tap", ["miles&go", "miles & go", "tap"]), ("american", ["aadvantage", "american airlines", "american"]),
    ("united", ["mileageplus", "united"]), ("delta", ["skymiles", "delta"]), ("aeroplan", ["aeroplan", "air canada"]),
    ("flyingblue", ["flying blue", "air france", "klm"]), ("qatar", ["privilege club", "qatar"]),
    ("emirates", ["skywards", "emirates"]), ("etihad", ["etihad"]), ("turkish", ["miles&smiles", "turkish"]),
    ("lifemiles", ["lifemiles", "avianca"]), ("connectmiles", ["connectmiles", "copa"]), ("alaska", ["alaska"]),
    ("virginatlantic", ["virgin"]), ("aeromexico", ["aeromexico", "aeroméxico"]), ("jetblue", ["trueblue", "jetblue"]),
    ("singapore", ["krisflyer", "singapore"]), ("qantas", ["qantas"]), ("ethiopian", ["ethiopian"])]


def milheiro_balcao(url):
    """Lê a página de cotações e devolve {programa: R$ por milheiro}. Tolerante a mudanças de layout."""
    import html, re, unicodedata
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    txt = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "ignore")
    txt = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", txt, flags=re.S | re.I)
    txt = html.unescape(re.sub(r"<[^>]+>", " ", txt))
    txt = unicodedata.normalize("NFD", txt).encode("ascii", "ignore").decode().lower()
    txt = re.sub(r"\s+", " ", txt)
    achados, usados = {}, []
    for chave, nomes in APELIDOS:
        for nome in nomes:
            for m in re.finditer(r"(?<![a-z])" + re.escape(nome) + r"(?![a-z])", txt):
                if any(a <= m.start() < b for a, b in usados): continue
                v = re.search(r"r\$\s*(\d{1,3}(?:[.,]\d{1,2})?)", txt[m.end(): m.end() + 120])
                if v:
                    val = float(v.group(1).replace(",", "."))
                    if 5 <= val <= 300:
                        achados.setdefault(chave, val); usados.append((m.start(), m.end()))
                        break
            if chave in achados: break
    return achados


def atualizar_milheiro(cfg):
    url = os.getenv("BALCAO_URL") or cfg.get("balcao_url")
    if not url: return
    try:
        novos = milheiro_balcao(url)
        cfg["milheiro"].update(novos)
        cfg["milheiro_fonte"] = {"url": url, "em": datetime.now(timezone.utc).isoformat(), "lidos": sorted(novos)}
        print(f"Milheiro atualizado do Balcão de Milhas: {novos}")
    except Exception as e:
        print(f"Não consegui ler o Balcão de Milhas ({e}); usando valores do config.toml", file=sys.stderr)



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
    atualizar_milheiro(cfg)
    lim, mil = cfg["limite_reais"], cfg["milheiro"]
    for o in ofertas:
        taxas_brl = o["taxas"] * cfg["cotacao"].get(o["moeda_taxas"], 1)
        prog = o["programa"]
        if prog == "azul" and o["cias"] and set(o["cias"].replace(" ", "").split(",")) - {"AD"}:
            prog = "azul_mundo"  # resgate Azul em companhia parceira
        o["milheiro_usado"] = prog
        o["reais"] = round(o["milhas"] / 1000 * mil.get(prog, 30) + taxas_brl)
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
    json.dump({"atualizado": agora.isoformat(), "demo": not key or "--demo" in sys.argv, "milheiro": mil, "milheiro_fonte": cfg.get("milheiro_fonte"), "cotacao": cfg["cotacao"], "ofertas": ofertas[:2000]}, open("docs/ofertas.json", "w"), ensure_ascii=False)
    print(f"{len(ofertas)} rotas, {len(novas)} alertas enviados")


if __name__ == "__main__":
    main()
