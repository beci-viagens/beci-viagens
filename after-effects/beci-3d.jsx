// Beci Viagens — vídeo 3D do site (After Effects)
// Como usar: Arquivo > Scripts > Executar arquivo de script... e escolha este beci-3d.jsx
// (deixe a pasta "imagens" e o "retangulos.json" ao lado dele).
// Cria a composição "Beci 3D" (1920x1080, 30 qps, 35 s) com câmera 3D, o site real, o globo em esfera,
// itens que saltam, cursor clicando e digitando, brilhos e luz.

(function () {
  var pasta = File($.fileName).parent;
  var arq = File(pasta.fsName + "/retangulos.json");
  if (!arq.exists) { alert("Não achei o retangulos.json ao lado do script."); return; }
  arq.encoding = "UTF-8"; arq.open("r"); var R = eval("(" + arq.read() + ")"); arq.close();

  app.beginUndoGroup("Beci 3D");
  var FPS = 30, DUR = 35, W = 1920, H = 1080, PX = 100;   // 1 "unidade" de altura = 100 px
  var proj = app.project;
  var pastaProj = proj.items.addFolder("Beci 3D - imagens");
  var comp = proj.items.addComp("Beci 3D", W, H, 1, DUR, FPS);
  comp.bgColor = [0x3a / 255, 0x11 / 255, 0x17 / 255];
  comp.motionBlur = true; comp.shutterAngle = 180;
  try { comp.renderer = "ADBE Advanced 3d"; } catch (e) {}

  function importa(nome) {
    var f = File(pasta.fsName + "/imagens/" + nome + ".png");
    if (!f.exists) return null;
    var it = proj.importFile(new ImportOptions(f)); it.parentFolder = pastaProj; return it;
  }
  function tr(l) { return l.property("ADBE Transform Group"); }
  function prop(l, mn) { return tr(l).property(mn); }
  function chave(p, t, v) { p.setValueAtTime(t, v); }
  function suave(p) {   // todas as chaves com entrada/saída suaves
    for (var i = 1; i <= p.numKeys; i++) {
      try { p.setInterpolationTypeAtKey(i, KeyframeInterpolationType.BEZIER, KeyframeInterpolationType.BEZIER); } catch (e) {}
      try { p.setTemporalAutoBezierAtKey(i, true); } catch (e) {}
      try { if (p.isSpatial) { p.setSpatialAutoBezierAtKey(i, true); } } catch (e) {}
    }
  }
  function segura(p) { for (var i = 1; i <= p.numKeys; i++) p.setInterpolationTypeAtKey(i, KeyframeInterpolationType.HOLD, KeyframeInterpolationType.HOLD); }
  function acha(efeito, nomes) {   // acha um parâmetro pelo nome (inglês ou português)
    for (var i = 1; i <= efeito.numProperties; i++) {
      var p = efeito.property(i);
      for (var k = 0; k < nomes.length; k++) if (p.name.toLowerCase() == nomes[k].toLowerCase()) return p;
      if (p.numProperties) { var q = acha(p, nomes); if (q) return q; }
    }
    return null;
  }
  function define(efeito, nomes, v) { var p = acha(efeito, nomes); if (p) { try { p.setValue(v); } catch (e) {} } return p; }

  // camada 3D de uma imagem (2x), com canto superior esquerdo em (x,y) do site
  function camada(nome, x, y, z) {
    var it = importa(nome); if (!it) return null;
    var l = comp.layers.add(it); l.threeDLayer = true; l.motionBlur = true; l.name = nome;
    prop(l, "ADBE Anchor Point").setValue([it.width / 2, it.height / 2, 0]);
    prop(l, "ADBE Scale").setValue([50, 50, 50]);
    prop(l, "ADBE Position").setValue([x + it.width / 4, y + it.height / 4, z || 0]);
    return l;
  }
  function centro(r) { return [r.x + r.w / 2, r.y + r.h / 2]; }

  // ---------- fundo e páginas ----------
  var fundo = comp.layers.addSolid([0x3a / 255, 0x11 / 255, 0x17 / 255], "Fundo", W, H, 1, DUR);
  var pgI = camada("pagina-inicio", 0, 0, 0), pgF = camada("pagina-final", 0, 0, 0);
  var opI = prop(pgI, "ADBE Opacity"), opF = prop(pgF, "ADBE Opacity");
  chave(opI, 0, 100); chave(opI, 15.6, 100); chave(opI, 15.7, 0); segura(opI);
  chave(opF, 0, 0); chave(opF, 15.6, 0); chave(opF, 15.7, 100); segura(opF);

  // ---------- itens que saltam ----------
  // [nome, início, fim, altura (unid.), inclinação (graus), escala extra, fica depois?]
  var POP = [
    ["slogan", 1.0, 3.4, .7, 30, .06, 1], ["logo", 3.9, 5.4, .5, 25, .3, 1], ["titulo", 5.0, 6.6, .5, 25, .06, 1],
    ["so-ida", 6.6, 7.6, .55, 0, .25, 1], ["origem", 7.35, 9.55, .7, 0, .1, 1], ["sug-sp", 8.0, 9.4, 1.25, 30, .1, 0],
    ["destino", 9.8, 11.95, .7, 0, .1, 1], ["sug-ny", 10.45, 11.85, 1.25, 30, .1, 0], ["calendario", 12.25, 14.5, 1.35, 35, .1, 0],
    ["data-cheia", 14.45, 15.2, .5, 0, .1, 1], ["botao", 14.85, 16.1, .55, 0, .12, 1],
    ["precos", 16.3, 19.3, .8, 30, .05, 1], ["voo1", 19.1, 22.7, 1.0, 28, .06, 1]
  ];
  var camadas = {};
  for (var i = 0; i < POP.length; i++) {
    var c = POP[i], r = R[c[0]]; if (!r) continue;
    var l = camada(c[0], r.x, r.y, -1); if (!l) continue; camadas[c[0]] = l;
    var a = c[1], z = c[2], alt = c[3] * PX, cc = centro(r);
    var pos = prop(l, "ADBE Position"), esc = prop(l, "ADBE Scale"), rx = prop(l, "ADBE Rotate X"), op = prop(l, "ADBE Opacity");
    chave(pos, a, [cc[0], cc[1], -1]); chave(pos, a + .35, [cc[0], cc[1], -alt * 1.15]); chave(pos, a + .55, [cc[0], cc[1], -alt]);
    chave(pos, z, [cc[0], cc[1], -alt]); chave(pos, z + .4, [cc[0], cc[1], -1]); suave(pos);
    var e1 = 50 * (1 + c[5]);
    chave(esc, a, [50, 50, 50]); chave(esc, a + .35, [e1 * 1.04, e1 * 1.04, 50]); chave(esc, a + .55, [e1, e1, 50]); chave(esc, z, [e1, e1, 50]); chave(esc, z + .4, [50, 50, 50]); suave(esc);
    if (c[4]) { chave(rx, a, 0); chave(rx, a + .5, c[4]); chave(rx, z, c[4]); chave(rx, z + .4, 0); suave(rx); }
    // aparece só a partir do salto (e some depois, se não fica)
    chave(op, 0, 0); chave(op, a, 100); if (!c[6]) { chave(op, z + .4, 0); } segura(op);
    // brilho vermelho em volta (sombra sem distância)
    var sd = l.property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");
    sd.property("ADBE Drop Shadow-0001").setValue([1, .23, .29]);
    sd.property("ADBE Drop Shadow-0004").setValue(0); sd.property("ADBE Drop Shadow-0005").setValue(60);
    var sop = sd.property("ADBE Drop Shadow-0002"); chave(sop, a, 0); chave(sop, a + .4, 230); chave(sop, z, 230); chave(sop, z + .4, 0);
  }
  // digitação nos campos (texto preso ao campo que salta)
  function digita(nomeCampo, palavras) {
    var campo = camadas[nomeCampo], r = R[nomeCampo]; if (!campo) return;
    var t = comp.layers.addText(""); t.threeDLayer = true; t.name = "texto " + nomeCampo;
    var st = t.property("ADBE Text Properties").property("ADBE Text Document");
    for (var k = 0; k < palavras.length; k++) {
      var d = st.value; d.text = palavras[k][1]; d.fontSize = 32; d.fillColor = [.16, .05, .07]; d.applyFill = true; d.applyStroke = false;
      try { d.font = "ArialMT"; } catch (e) {} d.justification = ParagraphJustification.LEFT_JUSTIFY;
      st.setValueAtTime(palavras[k][0], d);
    }
    t.parent = campo;
    var it = campo.source;
    prop(t, "ADBE Position").setValue([36, it.height / 2 + 11, -2]);
  }
  var sp = [[0, ""]], ny = [[0, ""]], s1 = "São Paulo", s2 = "Nova York";
  for (var k = 1; k <= s1.length; k++) sp.push([7.95 + (k - 1) * .13, s1.substr(0, k)]); sp.push([9.35, "GRU"]);
  for (var k = 1; k <= s2.length; k++) ny.push([10.4 + (k - 1) * .12, s2.substr(0, k)]); ny.push([11.85, "JFK"]);
  digita("origem", sp); digita("destino", ny);

  // no scroll final, cada passagem salta quando passa
  for (var i = 1; i <= 12; i++) {
    var nm = i <= 6 ? "voo" + i : "oferta" + (i - 6), r = R[nm]; if (!r || (i == 1)) continue;
    var l = camada(nm, r.x, r.y, -1); if (!l) continue;
    var tp = 24 + 6.4 * Math.max(0, Math.min(1, (r.y + r.h / 2 - 500) / Math.max(1, R["pagina-final"].h - 1100 - 380))), cc = centro(r);
    var pos = prop(l, "ADBE Position"), op = prop(l, "ADBE Opacity"), rx = prop(l, "ADBE Rotate X");
    chave(pos, tp - .5, [cc[0], cc[1], -1]); chave(pos, tp, [cc[0], cc[1], -75]); chave(pos, tp + .7, [cc[0], cc[1], -1]); suave(pos);
    chave(rx, tp - .5, 0); chave(rx, tp, 22); chave(rx, tp + .7, 0); suave(rx);
    chave(op, 0, 0); chave(op, tp - .5, 100); chave(op, tp + .7, 0); segura(op);
    var sd = l.property("ADBE Effect Parade").addProperty("ADBE Drop Shadow");
    sd.property("ADBE Drop Shadow-0001").setValue([1, .23, .29]); sd.property("ADBE Drop Shadow-0004").setValue(0); sd.property("ADBE Drop Shadow-0005").setValue(50);
  }

  // ---------- globo: bola de verdade (CC Sphere) ----------
  var g = R.globo, raio = g.w * .42, gc = centro(g);
  var globo = camada("mapa-globo", 0, 0, 0); globo.name = "Globo";
  prop(globo, "ADBE Scale").setValue([100, 100, 100]);
  prop(globo, "ADBE Position").setValue([gc[0], gc[1], -raio * 1.25]);
  globo.autoOrient = AutoOrientType.CAMERA_OR_POINT_OF_INTEREST;
  var fx = globo.property("ADBE Effect Parade");
  var esf = fx.addProperty("CC Sphere");
  define(esf, ["Radius", "Raio"], raio);
  var ry = acha(esf, ["Rotation Y", "Rotação Y", "Rotacao Y"]); if (ry) ry.expression = "time*28";
  var rxg = acha(esf, ["Rotation X", "Rotação X", "Rotacao X"]); if (rxg) rxg.setValue(-18);
  var gl = fx.addProperty("ADBE Glo2");
  define(gl, ["Glow Threshold", "Limite de brilho", "Limite do brilho"], 35);
  define(gl, ["Glow Radius", "Raio de brilho", "Raio do brilho"], 60);
  define(gl, ["Glow Intensity", "Intensidade de brilho", "Intensidade do brilho"], 1.6);
  prop(globo, "ADBE Position").expression = "value + [0, Math.sin(time*1.3)*6, 0]";
  // sombra e luz no chão, embaixo do globo
  var sombra = comp.layers.addShape(); sombra.name = "Sombra do globo"; sombra.threeDLayer = true;
  var grp = sombra.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
  var el = grp.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Ellipse"); el.property("ADBE Vector Ellipse Size").setValue([raio * 2.4, raio * 2.4]);
  var fl = grp.property("ADBE Vectors Group").addProperty("ADBE Vector Graphic - Fill"); fl.property("ADBE Vector Fill Color").setValue([1, .2, .27]);
  prop(sombra, "ADBE Position").setValue([gc[0], gc[1], -.5]); prop(sombra, "ADBE Opacity").setValue(45);
  var bl = sombra.property("ADBE Effect Parade").addProperty("ADBE Gaussian Blur 2"); try { bl.property(1).setValue(140); } catch (e) {}
  sombra.blendingMode = BlendingMode.ADD; sombra.moveAfter(globo);

  // ---------- cursor, cliques e faíscas ----------
  function c2(r, dx, dy) { return [r.x + r.w / 2 + (dx || 0), r.y + r.h / 2 + (dy || 0)]; }
  var CUR = [
    [5.9, c2(R["#pq-data"], 300, 120), 0], [6.95, c2(R[".pq-tipo label >> 1"]), .55], [7.55, c2(R.origem, -40, 6), .7], [8.0, c2(R.origem, 120, 30), .7],
    [9.3, c2(R.sugGRU, -40, 0), 1.25], [10.0, c2(R.destino, -40, 6), .7], [10.45, c2(R.destino, 120, 30), .7], [11.8, c2(R.sugJFK, -40, 0), 1.25],
    [12.4, c2(R["#pq-data"], -30, 6), .1], [12.85, c2(R.nav), 1.35], [14.0, c2(R.nav), 1.35], [14.4, c2(R.dia1), 1.35], [15.2, c2(R.botao), .55],
    [17.2, c2(R.precos, -260, 40), .8], [19.2, c2(R.preco1, 0, 60), 1.0], [21.35, c2(R.preco1), 1.0], [22.6, c2(R.preco1, 160, 220), 1.0]];
  var CLIQUES = [[7.05, 1], [7.6, 2], [9.35, 4], [10.05, 5], [11.85, 7], [12.45, 8], [14.45, 11], [15.3, 12], [21.4, 15]];
  for (var k = 0; k < 11; k++) CLIQUES.push([12.9 + k * .1, 9]);
  var cur = camada("cursor", 0, 0, 0); cur.name = "Cursor";
  prop(cur, "ADBE Anchor Point").setValue([14, 8, 0]); prop(cur, "ADBE Scale").setValue([42, 42, 42]);
  cur.autoOrient = AutoOrientType.CAMERA_OR_POINT_OF_INTEREST;
  var cp = prop(cur, "ADBE Position");
  for (var i = 0; i < CUR.length; i++) { var v = CUR[i];
    if (i > 0) chave(cp, v[0] - .55, [CUR[i - 1][1][0], CUR[i - 1][1][1], -(CUR[i - 1][2] + .45) * PX]);
    chave(cp, v[0], [v[1][0], v[1][1], -(v[2] + .45) * PX]); }
  suave(cp);
  var co = prop(cur, "ADBE Opacity"); chave(co, 5.5, 0); chave(co, 5.9, 100); chave(co, 22.6, 100); chave(co, 23.0, 0);
  var cs = prop(cur, "ADBE Scale");
  for (var i = 0; i < CLIQUES.length; i++) { var t = CLIQUES[i][0]; chave(cs, t - .05, [42, 42, 42]); chave(cs, t + .05, [32, 32, 32]); chave(cs, t + .2, [42, 42, 42]); }
  var cg = cur.property("ADBE Effect Parade").addProperty("ADBE Glo2"); define(cg, ["Glow Radius", "Raio de brilho", "Raio do brilho"], 25);

  function onda(t, alvo) {   // anel de luz no clique
    var o = comp.layers.addShape(); o.name = "Clique " + t.toFixed(2); o.threeDLayer = true; o.inPoint = t; o.outPoint = t + .7;
    var gr = o.property("ADBE Root Vectors Group").addProperty("ADBE Vector Group");
    var e = gr.property("ADBE Vectors Group").addProperty("ADBE Vector Shape - Ellipse"); e.property("ADBE Vector Ellipse Size").setValue([120, 120]);
    var s = gr.property("ADBE Vectors Group").addProperty("ADBE Vector Graphic - Stroke"); s.property("ADBE Vector Stroke Color").setValue([1, .35, .4]); s.property("ADBE Vector Stroke Width").setValue(6);
    prop(o, "ADBE Position").setValue([alvo[1][0], alvo[1][1], -(alvo[2] + .02) * PX]);
    var es = prop(o, "ADBE Scale"); chave(es, t, [10, 10, 100]); chave(es, t + .7, [220, 220, 100]);
    var op = prop(o, "ADBE Opacity"); chave(op, t, 100); chave(op, t + .7, 0);
    var gw = o.property("ADBE Effect Parade").addProperty("ADBE Glo2"); define(gw, ["Glow Radius", "Raio de brilho", "Raio do brilho"], 30);
    o.blendingMode = BlendingMode.ADD;
  }
  for (var i = 0; i < CLIQUES.length; i++) onda(CLIQUES[i][0], CUR[CLIQUES[i][1]]);
  cur.moveToBeginning();

  // ---------- câmera (FPV) ----------
  function an(r, dx, dy, h) { var c = centro(r); return [c[0] + dx, c[1] + dy, -h * PX]; }
  var cv = { x: g.x, y: g.y, w: g.w, h: g.h }, form = { x: R["#pq-data"].x, y: R.origem.y - 80, w: 646, h: 282 };
  var KF = [
    [0.0, an(cv, -900, 650, 3.4), an(cv, 0, 0, 2.3), -12], [1.6, an(cv, 480, 520, 1.3), an(cv, 0, -40, 2.6), 14],
    [3.2, an(cv, 620, -420, 4.6), an(cv, -120, 0, 2.1), -8], [4.6, an(R.logo, -200, 420, 2.2), an(R.logo, 40, 0, .5), 6],
    [5.8, an(form, -60, 600, 4.2), an(form, 0, -40, .5), -3], [6.8, an(R[".pq-tipo label >> 1"], 60, 280, 2.0), an(R[".pq-tipo label >> 1"], 0, 0, .6), 6],
    [7.7, an(R.origem, -160, 340, 2.3), an(R.origem, 0, 20, .8), -6], [9.0, an(R.origem, 140, 520, 3.0), an(R.origem, 0, 140, 1.2), 5],
    [10.1, an(R.destino, -200, 340, 2.3), an(R.destino, 0, 20, .8), -4], [11.5, an(R.destino, 150, 520, 3.0), an(R.destino, 0, 140, 1.2), 6],
    [12.4, an(R["#pq-data"], -120, 380, 2.5), an(R["#pq-data"], 0, 0, .8), -4], [13.3, an(R.calendario, 0, 640, 4.2), an(R.calendario, 0, -10, 1.6), 3],
    [14.5, an(R.calendario, -160, 300, 3.0), an(R.calendario, -70, -20, 1.6), -7], [15.4, an(R.botao, 0, 300, 1.9), an(R.botao, 0, 0, .7), 0],
    [16.9, an(R.precos, -560, -330, 3.8), an(R.precos, 0, 0, .7), -8], [18.3, an(R.precos, 300, 280, 2.2), an(R.precos, 160, 0, 1.0), 6],
    [19.7, an(R.voo1, -640, 300, 2.5), an(R.voo1, 200, 0, 1.1), -6], [21.1, an(R.voo1, 430, 330, 2.2), an(R.voo1, 500, 0, 1.1), 4],
    [22.5, an(R.voo1, 0, 800, 4.8), an(R.voo1, 0, -200, .5), -6]];
  var HF = R["pagina-final"].h, yEnd = Math.max(500, HF - 1100), D = 540 / Math.tan(25 * Math.PI / 180);
  KF.push([24.0, [W / 2, 380 + 620, -1150], [W / 2, 360, 0], 0]);
  KF.push([30.4, [W / 2, yEnd + 620, -1150], [W / 2, yEnd - 20, 0], 0]);
  KF.push([31.8, [W / 2, (yEnd + 540) / 2 + 900, -1700], [W / 2, (yEnd + 540) / 2, 0], 0]);
  KF.push([33.2, [W / 2, 540.5, -D], [W / 2, 540, 0], 0]);
  KF.push([35.0, [W / 2, 540.5, -D * .975], [W / 2, 540, 0], 0]);
  var cam = comp.layers.addCamera("Câmera FPV", [W / 2, H / 2]); cam.autoOrient = AutoOrientType.CAMERA_OR_POINT_OF_INTEREST;
  cam.property("ADBE Camera Options Group").property("ADBE Camera Zoom").setValue(D);
  try { cam.property("ADBE Camera Options Group").property("ADBE Camera Depth of Field").setValue(0); } catch (e) {}
  var pc = prop(cam, "ADBE Position"), pi = prop(cam, "ADBE Anchor Point"), rz = prop(cam, "ADBE Rotate Z");
  for (var i = 0; i < KF.length; i++) { chave(pc, KF[i][0], KF[i][1]); chave(pi, KF[i][0], KF[i][2]); chave(rz, KF[i][0], KF[i][3]); }
  suave(pc); suave(pi); suave(rz);
  pc.expression = "a = time < 30.4 ? 6 : 0; value + [Math.sin(time*6.7)*a, 0, Math.sin(time*5.9)*a*.6] + wiggle(1.4, a*.8) - value";
  rz.expression = "value + (time < 30.4 ? Math.sin(time*2.1)*1.1 + Math.sin(time*5.3)*.35 : 0)";

  // ---------- luz, poeira e acabamento ----------
  var brilho = camada("brilho", 0, 0, -3); brilho.name = "Faixa de luz"; brilho.blendingMode = BlendingMode.ADD;
  var bp = prop(brilho, "ADBE Position"); bp.expression = "x = ((time*420) % 3400) - 700; [x, " + (HF / 2) + ", -3]";
  prop(brilho, "ADBE Rotate Z").setValue(-25); prop(brilho, "ADBE Scale").setValue([50, 100, 100]); prop(brilho, "ADBE Opacity").setValue(28);
  var poeira = comp.layers.add(importa("poeira")); poeira.name = "Poeira de luz"; poeira.blendingMode = BlendingMode.ADD;
  prop(poeira, "ADBE Position").expression = "value + [Math.sin(time*.3)*40, -((time*18) % 60)]"; prop(poeira, "ADBE Opacity").setValue(70);
  prop(poeira, "ADBE Scale").setValue([110, 110, 100]);
  var ajuste = comp.layers.addSolid([1, 1, 1], "Brilho geral", W, H, 1, DUR); ajuste.adjustmentLayer = true;
  var gg = ajuste.property("ADBE Effect Parade").addProperty("ADBE Glo2");
  define(gg, ["Glow Threshold", "Limite de brilho", "Limite do brilho"], 88); define(gg, ["Glow Radius", "Raio de brilho", "Raio do brilho"], 45); define(gg, ["Glow Intensity", "Intensidade de brilho", "Intensidade do brilho"], .5);
  var vin = comp.layers.addSolid([0, 0, 0], "Vinheta", W, H, 1, DUR);
  var m = vin.property("ADBE Mask Parade").addProperty("ADBE Mask Atom"); var sh = new Shape();
  sh.vertices = [[W / 2, -120], [W + 300, H / 2], [W / 2, H + 120], [-300, H / 2]];
  sh.inTangents = [[-900, 0], [0, -480], [900, 0], [0, 480]]; sh.outTangents = [[900, 0], [0, 480], [-900, 0], [0, -480]]; sh.closed = true;
  m.property("ADBE Mask Shape").setValue(sh); m.inverted = true; m.property("ADBE Mask Feather").setValue([500, 500]);
  prop(vin, "ADBE Opacity").setValue(55);
  fundo.moveToEnd();

  comp.openInViewer();
  app.endUndoGroup();
  alert("Pronto! Composição \"Beci 3D\" criada (35 s). Aperte a barra de espaço para ver a prévia.");
})();
