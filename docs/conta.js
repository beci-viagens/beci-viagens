// Contas (cliente e dono), pedido de cotação e envio para o WhatsApp.
(() => {
  const C = window.BECI || {};
  const RECUPERAR = /type=recovery/.test(location.hash);   // link do e-mail "Esqueci minha senha" (lido antes do Supabase limpar o endereço)
  const $ = i => document.getElementById(i);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const STATUS = { novo: "Novo", pago: "Pago · emitir", emitido: "Emitido", cotando: "Em cotação", enviado: "Cotação enviada", fechado: "Fechado", perdido: "Perdido" };
  const dBR = s => s ? s.slice(0, 10).split("-").reverse().join("/") : "—";

  // ---------- Armazenamento: Supabase (real) ou demonstração (neste navegador) ----------
  function demo() {
    const K = "beci_demo";
    const ler = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch { return mem; } };
    let mem = {};
    const gravar = d => { mem = d; try { localStorage.setItem(K, JSON.stringify(d)); } catch {} };
    // Conta de dono já criada na demonstração (no site real, o dono é definido no Supabase)
    const DONO = { id: "dono", email: "dono@beciviagens.com.br", senha: "beci2026", nome: "Beci Viagens", telefone: "", papel: "admin" };
    // Conta de dono de demonstração só existe fora do site público (github.io / domínio próprio)
    const PUBLICO = /github\.io$|beciviagens/.test(location.hostname);
    const db = () => { const d = ler(); d.usuarios ??= []; d.pedidos ??= []; if (!PUBLICO && !d.usuarios.some(u => u.email == DONO.email)) d.usuarios.push(DONO); return d; };
    return {
      demo: true,
      async cadastrar({ email, senha, nome, telefone, nascimento, cpf, rg }) {
        const d = db(); email = email.toLowerCase();
        if (d.usuarios.some(u => u.email == email)) throw new Error("Já existe uma conta com este e-mail.");
        d.usuarios.push({ id: crypto.randomUUID(), email, senha, nome, telefone, nascimento, cpf, rg, papel: !/github\.io$|beciviagens/.test(location.hostname) && email.startsWith("admin") ? "admin" : "cliente" });
        d.sessao = email; gravar(d);
      },
      async entrar(email, senha) {
        const d = db(), u = d.usuarios.find(u => u.email == email.toLowerCase() && u.senha == senha);
        if (!u) throw new Error("E-mail ou senha incorretos."); d.sessao = u.email; gravar(d);
      },
      async sair() { const d = db(); delete d.sessao; gravar(d); },
      async usuario() { const d = db(); return d.usuarios.find(u => u.email == d.sessao) || null; },
      async salvarPedido(p) { const d = db(), u = d.usuarios.find(u => u.email == d.sessao);
        const n = { ...p, id: d.pedidos.length + 1, user_id: u.id, status: "novo", criado_em: new Date().toISOString() }; d.pedidos.push(n); gravar(d); return n; },
      async meusPedidos() { const d = db(), u = d.usuarios.find(u => u.email == d.sessao); return d.pedidos.filter(p => p.user_id == u?.id).reverse(); },
      async todosPedidos() { const d = db(); return d.pedidos.map(p => ({ ...p, perfis: d.usuarios.find(u => u.id == p.user_id) })).reverse(); },
      async mudarStatus(id, status) { const d = db(); d.pedidos.find(p => p.id == id).status = status; gravar(d); },
      async interno() { return (await fetch("interno-demo.json")).json(); },
      async salvarCotacao(id, c) { const d = db(); Object.assign(d.pedidos.find(p => p.id == id), c); gravar(d); },
      async token() { return null; },
      async avisos() { return ler().avisos || []; },
      async marcarLidos(ids) { const d = ler(); (d.avisos || []).forEach(a => { if (ids.includes(a.id)) a.lido = true; }); gravar(d); },
    };
  }
  function supa() {
    const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey);
    const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
    return {
      async cadastrar({ email, senha, nome, telefone, nascimento, cpf, rg }) {
        ok(await sb.auth.signUp({ email, password: senha, options: { data: { nome, telefone, nascimento, cpf, rg } } }));
        if (!(await sb.auth.getSession()).data.session) throw new Error("Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.");
      },
      async entrar(email, senha) { ok(await sb.auth.signInWithPassword({ email, password: senha })); },
      async sair() { await sb.auth.signOut(); },
      async esqueci(email) { ok(await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); },
      async novaSenha(senha) { ok(await sb.auth.updateUser({ password: senha })); },
      aoRecuperar(f) { sb.auth.onAuthStateChange(ev => { if (ev == "PASSWORD_RECOVERY") f(); }); },
      async usuario() { const u = (await sb.auth.getUser()).data.user; if (!u) return null;
        return ok(await sb.from("perfis").select("*").eq("id", u.id).single()); },
      async salvarPedido(p) { return ok(await sb.from("pedidos").insert(p).select().single()); },
      async meusPedidos() { return ok(await sb.from("pedidos").select("*").order("criado_em", { ascending: false })); },
      async todosPedidos() { return ok(await sb.from("pedidos").select("*, perfis(nome,email,telefone)").order("criado_em", { ascending: false })); },
      async mudarStatus(id, status) { ok(await sb.from("pedidos").update({ status }).eq("id", id)); },
      async interno() { return ok(await sb.from("interno").select("dados").eq("id", 1).single()).dados; },
      async custos() { return ok(await sb.from("pedidos_interno").select("*")); },
      async salvarCotacao(id, c) { ok(await sb.from("pedidos").update(c).eq("id", id)); },
      async token() { return (await sb.auth.getSession()).data.session?.access_token || null; },
      async avisos() { return ok(await sb.from("avisos").select("*").order("criado_em", { ascending: false }).limit(60)); },
      async marcarLidos(ids) { if (ids.length) ok(await sb.from("avisos").update({ lido: true }).in("id", ids)); },
    };
  }
  // Com Supabase configurado nunca cai no modo demonstração (senão a conta ficaria só no navegador)
  const API = C.supabaseUrl ? (window.supabase ? supa() : { ...demo(), demo: false,
    async cadastrar() { throw new Error("Não foi possível conectar. Recarregue a página e tente de novo."); },
    async entrar() { throw new Error("Não foi possível conectar. Recarregue a página e tente de novo."); },
    async usuario() { return null; } }) : demo();
  let eu = null, depoisDoLogin = null;

  // ---------- Barra: entrar / conta ----------
  async function atualizar() {
    eu = await API.usuario().catch(() => null);
    const qtd = carLer().length;
    const carrinho = eu?.papel != "admin" ? `<button type="button" class="carrinho" id="car-btn" title="Carrinho" aria-label="Carrinho${qtd ? ", " + qtd + " item(ns)" : ""}">${qtd ? `<span class="car-n">${qtd}</span>` : ""}<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.4 11.4a1.6 1.6 0 0 0 1.6 1.3h8.7a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6"/></svg></button>` : "";
    const sino = eu?.papel == "admin" ? `<button type="button" class="carrinho sino" id="sino-btn" title="Avisos" aria-label="Avisos"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 0 1-3.4 0"/></svg></button>` : "";
    $("conta").innerHTML = sino + carrinho + (eu
      ? `<div class="perfil"><button class="conta-btn" id="perfil-btn" aria-haspopup="menu" aria-expanded="false"><span>${esc((eu.nome || eu.email)[0]).toUpperCase()}</span>${esc((eu.nome || "").split(" ")[0] || "Conta")}${eu.papel == "admin" ? " · Dono" : ""} <small>▾</small></button>
        <div class="perfil-menu" id="perfil-menu" role="menu" hidden>${eu.papel != "admin" ? `<button type="button" id="meus-ped" role="menuitem">Meus pedidos</button>` : ""}<button type="button" id="sair" role="menuitem">Sair</button></div></div>`
      : `<button class="btn pri mini" id="entrar">Entrar</button>`);
    $("t-pedidos").hidden = !eu || eu.papel == "admin";
    $("t-admin").hidden = $("t-buscar").hidden = eu?.papel != "admin";
    window.INT = eu?.papel == "admin" ? await API.interno().catch(() => null) : null;
    window.dispatchEvent(new Event("conta"));
    $("car-btn") && ($("car-btn").onclick = abrirCarrinho);
    if ($("sino-btn")) { $("sino-btn").onclick = abrirAvisos; vigiarAvisos(); } else pararAvisos();
    if (eu) { const m = $("perfil-menu"), b = $("perfil-btn");
      b.onclick = e => { e.stopPropagation(); m.hidden = !m.hidden; b.setAttribute("aria-expanded", !m.hidden); };
      m.onclick = () => { m.hidden = true; };
      document.addEventListener("click", e => { if (!e.target.closest(".perfil")) m.hidden = true; }); }
    $("meus-ped") && ($("meus-ped").onclick = abrirPedidos);
    if (eu) $("sair").onclick = async () => { await API.sair(); location.hash = "#ofertas"; atualizar(); };
    else $("entrar").onclick = () => abrirLogin();
    window.dispatchEvent(new Event("hashchange"));
  }

  // ---------- Carrinho: viagens escolhidas na busca (ida e volta = 1 item; só ida = 1 item) ----------
  function carLer() { try { return JSON.parse(localStorage.getItem("beci_carrinho") || "[]").filter(x => x.of?.data >= new Date().toISOString().slice(0, 10)); } catch (e) { return []; } }
  function carSalvar(L) { localStorage.setItem("beci_carrinho", JSON.stringify(L.slice(-20))); atualizarBadge(); }
  function atualizarBadge() {
    const b = $("car-btn"); if (!b) return; const n = carLer().length; let s = b.querySelector(".car-n");
    if (!n) return s?.remove();
    if (!s) { s = document.createElement("span"); s.className = "car-n"; b.prepend(s); }
    s.textContent = n; s.classList.remove("pula"); void s.offsetWidth; s.classList.add("pula");
  }
  function carAdd(of) {
    const id = [of.origem, of.destino, of.data, of.volta || "", of.resumo].join("|"), L = carLer().filter(x => x.id != id);
    carSalvar([...L, { id, of, em: Date.now() }]);
    if (WK && eu?.papel != "admin") fetch(WK + "?modo=aviso", { method: "POST", headers: { "Content-Type": "application/json" }, keepalive: true,
      body: JSON.stringify({ of: { origem: of.origem, destino: of.destino, cidade: of.cidade, data: of.data, volta: of.volta, resumo: of.resumo, valor: of.valor, pessoas: of.pessoas },
        cliente: eu ? { nome: eu.nome, email: eu.email, telefone: eu.telefone } : null }) }).catch(() => {});
  }
  // ---------- Avisos do dono (sininho): carrinho, compra quase concluída e pagamento ----------
  let AV = [], avTimer = null, avVistos = null;
  const AV_ICO = { carrinho: "🛒", checkout: "⏳", pago: "✅" }, AV_NOME = { carrinho: "Adicionou ao carrinho", checkout: "Quase comprou", pago: "Pagamento confirmado" };
  function pararAvisos() { clearInterval(avTimer); avTimer = null; avVistos = null; }
  function vigiarAvisos() { if (avTimer) return; carregarAvisos(); avTimer = setInterval(carregarAvisos, 45000); }
  async function carregarAvisos() {
    if (!API.avisos) return; AV = await API.avisos().catch(() => AV);
    const b = $("sino-btn"); if (!b) return;
    const n = AV.filter(a => !a.lido).length; let s = b.querySelector(".car-n");
    if (n) { if (!s) { s = document.createElement("span"); s.className = "car-n"; b.prepend(s); } s.textContent = n > 99 ? "99+" : n; } else s?.remove();
    b.setAttribute("aria-label", `Avisos${n ? ", " + n + " novo(s)" : ""}`);
    const novos = avVistos ? AV.filter(a => !avVistos.has(a.id) && !a.lido) : [];
    avVistos = new Set(AV.map(a => a.id));
    for (const a of novos.slice(0, 3).reverse()) {
      toastAviso(a);
      try { if (Notification.permission == "granted") new Notification("Beci Viagens · " + AV_NOME[a.tipo], { body: a.titulo, icon: "logo.png" }); } catch (e) {}
    }
  }
  function toastAviso(a) {
    const t = document.createElement("button"); t.type = "button"; t.className = "toast-aviso av-" + a.tipo;
    t.innerHTML = `<b>${AV_ICO[a.tipo] || "🔔"} ${AV_NOME[a.tipo] || "Aviso"}</b><span>${esc(a.titulo.replace(/^\S+\s/, ""))}</span>`;
    t.onclick = () => { t.remove(); abrirAvisos(); };
    document.body.append(t); setTimeout(() => t.classList.add("sai"), 9000); setTimeout(() => t.remove(), 9600);
  }
  async function abrirAvisos() {
    try { if (window.Notification && Notification.permission == "default") Notification.requestPermission(); } catch (e) {}
    await carregarAvisos();
    const quando = d => { const m = Math.round((Date.now() - new Date(d)) / 60000);
      return m < 1 ? "agora" : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)} h` : new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };
    const linha = a => { const d = a.detalhe || {}, tel = String(d.telefone || "").replace(/\D/g, ""), wa = tel ? (tel.length <= 11 ? "55" : "") + tel : "";
      const info = a.tipo == "carrinho" ? [`${esc(d.origem)} → ${esc(d.destino)}${d.cidade ? " · " + esc(d.cidade) : ""}`, `ida ${dBR(d.ida)}${d.volta ? " · volta " + dBR(d.volta) : " · só ida"} · ${d.pessoas || 1} pessoa(s)`,
          d.valor ? reais(d.valor) + " no Pix" : "", [d.nome, d.email].filter(Boolean).map(esc).join(" · ") || "visitante sem login"]
        : a.tipo == "checkout" ? [esc(d.descricao), `${reais2(d.valor)} no Pix${d.metodo == "cartao" ? " · escolheu cartão" : ""}`, [d.nome, d.telefone, d.email].filter(Boolean).map(esc).join(" · ")]
        : [`${esc(d.codigo)} · ${esc(d.origem)} → ${esc(d.destino)} · ida ${dBR(d.ida)}`, `${reais2(d.valor)} no ${esc(d.metodo)}${d.parcelas > 1 ? " em " + d.parcelas + "x" : ""}`, [d.nome, d.telefone].filter(Boolean).map(esc).join(" · ")];
      return `<div class="av-it av-${a.tipo}${a.lido ? "" : " novo"}"><div class="av-ic">${AV_ICO[a.tipo] || "🔔"}</div><div><b>${AV_NOME[a.tipo]}</b> <small>${quando(a.criado_em)}</small>
        ${info.filter(Boolean).map(x => `<small>${x}</small>`).join("")}${wa && a.tipo != "carrinho" ? `<a class="btn sec mini wa" href="https://wa.me/${wa}" target="_blank" rel="noopener">${ICO_WA} WhatsApp</a>` : ""}</div></div>`; };
    $("dlg").innerHTML = `<div class="modal avisos"><button type="button" class="x" aria-label="Fechar">×</button><div class="eyebrow">Avisos</div>
      <h3>Movimento no site</h3><p class="av-leg">🛒 carrinho · ⏳ abriu o pagamento e não pagou · ✅ pago. Também chegam no seu e-mail.</p>
      <div class="av-lista">${AV.length ? AV.map(linha).join("") : '<p class="car-vazio">Nenhum aviso ainda.</p>'}</div></div>`;
    abrirDlg();
    const ids = AV.filter(a => !a.lido).map(a => a.id);
    if (ids.length) { await API.marcarLidos(ids).catch(() => {}); AV.forEach(a => a.lido = true); $("sino-btn")?.querySelector(".car-n")?.remove(); }
  }
  const ICO_MALA = '<svg class="ico-campo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="7" width="16" height="13" rx="2.5"/><path d="M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7M8.5 7v13M15.5 7v13"/></svg>';
const ICO_PIX = '<svg class="ico-pag" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5.283 18.36a3.505 3.505 0 0 0 2.493-1.032l3.6-3.6a.684.684 0 0 1 .946 0l3.613 3.613a3.504 3.504 0 0 0 2.493 1.032h.71l-4.56 4.56a3.647 3.647 0 0 1-5.156 0L4.85 18.36ZM18.428 5.627a3.505 3.505 0 0 0-2.493 1.032l-3.613 3.614a.67.67 0 0 1-.946 0l-3.6-3.6A3.505 3.505 0 0 0 5.283 5.64h-.434l4.573-4.572a3.646 3.646 0 0 1 5.156 0l4.559 4.559ZM1.068 9.422 3.79 6.699h1.492a2.483 2.483 0 0 1 1.744.722l3.6 3.6a1.73 1.73 0 0 0 2.443 0l3.614-3.613a2.482 2.482 0 0 1 1.744-.723h1.767l2.737 2.737a3.646 3.646 0 0 1 0 5.156l-2.736 2.736h-1.768a2.482 2.482 0 0 1-1.744-.722l-3.613-3.613a1.77 1.77 0 0 0-2.444 0l-3.6 3.6a2.483 2.483 0 0 1-1.744.722H3.791l-2.723-2.723a3.646 3.646 0 0 1 0-5.156"/></svg>', ICO_CARTAO = '<svg class="ico-pag" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M2 10h20M6 15h4"/></svg>';
const ICO_CAR = `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/><path d="M2.5 3h2.6l2.4 11.4a1.6 1.6 0 0 0 1.6 1.3h8.7a1.6 1.6 0 0 0 1.6-1.2L21.5 7H6"/></svg>`;
  const ICO_WA = `<svg class="ico-wa" viewBox="0 0 32 32" width="22" height="22" aria-hidden="true"><rect width="32" height="32" rx="8" fill="#128c4a"/><g transform="translate(4 4)" fill="#fff"><path d="M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.1-.3-.2-.6-.3zM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8zm8.4-18.2A11.8 11.8 0 0 0 1.9 17.8L.2 24l6.4-1.7A11.8 11.8 0 0 0 24 12c0-3.2-1.2-6.1-3.5-8.4z"/></g></svg>`;
  window.BeciIcones = { carrinho: ICO_CAR, whatsapp: ICO_WA };
  function abrirCarrinho() {
    const L = carLer().reverse(), logo = c => (window.logoCia ? window.logoCia(c) : ""), cheg = t => (window.chegada ? window.chegada(t) : t.chega || "");
    const cia = c => (window.nomeCia ? window.nomeCia(c) : c), dur = m => m ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : "";
    const trecho = (t, rot) => `<div class="car-tr"><div class="hr-lg">${logo(t.cias)}</div>
      <div class="car-tr-h"><small>${rot} · ${dBR(t.dia)}</small><b>${esc(t.sai)} <i>→</i> ${cheg(t)}</b></div>
      <div class="car-tr-d"><b>${esc(t.origem)} → ${esc(t.destino)}</b><small>${esc(cia(t.cias))} ${esc(t.voo || "")}</small><small>${t.paradas ? t.paradas + " parada(s)" : "Direto"}${t.duracao ? " · " + dur(t.duracao) + " de viagem" : ""}</small></div></div>`;
    $("dlg").innerHTML = `<div class="modal car-modal"><button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">Carrinho</div>
      ${L.length ? L.map((x, i) => `<div class="car-card"><div class="car-trs">${(x.of.trechos || []).map((t, k) => trecho(t, x.of.trechos.length > 1 ? (k ? "Volta" : "Ida") : "Só ida")).join("")
          || `<div class="car-tr-d"><b>${esc(x.of.origem)} → ${esc(x.of.destino)}</b><small>${esc(x.of.resumo || "")}</small></div>`}</div>
        <div class="car-dir"><b>${reais(x.of.valor * (x.of.pessoas || 1))}</b><small>no Pix · com taxas<br>${x.of.pessoas > 1 ? "total para " + x.of.pessoas + " pessoas" : "por pessoa"}</small>
        <button type="button" class="btn pri mini" data-car-comprar="${i}">${ICO_CAR} Finalizar compra</button><button type="button" class="car-rm" data-car-rm="${i}">Remover</button></div></div>`).join("")
        : `<p class="car-vazio">Seu carrinho está vazio. Pesquise um voo e escolha a ida (e a volta) para adicionar aqui.</p>`}</div>`;
    abrirDlg();
    $("dlg").querySelectorAll("[data-car-comprar]").forEach(b => b.onclick = () => pedir(L[+b.dataset.carComprar].of));
    $("dlg").querySelectorAll("[data-car-rm]").forEach(b => b.onclick = () => { const id = L[+b.dataset.carRm].id; carSalvar(carLer().filter(x => x.id != id)); abrirCarrinho(); });
  }

  // ---------- Senha nova (link "Esqueci minha senha" do e-mail) ----------
  function abrirNovaSenha() {
    $("dlg").innerHTML = `<form class="modal" id="f-nova"><button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">Recuperar acesso</div><h3>Crie sua <em>senha nova</em></h3>
      <label>Senha nova<input id="n-s1" type="password" required minlength="6" autocomplete="new-password"></label>
      <label>Repita a senha<input id="n-s2" type="password" required minlength="6" autocomplete="new-password"></label>
      <p class="erro" id="n-erro" hidden></p><button class="btn pri" type="submit">Salvar senha</button></form>`;
    abrirDlg();
    $("f-nova").onsubmit = async e => { e.preventDefault(); const er = $("n-erro");
      if ($("n-s1").value.length < 6) { er.textContent = "A senha precisa ter pelo menos 6 caracteres."; er.hidden = false; return; }
      if ($("n-s1").value !== $("n-s2").value) { er.textContent = "As duas senhas não são iguais."; er.hidden = false; return; }
      try { await API.novaSenha($("n-s1").value); fecharDlg(); history.replaceState(null, "", location.pathname); await atualizar(); alert("Senha alterada! Você já está dentro da sua conta."); }
      catch (x) { er.textContent = x.message; er.hidden = false; } };
  }
  { let feito = false; const abre = () => { if (!feito) { feito = true; abrirNovaSenha(); } };
    API.aoRecuperar?.(abre); if (RECUPERAR) setTimeout(abre, 1500); }

  // ---------- Login / cadastro ----------
  function abrirLogin(modo = "entrar") {
    const cad = modo == "cadastrar";
    $("dlg").innerHTML = `<form class="modal" id="f-login" method="dialog">
      <button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">${cad ? "Criar conta" : "Área do cliente"}</div>
      <h3>${cad ? "Bem-vindo à <em>Beci</em>" : "Entre na sua <em>conta</em>"}</h3>
      ${API.demo && !/github\.io$|beciviagens/.test(location.hostname) ? '<p class="nota">Modo demonstração: as contas ficam só neste navegador. Dono: <b>dono@beciviagens.com.br</b> · senha <b>beci2026</b>.</p>' : ""}
      ${cad ? `<label>Nome completo <small>(igual ao documento)</small><input id="l-nome" required autocomplete="name"></label>
      <div class="lin"><label>WhatsApp<input id="l-tel" required inputmode="tel" placeholder="(11) 99999-9999" autocomplete="tel"></label>
        <label>Data de nascimento<input id="l-nasc" type="date" required autocomplete="bday"></label></div>
      <div class="lin"><label>CPF<input id="l-cpf" required inputmode="numeric" placeholder="000.000.000-00"></label>
        <label>RG<input id="l-rg" required></label></div>` : ""}
      <label>E-mail<input id="l-email" type="email" required autocomplete="email"></label>
      <label>Senha<input id="l-senha" type="password" required minlength="6" autocomplete="${cad ? "new-password" : "current-password"}"></label>
      ${cad ? "" : '<p class="troca" style="margin:-4px 0 0;text-align:right"><a href="#" id="l-esq">Esqueci minha senha</a></p>'}
      <p class="erro" id="l-erro" hidden></p>
      <button class="btn pri" type="submit">${cad ? "Criar conta" : "Entrar"}</button>
      <p class="troca">${cad ? 'Já tem conta? <a href="#" id="l-troca">Entrar</a>' : 'Ainda não tem conta? <a href="#" id="l-troca">Criar conta</a>'}</p>
    </form>`;
    abrirDlg();
    $("l-troca").onclick = e => { e.preventDefault(); abrirLogin(cad ? "entrar" : "cadastrar"); };
    if (!cad) $("l-esq").onclick = async e => { e.preventDefault(); const em = $("l-email").value.trim(), er = $("l-erro");
      if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = "Digite seu e-mail acima e clique de novo em Esqueci minha senha."; er.hidden = false; return; }
      try { await API.esqueci?.(em); er.textContent = "Pronto! Enviamos um link para " + em + ". Abra o e-mail (veja também o spam) e crie uma senha nova."; er.classList.add("ok"); }
      catch (x) { er.textContent = x.message; er.classList.remove("ok"); } er.hidden = false; };
    $("f-login").onsubmit = async e => {
      e.preventDefault(); const b = e.submitter; b.disabled = true;
      try {
        if (cad && !cpfOk($("l-cpf").value)) throw new Error("CPF inválido. Confira os números.");
        if (cad) await API.cadastrar({ email: $("l-email").value, senha: $("l-senha").value, nome: $("l-nome").value.trim(), telefone: $("l-tel").value,
          nascimento: $("l-nasc").value, cpf: fmtCpf($("l-cpf").value), rg: $("l-rg").value.trim() });
        else await API.entrar($("l-email").value, $("l-senha").value);
        fecharDlg(); await atualizar();
        if (depoisDoLogin) { const f = depoisDoLogin; depoisDoLogin = null; f(); }
      } catch (err) { $("l-erro").textContent = err.message; $("l-erro").hidden = false; b.disabled = false; }
    };
  }
  const abrirDlg = () => { const d = $("dlg"); d.showModal(); d.querySelector(".x").onclick = fecharDlg; };
  const fecharDlg = () => $("dlg").close();
  $("dlg").addEventListener("click", e => { if (e.target.id == "dlg") fecharDlg(); });

  // ---------- Dados dos passageiros (para a emissão) ----------
  const so = v => String(v || "").replace(/\D/g, "");
  function cpfOk(v) { const c = so(v); if (c.length != 11 || /^(\d)\1+$/.test(c)) return false;
    const dv = n => { let s = 0; for (let i = 0; i < n; i++) s += +c[i] * (n + 1 - i); return (s * 10 % 11) % 10; };
    return dv(9) == +c[9] && dv(10) == +c[10]; }
  const fmtCpf = v => so(v).replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  const TIPO = { ad: "Adulto", cr: "Criança", bb: "Bebê" };
  function blocoPax(i, tipo, v = {}) {
    return `<fieldset class="pax" data-tipo="${tipo}"><legend>Passageiro ${i + 1} · ${TIPO[tipo]}${i == 0 ? " (você)" : ""}</legend>
      <label>Nome completo <small>(igual ao documento)</small><input class="x-nome" required value="${esc(v.nome)}" autocomplete="${i ? "off" : "name"}"></label>
      <div class="lin"><label>Data de nascimento<input class="x-nasc" type="date" required value="${esc(v.nascimento)}"></label>
        <label>CPF<input class="x-cpf" required inputmode="numeric" placeholder="000.000.000-00" value="${esc(v.cpf)}"></label></div>
      <div class="lin"><label>RG${tipo == "ad" ? "" : " <small>(ou certidão de nascimento)</small>"}<input class="x-rg" required value="${esc(v.rg)}"></label>
        <label>Telefone<input class="x-tel" required inputmode="tel" value="${esc(v.telefone)}"></label></div>
      <label>E-mail<input class="x-email" type="email" required value="${esc(v.email)}"></label></fieldset>`;
  }
  function lerPax() {
    return [...document.querySelectorAll("#p-pax .pax")].map(f => ({ tipo: TIPO[f.dataset.tipo], nome: f.querySelector(".x-nome").value.trim(),
      nascimento: f.querySelector(".x-nasc").value, cpf: fmtCpf(f.querySelector(".x-cpf").value), rg: f.querySelector(".x-rg").value.trim(),
      telefone: f.querySelector(".x-tel").value.trim(), email: f.querySelector(".x-email").value.trim() }));
  }
  function desenharPax() {   // recria os blocos quando muda a quantidade, sem perder o que já foi digitado
    const ant = lerPax(), n = { ad: Math.max(1, +$("p-ad").value || 1), cr: Math.max(0, +$("p-cr").value || 0), bb: Math.max(0, +$("p-bb").value || 0) };
    const tipos = [...Array(n.ad).fill("ad"), ...Array(n.cr).fill("cr"), ...Array(n.bb).fill("bb")].slice(0, 20);
    const box = $("p-pax"), sig = tipos.join();
    if (box.dataset.sig === sig) return;   // nada mudou: não recria (não perde o foco de quem está digitando)
    box.dataset.sig = sig;
    const contato = { telefone: ant[0]?.telefone || eu?.telefone || "", email: ant[0]?.email || eu?.email || "" };
    $("p-pax").innerHTML = tipos.map((tp, i) => blocoPax(i, tp, ant[i] || (i == 0
      ? { nome: eu?.nome, nascimento: eu?.nascimento, cpf: eu?.cpf, rg: eu?.rg, ...contato } : contato))).join("");
  }
  const paxTexto = L => L.map((x, i) => `${i + 1}. ${x.nome} (${x.tipo})\n   Nasc.: ${dBR(x.nascimento)} · CPF: ${x.cpf}${x.rg ? " · RG: " + x.rg : ""}\n   ${x.telefone} · ${x.email}`).join("\n");

  // ---------- Pedido de cotação a partir de uma oferta ----------
  function pedir(of) {
    if (!eu) { depoisDoLogin = () => pedir(of); return abrirLogin(); }
    // Bagagem: preço de 1 mala por trecho, pela companhia e região de cada trecho (config.js); a 2ª mala custa 20% a mais
    const B = C.bagagem || {}, regs = of.trechos?.length ? of.trechos : [{ cias: of.cias, reg: of.nacional === false ? "outros" : "nacional" }, ...(of.volta ? [{ cias: of.cias, reg: of.nacional === false ? "outros" : "nacional" }] : [])];
    const malaTrecho = t => { const tab = B[String(t.cias || "").split(",")[0]] || B.padrao || {}; return +(tab[t.reg || "nacional"] || (t.reg == "nacional" ? 165 : 450)); };
    const mala1 = regs.reduce((a, t) => a + malaTrecho(t), 0), mala2 = Math.round(mala1 * 1.2);   // por pessoa, somando os trechos
    const rota = `${of.origem} → ${of.destino}`, compra = !!(of.valor && PAG.ativo && WK), reservaWa = !!(of.valor && !compra && C.whatsapp), fixo = compra || reservaWa;
    $("dlg").innerHTML = `<form class="modal" id="f-ped" novalidate>
      <button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">${compra ? "Reservar e pagar" : reservaWa ? "Reservar este voo" : "Pedir cotação"}</div>
      <div class="resumo"><b>${esc(rota)}${of.cidade ? ` <span>· ${esc(of.cidade)}</span>` : ""}</b>
        ${of.trechos?.length ? of.trechos.map((t, k) => `<div class="rs-tr"><div class="rs-lg">${window.logoCia ? window.logoCia(t.cias) : ""}</div>
          <div><b>${of.trechos.length > 1 ? (k ? "Volta" : "Ida") : "Só ida"} ${dBR(t.dia).slice(0, 5)} · ${esc(t.sai)} → ${window.chegada ? window.chegada(t) : esc(t.chega || "")}</b>
          <small>${esc(window.nomeCia ? window.nomeCia(t.cias) : t.cias)} ${esc(t.voo || "")} · ${esc(t.origem)} → ${esc(t.destino)} · ${t.paradas ? t.paradas + " parada(s)" : "direto"}</small></div></div>`).join("")
          : `<small>${esc(of.resumo || "")}</small>`}</div>
      <div class="lin"><label>Nome<input id="p-nome" required value="${esc(eu.nome)}"></label>
        <label>WhatsApp<input id="p-tel" required inputmode="tel" value="${esc(eu.telefone)}"></label></div>
      <div class="lin3"><label>Adultos<input id="p-ad" type="number" required min="1" max="20" value="${of.pessoas || 1}"></label>
        <label>Crianças <small>2–11</small><input id="p-cr" type="number" required min="0" max="19" value="0"></label>
        <label>Bebês <small>0–1</small><input id="p-bb" type="number" required min="0" max="9" value="0"></label></div>
      <div class="eyebrow">Dados dos passageiros <small>· usados na emissão</small></div>
      <div id="p-pax"></div>
      <div class="lin"${fixo ? " hidden" : ""}><label>Ida<input id="p-ida" type="date" value="${esc(of.data || "")}"></label>
        <label>Volta <small>(opcional)</small><input id="p-volta" type="date" value="${esc(of.volta || "")}"></label></div>
      <div class="lin"${fixo ? " hidden" : ""}><label>Classe<select id="p-cl"><option>Econômica</option><option>Premium economy</option><option>Executiva</option><option>Primeira classe</option></select></label>
        <label>Bagagem<select id="${fixo ? "p-bag-x" : "p-bag"}"><option>Só bagagem de mão</option><option>1 mala despachada</option><option>2 malas despachadas</option></select></label></div>
      <label class="chk"${fixo ? " hidden" : ""}><input type="checkbox" id="p-flex"> Tenho flexibilidade de datas (±3 dias)</label>
      ${fixo ? `<div class="bag-campo"><div class="bag-tit">${ICO_MALA} Bagagem despachada <small>(23 kg por mala · preço por pessoa)</small></div>
        <input type="hidden" id="p-bag" value="Só bagagem de mão">
        <div class="bag-lin">${regs.map((t, k) => { const m1 = malaTrecho(t), m2 = Math.round(m1 * 1.2);
          return `<label>${regs.length > 1 ? (k ? "Volta" : "Ida") : "Só ida"}${t.origem ? ` <small>${esc(t.origem)} → ${esc(t.destino)}</small>` : ""}<select class="p-bag-t" data-k="${k}">
          <option value="0">Sem mala (só bagagem de mão)</option><option value="1">1 mala (+ ${reais(m1)})</option><option value="2">2 malas (+ ${reais(m1 + m2)})</option></select></label>`; }).join("")}</div></div>` : ""}
      <label>Observações<textarea id="p-obs" rows="${fixo ? 2 : 3}" placeholder="${fixo ? "Assento, necessidades especiais…" : "Horário preferido, assento, hotel, transfer…"}"></textarea></label>
      ${fixo ? `<div class="rc-bloco rc-valor"><span>${compra ? "Total a pagar no Pix" : "Valor total no Pix"}</span><b id="p-total"></b><small>com taxas de embarque · tarifa econômica<span id="p-bag-tot"></span></small>
        <details class="parc"><summary>Ver detalhes do parcelamento</summary><div id="p-parc"></div><small>Valores aproximados: o valor exato de cada parcela aparece na tela de pagamento.</small></details></div>` : ""}
      <p class="erro" id="p-erro" hidden></p>
      ${compra ? `<div class="pag-bts"><button class="btn pri btn-compra" type="submit" data-pagar="pix">${ICO_PIX} Pagar no Pix</button>
        <button class="btn sec btn-compra" type="submit" data-pagar="cartao">${ICO_CARTAO} Cartão em até ${PAG.maxParcelas || 12}x</button></div>
        ${C.whatsapp ? `<a class="cobre" id="p-cobre" href="#" target="_blank" rel="noopener">${ICO_WA}<span><b>Achou mais barato? A gente cobre</b><small>Mande o preço que você encontrou no WhatsApp</small></span></a>` : ""}
        <div class="ip-selo"><span>Pagamento seguro</span><img src="infinitepay.svg" alt="InfinitePay" onerror="this.replaceWith(Object.assign(document.createElement('b'),{textContent:'InfinitePay'}))"></div>
        <small class="rc-rodape">🔒 Pagamento seguro pela InfinitePay: Pix ou cartão em até ${PAG.maxParcelas || 12}x. Emissão em até ${PRAZO} após o pagamento.</small>`
        : reservaWa ? `<button class="btn wa btn-compra" type="submit">${ICO_WA} Finalizar compra pelo WhatsApp</button><small class="rc-rodape">Ao confirmar, você vai para o WhatsApp da Beci com a mensagem pronta: é só apertar enviar.</small>`
        : `<button class="btn wa btn-compra" type="submit">${ICO_WA} Enviar pelo WhatsApp</button>`}
    </form>`;
    abrirDlg();
    const pessoasPag = () => Math.max(1, (+$("p-ad").value || 0) + (+$("p-cr").value || 0));
    const malasT = () => fixo ? [...document.querySelectorAll(".p-bag-t")].map(x => +x.value || 0) : [];   // malas por pessoa em cada trecho
    const malas = () => Math.max(0, ...malasT());
    const valorMalas = () => malasT().reduce((a, n, k) => { const m1 = malaTrecho(regs[k]); return a + [0, m1, m1 + Math.round(m1 * 1.2)][n]; }, 0) * pessoasPag();
    const txtMalas = () => { const L = malasT(); if (!L.some(Boolean)) return "Só bagagem de mão";
      return L.map((n, k) => `${L.length > 1 ? (k ? "Volta" : "Ida") : "Só ida"}: ${n ? n + (n > 1 ? " malas" : " mala") : "sem mala"}`).join(" · ") + " (por pessoa)"; };
    const totalAgora = () => of.valor * pessoasPag() + valorMalas();   // bagagem: por pessoa, somando os trechos
    desenharPax();
    const TX = C.taxasCartao || [4.2, 6.09, 7.01, 7.91, 8.8, 9.67, 12.59, 13.42, 14.25, 15.06, 15.87, 16.66];
    const parc = pix => TX.map((t, i) => { const tot = Math.ceil(pix * (1 + ACR / 100) / (1 - t / 100) * 100) / 100; return `<div><span>${i + 1}x de <b>${reais2(tot / (i + 1))}</b></span><small>total ${reais2(tot)}</small></div>`; }).join("");
    const mostra = () => { if (!fixo) return; const t = totalAgora(); $("p-total").textContent = reais(t); $("p-parc").innerHTML = parc(t);
      const m = malas(); if (fixo) $("p-bag").value = txtMalas();
      $("p-bag-tot").textContent = m ? ` · inclui bagagem (${txtMalas().replace(" (por pessoa)", "")}, por pessoa): ${reais(valorMalas())}` : ""; };
    const at = () => { mostra(); desenharPax(); };
    mostra();
    ["p-ad", "p-cr", "p-bb"].forEach(i => $(i).oninput = $(i).onchange = at);
    if (fixo) document.querySelectorAll(".p-bag-t").forEach(x => x.onchange = mostra);
    // "Achou mais barato? A gente cobre": WhatsApp com os voos escolhidos e o pedido para cobrir o preço
    if ($("p-cobre")) $("p-cobre").onclick = () => {
      const pes = pessoasPag(), tr = of.trechos?.length ? of.trechos.map((t, k) => `${of.trechos.length > 1 ? (k ? "Volta" : "Ida") : "Só ida"} ${dBR(t.dia)}: ${window.nomeCia ? window.nomeCia(t.cias) : t.cias} ${t.voo || ""}, ${t.origem} ${t.sai} -> ${t.destino} ${t.chega || ""}${t.paradas ? ", " + t.paradas + " parada(s)" : ", direto"}`) : [of.resumo || ""];
      const msg = [`Olá, Beci Viagens! Achei mais barato em outro site e gostaria que vocês cobrissem o valor.`, ``, `*${of.origem} -> ${of.destino}*${of.cidade ? " (" + of.cidade + ")" : ""}`, ...tr,
        `Passageiros: ${pes} ${pes > 1 ? "pessoas" : "pessoa"}${malas() ? " - Bagagem: " + txtMalas() : ""}`, `Valor no site da Beci: ${reais(totalAgora())} no Pix`, ``,
        `Encontrei por: R$ ____ no site ____ (vou mandar o print)`].join("\n");
      $("p-cobre").href = `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(msg)}`;
    };
    let salvoAntes = null;   // { chave, salvo }: clicar de novo em pagar (aba fechada) não cria outro pedido
    $("f-ped").onsubmit = async e => {
      e.preventDefault(); const b = e.submitter;
      // Tudo obrigatório, menos observações e bagagem despachada: marca em vermelho e leva até o primeiro campo faltando
      const f = $("f-ped"), dig = v => String(v || "").replace(/\D/g, "");
      f.querySelectorAll(".falta").forEach(x => x.classList.remove("falta"));
      const ruins = [...f.querySelectorAll("input[required]")].filter(i => !i.closest("[hidden]") && (!i.value.trim() || !i.checkValidity()
        || (/tel/.test(i.id + i.className) && dig(i.value).length < 10) || (i.classList.contains("x-cpf") && !cpfOk(i.value))
        || (i.type == "date" && (new Date(i.value) > new Date() || i.value < "1900-01-01"))));
      if (ruins.length) { ruins.forEach(i => i.classList.add("falta")); const i0 = ruins[0];
        const nome = (i0.closest("label")?.childNodes[0]?.textContent || "").replace("*", "").trim();
        $("p-erro").textContent = ruins.length > 1 ? `Preencha todos os campos marcados em vermelho (${ruins.length}) para continuar.` : `Confira o campo "${nome}" para continuar.`;
        $("p-erro").hidden = false; i0.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => i0.focus({ preventScroll: true }), 350);
        f.oninput = ev => { if (ev.target.classList.contains("falta") && ev.target.value.trim()) ev.target.classList.remove("falta"); };
        return; }
      $("p-erro").hidden = true;
      const passageiros = lerPax();
      b.disabled = true;
      const janela = reservaWa ? window.open("", "_blank") : compra ? abrirAbaPagamento() : null;   // abre já no clique (senão o navegador bloqueia)
      const p = { oferta: of, passageiros, nome: $("p-nome").value, telefone: $("p-tel").value, adultos: +$("p-ad").value, criancas: +$("p-cr").value,
        bebes: +$("p-bb").value, data_ida: $("p-ida").value || null, data_volta: $("p-volta").value || null, flexivel: $("p-flex").checked,
        classe: $("p-cl").value, bagagem: $("p-bag").value, obs: $("p-obs").value };
      try {
        const chave = JSON.stringify(p), salvo = salvoAntes?.chave === chave ? salvoAntes.salvo : await API.salvarPedido(p);
        if (salvoAntes?.salvo === salvo) { if (compra) { of.pessoas = p.adultos + p.criancas; return pagar({ ...p, ...salvo, oferta: of }, totalAgora(), b, "p-erro", janela); } }
        salvoAntes = { chave, salvo };
        if (fixo && WK) fetch(WK + "?modo=custo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: salvo.id, bagagem: valorMalas() }), keepalive: true }).catch(() => {});
        if (compra) { of.pessoas = p.adultos + p.criancas; return pagar({ ...p, ...salvo, oferta: of }, totalAgora(), b, "p-erro", janela); }
        if (reservaWa) {   // reserva com código + mensagem pronta no WhatsApp para finalizar a compra
          of.pessoas = p.adultos + p.criancas;
          const cod = codigo(salvo.id), total = totalAgora(), ida = p.data_ida || of.data;
          const datas = dBR(ida) + (of.volta || p.data_volta ? " a " + dBR(of.volta || p.data_volta) : "");
          const msg = `Olá! Meu nome é ${p.nome} e quero finalizar a compra da reserva *${cod}*: ${of.origem} → ${of.cidade || of.destino}, ${datas}, ${reais(total)} no Pix${of.pessoas > 1 ? " (" + of.pessoas + " pessoas)" : ""}.`;
          const link = `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(msg)}`;
          mostrarComprovante({ ...p, ...salvo, oferta: of, viaWa: true }, link);
          if (janela && !janela.closed) janela.location.href = link; else location.href = link;
          return;
        }
        const pax = [`${p.adultos} adulto(s)`, p.criancas && `${p.criancas} criança(s)`, p.bebes && `${p.bebes} bebê(s)`].filter(Boolean).join(", ");
        const msg = [`Olá, Beci Viagens! Quero cotar esta passagem:`, ``, `*${rota}* ${of.cidade ? "(" + of.cidade + ")" : ""}`, of.resumo || null, ``,
          `Nome: ${p.nome}`, `WhatsApp: ${p.telefone}`, `Passageiros: ${pax}`, `Ida: ${dBR(p.data_ida)}${p.data_volta ? " - Volta: " + dBR(p.data_volta) : " - Só ida"}${p.flexivel ? " (flexível 3 dias)" : ""}`,
          `Classe: ${p.classe} - Bagagem: ${p.bagagem}`, p.obs ? `Observações: ${p.obs}` : null, ``, `*Passageiros:*`, paxTexto(passageiros), ``, `Pedido nº ${salvo.id}`].filter(x => x != null).join("\n");
        const link = C.whatsapp ? `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(msg)}` : "";
        mostrarComprovante({ ...p, ...salvo, oferta: of }, link);
      } catch (err) { janela?.close(); $("p-erro").textContent = err.message; $("p-erro").hidden = false; b.disabled = false; }
    };
  }

  // ---------- Comprovante de reserva (automático) ----------
  const codigo = id => "BECI-" + String(id).padStart(6, "0");
  const reais = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const reais2 = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const PRAZO = window.BECI?.prazoEmissao || "1 hora";
  const ACR = +(window.BECI?.acrescimoCartao ?? 6);   // % a mais no cartão (sobre o Pix), antes dos juros de cada parcela
  function mostrarComprovante(p, link) {
    const of = p.oferta || {}, pessoas = (p.adultos || 0) + (p.criancas || 0), total = of.valor ? of.valor * Math.max(1, pessoas) : null;
    const trechos = String(of.resumo || "").split(" | ").filter(Boolean);
    $("dlg").innerHTML = `<div class="modal recibo" id="recibo"><button type="button" class="x nao-imprime" aria-label="Fechar">×</button>
      <div class="rc-topo"><img src="logo.png" alt="Beci Viagens"><div><b>Comprovante de reserva</b><small>Beci Viagens & Turismo · São Paulo, SP</small></div></div>
      <div class="rc-cod"><span>Código da reserva</span><b>${codigo(p.id)}</b><small>Solicitada em ${new Date(p.criado_em || Date.now()).toLocaleString("pt-BR")}</small></div>
      <div class="rc-status">✅ <b>Reserva recebida.</b> Sua passagem será emitida em até <b>${PRAZO}</b> e o <b>localizador</b> será enviado por WhatsApp e e-mail.</div>
      <div class="rc-bloco"><span>Viagem</span><b>${esc(of.origem)} → ${esc(of.destino)}${of.cidade ? " · " + esc(of.cidade) : ""}</b>
        <small>Ida: ${dBR(p.data_ida)}${p.data_volta ? " · Volta: " + dBR(p.data_volta) : " · Só ida"}</small>
        ${trechos.map(x => `<small>${esc(x)}</small>`).join("")}</div>
      <div class="rc-bloco"><span>Passageiro responsável</span><b>${esc(p.nome)}</b><small>${esc(p.telefone || "")}</small>
        ${(p.passageiros || []).length > 1 ? `<small>Passageiros: ${p.passageiros.map(x => esc(x.nome)).join(", ")}</small>` : ""}
        <small>${p.adultos} adulto(s)${p.criancas ? ", " + p.criancas + " criança(s)" : ""}${p.bebes ? ", " + p.bebes + " bebê(s)" : ""} · ${esc(p.classe || "Econômica")} · ${esc(p.bagagem || "")}</small></div>
      ${total ? `<div class="rc-bloco rc-valor"><span>Valor da reserva</span><b>${reais(total)}</b><small>${pessoas > 1 ? reais(of.valor) + " por pessoa · " : ""}com taxas de embarque</small></div>` : ""}
      <div class="rc-garantia"><b>Nossa garantia:</b> se o voo escolhido não estiver mais disponível no momento da emissão, oferecemos outra opção equivalente ou devolvemos <b>100% do valor</b>.</div>
      <small class="rc-rodape">Este comprovante confirma o recebimento da sua reserva. ${p.viaWa ? "A compra é finalizada pelo WhatsApp da Beci; depois do pagamento, o bilhete (com localizador) é emitido em até " + PRAZO + "." : "O bilhete aéreo (com localizador) é emitido pela Beci Viagens no prazo acima."}</small>
      <div class="rc-bts nao-imprime"><button type="button" class="btn pri" id="rc-print">Salvar em PDF / Imprimir</button>
        ${link ? `<a class="btn sec wa" href="${link}" target="_blank" rel="noopener">${ICO_WA} ${p.viaWa ? "Enviar no WhatsApp e finalizar" : "Falar com a Beci no WhatsApp"}</a>` : ""}</div></div>`;
    abrirDlg();
    $("rc-print").onclick = () => window.print();
    const st = document.querySelector("#recibo .rc-status");
    if (p.pago) st.innerHTML = `✅ <b>Pagamento confirmado${p.pago.valor_pago ? " (" + reais(p.pago.valor_pago) + (p.pago.parcelas > 1 ? " em " + p.pago.parcelas + "x" : "") + ")" : ""}.</b> Sua passagem será emitida em até <b>${PRAZO}</b> e o <b>localizador</b> será enviado por WhatsApp e e-mail.`
      + (p.pago.recibo ? ` <a href="${esc(p.pago.recibo)}" target="_blank" rel="noopener">Ver recibo do pagamento</a>` : "");
    else if (p.viaWa) st.innerHTML = `📲 <b>Reserva criada.</b> Envie a mensagem no WhatsApp da Beci com o código <b>${codigo(p.id)}</b> para finalizar a compra.`;
    else if (total && PAG.ativo && WK) {
      st.innerHTML = `⏳ <b>Reserva recebida.</b> Conclua o pagamento para garantir a emissão em até <b>${PRAZO}</b>.`;
      st.insertAdjacentHTML("afterend", `<div class="rc-pagar nao-imprime"><b>Pagar agora</b>
        <div class="rc-bts"><button type="button" class="btn pri" data-pagar="pix">${ICO_PIX} Pix · ${reais(total)}</button>
        <button type="button" class="btn sec" data-pagar="cartao">${ICO_CARTAO} Cartão de crédito · até ${PAG.maxParcelas || 12}x</button></div>
        <small>Pagamento seguro pela InfinitePay.</small><p class="erro" id="rc-erro" hidden></p></div>`);
      document.querySelectorAll("[data-pagar]").forEach(b => b.onclick = () => pagar(p, total, b));
    }
  }

  // ---------- Aviso por e-mail para a Beci ----------
  const avisarBeci = (p, total, extra = {}) => WK && fetch(WK + "?modo=email", { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ codigo: codigo(p.id), total, pedido: { ...p, oferta: { ...(p.oferta || {}), interno: undefined }, pago: undefined }, ...extra }), keepalive: true }).catch(() => {});

  // ---------- Pagamento (InfinitePay) ----------
  const PAG = window.BECI?.pagamento || {};
  const WK = window.BECI?.worker || (typeof WORKER !== "undefined" ? WORKER : "");
  // O pagamento abre em OUTRA aba: o site continua aberto com os dados. A aba é aberta já no clique (senão o navegador bloqueia).
  function abrirAbaPagamento() {
    const w = window.open("", "_blank");
    try { w.document.write('<title>Abrindo pagamento…</title><body style="font:18px system-ui;display:grid;place-items:center;height:90vh;color:#444">Abrindo o pagamento seguro…</body>'); } catch {}
    return w;
  }
  async function pagar(p, total, b, erroId = "rc-erro", janela) {
    const of = p.oferta || {}, metodo = b.dataset.pagar, rotulo = b.innerHTML;
    janela = janela || abrirAbaPagamento();
    document.querySelectorAll("[data-pagar]").forEach(x => x.disabled = true); b.textContent = "Abrindo pagamento…";
    try {
      const r = await fetch(WK + "?modo=pagar", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        codigo: codigo(p.id), valor: total, metodo, nome: p.nome, telefone: p.telefone, email: eu?.email,
        descricao: `Passagem ${of.origem}→${of.destino} ${dBR(p.data_ida)}${p.data_volta ? " a " + dBR(p.data_volta) : ""} · ${codigo(p.id)}` }) });
      const j = await r.json();
      if (!r.ok || !j.url) throw new Error(j.erro || "Não foi possível abrir o pagamento.");
      try { localStorage.setItem("beci_pag_" + codigo(p.id), JSON.stringify(p)); } catch {}
      if (janela && !janela.closed) {
        janela.location.href = j.url;
        $(erroId).textContent = "O pagamento abriu em outra aba. Se você fechou sem querer, clique de novo no botão de pagar.";
        $(erroId).classList.add("ok"); $(erroId).hidden = false;
        document.querySelectorAll("[data-pagar]").forEach(x => x.disabled = false); b.innerHTML = rotulo;
      } else location.href = j.url;   // navegador bloqueou a aba nova: abre aqui mesmo
    } catch (e) {
      if (janela && !janela.closed) janela.close();
      $(erroId).classList.remove("ok");
      $(erroId).textContent = e.message + " Fale com a Beci pelo WhatsApp."; $(erroId).hidden = false;
      document.querySelectorAll("[data-pagar]").forEach(x => x.disabled = false); b.textContent = metodo === "pix" ? "Tentar Pix de novo" : "Tentar cartão de novo";
    }
  }
  // Volta da InfinitePay: ?pagamento=1&order_nsu=BECI-000001-pix&transaction_nsu=...&slug=...&receipt_url=...
  async function retornoPagamento() {
    const q = new URLSearchParams(location.search);
    if (!q.get("pagamento") || !q.get("order_nsu")) return;
    history.replaceState(null, "", location.pathname + location.hash);
    const cod = q.get("order_nsu").replace(/-(pix|cartao)$/, "");
    let p = null; try { p = JSON.parse(localStorage.getItem("beci_pag_" + cod)); } catch {}
    let v = {};
    try { v = await (await fetch(`${WK}?modo=verificar&order_nsu=${encodeURIComponent(q.get("order_nsu"))}&transaction_nsu=${encodeURIComponent(q.get("transaction_nsu") || "")}&slug=${encodeURIComponent(q.get("slug") || "")}`)).json(); } catch {}
    if (!v.pago) {
      $("dlg").innerHTML = `<div class="modal"><button type="button" class="x" aria-label="Fechar">×</button><div class="eyebrow">Pagamento</div>
        <p>Ainda não recebemos a confirmação do pagamento da reserva <b>${esc(cod)}</b>. Se você já pagou, aguarde alguns minutos ou fale com a Beci no WhatsApp.</p></div>`;
      return abrirDlg();
    }
    if (!p) p = { id: +cod.replace(/\D/g, ""), nome: eu?.nome || "", oferta: {} };
    p.pago = { ...v, recibo: q.get("receipt_url") };
    try { localStorage.setItem("beci_pag_" + cod, JSON.stringify(p)); } catch {}
    try { await API.marcarPago?.(p.id, v); } catch {}
    if (!p.avisado) { avisarBeci(p, v.valor_pago, { order_nsu: q.get("order_nsu"), transaction_nsu: q.get("transaction_nsu"), slug: q.get("slug") });
      p.avisado = true; try { localStorage.setItem("beci_pag_" + cod, JSON.stringify(p)); } catch {} }
    const of = p.oferta || {};
    const msg = [`Olá, Beci! Paguei a reserva *${cod}* (${reais(v.valor_pago)}).`, of.origem ? `${of.origem} → ${of.destino} · ida ${dBR(p.data_ida)}${p.data_volta ? " · volta " + dBR(p.data_volta) : ""}` : null,
      of.resumo || null, p.passageiros?.length ? `\n*Passageiros para emissão:*\n${paxTexto(p.passageiros)}` : null, `\nAguardo o localizador.`].filter(Boolean).join("\n");
    mostrarComprovante(p, C.whatsapp ? `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(msg)}` : "");
  }
  setTimeout(retornoPagamento, 300);

  // ---------- Meus pedidos (cliente) ----------
  // Meus pedidos: só pelo menu do perfil, numa janela (não existe mais a página/aba)
  async function abrirPedidos() {
    if (!eu) { depoisDoLogin = abrirPedidos; return abrirLogin(); }
    $("dlg").innerHTML = `<div class="modal ped-modal"><button type="button" class="x" aria-label="Fechar">×</button><div class="eyebrow">Meus pedidos</div><div id="l-pedidos-m"><p>Carregando…</p></div></div>`;
    abrirDlg(); await meus("l-pedidos-m");
  }
  async function meus(alvo = "l-pedidos") {
    if (!eu) return $(alvo).innerHTML = '<p class="aviso">Entre na sua conta para ver seus pedidos.</p>';
    const L = await API.meusPedidos();
    if (!$(alvo)) return;
    $(alvo).innerHTML = L.length ? L.map(p => `<div class="ped"><div><b>${esc(p.oferta?.origem)} → ${esc(p.oferta?.destino)}</b>
      <small>${codigo(p.id)} · ${dBR(p.criado_em)} · ida ${dBR(p.data_ida)}</small></div><div class="pc-ac"><span class="st st-${p.status}">${STATUS[p.status] || p.status}</span>
      <button type="button" class="btn sec mini" data-recibo="${p.id}">Comprovante</button></div></div>`).join("")
      : '<p class="aviso">Você ainda não pediu nenhuma cotação. Clique em uma oferta para começar.</p>';
    $(alvo).querySelectorAll("[data-recibo]").forEach(b => b.onclick = () => { const p = L.find(p => p.id == b.dataset.recibo);
      let s = null; try { s = JSON.parse(localStorage.getItem("beci_pag_" + codigo(p.id))); } catch {}
      mostrarComprovante(s?.pago ? { ...p, pago: s.pago } : p); });
  }

  // ---------- Sugestão de preço que aprende com o histórico ----------
  // Olha cotações já decididas (fechadas = aceitas, perdidas = recusadas) parecidas com esta
  // e pondera: mesmo cliente (peso 3), mesma rota (2), mesma região (1), mesma companhia (1).
  const PADRAO = () => (window.INT?.margem ?? 15) / 100;
  const margemDe = p => p.custo > 0 && p.preco_final > 0 ? p.preco_final / p.custo - 1 : null;
  const rotaDe = p => `${p.oferta?.origem}-${p.oferta?.destino}`;
  function sugerir(ped, todos) {
    const sim = h => { let w = 0, por = [];
      if (h.user_id == ped.user_id) { w += 3; por.push("cliente"); }
      if (rotaDe(h) == rotaDe(ped)) { w += 2; por.push("rota"); }
      if (h.oferta?.regiao && h.oferta?.regiao == ped.oferta?.regiao) { w += 1; por.push("região"); }
      if (h.oferta?.cias && h.oferta?.cias == ped.oferta?.cias) { w += 1; por.push("companhia"); }
      return { w, por }; };
    const hist = todos.filter(h => h.id != ped.id && margemDe(h) != null && (h.status == "fechado" || h.status == "perdido")).map(h => ({ h, m: margemDe(h), ...sim(h) })).filter(x => x.w > 0);
    const ganhos = hist.filter(x => x.h.status == "fechado"), perdas = hist.filter(x => x.h.status == "perdido");
    let m = PADRAO(), motivo = "margem padrão (ainda sem histórico parecido)";
    if (ganhos.length) {
      m = ganhos.reduce((s, x) => s + x.w * x.m, 0) / ganhos.reduce((s, x) => s + x.w, 0);
      const conta = k => ganhos.filter(x => x.por.includes(k)).length, partes = [];
      [["cliente", "deste cliente"], ["rota", "nesta rota"], ["região", "nesta região"], ["companhia", "nesta companhia"]].forEach(([k, txt]) => { const n = conta(k); if (n) partes.push(`${n} ${txt}`); });
      motivo = `média ponderada de ${ganhos.length} venda(s) fechada(s): ${partes.join(", ")}`;
    }
    // Se perdemos vendas parecidas com margem igual ou menor, puxa para baixo
    const perdeuAbaixo = perdas.filter(x => x.m <= m);
    if (perdeuAbaixo.length) { const ml = Math.min(...perdeuAbaixo.map(x => x.m)); m = Math.max(0.03, ml * 0.9); motivo += ` · reduzida: ${perdeuAbaixo.length} perdida(s) com margem até ${Math.round(ml * 100)}%`; }
    const conf = ganhos.length + perdas.length >= 5 ? "alta" : ganhos.length + perdas.length >= 2 ? "média" : "baixa";
    return { m, motivo, conf };
  }

  // ---------- Painel do dono ----------
  let TODOS = [];
  const brl = n => Number(n || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 });
  const pct = m => (m * 100).toFixed(1).replace(".", ",") + "%";
  async function painel() {
    if (eu?.papel != "admin") return $("l-admin").innerHTML = '<p class="aviso">Área restrita ao dono da Beci Viagens.</p>';
    const L = TODOS = await API.todosPedidos(), f = $("a-filtro").value;
    const CI = new Map(((await API.custos?.().catch(() => [])) || []).map(c => [c.pedido_id, c]));
    for (const p of L) { const c = CI.get(p.id); if (!c) continue; p._ci = c;   // custo gravado sozinho na hora do pedido
      if (p.custo == null) p.custo = +c.custo + +c.bagagem; if (p.preco_final == null) p.preco_final = +c.venda + +c.bagagem; }
    const cont = Object.fromEntries(Object.keys(STATUS).map(s => [s, L.filter(p => p.status == s).length]));
    const fech = L.filter(p => p.status == "fechado" && margemDe(p) != null), perd = L.filter(p => p.status == "perdido" && margemDe(p) != null);
    const media = a => a.length ? pct(a.reduce((s, p) => s + margemDe(p), 0) / a.length) : "—";
    const lucro = fech.reduce((s, p) => s + (p.preco_final - p.custo), 0);
    $("a-kpi").innerHTML = `<div><b>${L.length}</b><small>pedidos</small></div>` + Object.entries(STATUS).map(([s, n]) => `<div><b>${cont[s]}</b><small>${n}</small></div>`).join("") +
      `<div><b>${media(fech)}</b><small>margem fechadas</small></div><div><b>${media(perd)}</b><small>margem perdidas</small></div><div><b>${brl(lucro)}</b><small>lucro fechado</small></div>`;
    const V = L.filter(p => !f || p.status == f);
    $("l-admin").innerHTML = V.length ? V.map(cartaoPedido).join("") : '<p class="aviso">Nenhum pedido ainda.</p>';
    $("l-admin").querySelectorAll("select[data-id]").forEach(s => s.onchange = async () => { await API.mudarStatus(+s.dataset.id, s.value); painel(); });
    $("l-admin").querySelectorAll(".cot").forEach(ligarCotacao);
  }
  function cartaoPedido(p) {
    const tel = String(p.telefone || p.perfis?.telefone || "").replace(/\D/g, ""), wa = tel.length <= 11 ? "55" + tel : tel;
    const pax = (p.adultos || 0) + (p.criancas || 0), op = p.oferta?.interno || window.INT?.rotas?.[p.oferta?.id]?.[0];
    const custo = p.custo ?? (op ? Math.round(op.reais * Math.max(1, pax)) : "");
    const s = sugerir(p, TODOS);
    return `<article class="pc">
      <div class="pc-top"><div><b>Nº ${p.id}</b> · ${dBR(p.criado_em)} · <b>${esc(p.nome)}</b> <small>${esc(p.telefone)} · ${esc(p.perfis?.email || "")}</small></div>
        <div class="pc-ac"><select data-id="${p.id}" aria-label="Status do pedido ${p.id}">${Object.entries(STATUS).map(([k, n]) => `<option value="${k}"${k == p.status ? " selected" : ""}>${n}</option>`).join("")}</select>
        ${tel ? `<a class="btn sec mini" href="https://wa.me/${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</div></div>
      <div class="pc-info"><b class="rt">${esc(p.oferta?.origem)} → ${esc(p.oferta?.destino)}</b> <small>${esc(p.oferta?.resumo || "")}</small>
        <small>${p.adultos}A ${p.criancas}C ${p.bebes}B · ida ${dBR(p.data_ida)} · ${p.data_volta ? "volta " + dBR(p.data_volta) : "só ida"}${p.flexivel ? " · flexível" : ""} · ${esc(p.classe)} · ${esc(p.bagagem)}</small>
        ${p.obs ? `<small>📝 ${esc(p.obs)}</small>` : ""}
        ${p._ci ? `<div class="pc-lucro"><span>Custo <b>${brl(p._ci.custo)}</b></span><span>Venda no Pix <b>${brl(p._ci.venda)}</b></span><span class="lu">Lucro <b>${brl(p._ci.lucro)}</b> (${pct(p._ci.lucro / p._ci.custo)})</span>${+p._ci.bagagem ? `<span>Bagagem repassada ${brl(p._ci.bagagem)}</span>` : ""}
          <small>${(p._ci.detalhes || []).map(x => `${esc(x.voo)} · ${Number(x.milhas).toLocaleString("pt-BR")} mi ${esc(x.programa)} (milheiro R$ ${x.milheiro}) + taxas R$ ${x.taxas} = R$ ${x.custo}/pessoa`).join("<br>")}</small></div>` : ""}
        ${(p.passageiros || []).length ? `<details class="pc-pax"><summary>👥 ${p.passageiros.length} passageiro(s) · dados para emissão</summary>${p.passageiros.map((x, i) =>
          `<small><b>${i + 1}. ${esc(x.nome)}</b> (${esc(x.tipo)}) · nasc. ${dBR(x.nascimento)} · CPF ${esc(x.cpf)}${x.rg ? " · RG " + esc(x.rg) : ""} · ${esc(x.telefone)} · ${esc(x.email)}</small>`).join("")}</details>` : ""}${interno(p.oferta)}</div>
      <div class="cot" data-id="${p.id}" data-sug="${s.m}" data-pax="${Math.max(1, pax)}" data-nome="${esc((p.nome || "").split(" ")[0])}" data-tel="${wa}"
        data-rota="${esc(p.oferta?.origem)} → ${esc(p.oferta?.destino)}" data-datas="ida ${dBR(p.data_ida)}${p.data_volta ? ", volta " + dBR(p.data_volta) : ""}">
        <label>Custo total<input type="number" class="c-custo" value="${custo}" min="0" step="10"></label>
        <label>Preço final ao cliente<input type="number" class="c-preco" value="${p.preco_final ?? ""}" min="0" step="10"></label>
        <div class="c-res"></div>
        <div class="c-sug">💡 Sugestão <b class="c-sv"></b> <span>${esc(s.motivo)} · confiança ${s.conf}</span> <button type="button" class="btn sec mini c-usar">Usar sugestão</button></div>
        <label class="c-conf"><input type="checkbox" class="c-chk"${p.conferido ? " checked" : ""}> Conferi milhas e taxas no site do programa agora</label>
        <div class="c-bt"><button type="button" class="btn pri mini c-salvar">Salvar cotação</button><a class="btn mini c-enviar wa" target="_blank" rel="noopener">Enviar cotação ao cliente</a><span class="c-ok"></span></div>
      </div></article>`;
  }
  function ligarCotacao(el) {
    const q = c => el.querySelector(c), id = +el.dataset.id, sug = +el.dataset.sug, pax = +el.dataset.pax;
    const atual = () => { const c = +q(".c-custo").value || 0, pr = +q(".c-preco").value || 0;
      q(".c-sv").textContent = c ? `${brl(Math.ceil(c * (1 + sug) / 10) * 10)} (${pct(sug)})` : pct(sug);
      q(".c-res").innerHTML = c && pr ? `Margem <b>${pct(pr / c - 1)}</b> · lucro <b>${brl(pr - c)}</b> · ${brl(pr / pax)} por pessoa` : "Preencha custo e preço";
      q(".c-res").classList.toggle("neg", !!(c && pr && pr < c));
      const msg = `Olá, ${el.dataset.nome}! Aqui é da Beci Viagens.\n\nSua cotação nº ${id}:\n*${el.dataset.rota}* - ${el.dataset.datas}\n\nValor: *${brl(pr)}* no total (${brl(pr / pax)} por pessoa)\n\nValores sujeitos à disponibilidade. Para garantir, é só responder aqui!`;
      q(".c-enviar").href = pr ? `https://wa.me/${el.dataset.tel}?text=${encodeURIComponent(msg)}` : "#"; };
    const trava = () => q(".c-enviar").classList.toggle("off", !q(".c-chk").checked);
    q(".c-chk").onchange = trava; trava();
    q(".c-custo").oninput = q(".c-preco").oninput = atual;
    q(".c-usar").onclick = () => { const c = +q(".c-custo").value || 0; if (c) { q(".c-preco").value = Math.ceil(c * (1 + sug) / 10) * 10; atual(); } };
    q(".c-salvar").onclick = async () => { const c = +q(".c-custo").value || null, pr = +q(".c-preco").value || null;
      await API.salvarCotacao(id, { custo: c, preco_final: pr, conferido: q(".c-chk").checked, cotado_em: new Date().toISOString(), ...(TODOS.find(p => p.id == id)?.status == "novo" ? { status: "cotando" } : {}) });
      q(".c-ok").textContent = "Salvo ✓"; setTimeout(painel, 600); };
    q(".c-enviar").onclick = e => { if (!(+q(".c-preco").value)) { e.preventDefault(); q(".c-ok").textContent = "Defina o preço primeiro"; }
      else if (!q(".c-chk").checked) { e.preventDefault(); q(".c-ok").textContent = "Confira no programa e marque a caixa antes de enviar"; } };
    atual();
  }
  $("a-filtro").innerHTML = '<option value="">Todos os status</option>' + Object.entries(STATUS).map(([s, n]) => `<option value="${s}">${n}</option>`).join("");
  $("a-filtro").onchange = painel;

  // Custo real (milhas) da oferta pedida — só o dono vê
  function interno(of) {
    const op = of?.interno || window.INT?.rotas?.[of?.id]?.[0]; if (!op) return "";
    const C = window.CIAS || { cias: {}, programas: {} }, prog = op.milheiro_usado || op.programa;
    const cias = [...new Set(String(op.cias || "").split(",").filter(Boolean).map(c => C.cias[c.trim()] || c.trim()))].join(" + ");
    return `<small class="int">🔒 Emitir: ${Number(op.milhas).toLocaleString("pt-BR")} mi ${esc(prog)}${C.programas[prog] ? " (programa " + esc(C.programas[prog]) + ")" : ""} + ${Math.round(op.taxas)} ${esc(op.moeda_taxas || op.moeda || "")}${cias ? " · voo " + esc(cias) : ""} · custo R$ ${Number(op.reais).toLocaleString("pt-BR")}</small>`;
  }
  window.Conta = { eu: () => eu, token: () => API.token(), pedir, carAdd, abrirPedidos, render: a => a == "pedidos" ? (location.hash = "#ofertas", abrirPedidos()) : a == "admin" ? painel() : null };
  atualizar();
})();

// Símbolo + asterisco vermelho nos campos (todos os formulários, inclusive os que aparecem depois)
(function rotulos() {
  const sv = (d, extra = "") => `<svg class="ico-campo" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
  const ICO = [
    ["#p-tel,#l-tel", `<svg class="ico-campo wa" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.64.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.61-.92-2.21-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.79.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.12-.27-.2-.57-.35zM12.05 21.8h-.01a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88 2.64 0 5.12 1.03 6.99 2.9a9.82 9.82 0 0 1 2.89 6.99c0 5.45-4.44 9.88-9.88 9.88zm8.41-18.3A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.16-3.48-8.41z"/></svg>`],
    ["#p-nome,#l-nome,.x-nome", sv('<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>')],
    ["#p-ad,#p-cr,#p-bb", sv('<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><circle cx="17" cy="9" r="2.8"/><path d="M17 14c2.7 0 4.5 2 4.5 5"/>')],
    [".x-tel", sv('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>')],
    [".x-nasc,#l-nasc,#p-ida,#p-volta", sv('<rect x="3" y="4.5" width="18" height="16.5" rx="2.5"/><path d="M3 9.5h18M8 2.5v4M16 2.5v4"/>')],
    [".x-cpf,#l-cpf,.x-rg,#l-rg", sv('<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2.2"/><path d="M5.5 16c.6-1.5 1.7-2.2 3-2.2s2.4.7 3 2.2M14 10h4.5M14 13.5h3"/>')],
    [".x-email,#l-email", sv('<rect x="2.5" y="4.5" width="19" height="15" rx="2.5"/><path d="m3 6.5 9 6.5 9-6.5"/>')],
    ["#l-senha,#n-s1,#n-s2", sv('<rect x="4" y="10.5" width="16" height="10.5" rx="2.5"/><path d="M8 10.5V7a4 4 0 0 1 8 0v3.5"/>')],
    ["#p-bag,#p-bag-x", sv('<rect x="4" y="7" width="16" height="13" rx="2.5"/><path d="M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7M8.5 7v13M15.5 7v13"/>')],
    ["#p-cl", sv('<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>')],
    ["#p-obs", sv('<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>')],
  ];
  const decorar = i => {
    const l = i.closest("label"); if (!l || l.querySelector(".rot")) return;
    const t = [...l.childNodes].find(n => n.nodeType === 3 && n.textContent.trim()); if (!t) return;
    const ico = ICO.find(([sel]) => i.matches(sel))?.[1], obr = i.required && i.type !== "number" && i.type !== "checkbox";
    if (!ico && !obr) return;
    const w = document.createElement("span"), tx = document.createElement("span"); w.className = "rot"; tx.textContent = t.textContent.replace(/^\s+|\s+$/g, "");
    if (obr) tx.append(Object.assign(document.createElement("span"), { className: "obr", textContent: " *", title: "Obrigatório" }));
    if (ico) w.insertAdjacentHTML("afterbegin", ico);
    w.append(tx);
    t.replaceWith(w);
  };
  const marcar = raiz => raiz?.querySelectorAll?.("label input, label select, label textarea").forEach(decorar);
  const ini = () => { marcar(document); new MutationObserver(m => m.forEach(r => r.addedNodes.forEach(n => n.nodeType === 1 && marcar(n.matches?.("input,select,textarea") ? n.parentNode : n)))).observe(document.body, { childList: true, subtree: true }); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", ini) : ini();
})();
