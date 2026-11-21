// Contas (cliente e dono), pedido de cotação e envio para o WhatsApp.
(() => {
  const C = window.BECI || {};
  const $ = i => document.getElementById(i);
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const STATUS = { novo: "Novo", cotando: "Em cotação", enviado: "Cotação enviada", fechado: "Fechado", perdido: "Perdido" };
  const dBR = s => s ? s.slice(0, 10).split("-").reverse().join("/") : "—";

  // ---------- Armazenamento: Supabase (real) ou demonstração (neste navegador) ----------
  function demo() {
    const K = "beci_demo";
    const ler = () => { try { return JSON.parse(localStorage.getItem(K)) || {}; } catch { return mem; } };
    let mem = {};
    const gravar = d => { mem = d; try { localStorage.setItem(K, JSON.stringify(d)); } catch {} };
    const db = () => { const d = ler(); d.usuarios ??= []; d.pedidos ??= []; return d; };
    return {
      demo: true,
      async cadastrar({ email, senha, nome, telefone }) {
        const d = db(); email = email.toLowerCase();
        if (d.usuarios.some(u => u.email == email)) throw new Error("Já existe uma conta com este e-mail.");
        d.usuarios.push({ id: crypto.randomUUID(), email, senha, nome, telefone, papel: email.startsWith("admin") ? "admin" : "cliente" });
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
      async token() { return null; },
    };
  }
  function supa() {
    const sb = window.supabase.createClient(C.supabaseUrl, C.supabaseKey);
    const ok = r => { if (r.error) throw new Error(r.error.message); return r.data; };
    return {
      async cadastrar({ email, senha, nome, telefone }) {
        ok(await sb.auth.signUp({ email, password: senha, options: { data: { nome, telefone } } }));
        if (!(await sb.auth.getSession()).data.session) throw new Error("Conta criada! Confirme pelo link enviado ao seu e-mail e depois entre.");
      },
      async entrar(email, senha) { ok(await sb.auth.signInWithPassword({ email, password: senha })); },
      async sair() { await sb.auth.signOut(); },
      async usuario() { const u = (await sb.auth.getUser()).data.user; if (!u) return null;
        return ok(await sb.from("perfis").select("*").eq("id", u.id).single()); },
      async salvarPedido(p) { return ok(await sb.from("pedidos").insert(p).select().single()); },
      async meusPedidos() { return ok(await sb.from("pedidos").select("*").order("criado_em", { ascending: false })); },
      async todosPedidos() { return ok(await sb.from("pedidos").select("*, perfis(nome,email,telefone)").order("criado_em", { ascending: false })); },
      async mudarStatus(id, status) { ok(await sb.from("pedidos").update({ status }).eq("id", id)); },
      async interno() { return ok(await sb.from("interno").select("dados").eq("id", 1).single()).dados; },
      async token() { return (await sb.auth.getSession()).data.session?.access_token || null; },
    };
  }
  const API = C.supabaseUrl && window.supabase ? supa() : demo();
  let eu = null, depoisDoLogin = null;

  // ---------- Barra: entrar / conta ----------
  async function atualizar() {
    eu = await API.usuario().catch(() => null);
    $("conta").innerHTML = eu
      ? `<button class="conta-btn" id="sair" title="Sair"><span>${esc((eu.nome || eu.email)[0]).toUpperCase()}</span>${esc((eu.nome || "").split(" ")[0] || "Conta")}${eu.papel == "admin" ? " · Dono" : ""} <small>Sair</small></button>`
      : `<button class="btn pri mini" id="entrar">Entrar</button>`;
    $("t-pedidos").hidden = !eu || eu.papel == "admin";
    $("t-admin").hidden = $("t-buscar").hidden = eu?.papel != "admin";
    window.INT = eu?.papel == "admin" ? await API.interno().catch(() => null) : null;
    window.dispatchEvent(new Event("conta"));
    if (eu) $("sair").onclick = async () => { await API.sair(); location.hash = "#ofertas"; atualizar(); };
    else $("entrar").onclick = () => abrirLogin();
    window.dispatchEvent(new Event("hashchange"));
  }

  // ---------- Login / cadastro ----------
  function abrirLogin(modo = "entrar") {
    const cad = modo == "cadastrar";
    $("dlg").innerHTML = `<form class="modal" id="f-login" method="dialog">
      <button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">${cad ? "Criar conta" : "Área do cliente"}</div>
      <h3>${cad ? "Bem-vindo à <em>Beci</em>" : "Entre na sua <em>conta</em>"}</h3>
      ${API.demo ? '<p class="nota">Modo demonstração: as contas ficam só neste navegador. Use um e-mail que começa com "admin" para testar o painel do dono.</p>' : ""}
      ${cad ? `<label>Nome<input id="l-nome" required autocomplete="name"></label>
      <label>WhatsApp<input id="l-tel" required inputmode="tel" placeholder="(11) 99999-9999" autocomplete="tel"></label>` : ""}
      <label>E-mail<input id="l-email" type="email" required autocomplete="email"></label>
      <label>Senha<input id="l-senha" type="password" required minlength="6" autocomplete="${cad ? "new-password" : "current-password"}"></label>
      <p class="erro" id="l-erro" hidden></p>
      <button class="btn pri" type="submit">${cad ? "Criar conta" : "Entrar"}</button>
      <p class="troca">${cad ? 'Já tem conta? <a href="#" id="l-troca">Entrar</a>' : 'Ainda não tem conta? <a href="#" id="l-troca">Criar conta</a>'}</p>
    </form>`;
    abrirDlg();
    $("l-troca").onclick = e => { e.preventDefault(); abrirLogin(cad ? "entrar" : "cadastrar"); };
    $("f-login").onsubmit = async e => {
      e.preventDefault(); const b = e.submitter; b.disabled = true;
      try {
        if (cad) await API.cadastrar({ email: $("l-email").value, senha: $("l-senha").value, nome: $("l-nome").value, telefone: $("l-tel").value });
        else await API.entrar($("l-email").value, $("l-senha").value);
        fecharDlg(); await atualizar();
        if (depoisDoLogin) { const f = depoisDoLogin; depoisDoLogin = null; f(); }
      } catch (err) { $("l-erro").textContent = err.message; $("l-erro").hidden = false; b.disabled = false; }
    };
  }
  const abrirDlg = () => { const d = $("dlg"); d.showModal(); d.querySelector(".x").onclick = fecharDlg; };
  const fecharDlg = () => $("dlg").close();
  $("dlg").addEventListener("click", e => { if (e.target.id == "dlg") fecharDlg(); });

  // ---------- Pedido de cotação a partir de uma oferta ----------
  function pedir(of) {
    if (!eu) { depoisDoLogin = () => pedir(of); return abrirLogin(); }
    const rota = `${of.origem} → ${of.destino}`;
    $("dlg").innerHTML = `<form class="modal" id="f-ped">
      <button type="button" class="x" aria-label="Fechar">×</button>
      <div class="eyebrow">Pedir cotação</div>
      <div class="resumo"><b>${esc(rota)}</b><span>${esc(of.cidade || "")}</span>
        <small>${esc(of.resumo || "")}</small></div>
      <div class="lin"><label>Nome<input id="p-nome" required value="${esc(eu.nome)}"></label>
        <label>WhatsApp<input id="p-tel" required inputmode="tel" value="${esc(eu.telefone)}"></label></div>
      <div class="lin3"><label>Adultos<input id="p-ad" type="number" min="1" value="${of.pessoas || 1}"></label>
        <label>Crianças<input id="p-cr" type="number" min="0" value="0"></label>
        <label>Bebês<input id="p-bb" type="number" min="0" value="0"></label></div>
      <div class="lin"><label>Ida<input id="p-ida" type="date" value="${esc(of.data || "")}"></label>
        <label>Volta <small>(opcional)</small><input id="p-volta" type="date"></label></div>
      <div class="lin"><label>Classe<select id="p-cl"><option>Econômica</option><option>Premium economy</option><option>Executiva</option><option>Primeira classe</option></select></label>
        <label>Bagagem<select id="p-bag"><option>Só bagagem de mão</option><option>1 mala despachada</option><option>2 malas despachadas</option></select></label></div>
      <label class="chk"><input type="checkbox" id="p-flex"> Tenho flexibilidade de datas (±3 dias)</label>
      <label>Observações<textarea id="p-obs" rows="3" placeholder="Horário preferido, assento, hotel, transfer…"></textarea></label>
      <p class="erro" id="p-erro" hidden></p>
      <button class="btn pri" type="submit">Enviar pelo WhatsApp</button>
    </form>`;
    abrirDlg();
    $("f-ped").onsubmit = async e => {
      e.preventDefault(); const b = e.submitter; b.disabled = true;
      const p = { oferta: of, nome: $("p-nome").value, telefone: $("p-tel").value, adultos: +$("p-ad").value, criancas: +$("p-cr").value,
        bebes: +$("p-bb").value, data_ida: $("p-ida").value || null, data_volta: $("p-volta").value || null, flexivel: $("p-flex").checked,
        classe: $("p-cl").value, bagagem: $("p-bag").value, obs: $("p-obs").value };
      try {
        const salvo = await API.salvarPedido(p);
        const pax = [`${p.adultos} adulto(s)`, p.criancas && `${p.criancas} criança(s)`, p.bebes && `${p.bebes} bebê(s)`].filter(Boolean).join(", ");
        const msg = [`Olá, Beci Viagens! Quero cotar esta passagem ✈️`, ``, `*${rota}* ${of.cidade ? "(" + of.cidade + ")" : ""}`, of.resumo || null, ``,
          `👤 ${p.nome}`, `📱 ${p.telefone}`, `👨‍👩‍👧 ${pax}`, `📅 Ida: ${dBR(p.data_ida)}${p.data_volta ? " · Volta: " + dBR(p.data_volta) : " · Só ida"}${p.flexivel ? " (flexível ±3 dias)" : ""}`,
          `💺 ${p.classe} · 🧳 ${p.bagagem}`, p.obs ? `📝 ${p.obs}` : null, ``, `Pedido nº ${salvo.id}`].filter(x => x != null).join("\n");
        const link = C.whatsapp ? `https://wa.me/${C.whatsapp}?text=${encodeURIComponent(msg)}` : "";
        $("dlg").innerHTML = `<div class="modal ok"><button type="button" class="x" aria-label="Fechar">×</button>
          <div class="eyebrow">Pedido nº ${salvo.id} registrado</div><h3>Falta só <em>enviar</em></h3>
          <pre class="msg">${esc(msg)}</pre>
          ${link ? `<a class="btn pri wa" href="${link}" target="_blank" rel="noopener">Abrir WhatsApp e enviar</a>`
                 : `<p class="nota">O número de WhatsApp da Beci ainda não foi configurado (arquivo config.js).</p>`}
          <button type="button" class="btn sec" id="copiar">Copiar mensagem</button></div>`;
        abrirDlg();
        $("copiar").onclick = async () => { try { await navigator.clipboard.writeText(msg); $("copiar").textContent = "Copiada ✓"; } catch { getSelection().selectAllChildren($("dlg").querySelector(".msg")); } };
        if (link) { const a = document.createElement("a"); a.href = link; a.target = "_blank"; a.rel = "noopener"; a.click(); }
      } catch (err) { $("p-erro").textContent = err.message; $("p-erro").hidden = false; b.disabled = false; }
    };
  }

  // ---------- Meus pedidos (cliente) ----------
  async function meus() {
    if (!eu) return $("l-pedidos").innerHTML = '<p class="aviso">Entre na sua conta para ver seus pedidos.</p>';
    const L = await API.meusPedidos();
    $("l-pedidos").innerHTML = L.length ? L.map(p => `<div class="ped"><div><b>${esc(p.oferta?.origem)} → ${esc(p.oferta?.destino)}</b>
      <small>Pedido nº ${p.id} · ${dBR(p.criado_em)} · ida ${dBR(p.data_ida)}</small></div><span class="st st-${p.status}">${STATUS[p.status] || p.status}</span></div>`).join("")
      : '<p class="aviso">Você ainda não pediu nenhuma cotação. Clique em uma oferta para começar.</p>';
  }

  // ---------- Painel do dono ----------
  async function painel() {
    if (eu?.papel != "admin") return $("l-admin").innerHTML = '<p class="aviso">Área restrita ao dono da Beci Viagens.</p>';
    const L = await API.todosPedidos(), f = $("a-filtro").value;
    const cont = Object.fromEntries(Object.keys(STATUS).map(s => [s, L.filter(p => p.status == s).length]));
    $("a-kpi").innerHTML = `<div><b>${L.length}</b><small>pedidos</small></div>` + Object.entries(STATUS).map(([s, n]) => `<div><b>${cont[s]}</b><small>${n}</small></div>`).join("");
    const V = L.filter(p => !f || p.status == f);
    $("l-admin").innerHTML = V.length ? `<div class="tab"><table><thead><tr><th>Nº</th><th>Data</th><th>Cliente</th><th>Rota</th><th>Ida / volta</th><th>Pessoas</th><th>Status</th><th></th></tr></thead><tbody>` +
      V.map(p => { const tel = String(p.telefone || p.perfis?.telefone || "").replace(/\D/g, ""), wa = tel ? `https://wa.me/${tel.length <= 11 ? "55" + tel : tel}?text=${encodeURIComponent(`Olá, ${p.nome}! Aqui é da Beci Viagens, sobre seu pedido nº ${p.id} (${p.oferta?.origem} → ${p.oferta?.destino}).`)}` : "";
        return `<tr><td>${p.id}</td><td>${dBR(p.criado_em)}</td><td><b>${esc(p.nome)}</b><small>${esc(p.perfis?.email || "")}<br>${esc(p.telefone)}</small></td>
        <td><b>${esc(p.oferta?.origem)} → ${esc(p.oferta?.destino)}</b><small>${esc(p.oferta?.resumo || "")}</small>${interno(p.oferta)}</td>
        <td>${dBR(p.data_ida)}<small>${p.data_volta ? dBR(p.data_volta) : "só ida"}${p.flexivel ? " · flexível" : ""}</small></td>
        <td>${p.adultos}A ${p.criancas}C ${p.bebes}B<small>${esc(p.classe)} · ${esc(p.bagagem)}</small></td>
        <td><select data-id="${p.id}" aria-label="Status do pedido ${p.id}">${Object.entries(STATUS).map(([s, n]) => `<option value="${s}"${s == p.status ? " selected" : ""}>${n}</option>`).join("")}</select></td>
        <td>${wa ? `<a class="btn sec mini" href="${wa}" target="_blank" rel="noopener">WhatsApp</a>` : ""}</td></tr>${p.obs ? `<tr class="obs"><td></td><td colspan="7">📝 ${esc(p.obs)}</td></tr>` : ""}`; }).join("") + "</tbody></table></div>"
      : '<p class="aviso">Nenhum pedido ainda.</p>';
    $("l-admin").querySelectorAll("select").forEach(s => s.onchange = async () => { await API.mudarStatus(+s.dataset.id, s.value); painel(); });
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
  window.Conta = { eu: () => eu, token: () => API.token(), pedir, render: a => a == "pedidos" ? meus() : a == "admin" ? painel() : null };
  atualizar();
})();
