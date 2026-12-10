"""Baixa uma foto de cada destino das ofertas para docs/fotos/ (uma vez por destino).

As fotos ficam no próprio site, então nunca dependem da Wikipédia na hora em que o cliente abre a página.
Fotos escolhidas pela Beci ficam em FIXAS e nunca são trocadas.
"""
import json, re, time, urllib.parse, urllib.request
from pathlib import Path

DOCS = Path(__file__).parent / "docs"
PASTA = DOCS / "fotos"
MAPA = PASTA / "fotos.json"
FIXAS = {"PTY": "fotos/cidade-do-panama.jpg"}
UA = {"User-Agent": "BeciViagensFotos/1.0 (site de viagens)"}
RUIM = re.compile(r"\.svg|\.png|map|mapa|locator|location|flag|bandeira|coat_of_arms|brasao|logo|seal|emblem|airport|aeroporto|terminal|diagram", re.I)


def pegar(url):
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read()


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
            if f and not RUIM.search(f):
                return f
    return ""


def main():
    mapa = json.loads(MAPA.read_text()) if MAPA.exists() else {}
    mapa.update(FIXAS)
    aero = {a[0]: a for a in json.loads((DOCS / "aeroportos.json").read_text())}
    codigos = {o["destino"] for o in json.loads((DOCS / "ofertas.json").read_text()).get("ofertas", [])}
    codigos |= set(re.findall(r'([A-Z]{3}):\[[-0-9.]+,[-0-9.]+,"', (DOCS / "index.html").read_text()))
    novos = 0
    for c in sorted(codigos - set(mapa)):
        a = aero.get(c)
        if not a:
            continue
        url = foto_de(a[1], a[2])
        if not url:
            print("sem foto:", c, a[1]); continue
        try:
            (PASTA / f"{c}.jpg").write_bytes(pegar(url))
        except Exception as e:
            print("falhou:", c, e); continue
        mapa[c] = f"fotos/{c}.jpg"; novos += 1; print("ok:", c, a[1])
        time.sleep(0.3)
    MAPA.write_text(json.dumps(dict(sorted(mapa.items())), ensure_ascii=False, indent=0))
    print(f"{novos} fotos novas · {len(mapa)} destinos com foto")


if __name__ == "__main__":
    main()
