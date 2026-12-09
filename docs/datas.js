// Calendário próprio da Beci: grande, claro e abre ao tocar em qualquer parte do campo de data.
// Vale para todos os campos de data, menos data de nascimento (que usa o do celular, melhor para escolher o ano).
(function () {
  const MES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];
  const SEM = ["D", "S", "T", "Q", "Q", "S", "S"];
  const ehCampo = el => el?.matches?.('input[type="date"]') && el.autocomplete !== "bday" && !el.classList.contains("x-nasc");
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const hoje = () => iso(new Date());
  const par = { "pq-data": "pq-volta", "f-ida": "f-volta", "p-ida": "p-volta" };   // ida → volta
  const daIda = Object.fromEntries(Object.entries(par).map(([a, b]) => [b, a]));

  const cx = document.createElement("div"); cx.id = "calpop"; cx.hidden = true; cx.setAttribute("role", "dialog"); cx.setAttribute("aria-label", "Escolher data");
  const fundo = document.createElement("div"); fundo.id = "calfundo"; fundo.hidden = true;
  document.body.append(fundo, cx);
  let campo = null, mes = null;

  const prepara = el => { if (ehCampo(el) && !el.readOnly) { el.readOnly = true; el.dataset.cal = "1"; } };
  document.querySelectorAll('input[type="date"]').forEach(prepara);
  new MutationObserver(() => document.querySelectorAll('input[type="date"]:not([data-cal])').forEach(prepara)).observe(document.body, { childList: true, subtree: true });

  function abrir(el) {
    campo = el;
    const v = el.value || (daIda[el.id] && document.getElementById(daIda[el.id])?.value) || el.min || hoje();
    mes = new Date(+v.slice(0, 4), +v.slice(5, 7) - 1, 1);
    desenhar(); cx.hidden = false; fundo.hidden = false;
    if (innerWidth >= 700) {   // computador: abre logo abaixo do campo
      const b = el.getBoundingClientRect(), w = cx.offsetWidth, h = cx.offsetHeight;
      let top = b.bottom + 6; if (top + h > innerHeight - 8 && b.top - h - 6 > 8) top = b.top - h - 6;
      Object.assign(cx.style, { left: Math.max(8, Math.min(b.left, innerWidth - w - 8)) + "px", top: top + "px" });
    } else Object.assign(cx.style, { left: "", top: "" });   // celular: sobe de baixo
  }
  function fechar() { cx.hidden = true; fundo.hidden = true; campo = null; }

  function desenhar() {
    const min = campo.min || "", max = campo.max || "", v = campo.value;
    const ida = daIda[campo.id] ? document.getElementById(daIda[campo.id])?.value : "";
    const volta = par[campo.id] ? document.getElementById(par[campo.id])?.value : "";
    const ini = new Date(mes), dias = new Date(mes.getFullYear(), mes.getMonth() + 1, 0).getDate();
    const ant = iso(new Date(mes.getFullYear(), mes.getMonth(), 0)), prox = iso(new Date(mes.getFullYear(), mes.getMonth() + 1, 1));
    let h = `<div class="cp-top"><button type="button" class="cp-nav" data-n="-1" ${min && ant < min ? "disabled" : ""} aria-label="Mês anterior">‹</button>
      <b>${MES[mes.getMonth()]} ${mes.getFullYear()}</b><button type="button" class="cp-nav" data-n="1" ${max && prox > max ? "disabled" : ""} aria-label="Próximo mês">›</button></div>
      <div class="cp-sem">${SEM.map(s => `<span>${s}</span>`).join("")}</div><div class="cp-dias">`;
    for (let i = 0; i < ini.getDay(); i++) h += "<span></span>";
    for (let d = 1; d <= dias; d++) {
      const di = iso(new Date(mes.getFullYear(), mes.getMonth(), d)), off = (min && di < min) || (max && di > max);
      const a = ida || (par[campo.id] ? v : ""), z = volta || (daIda[campo.id] ? v : "");
      const cls = [di == v && "on", di == hoje() && "hj", a && z && di > a && di < z && "meio", (di == a || di == z) && di != v && "ponta"].filter(Boolean).join(" ");
      h += `<button type="button" data-d="${di}" class="${cls}" ${off ? "disabled" : ""}>${d}</button>`;
    }
    cx.innerHTML = h + `</div><div class="cp-rod">${campo.required ? "" : '<button type="button" class="cp-limpar">Limpar</button>'}<button type="button" class="cp-fechar">Fechar</button></div>`;
  }

  // Toque em qualquer parte do campo abre o calendário
  document.addEventListener("pointerdown", e => { const el = e.target.closest?.("input"); if (ehCampo(el)) { prepara(el); e.preventDefault(); el.focus({ preventScroll: true }); abrir(el); } }, true);
  document.addEventListener("click", e => { const el = e.target.closest?.("input"); if (ehCampo(el) && cx.hidden) abrir(el); }, true);
  document.addEventListener("keydown", e => {
    if (ehCampo(e.target) && (e.key == "Enter" || e.key == " " || e.key == "ArrowDown")) { e.preventDefault(); abrir(e.target); }
    else if (e.key == "Escape" && !cx.hidden) fechar();
  });
  fundo.addEventListener("click", fechar);
  cx.addEventListener("pointerdown", e => e.preventDefault());
  cx.addEventListener("click", e => {
    const n = e.target.closest(".cp-nav"); if (n) { mes = new Date(mes.getFullYear(), mes.getMonth() + +n.dataset.n, 1); return desenhar(); }
    if (e.target.closest(".cp-fechar")) return fechar();
    const lp = e.target.closest(".cp-limpar"), d = e.target.closest("[data-d]");
    if (!lp && !d) return;
    const el = campo; el.value = lp ? "" : d.dataset.d; fechar();
    el.dispatchEvent(new Event("input", { bubbles: true })); el.dispatchEvent(new Event("change", { bubbles: true }));
    const v = par[el.id] && document.getElementById(par[el.id]);   // escolheu a ida: abre a volta (se estiver visível)
    if (d && v && v.offsetParent && (!v.value || v.value < el.value)) { if (v.value < el.value) v.value = ""; setTimeout(() => abrir(v), 60); }
  });
  addEventListener("resize", () => { if (!cx.hidden && campo) abrir(campo); });
  window.BeciCal = { abrir };
})();
