'use strict';
/* SysSim UI: canvas, drag and drop, connections, properties, metrics, templates. */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const NS = 'http://www.w3.org/2000/svg';
  const NW = 150, NH = 64;
  const U = window.simUtil, fmtN = window.fmtN, fam = U.fam;
  const ICON = t => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + CAT[t].icon + '</svg>' + '<img class="logo" src="images/' + CAT[t].img + '.png" alt="" draggable="false" onload="this.parentNode.classList.add(\'hasimg\')" onerror="this.remove()">';
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const model = { nodes: [], edges: [], seq: 1 };
  const sim = new Sim(model);
  let sel = null, view = { x: 30, y: 30, k: 1 }, tool = 'select', linkFrom = null, running = false, timer = null, speed = 1;
  let drag = null, panning = null, panelKey = '', lastReview = '', lastLogN = -1, projName = 'Untitled design';
  const els = {}, eels = {}, geoOf = {}, estat = {}, pks = [];
  const nodesEl = $('#nodes'), edgesEl = $('#edges'), pkEl = $('#pk'), vp = $('#viewport'), world = $('#world');

  /* ---------- helpers ---------- */
  const nodeById = id => model.nodes.find(n => n.id === id);
  const nm = n => n.p.name || CAT[n.type].label;
  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.h); toast.h = setTimeout(() => { t.hidden = true; }, 2600); }
  function usersFromSlider(v) { const x = Math.pow(10, 2 + v / 100 * 4.3); const m = Math.pow(10, Math.floor(Math.log10(x)) - 1); return Math.max(100, Math.round(x / m) * m); }
  function sliderFromUsers(u) { return Math.round((Math.log10(Math.max(100, u)) - 2) / 4.3 * 100); }
  const bez = (a, b) => { const dx = b.x < a.x + 40 ? 70 : Math.max(50, (b.x - a.x) / 2); return 'M' + a.x + ' ' + a.y + ' C' + (a.x + dx) + ' ' + a.y + ' ' + (b.x - dx) + ' ' + b.y + ' ' + b.x + ' ' + b.y; };
  const portPos = (n, out) => ({ x: n.x + (out ? NW : 0), y: n.y + NH / 2 });
  function toWorld(cx, cy) { const r = vp.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; }
  function applyView() {
    world.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.k + ')';
    vp.style.backgroundSize = (24 * view.k) + 'px ' + (24 * view.k) + 'px'; vp.style.backgroundPosition = view.x + 'px ' + view.y + 'px';
  }
  let saveT; function save() {
    clearTimeout(saveT); saveT = setTimeout(() => {
      try { localStorage.setItem('syssim.v1', JSON.stringify({ nodes: model.nodes, edges: model.edges, seq: model.seq, users: sim.users, name: projName })); } catch (e) { /* storage unavailable */ }
    }, 300);
  }

  /* ---------- model ops ---------- */
  function mkNode(type, x, y, over) { return { id: 'n' + (model.seq++), type, x: Math.round(x), y: Math.round(y), p: Object.assign({}, CAT[type].def, over || {}) }; }
  function addEdge(a, b, silent) {
    if (a.id === b.id) return false;
    const tb = CAT[b.type], ta = CAT[a.type];
    if (tb.noIn) { if (!silent) toast(tb.label + ' cannot receive connections.'); return false; }
    if (ta.noOut) { if (!silent) toast(ta.label + ' has no outgoing connections.'); return false; }
    if (model.edges.some(e => e.a === a.id && e.b === b.id)) { if (!silent) toast('Already connected.'); return false; }
    model.edges.push({ id: 'e' + (model.seq++), a: a.id, b: b.id });
    if (!silent) {
      const reach = (from, target, seen) => { if (from === target) return true; if (seen.has(from)) return false; seen.add(from); return model.edges.some(e => e.a === from && reach(e.b, target, seen)); };
      if (reach(b.id, a.id, new Set())) toast('Warning: this creates a loop. The simulator ignores traffic going around a loop.');
      renderEdges(); save(); refreshPanelIfNeeded(true);
    }
    return true;
  }
  function delNode(id) {
    model.nodes = model.nodes.filter(n => n.id !== id); model.edges = model.edges.filter(e => e.a !== id && e.b !== id);
    if (sel && sel.id === id) sel = null; sim.S.delete(id); renderAll(); save();
  }
  function delEdge(id) { model.edges = model.edges.filter(e => e.id !== id); if (sel && sel.id === id) sel = null; renderEdges(); renderPanel(); save(); }
  function addNodeAt(type, x, y) {
    const n = mkNode(type, x, y); model.nodes.push(n); buildNode(n); renderEdges(); select({ k: 'n', id: n.id }); save(); return n;
  }

  /* ---------- palette ---------- */
  function buildPalette(filter) {
    const list = $('#palList'); list.innerHTML = ''; let cat = null, grid = null; filter = (filter || '').toLowerCase();
    for (const t of CAT.order) {
      const d = CAT[t]; if (filter && !(d.label + ' ' + d.cat).toLowerCase().includes(filter)) continue;
      if (d.cat !== cat) { cat = d.cat; const h = document.createElement('div'); h.className = 'pc'; h.textContent = cat; list.appendChild(h); grid = document.createElement('div'); grid.className = 'pgrid'; list.appendChild(grid); }
      const b = document.createElement('button'); b.className = 'pi'; b.draggable = true; b.dataset.t = t; b.title = d.d; b.style.setProperty('--c', d.color);
      b.innerHTML = '<span class="pt">' + ICON(t) + '</span>' + esc(d.label); grid.appendChild(b);
    }
  }
  $('#palList').addEventListener('dragstart', e => { const b = e.target.closest('.pi'); if (!b) return; e.dataTransfer.setData('text/plain', b.dataset.t); e.dataTransfer.effectAllowed = 'copy'; });
  $('#palList').addEventListener('click', e => {
    const b = e.target.closest('.pi'); if (!b) return;
    const r = vp.getBoundingClientRect(), c = toWorld(r.left + r.width / 2, r.top + r.height / 2), j = (model.nodes.length % 5) * 22;
    addNodeAt(b.dataset.t, c.x - NW / 2 + j, c.y - NH / 2 + j); closeDrawers();
  });
  $('#search').addEventListener('input', e => buildPalette(e.target.value));
  vp.addEventListener('dragover', e => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
  vp.addEventListener('drop', e => {
    e.preventDefault(); const t = e.dataTransfer.getData('text/plain'); if (!CAT[t] || !CAT[t].label) return;
    const p = toWorld(e.clientX, e.clientY); addNodeAt(t, p.x - NW / 2, p.y - NH / 2);
  });

  /* ---------- node rendering ---------- */
  function buildNode(n) {
    const d = CAT[n.type], el = document.createElement('div');
    el.className = 'node'; el.dataset.id = n.id; el.dataset.k = n.type; el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; el.style.setProperty('--c', d.color);
    el.innerHTML = '<span class="ni">' + ICON(n.type) + '</span><span class="nt"><b class="nl"></b><i class="ns"></i></span><em class="nb"></em><span class="nbar"><u></u></span>' +
      (d.noIn ? '' : '<span class="port in" title="Input"></span>') + (d.noOut ? '' : '<span class="port out" title="Drag to connect"></span>');
    nodesEl.appendChild(el); els[n.id] = el; refreshNode(n);
    if (sel && sel.k === 'n' && sel.id === n.id) el.classList.add('sel');
  }
  function clientCount() { return Math.max(1, model.nodes.filter(n => n.type === 'client').length); }
  function subText(n, s) {
    const p = n.p, F = fam(n), pct = v => Math.round(v * 100) + '%';
    if (s && s.down) return 'DOWN';
    switch (F) {
      case 'client': return fmtN(sim.users / clientCount()) + ' users';
      case 'attacker': return sim.attack[p.atk] ? fmtN(p.rps) + ' req/s' : 'idle · ' + p.atk;
      case 'compute': return s ? 'CPU ' + pct(s.util) : p.vcpu + ' vCPU · ' + p.ram + ' GB';
      case 'fn': return s ? fmtN(s.load) + ' req/s' : p.conc + ' concurrent';
      case 'worker': return s ? 'CPU ' + pct(s.util) : p.vcpu + ' vCPU';
      case 'db': return s ? 'CPU ' + pct(s.util) : p.vcpu + ' vCPU · ' + p.ram + ' GB';
      case 'cache': return s ? 'hit ' + pct(s.hit) : p.ram + ' GB · ' + p.hit + '% hit';
      case 'queue': return s ? 'lag ' + fmtN(s.B) : (n.type === 'kafka' ? p.part + ' partitions' : 'max ' + p.max + 'k');
      case 'cdn': return 'hit ' + p.hit + '%';
      case 'waf': return s ? fmtN(s.load) + ' req/s' : 'block ' + p.block + '%';
      case 'rl': return s ? fmtN(s.load) + ' req/s' : 'max ' + fmtN(p.max);
      case 'storage': case 'lb': case 'dns': return s ? fmtN(s.load) + ' req/s' : (n.type === 'storage' ? 'durable blobs' : (F === 'dns' ? p.lat + ' ms' : p.cap ? fmtN(p.cap * (p.inst || 1)) + ' cap' : ''));
    }
    return '';
  }
  function badge(n, s) {
    const p = n.p;
    switch (fam(n)) {
      case 'compute': case 'worker': return '×' + (s && s.inst != null ? s.inst : p.inst);
      case 'db': return n.type === 'replica' ? '×' + p.count : (p.shards > 1 ? '×' + p.shards : '');
      case 'cache': return p.inst > 1 ? '×' + p.inst : '';
      case 'queue': return n.type === 'kafka' ? '×' + p.brokers : (p.inst > 1 ? '×' + p.inst : '');
      case 'lb': case 'waf': return p.inst > 1 ? '×' + p.inst : '';
    }
    return '';
  }
  function refreshNode(n) {
    const el = els[n.id]; if (!el) return;
    const s = sim.t > 0 ? sim.S.get(n.id) : null;
    el.querySelector('.nl').textContent = nm(n); el.querySelector('.ns').textContent = subText(n, s); el.querySelector('.nb').textContent = badge(n, s);
    el.dataset.h = s ? s.health : 'ok';
    const bar = el.querySelector('.nbar u'); bar.style.width = s && !s.down && fam(n) !== 'client' && fam(n) !== 'attacker' ? Math.min(1, s.util) * 100 + '%' : '0';
  }
  function refreshNodes() { for (const n of model.nodes) refreshNode(n); }
  function renderNodes() { nodesEl.innerHTML = ''; for (const k in els) delete els[k]; for (const n of model.nodes) buildNode(n); }

  /* ---------- edge rendering ---------- */
  const MARK = { n: '#64748b', t: '#2dd4bf', r: '#f87171' };
  $('#svg defs').innerHTML = Object.keys(MARK).map(k => '<marker id="arr' + k + '" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 1l9 4-9 4z" fill="' + MARK[k] + '"/></marker>').join('');
  function renderEdges() {
    edgesEl.innerHTML = ''; for (const k in eels) delete eels[k];
    for (const e of model.edges) {
      const g = document.createElementNS(NS, 'g'), hit = document.createElementNS(NS, 'path'), ln = document.createElementNS(NS, 'path'), tx = document.createElementNS(NS, 'text');
      hit.setAttribute('class', 'eh'); hit.dataset.id = e.id; ln.setAttribute('class', 'el'); ln.setAttribute('marker-end', 'url(#arrn)');
      g.append(ln, hit, tx); edgesEl.appendChild(g); eels[e.id] = { ln, hit, tx };
    }
    updateGeo(); updateFlows();
    if (sel && sel.k === 'e' && eels[sel.id]) eels[sel.id].ln.classList.add('sel');
  }
  function updateGeo() {
    for (const e of model.edges) {
      const a = nodeById(e.a), b = nodeById(e.b), r = eels[e.id]; if (!a || !b || !r) continue;
      const p0 = portPos(a, true), p3 = portPos(b, false), dx = p3.x < p0.x + 40 ? 70 : Math.max(50, (p3.x - p0.x) / 2);
      const p1 = { x: p0.x + dx, y: p0.y }, p2 = { x: p3.x - dx, y: p3.y };
      geoOf[e.id] = { p0, p1, p2, p3 }; const d = bez(p0, p3); r.ln.setAttribute('d', d); r.hit.setAttribute('d', d);
      const m = bezPt(geoOf[e.id], 0.5); r.tx.setAttribute('x', m.x); r.tx.setAttribute('y', m.y - 6);
    }
  }
  function bezPt(g, t) {
    const u = 1 - t, a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: a * g.p0.x + b * g.p1.x + c * g.p2.x + d * g.p3.x, y: a * g.p0.y + b * g.p1.y + c * g.p2.y + d * g.p3.y };
  }
  function computeEstat() {
    for (const e of model.edges) {
      const f = sim.ef.get(e.a + '>' + e.b), ts = sim.S.get(e.b); let flow = 0, atk = 0;
      if (f) { flow = U.tot(f); atk = flow > 0 ? (f.ddos + f.sqli + f.brute) / flow : 0; }
      const err = ts ? (ts.down ? 1 : 1 - ts.acc) : 0, o = estat[e.id] || (estat[e.id] = { acc: 0 });
      o.flow = flow; o.atk = atk; o.err = clampN(err, 0, 1);
    }
  }
  const clampN = U.clamp;
  function updateFlows() {
    const live = sim.t > 0;
    for (const e of model.edges) {
      const r = eels[e.id]; if (!r) continue; const es = estat[e.id];
      if (!live || !es || es.flow < 0.5) { r.ln.style.stroke = ''; r.ln.style.strokeWidth = ''; r.ln.setAttribute('marker-end', 'url(#arrn)'); r.ln.classList.remove('atk'); r.tx.textContent = ''; continue; }
      const bad = es.atk > 0.5 || es.err > 0.2;
      r.ln.style.stroke = bad ? '#f87171' : '#2dd4bf'; r.ln.style.strokeWidth = 1.6 + Math.min(3.2, Math.log10(1 + es.flow) * 0.75);
      r.ln.setAttribute('marker-end', bad ? 'url(#arrr)' : 'url(#arrt)'); r.ln.classList.toggle('atk', es.atk > 0.5);
      r.tx.textContent = fmtN(es.flow) + '/s';
    }
  }

  /* ---------- packets ---------- */
  function clearPackets() { for (const p of pks) p.el.remove(); pks.length = 0; }
  let lastTs = 0;
  function frame(ts) {
    const dt = Math.min(0.05, (ts - lastTs) / 1000 || 0); lastTs = ts;
    if (running) {
      for (const e of model.edges) {
        const es = estat[e.id], g = geoOf[e.id]; if (!es || !g || es.flow < 0.5) continue;
        es.acc += Math.min(14, 1.2 + 2 * Math.log10(1 + es.flow)) * dt;
        while (es.acc >= 1 && pks.length < 380) {
          es.acc -= 1; const el = document.createElementNS(NS, 'circle'), atk = Math.random() < es.atk;
          el.setAttribute('r', 3.6); el.setAttribute('fill', atk ? '#f87171' : '#5eead4'); pkEl.appendChild(el);
          pks.push({ el, g, t: 0, sp: 0.75 + Math.random() * 0.35, drop: Math.random() < es.err });
        }
        if (es.acc > 3) es.acc = 0;
      }
      for (let i = pks.length - 1; i >= 0; i--) {
        const p = pks[i]; p.t += p.sp * dt;
        if (p.t >= 1) { p.el.remove(); pks.splice(i, 1); continue; }
        const q = bezPt(p.g, p.t); p.el.setAttribute('cx', q.x); p.el.setAttribute('cy', q.y);
        if (p.drop && p.t > 0.8) { p.el.setAttribute('fill', '#f87171'); p.el.setAttribute('opacity', Math.max(0, (1 - p.t) / 0.2)); }
      }
    }
    requestAnimationFrame(frame);
  }

  /* ---------- selection and interaction ---------- */
  function select(s) {
    sel = s; $$('.node.sel').forEach(x => x.classList.remove('sel')); $$('.el.sel').forEach(x => x.classList.remove('sel'));
    if (s && s.k === 'n' && els[s.id]) els[s.id].classList.add('sel');
    if (s && s.k === 'e' && eels[s.id]) eels[s.id].ln.classList.add('sel');
    renderPanel();
  }
  function setTool(t) { tool = t; linkFrom = null; $$('.node.link').forEach(x => x.classList.remove('link')); $$('.tb[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === t)); }
  $$('.tb[data-tool]').forEach(b => b.addEventListener('click', () => setTool(b.dataset.tool)));
  $('#tbDel').addEventListener('click', deleteSelection);
  function deleteSelection() { if (!sel) return; if (sel.k === 'n') delNode(sel.id); else delEdge(sel.id); }

  nodesEl.addEventListener('pointerdown', e => {
    const el = e.target.closest('.node'); if (!el) return; const n = nodeById(el.dataset.id); if (!n) return;
    const port = e.target.closest('.port');
    if (port) { e.preventDefault(); e.stopPropagation(); startLink(n, port.classList.contains('out'), e); return; }
    e.stopPropagation();
    if (tool === 'connect') {
      if (!linkFrom) { linkFrom = n; el.classList.add('link'); toast('Now click the target component.'); }
      else { addEdge(linkFrom, n); $$('.node.link').forEach(x => x.classList.remove('link')); linkFrom = null; }
      return;
    }
    select({ k: 'n', id: n.id }); drag = { id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y, moved: false };
    try { el.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  });
  nodesEl.addEventListener('pointermove', e => {
    if (!drag) return; const n = nodeById(drag.id); if (!n) return;
    const dx = (e.clientX - drag.sx) / view.k, dy = (e.clientY - drag.sy) / view.k; if (Math.abs(dx) + Math.abs(dy) > 2) drag.moved = true;
    n.x = Math.round(drag.ox + dx); n.y = Math.round(drag.oy + dy); const el = els[n.id]; el.style.left = n.x + 'px'; el.style.top = n.y + 'px'; updateGeo();
  });
  const endDrag = () => { if (drag && drag.moved) save(); drag = null; };
  nodesEl.addEventListener('pointerup', endDrag); nodesEl.addEventListener('pointercancel', endDrag);

  function startLink(n, fromOut, e) {
    const tmp = $('#tmpLink'); tmp.hidden = false;
    const move = ev => { const p = toWorld(ev.clientX, ev.clientY); tmp.setAttribute('d', fromOut ? bez(portPos(n, true), p) : bez(p, portPos(n, false))); };
    const up = ev => {
      document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); tmp.hidden = true;
      const t = document.elementFromPoint(ev.clientX, ev.clientY), tn = t && t.closest && t.closest('.node');
      if (tn && tn.dataset.id !== n.id) { const o = nodeById(tn.dataset.id); if (o) { if (fromOut) addEdge(n, o); else addEdge(o, n); } }
    };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up); move(e);
  }
  edgesEl.addEventListener('click', e => { const h = e.target.closest('.eh'); if (h) select({ k: 'e', id: h.dataset.id }); });

  vp.addEventListener('pointerdown', e => {
    if (e.target.closest('.node,.tools,.legend,.hint,.toast') || e.target.classList.contains('eh')) return;
    if (tool === 'connect') { linkFrom = null; $$('.node.link').forEach(x => x.classList.remove('link')); }
    select(null); panning = { sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }; vp.classList.add('pan');
    const move = ev => { view.x = panning.ox + ev.clientX - panning.sx; view.y = panning.oy + ev.clientY - panning.sy; applyView(); };
    const up = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', up); panning = null; vp.classList.remove('pan'); };
    document.addEventListener('pointermove', move); document.addEventListener('pointerup', up);
  });
  function zoomAt(f, cx, cy) {
    const r = vp.getBoundingClientRect(), k2 = Math.max(0.3, Math.min(2, view.k * f)), px = cx - r.left, py = cy - r.top;
    view.x = px - (px - view.x) * (k2 / view.k); view.y = py - (py - view.y) * (k2 / view.k); view.k = k2; applyView();
  }
  vp.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.pow(1.1, -e.deltaY / 100), e.clientX, e.clientY); }, { passive: false });
  const vc = () => { const r = vp.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  $('#tbZoomIn').addEventListener('click', () => zoomAt(1.2, ...vc()));
  $('#tbZoomOut').addEventListener('click', () => zoomAt(1 / 1.2, ...vc()));
  $('#tbFit').addEventListener('click', fit);
  function fit() {
    const r = vp.getBoundingClientRect(); if (!model.nodes.length || r.width < 50) { view = { x: 30, y: 30, k: 1 }; applyView(); return; }
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const n of model.nodes) { x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y); x1 = Math.max(x1, n.x + NW); y1 = Math.max(y1, n.y + NH); }
    const w = x1 - x0 + 120, h = y1 - y0 + 150, k = Math.max(0.45, Math.min(1.1, r.width / w, r.height / h));
    view.k = k; view.x = (r.width - (x1 - x0) * k) / 2 - x0 * k; view.y = (r.height - (y1 - y0) * k) / 2 - y0 * k + 20; applyView();
  }
  document.addEventListener('keydown', e => {
    const t = e.target; if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelection(); }
    else if (e.key === 'Escape') { setTool('select'); select(null); }
    else if (e.key === 'c') setTool('connect'); else if (e.key === 'v') setTool('select');
    else if (e.key === ' ' && !e.repeat) { e.preventDefault(); toggleRun(); }
  });

  /* ---------- properties panel ---------- */
  function fieldHTML(n, f) {
    const v = n.p[f.k];
    if (f.t === 'bool') return '<label class="f row"><span>' + esc(f.l) + '</span><input type="checkbox" class="sw" data-k="' + f.k + '"' + (v ? ' checked' : '') + '></label>';
    if (f.t === 'sel') return '<label class="f">' + esc(f.l) + '<div class="fi"><select data-k="' + f.k + '">' + f.o.map(o => '<option value="' + o[0] + '"' + (o[0] === v ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select></div></label>';
    return '<label class="f">' + esc(f.l) + '<div class="fi"><input type="number" data-k="' + f.k + '" min="' + f.min + '" max="' + f.max + '" step="' + f.step + '" value="' + v + '">' + (f.u ? '<span class="u">' + esc(f.u) + '</span>' : '') + '</div></label>';
  }
  function liveRows(n) {
    const s = sim.S.get(n.id); if (!s || sim.t <= 0) return '<div class="r"><span>Status</span><b>Run the simulation</b></div>';
    const p = n.p, F = fam(n), pct = v => Math.round(v * 100) + '%', rows = [];
    const row = (k, v, c) => rows.push('<div class="r"><span>' + k + '</span><b' + (c ? ' class="' + c + '"' : '') + '>' + v + '</b></div>');
    const uc = s.util > 1.02 ? 'bad' : s.util > 0.8 ? 'warn' : '';
    if (s.down) { row('Status', 'DOWN', 'bad'); return rows.join(''); }
    if (F === 'client') { row('Users', fmtN(sim.users / clientCount())); row('Requests', fmtN(s.offered) + '/s'); }
    else if (F === 'attacker') { row('Attack rate', fmtN(s.offered) + '/s', s.offered ? 'bad' : ''); }
    else if (F === 'compute') {
      row('Instances', s.inst + (s.pending.length ? ' (+' + s.pending.length + ' starting)' : '') + ' / ' + s.want); row('Load', fmtN(s.load) + ' req/s'); row('Capacity', fmtN(s.cap) + ' req/s');
      row('CPU', pct(s.util), uc); row('Memory', pct(s.memPct) + ' of ' + p.ram + ' GB', s.memPct > 0.95 ? 'bad' : s.memPct > 0.8 ? 'warn' : ''); row('Queued', fmtN(s.q), s.q > 1 ? 'warn' : ''); row('Rejected', pct(1 - s.acc), s.acc < 0.99 ? 'bad' : '');
    } else if (F === 'fn') { row('Running now', fmtN(s.inst) + ' / ' + p.conc); row('Capacity', fmtN(s.cap) + ' req/s'); row('Throttled', pct(1 - s.acc), s.acc < 0.99 ? 'bad' : ''); }
    else if (F === 'worker') { row('Instances', s.inst + (s.pending.length ? ' (+' + s.pending.length + ' starting)' : '') + ' / ' + s.want); row('Jobs/s', fmtN(s.load) + ' of ' + fmtN(s.cap), uc); }
    else if (F === 'db') {
      row('Load', fmtN(s.load) + ' q/s'); row('Capacity', fmtN(s.cap) + ' q/s'); row('CPU', pct(s.util), uc); row('Queued', fmtN(s.q), s.q > 1 ? 'warn' : ''); row('Rejected', pct(1 - s.acc), s.acc < 0.99 ? 'bad' : '');
      row('RAM vs data', pct(Math.min(1, s.mem)) + ' cached', s.mem < 0.9 ? 'warn' : '');
      if (s.served.sqli > 0) row('Injected queries', fmtN(s.served.sqli) + '/s', 'bad');
    } else if (F === 'cache') { row('Hit ratio', pct(s.hit), s.hit < 0.5 ? 'warn' : ''); row('Load', fmtN(s.load) + ' ops/s'); row('Utilisation', pct(s.util), uc); if (s.warm < 1) row('Warming up', pct(s.warm), 'warn'); }
    else if (F === 'queue') { row('Incoming', fmtN(s.load) + ' msg/s'); row('Consumed', fmtN(s.deliver) + ' msg/s'); row('Backlog (lag)', fmtN(s.B), s.B > s.deliver * 10 && s.B > 100 ? 'warn' : ''); row('Messages lost', fmtN(s.lost), s.lost ? 'bad' : ''); }
    else { row('Load', fmtN(s.load) + ' req/s'); if (F !== 'rl') row('Capacity', fmtN(s.cap) + ' req/s'); row('Utilisation', pct(s.util), uc); if (s.blocked > 0.5) row('Attack blocked', fmtN(s.blocked) + '/s', 'ok'); if (F === 'rl' && s.legitPass < 0.999) row('Real users rejected', pct(1 - s.legitPass), 'bad'); }
    return rows.join('');
  }
  function chipHTML(n) {
    const s = sim.t > 0 ? sim.S.get(n.id) : null, h = s ? s.health : 'ok', t = { ok: 'Healthy', warn: 'Degraded', bad: 'Failing', down: 'Down' }[h];
    return '<span class="chip ' + (h === 'ok' ? '' : h) + '" id="pchip">' + t + '</span>';
  }
  function renderPanel() {
    const el = $('#props'); panelKey = sel ? sel.k + sel.id : '';
    if (!sel) { lastReview = ''; renderReview(); return; }
    if (sel.k === 'e') {
      const e = model.edges.find(x => x.id === sel.id); if (!e) { sel = null; return renderPanel(); }
      const a = nodeById(e.a), b = nodeById(e.b), es = estat[e.id];
      el.innerHTML = '<div class="ptitle2">Connection</div><p class="desc">' + esc(nm(a)) + ' to ' + esc(nm(b)) + '</p>' +
        '<div class="live" id="live"><div class="r"><span>Traffic</span><b>' + (es && sim.t > 0 ? fmtN(es.flow) + ' req/s' : '-') + '</b></div></div>' +
        '<div class="pbtns"><button class="btn" id="pDelE">Remove connection</button></div>'; return;
    }
    const n = nodeById(sel.id); if (!n) { sel = null; return renderPanel(); }
    const d = CAT[n.type], main = d.props.filter(f => !f.adv && (!f.if || n.p[f.if])), adv = d.props.filter(f => f.adv);
    const killable = n.type !== 'client' && n.type !== 'attacker';
    const st = sim.S.get(n.id), isDown = st && st.down;
    el.innerHTML = '<div class="ptitle"><span class="pt" style="--c:' + d.color + '">' + ICON(n.type) + '</span><input id="pname" value="' + esc(nm(n)) + '" aria-label="Name" spellcheck="false">' + chipHTML(n) + '</div>' +
      '<p class="desc">' + esc(d.d) + '</p><div id="fields">' + main.map(f => fieldHTML(n, f)).join('') + '</div>' +
      (adv.length ? '<details><summary>Advanced</summary>' + adv.map(f => fieldHTML(n, f)).join('') + '</details>' : '') +
      '<div class="live" id="live">' + liveRows(n) + '</div>' +
      '<div class="pbtns">' + (killable ? '<button class="btn warn" id="pKill">' + (isDown ? 'Restore' : 'Kill node') + '</button>' : '') + '<button class="btn" id="pDup">Duplicate</button><button class="btn" id="pDel">Delete</button></div>';
  }
  function renderReview() {
    const items = sim.review(), html = JSON.stringify(items); if (html === lastReview && panelKey === '') return; lastReview = html;
    $('#props').innerHTML = '<div class="rev"><h2>Design review</h2>' + (items.length ? items.map(i => '<div class="rv ' + i.sev + '"><i></i><span>' + esc(i.text) + (i.key && window.Learn && Learn.EXPLAIN[i.key] ? ' <button class="lnk" data-why="' + i.key + '" data-text="' + esc(i.text) + '">Why?</button>' : '') + '</span></div>').join('') : '<div class="rv info"><i></i><span>No issues found. Raise the users slider or launch an attack to stress the design.</span></div>') +
      '</div><p class="tip">Select a component to edit its settings. Drag from the dot on a component\'s right edge to connect it. Click a connection and press Delete to remove it. Space starts and pauses the simulation.</p>';
  }
  function refreshPanelIfNeeded(force) { if (!sel) { if (force) { lastReview = ''; renderReview(); } } }
  function refreshLive() {
    if (!sel) { if (sim.t > 0 && Math.floor(sim.t * 2) !== refreshLive.k) { refreshLive.k = Math.floor(sim.t * 2); renderReview(); } return; }
    if (sel.k === 'n') {
      const n = nodeById(sel.id), l = $('#live'); if (!n || !l) return; l.innerHTML = liveRows(n);
      const c = $('#pchip'); if (c) c.outerHTML = chipHTML(n);
      const k = $('#pKill'), s = sim.S.get(n.id); if (k && s) k.textContent = s.down ? 'Restore' : 'Kill node';
    } else if (sel.k === 'e') {
      const es = estat[sel.id], l = $('#live'); if (l && es) l.innerHTML = '<div class="r"><span>Traffic</span><b>' + fmtN(es.flow) + ' req/s</b></div><div class="r"><span>Rejected by target</span><b' + (es.err > 0.05 ? ' class="bad"' : '') + '>' + Math.round(es.err * 100) + '%</b></div>';
    }
  }
  const propsEl = $('#props');
  propsEl.addEventListener('input', e => {
    const t = e.target; if (!sel || sel.k !== 'n') return; const n = nodeById(sel.id); if (!n) return;
    if (t.id === 'pname') { n.p.name = t.value.trim() ? t.value : undefined; refreshNode(n); save(); return; }
    const k = t.dataset.k; if (!k) return; const f = CAT[n.type].props.find(x => x.k === k); if (!f) return;
    if (f.t === 'num') { let v = parseFloat(t.value); if (isNaN(v)) return; v = Math.max(f.min, Math.min(f.max, v)); n.p[k] = v; }
    else if (f.t === 'sel') { n.p[k] = t.value; if (n.type === 'attacker' && k === 'atk') n.p.rps = { ddos: 20000, sqli: 300, brute: 2000 }[t.value]; }
    else return;
    refreshNode(n); save();
  });
  propsEl.addEventListener('change', e => {
    const t = e.target; if (!sel || sel.k !== 'n') return; const n = nodeById(sel.id); if (!n) return; const k = t.dataset.k; if (!k) return; const f = CAT[n.type].props.find(x => x.k === k); if (!f) return;
    if (f.t === 'bool') { n.p[k] = t.checked; refreshNode(n); save(); const keep = propsEl.scrollTop; renderPanel(); propsEl.scrollTop = keep; }
    else if (f.t === 'num') { t.value = n.p[k]; } else if (f.t === 'sel') { renderPanel(); }
  });
  propsEl.addEventListener('click', e => {
    const w = e.target.closest('[data-why]'); if (w && window.Features) { Features.showWhy(w.dataset.why, w.dataset.text); return; }
    const id = e.target.id; if (!id) return;
    if (id === 'pDelE') delEdge(sel.id);
    else if (id === 'pDel') delNode(sel.id);
    else if (id === 'pDup') { const n = nodeById(sel.id); const c = mkNode(n.type, n.x + 36, n.y + 36, JSON.parse(JSON.stringify(n.p))); model.nodes.push(c); buildNode(c); select({ k: 'n', id: c.id }); save(); }
    else if (id === 'pKill') { const n = nodeById(sel.id), s = sim.st(n); if (s.down) sim.restore(n); else { if (sim.t <= 0) { toast('Run the simulation first.'); return; } sim.kill(n, 60); } onTick(); }
  });

  /* ---------- metrics and log ---------- */
  function fmtLat(sec) { return sec < 1 ? Math.round(sec * 1000) + ' ms' : sec.toFixed(1) + ' s'; }
  function updateMetrics() {
    const M = sim.M, live = sim.t > 0;
    $('#mOk').textContent = fmtN(M.ok); $('#mOff').textContent = fmtN(M.off);
    const lt = $('#mLat'); if (live && M.ok > 0.5) { lt.textContent = fmtLat(M.p95); lt.className = M.p95 > 1 ? 'bad' : M.p95 > 0.3 ? 'warn' : 'ok'; } else { lt.textContent = '-'; lt.className = ''; }
    const er = $('#mErr'); er.textContent = (M.errPct * 100 < 10 ? (M.errPct * 100).toFixed(1) : Math.round(M.errPct * 100)) + '%'; er.className = !live ? '' : M.errPct < 0.01 ? 'ok' : M.errPct < 0.05 ? 'warn' : 'bad';
    $('#mOk').className = live && M.off > 1 ? (M.ok / M.off > 0.99 ? 'ok' : M.ok / M.off > 0.9 ? 'warn' : 'bad') : '';
    $('#mErrS').textContent = M.to > 1 ? fmtN(M.to) + '/s timed out' : 'failed + timed out';
    const h = M.hc; $('#hcount').textContent = live ? h.ok + ' healthy · ' + h.warn + ' degraded · ' + h.bad + ' failing · ' + h.down + ' down' : '';
    const hist = sim.hist.slice(-120), N = hist.length;
    if (N > 1) {
      const mx = Math.max(1, ...hist.map(x => x.ok + x.err)), X = i => (i / (N - 1) * 400).toFixed(1), Y = v => (42 - v / mx * 38).toFixed(1);
      $('#chOk').setAttribute('points', hist.map((x, i) => X(i) + ',' + Y(x.ok)).join(' ')); $('#chEr').setAttribute('points', hist.map((x, i) => X(i) + ',' + Y(x.err)).join(' '));
    } else { $('#chOk').setAttribute('points', ''); $('#chEr').setAttribute('points', ''); }
    const a = $('#astat'), any = M.atkIn > 0 || sim.leaked > 0 || sim.cracked >= 1 || sim.lost > 0;
    a.innerHTML = any ? (M.atkIn > 0 ? 'Attack <b>' + fmtN(M.atkIn) + '/s</b>, blocked before the app: <b>' + Math.round(Math.min(1, M.atkBlocked / M.atkIn) * 100) + '%</b><br>' : '') +
      (sim.leaked > 0 ? 'Records leaked: <b>' + fmtN(sim.leaked) + '</b> ' : '') + (sim.cracked >= 1 ? 'Accounts cracked: <b>' + Math.floor(sim.cracked) + '</b> ' : '') + (sim.lost > 0 ? 'Messages lost: <b>' + fmtN(sim.lost) + '</b>' : '') : '';
  }
  function updateLog() {
    const ev = sim.events; if (ev.length === lastLogN) return; lastLogN = ev.length; const box = $('#log');
    if (!ev.length) { box.innerHTML = '<div class="muted">Nothing yet. Press Run.</div>'; return; }
    box.innerHTML = ev.slice(-30).reverse().map(x => { const m = Math.floor(x.t / 60), s = Math.floor(x.t % 60); return '<div><span class="t">' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0') + '</span> <span class="' + x.sev + '">' + esc(x.text) + '</span></div>'; }).join('');
  }
  function usersHint() {
    const avg = model.nodes.filter(n => n.type === 'client'), rpm = avg.length ? avg.reduce((a, n) => a + n.p.reqMin, 0) / avg.length : 6;
    $('#usersV').textContent = sim.users.toLocaleString('en-US'); $('#usersH').textContent = 'about ' + fmtN(sim.users * rpm / 60) + ' requests/s at ' + rpm + ' requests per user per minute';
  }

  /* ---------- run loop ---------- */
  function onTick() { computeEstat(); updateFlows(); refreshNodes(); updateMetrics(); updateLog(); refreshLive(); }
  function tick() { for (let i = 0; i < speed; i++) sim.step(0.1); onTick(); }
  function toggleRun() {
    if (running) { running = false; clearInterval(timer); clearPackets(); }
    else {
      if (!model.nodes.some(n => n.type === 'client')) { toast('Add a Users component first.'); return; }
      running = true; timer = setInterval(tick, 100);
    }
    $('#runTxt').textContent = running ? 'Pause' : (sim.t > 0 ? 'Resume' : 'Run simulation'); $('#btnRun').classList.toggle('on', running);
  }
  $('#btnRun').addEventListener('click', toggleRun);
  $('#speed').addEventListener('change', e => { speed = +e.target.value; });
  function resetSim() {
    if (running) toggleRun(); sim.reset(); for (const k of Object.keys(sim.attack)) sim.attack[k] = false;
    for (const k in estat) delete estat[k]; $$('.atk').forEach(b => { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); });
    lastLogN = -1; $('#runTxt').textContent = 'Run simulation'; clearPackets(); refreshNodes(); updateFlows(); updateMetrics(); updateLog(); renderPanel();
  }
  $('#btnReset').addEventListener('click', resetSim);
  $('#usersR').addEventListener('input', e => { sim.users = usersFromSlider(+e.target.value); usersHint(); refreshNodes(); save(); });

  /* attacks and chaos */
  const ATK = { ddos: ['DDoS', 20000], sqli: ['SQL injection', 300], brute: ['Brute-force', 2000] };
  function addAttacker(type) {
    const clients = model.nodes.filter(n => n.type === 'client'); if (!clients.length) { toast('Add Users first.'); return false; }
    const c = clients[0], idx = model.nodes.filter(n => n.type === 'attacker').length, a = mkNode('attacker', c.x, c.y - 130 - idx * 84, { atk: type, rps: ATK[type][1] });
    model.nodes.push(a); for (const e of model.edges.filter(x => x.a === c.id)) addEdge(a, nodeById(e.b), true);
    buildNode(a); renderEdges(); save(); return true;
  }
  $$('.atk').forEach(b => b.addEventListener('click', () => {
    const type = b.dataset.atk, on = !sim.attack[type];
    if (on && !model.nodes.some(n => n.type === 'attacker' && n.p.atk === type) && !addAttacker(type)) return;
    sim.attack[type] = on; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
    sim.log(ATK[type][0] + (on ? ' attack started' : ' attack stopped'), on ? 'bad' : 'ok');
    if (on && !running) toast('Press Run to watch the attack.');
    lastLogN = -1; refreshNodes(); updateLog(); computeEstat(); renderPanel();
  }));
  $('#btnKill').addEventListener('click', () => {
    if (sim.t <= 0) { toast('Run the simulation first, then kill a component.'); return; }
    let n = sel && sel.k === 'n' ? nodeById(sel.id) : null;
    if (n && (n.type === 'client' || n.type === 'attacker')) n = null;
    if (!n) { const c = model.nodes.filter(x => x.type !== 'client' && x.type !== 'attacker' && !sim.st(x).down); if (!c.length) return; n = c[Math.floor(Math.random() * c.length)]; select({ k: 'n', id: n.id }); }
    sim.kill(n, 60); lastLogN = -1; onTick();
  });

  /* ---------- templates ---------- */
  const TPL = {
    starter: { name: 'Single server', desc: 'One app server and one database. Raise the users to see it break.', users: 1000, build(T, L) {
      const u = T('client', 0, 140), s = T('server', 230, 140, { inst: 1, vcpu: 2, ram: 2, name: 'App Server' }), d = T('sql', 460, 140, { vcpu: 2, ram: 4, dataset: 5, name: 'PostgreSQL' });
      L(u, s); L(s, d); } },
    three: { name: 'Classic 3-tier', desc: 'DNS, load balancer, three app servers, one database.', users: 3000, build(T, L) {
      const u = T('client', 0, 150), dns = T('dns', 190, 150), lb = T('lb', 380, 150), a = T('server', 570, 150, { inst: 3, name: 'App Servers' }), d = T('sql', 760, 150, { name: 'PostgreSQL' });
      L(u, dns); L(dns, lb); L(lb, a); L(a, d); } },
    scalable: { name: 'Scalable web app', desc: 'CDN, WAF, Kubernetes, Redis, replicas and a Kafka pipeline.', users: 10000, build(T, L) {
      const u = T('client', 0, 250), cdn = T('cdn', 190, 250), waf = T('waf', 380, 250), lb = T('lb', 570, 250, { inst: 2 }), a = T('k8s', 760, 250, { inst: 4, vcpu: 2, ram: 4, amin: 3, name: 'App Pods' });
      const r = T('cache', 950, 90, { ram: 8, dataset: 6 }), db = T('sql', 950, 250, { name: 'PostgreSQL', dataset: 40, ram: 64, vcpu: 8 }), rep = T('replica', 1140, 250, { count: 2, dataset: 40, ram: 64, vcpu: 8 });
      const k = T('kafka', 950, 430), w = T('worker', 1140, 430, { inst: 3, dbw: 0, name: 'Email workers' });
      L(u, cdn); L(cdn, waf); L(waf, lb); L(lb, a); L(a, r); L(a, db); L(db, rep); L(a, k); L(k, w); } },
    micro: { name: 'Microservices on Kubernetes', desc: 'API gateway in front of Orders and Catalog services.', users: 5000, build(T, L) {
      const u = T('client', 0, 200), g = T('gateway', 190, 200), o = T('k8s', 380, 80, { name: 'Orders Service', inst: 3, vcpu: 1, ram: 2 }), c = T('k8s', 380, 330, { name: 'Catalog Service', inst: 3, vcpu: 1, ram: 2 });
      const od = T('sql', 570, 20, { name: 'Orders DB', vcpu: 4, ram: 16 }), k = T('kafka', 570, 140, { name: 'Order events' }), mail = T('worker', 760, 140, { name: 'Email workers', inst: 2, dbw: 0 });
      const r = T('cache', 570, 290, { name: 'Catalog cache' }), cd = T('nosql', 570, 410, { name: 'Catalog store' });
      L(u, g); L(g, o); L(g, c); L(o, od); L(o, k); L(k, mail); L(c, r); L(c, cd); } }
  };
  function loadTpl(key) { loadBuilt(TPL[key]); }
  function loadBuilt(t, client) {
    if (running) toggleRun(); model.nodes = []; model.edges = []; model.seq = 1;
    t.build((type, x, y, over) => { const n = mkNode(type, x, y, over); model.nodes.push(n); return n; }, (a, b) => { addEdge(a, b, true); });
    if (client) for (const n of model.nodes) if (n.type === 'client') Object.assign(n.p, client);
    sim.users = t.users; $('#usersR').value = sliderFromUsers(t.users); projName = t.name; $('#projName').value = t.name;
    sel = null; resetSim(); renderAll(); fit(); usersHint(); save();
  }
  const tplMenu = $('#tplMenu');
  tplMenu.innerHTML = Object.keys(TPL).map(k => '<button data-t="' + k + '"><b>' + esc(TPL[k].name) + '</b><span>' + esc(TPL[k].desc) + '</span></button>').join('');
  $('#btnTpl').addEventListener('click', e => { e.stopPropagation(); tplMenu.hidden = !tplMenu.hidden; });
  tplMenu.addEventListener('click', e => { const b = e.target.closest('button'); if (b) { loadTpl(b.dataset.t); tplMenu.hidden = true; } });
  document.addEventListener('click', e => { if (!e.target.closest('.menu')) tplMenu.hidden = true; });
  $('#btnClear').addEventListener('click', () => { if (running) toggleRun(); model.nodes = []; model.edges = []; sel = null; resetSim(); renderAll(); save(); });

  /* ---------- import / export / persistence ---------- */
  $('#btnExport').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify({ app: 'syssim', v: 1, name: projName, users: sim.users, nodes: model.nodes, edges: model.edges }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = (projName.replace(/[^\w\- ]+/g, '').trim() || 'design') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('#btnImport').addEventListener('click', () => $('#fileIn').click());
  $('#fileIn').addEventListener('change', e => {
    const f = e.target.files[0]; if (!f) return; const r = new FileReader();
    r.onload = () => { try { applyData(JSON.parse(r.result)); toast('Design imported.'); } catch (x) { toast('That file is not a valid SysSim design.'); } e.target.value = ''; }; r.readAsText(f);
  });
  function applyData(d) {
    if (!d || !Array.isArray(d.nodes)) throw new Error('bad');
    if (running) toggleRun();
    const ids = new Set(); model.nodes = []; model.edges = [];
    for (const n of d.nodes) { if (!n || !CAT[n.type] || !CAT[n.type].label || ids.has(n.id)) continue; ids.add(n.id); model.nodes.push({ id: String(n.id), type: n.type, x: +n.x || 0, y: +n.y || 0, p: Object.assign({}, CAT[n.type].def, n.p || {}) }); }
    for (const e of (d.edges || [])) if (ids.has(e.a) && ids.has(e.b)) model.edges.push({ id: String(e.id), a: e.a, b: e.b });
    model.seq = Math.max(model.seq, +d.seq || 0, 1000);
    if (d.users) { sim.users = +d.users; $('#usersR').value = sliderFromUsers(sim.users); }
    projName = d.name || 'Untitled design'; $('#projName').value = projName; sel = null; resetSim(); renderAll(); fit(); usersHint(); save();
  }
  $('#projName').addEventListener('input', e => { projName = e.target.value; save(); });

  /* ---------- mobile drawers ---------- */
  function closeDrawers() { $('#palette').classList.remove('open'); $('#props').classList.remove('open'); $('#scrim').classList.remove('open'); }
  $('#btnPalette').addEventListener('click', () => { closeDrawers(); $('#palette').classList.add('open'); $('#scrim').classList.add('open'); });
  $('#btnProps').addEventListener('click', () => { closeDrawers(); $('#props').classList.add('open'); $('#scrim').classList.add('open'); });
  $('#scrim').addEventListener('click', closeDrawers);
  $('#hintX').addEventListener('click', () => { $('#hint').hidden = true; try { localStorage.setItem('syssim.hint', '1'); } catch (e) { /* ignore */ } });

  /* ---------- boot ---------- */
  function renderAll() { renderNodes(); renderEdges(); renderPanel(); }
  window.addEventListener('resize', () => { if (!drag) applyView(); });
  buildPalette(); applyView();
  let loaded = false;
  try { const raw = localStorage.getItem('syssim.v1'); if (raw) { applyData(JSON.parse(raw)); loaded = true; } } catch (e) { loaded = false; }
  if (!loaded) loadTpl('scalable');
  try { if (localStorage.getItem('syssim.hint')) $('#hint').hidden = true; } catch (e) { /* ignore */ }
  usersHint(); requestAnimationFrame(frame);
  function applyClientProps(o) { for (const n of model.nodes) if (n.type === 'client') Object.assign(n.p, o); refreshNodes(); usersHint(); save(); }
  function setUsers(u) { sim.users = Math.max(100, Math.round(u)); $('#usersR').value = sliderFromUsers(sim.users); usersHint(); refreshNodes(); save(); }
  window.SysSimApp = { model, sim, TPL, loadBuilt, loadTpl, toast, setUsers, applyClientProps, resetSim, toggleRun, isRunning: () => running, refreshAll: () => { refreshNodes(); updateMetrics(); } };
  window.__syssim = window.SysSimApp;
})();
