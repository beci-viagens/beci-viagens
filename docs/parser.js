// Entende frases como: "Tabitha, São Paulo para Belém dia 15 de dezembro de manhã, 2 pessoas"
const CIDADES = {
  "sao paulo": "GRU,CGH,VCP", "sp": "GRU,CGH,VCP", "guarulhos": "GRU", "congonhas": "CGH", "campinas": "VCP",
  "rio de janeiro": "GIG,SDU", "rio": "GIG,SDU", "brasilia": "BSB", "belo horizonte": "CNF", "bh": "CNF",
  "belem": "BEL", "recife": "REC", "fortaleza": "FOR", "salvador": "SSA", "porto alegre": "POA", "curitiba": "CWB",
  "florianopolis": "FLN", "manaus": "MAO", "natal": "NAT", "maceio": "MCZ", "joao pessoa": "JPA", "aracaju": "AJU",
  "teresina": "THE", "sao luis": "SLZ", "cuiaba": "CGB", "campo grande": "CGR", "goiania": "GYN", "vitoria": "VIX",
  "foz do iguacu": "IGU", "porto seguro": "BPS", "navegantes": "NVT", "palmas": "PMW", "macapa": "MCP",
  "lisboa": "LIS", "porto": "OPO", "madri": "MAD", "barcelona": "BCN", "paris": "CDG,ORY", "londres": "LHR,LGW",
  "roma": "FCO", "milao": "MXP", "frankfurt": "FRA", "amsterda": "AMS", "miami": "MIA", "orlando": "MCO",
  "nova york": "JFK,EWR", "nova iorque": "JFK,EWR", "fort lauderdale": "FLL", "cancun": "CUN", "santiago": "SCL",
  "buenos aires": "EZE,AEP", "montevideu": "MVD", "lima": "LIM", "bogota": "BOG", "panama": "PTY",
  "dubai": "DXB", "doha": "DOH", "toquio": "NRT,HND", "johannesburgo": "JNB", "toronto": "YYZ", "punta cana": "PUJ",
};
const MESES = ["janeiro","fevereiro","marco","abril","maio","junho","julho","agosto","setembro","outubro","novembro","dezembro"];
const sem = s => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Palavras comuns que não podem ser confundidas com nomes de cidade
const PARE = new Set("a o as os e de da do das dos em no na nos nas um uma para pra pro por com sem ate dia dias ida volta voltando retorno regresso ficando quero preciso passagem passagens voo voos direto manha tarde noite madrugada hoje amanha depois antes pessoa pessoas adulto adultos crianca criancas bebe bebes classe executiva primeira economica horas h mais menos entre perto saindo indo vindo ir vir as ao aos".split(" "));
let AERO = null; // { mapa: Map(nome normalizado -> "COD,COD"), codigos: Set, info: Map(COD -> [cidade, pais, nome]) }
function carregarAeroportos(lista) {
  const mapa = new Map(), codigos = new Set(), info = new Map();
  for (const [c, cid, pais, nome] of lista) {
    codigos.add(c); info.set(c, [cid, pais, nome]);
    const k = sem(cid); if (k.length >= 3) mapa.set(k, mapa.has(k) ? mapa.get(k) + "," + c : c);
  }
  AERO = { mapa, codigos, info };
}
const aeroInfo = c => AERO?.info.get(c);

function acharCidades(t, orig) {
  // Percorre o texto em blocos de 4 a 1 palavras procurando cidades (apelidos em português primeiro, depois a base mundial)
  const pal = [...t.matchAll(/[a-z0-9]+/g)], achadas = [];
  for (let i = 0; i < pal.length; i++) {
    for (let n = Math.min(4, pal.length - i); n >= 1; n--) {
      const k = pal.slice(i, i + n).map(m => m[0]).join(" ");
      let cod = CIDADES[k];
      if (!cod && AERO && !(n == 1 && PARE.has(k)) && k.length >= 3) cod = AERO.mapa.get(k);
      if (cod) { achadas.push({ pos: pal[i].index, cod }); i += n - 1; break; }
    }
  }
  // Códigos IATA digitados em maiúsculas (ex.: GRU, JFK)
  for (const m of orig.matchAll(/\b([A-Z]{3})\b/g))
    if ((AERO ? AERO.codigos.has(m[1]) : true) && !["DIA","PRA","SAO","UMA","DAS","DOS","AOS","MAS"].includes(m[1]) && !achadas.some(a => a.pos <= m.index && m.index < a.pos + 3))
      achadas.push({ pos: m.index, cod: m[1] });
  return achadas.sort((a, b) => a.pos - b.pos).map(a => a.cod);
}

function acharDatas(t, hoje = new Date()) {
  const d0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const futuro = (dia, mes, base = d0) => { let d = new Date(base.getFullYear(), mes, dia); if (d < base) d = new Date(base.getFullYear() + 1, mes, dia); return d; };
  const R = [], add = (pos, d) => { if (!R.some(r => r.pos == pos)) R.push({ pos, d }); };
  for (const m of t.matchAll(/\bdepois de amanha\b/g)) add(m.index, new Date(+d0 + 2 * 864e5));
  for (const m of t.matchAll(/(?<!depois de )\bamanha\b/g)) add(m.index, new Date(+d0 + 864e5));
  for (const m of t.matchAll(/\bhoje\b/g)) add(m.index, d0);
  for (const m of t.matchAll(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/g))
    add(m.index, m[3] ? new Date(+(m[3].length == 2 ? "20" + m[3] : m[3]), m[2] - 1, +m[1]) : futuro(+m[1], m[2] - 1));
  for (const m of t.matchAll(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${MESES.join("|")})(?:\\s+de\\s+(\\d{4}))?`, "g"))) {
    const mes = MESES.indexOf(m[2]); add(m.index, m[3] ? new Date(+m[3], mes, +m[1]) : futuro(+m[1], mes));
  }
  R.sort((a, b) => a.pos - b.pos);
  // "volta dia 22" (sem mês): usa o mês da ida
  const ida = R[0]?.d;
  if (ida && R.length < 2) {
    const m = t.slice(R[0].pos + 4).match(/\b(?:volta|voltando|retorno|regresso)\D{0,12}?(?:dia\s+)?(\d{1,2})\b(?!\s*(?:\/|de\s+|h\b|horas|pessoas|dias))/);
    if (m) R.push({ pos: 1e9, d: futuro(+m[1], ida.getMonth(), ida) });
  }
  // "ficando 10 dias" / "por 7 dias"
  if (ida && R.length < 2) { const m = t.match(/\b(?:ficando|por|durante|fico)\s+(\d{1,2})\s+dias\b/); if (m) R.push({ pos: 1e9, d: new Date(+ida + m[1] * 864e5) }); }
  return R.map(r => fmt(r.d));
}

function acharHorario(t) {
  let m = t.match(/\bdepois d[ae]s?\s*(\d{1,2})\s*(?:h|horas?)?/); if (m) return [+m[1], 24];
  m = t.match(/\bantes d[ae]s?\s*(\d{1,2})\s*(?:h|horas?)?/); if (m) return [0, +m[1]];
  m = t.match(/\b(?:as|a)\s*(\d{1,2})\s*(?:h|horas?)\b/); if (m) return [Math.max(0, m[1] - 1), Math.min(24, +m[1] + 1)];
  if (/\bmadrugada\b/.test(t)) return [0, 6];
  if (/\bmanha\b/.test(t)) return [5, 12];
  if (/\btarde\b/.test(t)) return [12, 18];
  if (/\bnoite\b/.test(t)) return [18, 24];
  return null;
}

function entender(frase, hoje) {
  const orig = frase.normalize("NFD").replace(/[̀-ͯ]/g, ""), t = orig.toLowerCase();
  const lugares = acharCidades(t, orig);
  const datas = acharDatas(t, hoje);
  const nome = (frase.match(/^\s*([A-ZÀ-Ú][a-zà-ú]+)\s*[,:]/) || frase.match(/\b(?:para|pra) (?:a|o) ([A-ZÀ-Ú][a-zà-ú]+)/) || [])[1] || null;
  const pax = +((t.match(/\b(\d+)\s*(?:pessoas|passageiros|adultos)\b/) || [])[1] || 1);
  const idaEVolta = datas.length > 1 || /\b(ida e volta|volta|voltando|retorno|regresso)\b/.test(t);
  return {
    nome, origem: lugares[0] || null, destino: lugares[1] || null, data: datas[0] || null, volta: idaEVolta ? datas[1] || null : null, idaEVolta,
    horario: acharHorario(t), passageiros: pax, direto: /\b(direto|sem escala|sem conexao)\b/.test(t),
    cabine: /\bexecutiva|business\b/.test(t) ? "business" : /\bprimeira classe\b/.test(t) ? "first" : "economy",
  };
}
if (typeof module !== "undefined") module.exports = { entender, carregarAeroportos };
