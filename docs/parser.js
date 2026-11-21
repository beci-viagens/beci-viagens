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

function acharCidades(t) {
  const achadas = [];
  for (const nome of Object.keys(CIDADES).sort((a, b) => b.length - a.length)) {
    const re = new RegExp(`(^|[^a-z])${nome}([^a-z]|$)`);
    const m = re.exec(t);
    if (m && !achadas.some(a => m.index + 1 >= a.pos && m.index < a.pos + a.len))
      achadas.push({ pos: m.index + m[1].length, len: nome.length, cod: CIDADES[nome] });
  }
  return achadas.sort((a, b) => a.pos - b.pos).map(a => a.cod);
}

function acharData(t, hoje = new Date()) {
  const d0 = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate());
  const fmt = d => d.toISOString().slice(0, 10);
  const futuro = (dia, mes) => { let d = new Date(d0.getFullYear(), mes, dia); if (d < d0) d = new Date(d0.getFullYear() + 1, mes, dia); return d; };
  if (/\bdepois de amanha\b/.test(t)) return fmt(new Date(+d0 + 2 * 864e5));
  if (/\bamanha\b/.test(t)) return fmt(new Date(+d0 + 864e5));
  if (/\bhoje\b/.test(t)) return fmt(d0);
  let m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) { const d = m[3] ? new Date(+(m[3].length == 2 ? "20" + m[3] : m[3]), m[2] - 1, +m[1]) : futuro(+m[1], m[2] - 1); return fmt(d); }
  m = t.match(new RegExp(`\\b(\\d{1,2})\\s*(?:de\\s+)?(${MESES.join("|")})(?:\\s+de\\s+(\\d{4}))?`));
  if (m) { const mes = MESES.indexOf(m[2]); return fmt(m[3] ? new Date(+m[3], mes, +m[1]) : futuro(+m[1], mes)); }
  return null;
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
  const t = sem(frase);
  const cid = acharCidades(t);
  const iata = [...frase.matchAll(/\b([A-Z]{3})\b/g)].map(m => m[1]);
  const lugares = cid.length >= 2 ? cid : [...cid, ...iata].slice(0, 2);
  const nome = (frase.match(/^\s*([A-ZÀ-Ú][a-zà-ú]+)\s*[,:]/) || frase.match(/\b(?:para|pra) (?:a|o) ([A-ZÀ-Ú][a-zà-ú]+)/) || [])[1] || null;
  const pax = +((t.match(/\b(\d+)\s*(?:pessoas|passageiros|adultos)\b/) || [])[1] || 1);
  return {
    nome, origem: lugares[0] || null, destino: lugares[1] || null, data: acharData(t, hoje),
    horario: acharHorario(t), passageiros: pax, direto: /\b(direto|sem escala|sem conexao)\b/.test(t),
    cabine: /\bexecutiva|business\b/.test(t) ? "business" : /\bprimeira classe\b/.test(t) ? "first" : "economy",
  };
}
if (typeof module !== "undefined") module.exports = { entender };
