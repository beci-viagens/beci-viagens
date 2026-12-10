"""Baixa uma foto de cada destino das ofertas para docs/fotos/ (uma vez por destino).

As fotos ficam no próprio site, então nunca dependem da Wikipédia na hora em que o cliente abre a página.
Fotos escolhidas pela Beci ficam em FIXAS e nunca são trocadas.
"""
import json, re, time, urllib.error, urllib.parse, urllib.request
from pathlib import Path

DOCS = Path(__file__).parent / "docs"
PASTA = DOCS / "fotos"
MAPA = PASTA / "fotos.json"
FIXAS = {"PTY": "fotos/cidade-do-panama.jpg"}
UA = {"User-Agent": "BeciViagensFotos/1.0 (site de viagens)"}
RUIM = re.compile(r"\.svg|\.png|map|mapa|locator|location|flag|bandeira|coat_of_arms|brasao|logo|seal|emblem|airport|aeroporto|terminal|diagram", re.I)


def pegar(url, tentativas=6):
    for k in range(tentativas):
        try:
            req = urllib.request.Request(url, headers=UA)
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.read()
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503, 504) or k == tentativas - 1:
                raise
            time.sleep(4 * 2 ** k)   # pediu para esperar: espera e tenta de novo


def baixar(url):
    try:
        return pegar(url)
    except Exception:   # o mesmo arquivo também é servido por upload.wikimedia.org
        return pegar(url.replace("thumb.wikimedia.org", "upload.wikimedia.org").split("?")[0])


def em_lote(titulos):
    """Foto de vários títulos com uma consulta só (até 50 por vez)."""
    res = {}
    for i in range(0, len(titulos), 50):
        parte = titulos[i:i + 50]
        q = api(titles="|".join(parte)).get("query", {})
        nome = {t: t for t in parte}
        for n in q.get("normalized", []):
            nome[n["to"]] = nome.get(n["from"], n["from"])
        for r in q.get("redirects", []):
            if r["from"] in nome:
                nome[r["to"]] = nome[r["from"]]
        for p in q.get("pages", {}).values():
            f = (p.get("thumbnail") or {}).get("source", "")
            if f and not RUIM.search(f.split("?")[0]) and "disambiguation" not in str(p.get("pageprops", "")):
                res[nome.get(p["title"], p["title"])] = f
        time.sleep(1)
    return res


def api(**q):
    q = {"action": "query", "format": "json", "redirects": 1, "prop": "pageimages", "piprop": "thumbnail", "pithumbsize": 900, **q}
    return json.loads(pegar("https://en.wikipedia.org/w/api.php?" + urllib.parse.urlencode(q)))


def foto_de(cidade, pais):
    tentativas = [dict(titles=cidade), dict(titles=f"{cidade}, {pais}"),
                  dict(generator="search", gsrsearch=f"{cidade} {pais} city", gsrlimit=5)]
    for q in tentativas:
        try:
            pags = sorted(api(**q).get("query", {}).get("pages", {}).values(), key=lambda p: p.get("index", 0))
        except Exception:
            continue
        for p in pags:
            f = (p.get("thumbnail") or {}).get("source", "")
            if f and not RUIM.search(f.split("?")[0]):
                return f
    return ""


def main():
    mapa = json.loads(MAPA.read_text()) if MAPA.exists() else {}
    mapa.update(FIXAS)
    aero = {a[0]: a for a in json.loads((DOCS / "aeroportos.json").read_text())}
    codigos = {o["destino"] for o in json.loads((DOCS / "ofertas.json").read_text()).get("ofertas", [])}
    codigos |= set(re.findall(r'([A-Z]{3}):\[[-0-9.]+,[-0-9.]+,"', (DOCS / "index.html").read_text()))
    novos = 0
    falta = [c for c in sorted(codigos - set(mapa)) if c in aero]
    # 1) "Cidade, País" e 2) só "Cidade", em lotes; 3) busca, um por um, para o que sobrar
    url = em_lote([f"{aero[c][1]}, {aero[c][2]}" for c in falta])
    achou = {c: url[f"{aero[c][1]}, {aero[c][2]}"] for c in falta if f"{aero[c][1]}, {aero[c][2]}" in url}
    resto = [c for c in falta if c not in achou]
    url = em_lote(sorted({aero[c][1] for c in resto}))
    achou |= {c: url[aero[c][1]] for c in resto if aero[c][1] in url}
    for c in falta:
        if c not in achou:
            achou[c] = foto_de(aero[c][1], aero[c][2]); time.sleep(1)
    for c in falta:
        if not achou[c]:
            print("sem foto:", c, aero[c][1]); continue
        try:
            (PASTA / f"{c}.jpg").write_bytes(baixar(achou[c]))
        except Exception as e:
            print("falhou:", c, e); continue
        mapa[c] = f"fotos/{c}.jpg"; novos += 1; print("ok:", c, aero[c][1])
        time.sleep(0.5)
    MAPA.write_text(json.dumps(dict(sorted(mapa.items())), ensure_ascii=False, indent=0))
    print(f"{novos} fotos novas · {len(mapa)} destinos com foto")


if __name__ == "__main__":
    main()
