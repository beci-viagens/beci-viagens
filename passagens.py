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


def meses_a_frente(n=12):
    """Lista de (primeiro_dia, último_dia) dos próximos n meses, começando hoje."""
    hoje, out = date.today(), []
    ini = hoje
    for _ in range(n):
        prox = (ini.replace(day=1) + timedelta(days=32)).replace(day=1)
        out.append((ini, prox - timedelta(days=1)))
        ini = prox
    return out


def buscar_programa(prog, cfg, key, max_consultas, ini=None, fim=None):
    """Busca um programa num período (um mês). Devolve (ofertas, consultas_usadas, deu_certo)."""
    c, hoje, cursor, ofertas, usadas = CAB[cfg["cabine"]], date.today(), None, [], 0
    ini, fim = ini or hoje, fim or hoje + timedelta(days=330)
    while usadas < min(4, max_consultas):
        p = {"source": prog, "cabin": cfg["cabine"], "origin_region": "South America",
             "start_date": ini.isoformat(), "end_date": fim.isoformat(), "take": 1000}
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
                   "programa": {"latam": "latampass", "copa": "connectmiles"}.get(prog, prog), "regiao": "Brasil" if dst in BR else rt["DestinationRegion"],
                   "cias": a.get(f"{c}Airlines", ""), "visto": a.get("UpdatedAt") or a.get("CreatedAt")})
        cursor = r.get("cursor")
        if not r.get("hasMore"): break
        time.sleep(1)
    return ofertas, usadas, True


def buscar(cfg, key):
    """Rodízio por programa E por mês (ano inteiro): a cada execução atualiza os pedaços mais antigos
    (os 3 meses mais próximos têm prioridade dobrada), dentro do limite de consultas, e devolve o cache
    completo com dados de até 36 h."""
    cache = json.load(open(CACHE)) if os.path.exists(CACHE) else {}
    cache = {k: v for k, v in cache.items() if "|" in k}          # descarta o formato antigo (um pedaço por programa)
    agora, nunca = datetime.now(timezone.utc), datetime.min.replace(tzinfo=timezone.utc)
    meses = meses_a_frente(cfg.get("meses_a_frente", 12))
    em = lambda k: datetime.fromisoformat(cache[k]["em"]) if k in cache else nunca
    erro_prog = {k.split("|")[0] for k, v in cache.items() if v.get("erro") and agora - em(k) < timedelta(hours=24)}
    pedacos = []
    for i, (ini, fim) in enumerate(meses):
        for prog in cfg["programas"]:
            if prog in erro_prog: continue                         # programa não suportado: tenta de novo só amanhã
            k = f"{prog}|{ini:%Y-%m}"
            idade = (agora - em(k)).total_seconds() / 3600 if k in cache else 1e6
            peso = (2 if i < 3 else 1) * (2 if prog in ("smiles", "azul") else 1)
            pedacos.append((idade * peso, k, prog, ini, fim))
    resta = cfg.get("consultas_por_execucao", 10)
    for _, k, prog, ini, fim in sorted(pedacos, reverse=True):
        if resta <= 0: break
        ofs, usadas, ok = buscar_programa(prog, cfg, key, resta, ini, fim)
        resta -= usadas
        cache[k] = {"em": agora.isoformat(), "ofertas": ofs, "erro": not ok}
        print(f"[{k}] {len(ofs)} ofertas ({usadas} consulta(s))")
        if not ok: erro_prog.add(prog)
    validos = {f"{p}|{ini:%Y-%m}" for ini, _ in meses for p in cfg["programas"]}
    cache = {k: v for k, v in cache.items() if k in validos}       # meses que já passaram saem do cache
    os.makedirs("data", exist_ok=True)
    json.dump(cache, open(CACHE, "w"))
    return [o for k, v in cache.items() if not v["erro"] and agora - em(k) < timedelta(hours=24) for o in v["ofertas"]]


# ---------- Preços reais em dinheiro (Travelpayouts / Aviasales, grátis) ----------
PAIS_REGIAO = {
  "South America": "Argentina Chile Uruguay Paraguay Bolivia Peru Ecuador Colombia Venezuela Guyana Suriname French Guiana",
  "North America": "United States Canada Mexico Cuba Dominican Republic Puerto Rico Jamaica Bahamas Aruba Curacao Panama Costa Rica Guatemala Honduras El Salvador Nicaragua Belize Haiti Barbados Trinidad and Tobago Cayman Islands Bermuda Netherlands Antilles Sint Maarten Bonaire Guadeloupe Martinique Saint Lucia Grenada Antigua and Barbuda Turks and Caicos Islands Virgin Islands British Virgin Islands",
  "Europe": "Portugal Spain France Italy Germany United Kingdom Ireland Netherlands Belgium Switzerland Austria Greece Turkey Poland Czech Republic Hungary Sweden Norway Denmark Finland Iceland Croatia Romania Bulgaria Serbia Russia Ukraine Luxembourg Malta Cyprus Slovenia Slovakia Estonia Latvia Lithuania Albania Montenegro Belarus Georgia Armenia Azerbaijan Moldova Bosnia and Herzegovina Macedonia North Macedonia Kosovo Monaco Andorra Faroe Islands Gibraltar",
  "Middle East": "United Arab Emirates Qatar Saudi Arabia Israel Jordan Lebanon Oman Bahrain Kuwait Iran Iraq",
  "Africa": "South Africa Egypt Morocco Angola Mozambique Kenya Ethiopia Nigeria Cape Verde Senegal Tunisia Algeria Ghana Tanzania Mauritius Namibia Madagascar Sao Tome and Principe Congo (Kinshasa) Congo (Brazzaville) Seychelles Cameroon Ivory Coast Cote d'Ivoire Gabon Zambia Zimbabwe Botswana Uganda Rwanda Libya Sudan Mali Guinea-Bissau Equatorial Guinea Reunion",
  "Asia": "Japan China Hong Kong South Korea Thailand Singapore Malaysia Indonesia Philippines Vietnam India Sri Lanka Maldives Nepal Taiwan Cambodia Qatar",
  "Oceania": "Australia New Zealand Fiji French Polynesia New Caledonia Vanuatu Samoa Tonga Papua New Guinea",
}
_AERO_PAIS = None
def regiao_de(iata):
    global _AERO_PAIS
    if iata in BR: return "Brasil"
    if _AERO_PAIS is None:
        try: _AERO_PAIS = {c: pais for c, cid, pais, n in json.load(open("docs/aeroportos.json"))}
        except Exception: _AERO_PAIS = {}
    pais = _AERO_PAIS.get(iata, "")
    if pais == "Brazil": return "Brasil"
    for reg, nomes in PAIS_REGIAO.items():
        if pais and pais in nomes: return reg
    return "Asia" if pais else "South America"


def data_busca(link):
    """Data em que o preço foi encontrado (vem no link do Aviasales como search_date=DDMMAAAA)."""
    import re
    m = re.search(r"search_date=(\d{2})(\d{2})(\d{4})", link or "")
    return f"{m[3]}-{m[2]}-{m[1]}T12:00:00+00:00" if m else None


def buscar_travelpayouts(cfg, token):
    """Menores preços por rota saindo das cidades do Brasil, mês a mês. Os dados do Travelpayouts mudam
    poucas vezes por dia, então cada consulta fica guardada por algumas horas (economiza chamadas)."""
    arq = "data/tp_cache.json"
    cache = json.load(open(arq)) if os.path.exists(arq) else {}
    agora, horas = datetime.now(timezone.utc), cfg.get("travelpayouts_horas", 6)
    hoje = date.today(); meses = []
    for i in range(cfg.get("travelpayouts_meses", 6)):
        m = (hoje.month - 1 + i) % 12 + 1; a = hoje.year + (hoje.month - 1 + i) // 12; meses.append(f"{a}-{m:02d}")
    marker = cfg.get("travelpayouts_marker", "")
    for cid in cfg.get("origens_cidades", ["SAO", "RIO"]):
        for mes in meses:
            k = f"{cid}-{mes}"
            if k in cache and agora - datetime.fromisoformat(cache[k]["em"]) < timedelta(hours=horas): continue
            q = urllib.parse.urlencode({"origin": cid, "departure_at": mes, "unique": "true", "sorting": "price", "direct": "false",
                                        "currency": "brl", "limit": 100, "page": 1, "one_way": "true", "market": "br"})
            try:
                req = urllib.request.Request(f"https://api.travelpayouts.com/aviasales/v3/prices_for_dates?{q}", headers={"X-Access-Token": token})
                r = json.load(urllib.request.urlopen(req, timeout=30))
                cache[k] = {"em": agora.isoformat(), "dados": r.get("data", [])}
            except Exception as e:
                print(f"[travelpayouts {k}] erro: {e}", file=sys.stderr)
            time.sleep(0.3)
    os.makedirs("data", exist_ok=True); json.dump(cache, open(arq, "w"))
    for k, v in cache.items():
        for d in v["dados"]:
            dst = d.get("destination_airport") or d.get("destination")
            if not d.get("price") or not dst: continue
            link = "https://www.aviasales.com" + d.get("link", "") + (f"&marker={marker}" if marker and d.get("link") else "")
            yield {"origem": d.get("origin_airport") or d.get("origin"), "destino": dst, "data": str(d.get("departure_at", ""))[:10],
                   "hora": str(d.get("departure_at", ""))[11:16], "preco_mercado": round(d["price"]), "cias": d.get("airline", ""),
                   "direto": d.get("transfers", 1) == 0, "assentos": None, "programa": "dinheiro", "milhas": 0, "taxas": 0,
                   "moeda_taxas": "BRL", "regiao": regiao_de(dst), "link": link, "visto": data_busca(d.get("link", "")) or v["em"]}


# ---------- Cruzamento: preço em dinheiro × milheiro dos programas ----------
# Quais programas conseguem emitir voos de cada companhia (próprio programa + parceiros/aliança)
STAR = ["united", "aeroplan", "lifemiles", "turkish", "singapore", "ana", "aegean", "ethiopian", "lufthansa"]
ONEW = ["american", "british", "iberia", "qatar", "finnair", "alaska", "cathay", "jal", "qantas"]
SKYT = ["flyingblue", "delta", "aeromexico", "suma"]
EMITE_POR = {
    "G3": ["smiles"], "LA": ["latampass", "delta"], "JJ": ["latampass", "delta"], "4M": ["latampass", "delta"], "LP": ["latampass", "delta"], "XL": ["latampass", "delta"],
    "AD": ["azul"], "TP": ["tap", "azul_mundo"] + STAR, "UA": ["united", "azul_mundo"] + STAR, "CM": ["connectmiles", "united", "aeroplan", "lifemiles"],
    "AV": ["lifemiles", "united", "aeroplan", "turkish"], "AC": ["aeroplan", "united", "lifemiles"], "TK": ["turkish", "aeroplan", "united", "lifemiles"],
    "LH": ["lufthansa", "aeroplan", "united", "lifemiles", "turkish"], "LX": ["lufthansa", "aeroplan", "united", "lifemiles"], "ET": ["ethiopian", "aeroplan", "united", "lifemiles"],
    "SQ": ["singapore", "aeroplan", "united", "lifemiles"], "NH": ["ana", "aeroplan", "united", "lifemiles"], "A3": ["aegean", "aeroplan", "united"],
    "AA": ["american", "qatar", "british", "iberia", "alaska"], "IB": ["iberia", "qatar", "british", "american", "alaska"], "BA": ["british", "iberia", "qatar", "american", "alaska"],
    "QR": ["qatar", "british", "iberia", "american", "alaska"], "AY": ["finnair", "qatar", "british", "american", "alaska"], "AS": ["alaska", "american"],
    "CX": ["cathay", "alaska", "american", "british", "qatar"], "JL": ["jal", "alaska", "american", "british"], "QF": ["qantas", "alaska", "american", "british"],
    "AF": ["flyingblue", "delta", "virginatlantic"], "KL": ["flyingblue", "delta", "virginatlantic"], "DL": ["delta", "flyingblue", "virginatlantic"],
    "AM": ["aeromexico", "flyingblue", "delta"], "UX": ["suma", "flyingblue", "delta"], "VS": ["virginatlantic", "flyingblue", "delta"],
    "EK": ["emirates", "qantas"], "EY": ["etihad", "american"], "AR": ["delta", "flyingblue", "aeromexico"],
}
# Taxas típicas de uma emissão em milhas (só ida, por pessoa). Estimativa: o valor real aparece na hora de emitir.
TAXA_EST = {"Brasil": 40, "South America": 250, "North America": 450, "Europe": 700, "Middle East": 600, "Africa": 600, "Asia": 800, "Oceania": 800}


def tetos_milhas(o, mil, margem):
    """Para um voo com preço em dinheiro: até quantas milhas vale emitir em cada programa.
    empate = custo em milhas igual ao preço em dinheiro; lucro = sobra a margem vendendo ao preço de mercado."""
    taxa, preco, out = TAXA_EST.get(o["regiao"], 500), o["preco_mercado"], []
    progs = []
    for c in (o.get("cias") or "").split(","):
        progs += [p for p in EMITE_POR.get(c.strip(), []) if p not in progs]
    for p in progs:
        if not mil.get(p): continue
        empate = max(0, (preco - taxa) / mil[p] * 1000)
        lucro = max(0, (preco / (1 + margem / 100) - taxa) / mil[p] * 1000)
        out.append({"programa": p, "milheiro": mil[p], "taxa_est": taxa, "empate": int(empate // 100 * 100), "lucro": int(lucro // 100 * 100)})
    return sorted(out, key=lambda x: -x["lucro"])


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
                   "direto": random.random()<.4, "assentos": random.randint(1,9), "programa": (prog := random.choice(["smiles","azul","azul","latampass","iberia","qatar","delta","tap","american","flyingblue"])),
                   "regiao": reg, "cias": {"smiles":"G3","azul":random.choice(["AD","TP","AD,TP","UA"]),"latampass":"LA","iberia":"IB","qatar":"QR","delta":"DL","tap":"TP","american":"AA","flyingblue":random.choice(["AF","KL"])}[prog], "visto": (datetime.now(timezone.utc) - timedelta(minutes=random.randint(5, 600))).isoformat()}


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
    """Lê a cotação do Balcão de Milhas e devolve {programa: R$ por milheiro}.
    1º tenta o bloco de dados oficial do site (JSON #cotacoes-milhas); se mudar, cai na leitura do texto."""
    import html, re, unicodedata
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    txt = urllib.request.urlopen(req, timeout=30).read().decode("utf-8", "ignore")
    m = re.search(r'<script[^>]*id="cotacoes-milhas"[^>]*>(.*?)</script>', txt, re.S)
    if m:
        try:
            achados = {}
            for pr in json.loads(m.group(1)).get("programas", []):
                nome = unicodedata.normalize("NFD", pr.get("nome", "")).encode("ascii", "ignore").decode().lower()
                for chave, nomes in APELIDOS:
                    if any(n in nome for n in nomes) and chave not in achados and pr.get("milheiro"):
                        achados[chave] = float(pr["milheiro"]); break
            if achados: return achados
        except Exception:
            pass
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


def atualizar_cambio(cfg):
    """Cotação oficial de venda (PTAX) do Banco Central para as moedas das taxas. Mantém o config.toml se falhar."""
    hoje, lidas = date.today(), {}
    for moeda in [m for m in cfg["cotacao"] if m != "BRL"]:
        for atras in range(7):  # fim de semana/feriado: volta até achar o último dia útil
            d = (hoje - timedelta(days=atras)).strftime("%m-%d-%Y")
            url = ("https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata/CotacaoMoedaDia(moeda=@moeda,dataCotacao=@dataCotacao)"
                   f"?@moeda='{moeda}'&@dataCotacao='{d}'&$format=json")
            try:
                v = json.load(urllib.request.urlopen(url, timeout=20)).get("value", [])
            except Exception:
                break
            if v:
                lidas[moeda] = round(v[-1]["cotacaoVenda"], 4); break
    if lidas:
        cfg["cotacao"].update(lidas); cfg["cambio_fonte"] = {"fonte": "Banco Central (PTAX)", "em": datetime.now(timezone.utc).isoformat(), "valores": lidas}
        print(f"Câmbio do Banco Central: {lidas}")
    else:
        print("Não consegui ler o câmbio do Banco Central; usando valores do config.toml", file=sys.stderr)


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


def whatsapp(txt, grupo):
    """Envia para um grupo/número de WhatsApp via Z-API ou Evolution API."""
    if os.getenv("ZAPI_INSTANCIA") and grupo:
        post(f'https://api.z-api.io/instances/{os.getenv("ZAPI_INSTANCIA")}/token/{os.getenv("ZAPI_TOKEN")}/send-text',
             {"phone": grupo, "message": txt}, {"Client-Token": os.getenv("ZAPI_CLIENT_TOKEN", "")})
    elif os.getenv("EVOLUTION_URL") and grupo:
        post(f'{os.getenv("EVOLUTION_URL").rstrip("/")}/message/sendText/{os.getenv("EVOLUTION_INSTANCIA")}',
             {"number": grupo, "text": txt}, {"apikey": os.getenv("EVOLUTION_KEY", "")})
    else:
        print(txt)


def preco_venda(custo, margem):
    """Custo + margem, arredondado para cima em dezenas (ex.: 1.317 -> 1.320)."""
    return int(-(-custo * (1 + margem / 100) // 10) * 10)


def supabase_interno(dados):
    """Grava os dados internos (milhas, programas, custos) numa tabela que só o dono lê."""
    url, chave = os.getenv("SUPABASE_URL"), os.getenv("SUPABASE_SERVICE_KEY")
    if not url or not chave: return
    try:
        post(f"{url.rstrip('/')}/rest/v1/interno", {"id": 1, "dados": dados, "atualizado": dados["atualizado"]},
             {"apikey": chave, **({"Authorization": f"Bearer {chave}"} if chave.startswith("eyJ") else {}), "Prefer": "resolution=merge-duplicates"})
    except Exception as e:
        print(f"Não consegui gravar os dados internos no Supabase: {e}", file=sys.stderr)


def main():
    import hashlib
    cfg = tomllib.load(open("config.toml", "rb"))
    # Seats.aero desligado: a Beci não usa mais (voos em milhas só pela Economilha, na pesquisa ao vivo do site)
    tok = os.getenv("TRAVELPAYOUTS_TOKEN")
    eh_demo = "--demo" in sys.argv or not tok
    ofertas = list(demo()) if eh_demo else []
    dinheiro = [] if eh_demo or not tok else list(buscar_travelpayouts(cfg, tok))

    # melhor oferta por rota e programa
    melhor = {}
    for o in ofertas:
        k = (o["origem"], o["destino"], o["programa"], str(o["data"])[:7])
        if k not in melhor or o["milhas"] < melhor[k]["milhas"]:
            melhor[k] = o
    ofertas = list(melhor.values())
    atualizar_milheiro(cfg)
    if not eh_demo: atualizar_cambio(cfg)
    # descarta vagas vistas há mais de 24 h (podem não existir mais)
    limite_idade = datetime.now(timezone.utc) - timedelta(hours=cfg.get("idade_maxima_horas", 24))
    def recente(o):
        try: return datetime.fromisoformat(str(o.get("visto")).replace("Z", "+00:00")) >= limite_idade
        except Exception: return True
    ofertas = [o for o in ofertas if recente(o)]
    # Folga de segurança: soma R$ X em cada milheiro (o mercado pode estar mais caro que a média)
    folga = cfg.get("milheiro_folga", 0)   # sem folga: milheiro exato do Balcão de Milhas
    lim, margem = cfg["limite_reais"], cfg.get("margem_percentual", 15)
    desconto, desconto_min, margem_min = cfg.get("desconto_mercado", 3), cfg.get("desconto_minimo_reais", 10), cfg.get("margem_minima", 5)
    mil = {k: round(v + folga, 2) for k, v in cfg["milheiro"].items()}
    mil.update(cfg.get("milheiro_fixo", {}))   # preços reais da Beci têm prioridade
    for o in ofertas:
        taxas_brl = o["taxas"] * cfg["cotacao"].get(o["moeda_taxas"], 1)
        if not o["taxas"] and o["regiao"] != "Brasil":   # fonte não informou a taxa: usa a estimativa da região (não subestima o custo)
            taxas_brl = TAXA_EST.get(o["regiao"], 500); o["taxa_estimada"] = True; o["taxas"], o["moeda_taxas"] = taxas_brl, "BRL"
        prog = o["programa"]
        if prog == "azul" and o["cias"] and set(o["cias"].replace(" ", "").split(",")) - {"AD"}:
            prog = "azul_mundo"  # resgate Azul em companhia parceira
        o["milheiro_usado"] = prog
        o["reais"] = round(o["milhas"] / 1000 * mil.get(prog, 30) + taxas_brl)   # custo
        o["preco"] = preco_venda(o["reais"], margem)                              # venda
        o["promo"] = o["reais"] <= lim.get(o["regiao"], 0)
        o["regiao_pt"] = REG_PT.get(o["regiao"], o["regiao"])
        o["id"] = hashlib.md5(f'{o["origem"]}{o["destino"]}{str(o["data"])[:7]}'.encode()).hexdigest()[:8]
    # Preço em dinheiro (mercado): o cliente pagaria isso comprando direto. Vira o preço público quando não há milhas mais baratas.
    melhor_d = {}
    for o in [o for o in dinheiro if recente(o)]:
        k = (o["origem"], o["destino"], str(o["data"])[:7])
        if k not in melhor_d or o["preco_mercado"] < melhor_d[k]["preco_mercado"]: melhor_d[k] = o
    for o in melhor_d.values():
        o["tetos"] = tetos_milhas(o, mil, margem)
        o.update(milheiro_usado="dinheiro", reais=o["preco_mercado"], preco=o["preco_mercado"],
                 promo=o["preco_mercado"] <= lim.get(o["regiao"], 0), regiao_pt=REG_PT.get(o["regiao"], o["regiao"]),
                 id=hashlib.md5(f'{o["origem"]}{o["destino"]}{str(o["data"])[:7]}'.encode()).hexdigest()[:8])
    ofertas = ofertas + list(melhor_d.values())
    ofertas.sort(key=lambda o: o["reais"])

    # Público: uma oferta por rota, com o MENOR preço de venda (milhas + margem, ou preço de mercado),
    # SEM milhas, programa ou custo.
    rotas = {}
    for o in ofertas: rotas.setdefault(o["id"], []).append(o)
    def escolha(v):
        """A Beci só emite por milhas. Com milhas: um pouco abaixo do mercado, nunca abaixo de custo + margem mínima.
        Sem mercado para comparar: custo + margem. Sem milhas: preço de mercado."""
        milhas = [o for o in v if o["milheiro_usado"] != "dinheiro"]
        merc = min((o for o in v if o["milheiro_usado"] == "dinheiro"), key=lambda o: o["preco"], default=None)
        if milhas:
            b = dict(min(milhas, key=lambda o: o["reais"]))   # emissão mais barata
            if merc:
                # Compete com o mercado: um pouco mais barato (desconto), sem nunca passar da margem mínima
                alvo = min(merc["preco"] * (1 - desconto / 100), merc["preco"] - desconto_min)
                piso = preco_venda(b["reais"], margem_min)
                b["preco"] = max(int(alvo // 10 * 10), piso)
                bate = b["preco"] < merc["preco"]
                return {**b, "promo": bate and (b["promo"] or merc["preco"] - b["preco"] >= 50), "abaixo_mercado": merc["preco"] - b["preco"] if bate else 0}
            return {**b, "abaixo_mercado": 0}       # sem mercado para comparar: margem normal
        return merc
    def vitrine(b):
        return {**{k: b[k] for k in ("id", "origem", "destino", "data", "regiao_pt", "direto", "assentos", "preco", "promo")},
                "cias": b["cias"], "visto": b.get("visto"), "abaixo_mercado": b.get("abaixo_mercado", 0)}
    escolhidas = {k: e for k, v in rotas.items() if (e := escolha(v))}
    publico = sorted((vitrine(b) for b in escolhidas.values()), key=lambda o: o["preco"])   # companhia aérea que opera o voo (não revela o programa)

    # evita alerta repetido: só realerta se cair 5%+ ou depois de 3 dias
    est = json.load(open(DATA)) if os.path.exists(DATA) else {}
    agora = datetime.now(timezone.utc)
    novas = []
    for v in rotas.values():
        o = escolhidas.get(v[0]["id"])
        if not o or not o["promo"]: continue
        ant = est.get(o["id"])
        if ant and o["reais"] > ant.get("reais", 1e9) * .95 and agora - datetime.fromisoformat(ant["em"]) < timedelta(days=3):
            continue
        est[o["id"]] = {"reais": o["reais"], "em": agora.isoformat()}
        novas.append(o)
    novas = sorted(novas, key=lambda o: o["reais"] / lim.get(o["regiao"], 1))[: cfg["max_alertas_por_execucao"]]

    if novas:
        dt = lambda s: "/".join(reversed(s.split("-")))
        NOMES_CIAS = json.load(open("docs/cias.json"))["cias"]
        voa = lambda o: " + ".join(dict.fromkeys(NOMES_CIAS.get(c.strip(), c.strip()) for c in (o["cias"] or "").split(",") if c.strip())) or "companhia a confirmar"
        # Grupo de clientes: só destino, data e preço
        cli = ["✈️ *Beci Viagens · Alerta de passagens*\n"] + [
            f'*{o["origem"]} → {o["destino"]}* ({o["regiao_pt"]})\n💰 a partir de *R$ {o["preco"]:,}* por pessoa\n'
            f'✈️ {voa(o)} · 📅 {dt(o["data"])} · {"voo direto" if o["direto"] else "com conexão"}\n'.replace(",", ".") for o in novas]
        cli.append("Quer essa? Chama a gente aqui no WhatsApp! 💬")
        whatsapp("\n".join(cli), os.getenv("WHATSAPP_GRUPO"))
        # Interno (só o dono): tudo
        if os.getenv("WHATSAPP_INTERNO"):
            dono = ["🔒 *Interno · novas promoções*\n"] + [
                f'*{o["origem"]} → {o["destino"]}* · {dt(o["data"])} · voa {voa(o)}\n' + (f'💵 preço de mercado (compra direta): {o.get("link", "")}\n' if o["milheiro_usado"] == "dinheiro" else f'💎 {o["milhas"]:,} mi {o["milheiro_usado"]} + {o["taxas"]:.0f} {o["moeda_taxas"]}\n') +
                f'💰 custo R$ {o["reais"]:,} · venda R$ {o["preco"]:,} · lucro R$ {o["preco"] - o["reais"]:,}\n'.replace(",", ".") for o in novas]
            whatsapp("\n".join(dono), os.getenv("WHATSAPP_INTERNO"))

    os.makedirs("data", exist_ok=True)
    json.dump(est, open(DATA, "w"))
    json.dump({"atualizado": agora.isoformat(), "demo": eh_demo, "ofertas": publico[:5000]},
              open("docs/ofertas.json", "w"), ensure_ascii=False)
    interno = {"atualizado": agora.isoformat(), "milheiro": mil, "milheiro_folga": folga, "milheiro_fonte": cfg.get("milheiro_fonte"),
               "cotacao": cfg["cotacao"], "cambio_fonte": cfg.get("cambio_fonte"), "margem": margem, "rotas": {k: v[:8] for k, v in rotas.items()}}
    supabase_interno(interno)
    json.dump(interno, open("data/interno.json", "w"), ensure_ascii=False)   # cópia local (pasta privada)
    demo_path = "docs/interno-demo.json"   # só existe no modo demonstração
    if eh_demo: json.dump(interno, open(demo_path, "w"), ensure_ascii=False)
    elif os.path.exists(demo_path): os.remove(demo_path)
    print(f"{len(publico)} rotas, {len(novas)} alertas enviados")


if __name__ == "__main__":
    main()
