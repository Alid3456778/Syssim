'use strict';
/* Learning features UI: failure explanations ("Why?"), challenge scenarios, back-of-envelope estimator, cost chip. */
(function () {
  const $ = (s, r) => (r || document).querySelector(s);
  const App = window.SysSimApp, L = window.Learn, fmtN = window.fmtN;
  const sim = App.sim, model = App.model;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---------- modal ---------- */
  const modal = $('#modal'), modalBody = $('#modalBody');
  function openModal(html) { modalBody.innerHTML = html; modal.hidden = false; const f = modalBody.querySelector('button,input'); if (f) f.focus(); }
  function closeModal() { modal.hidden = true; modalBody.innerHTML = ''; }
  $('#modalX').addEventListener('click', closeModal);
  modal.addEventListener('pointerdown', e => { if (e.target === modal) closeModal(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) closeModal(); });

  /* ---------- notification dock + "Why did it fail?" card ---------- */
  const whyEl = $('#why'), shown = new Set(), dock = $('#dock');
  let whyData = null, whyMin = false, chalMin = false, pulseWhy = false;
  function renderWhyCard() {
    if (!whyData || whyMin) { whyEl.hidden = true; return; }
    const x = L.EXPLAIN[whyData.key], text = whyData.text;
    whyEl.innerHTML = '<div class="card-h"><b>Why did this happen?</b><span><button class="cx" data-min title="Minimise" aria-label="Minimise">&ndash;</button><button class="cx" data-close title="Dismiss" aria-label="Dismiss">&times;</button></span></div>' +
      '<div class="why-t">' + esc(x.t) + '</div>' + (text ? '<p class="why-w">' + esc(text) + '</p>' : '') +
      '<h4>Why</h4><p>' + esc(x.why) + '</p><h4>How to fix it</h4><ul>' + x.fix.map(f => '<li>' + esc(f) + '</li>').join('') + '</ul>' +
      '<div class="why-c"><b>Concept:</b> ' + esc(x.c) + '</div>';
    whyEl.hidden = false;
  }
  function renderDock() {
    let h = '';
    if (active && chalMin) {
      const r = lastResult, st = r ? (r.pass ? 'ok' : 'no') : '', mark = r ? (r.pass ? '&#10003; passed' : '&#10007; ' + r.results.filter(x => !x.pass).length + ' failing') : 'in progress';
      h += '<button class="pill ' + st + '" data-pill="chal"><i></i><span><b>Challenge</b> ' + esc(active.title) + '<small>' + mark + '</small></span></button>';
    }
    if (whyData && whyMin) h += '<button class="pill bad' + (pulseWhy ? ' pulse' : '') + '" data-pill="why"><i></i><span><b>Failure</b> ' + esc(L.EXPLAIN[whyData.key].t) + '<small>click to see why</small></span></button>';
    dock.innerHTML = h;
  }
  function showWhy(key, text, auto) {
    if (!L.EXPLAIN[key]) return; whyData = { key, text }; shown.add(key);
    if (auto) { whyMin = true; pulseWhy = true; } else { whyMin = false; pulseWhy = false; }
    renderWhyCard(); renderDock();
  }
  whyEl.addEventListener('click', e => {
    if (e.target.closest('[data-close]')) { whyData = null; whyMin = false; }
    else if (e.target.closest('[data-min]')) { whyMin = true; pulseWhy = false; }
    else return; renderWhyCard(); renderDock();
  });
  dock.addEventListener('click', e => {
    const b = e.target.closest('[data-pill]'); if (!b) return;
    if (b.dataset.pill === 'why') { whyMin = false; pulseWhy = false; renderWhyCard(); }
    else { chalMin = false; renderChal(); }
    renderDock();
  });
  setInterval(() => {
    if (sim.t < 3) { shown.clear(); if (whyData && whyMin) { whyData = null; renderWhyCard(); renderDock(); } return; }
    if (!App.isRunning() || (whyData && !whyMin)) return;
    const it = sim.review().find(i => i.sev === 'bad' && i.key && L.EXPLAIN[i.key] && !shown.has(i.key));
    if (it) showWhy(it.key, it.text, true);
  }, 1000);
  window.Features = { showWhy };

  /* ---------- cost chip ---------- */
  function updateCost() { $('#costChip').textContent = L.usd(L.cost(model, sim.users).total) + '/mo'; }
  setInterval(updateCost, 800); updateCost();

  /* ---------- challenges ---------- */
  let active = null, lastResult = null;
  const chalEl = $('#chal');
  function openChallenges() {
    openModal('<h2>Challenges</h2><p class="mdesc">Each challenge loads a weak starting design and a traffic scenario. Improve the design, then press <b>Run test</b>: the simulator replays the scenario in the background (including any attacks and failures) and checks the requirements.</p><div class="clist">' +
      L.CHALLENGES.map(c => '<div class="citem"><div><b>' + esc(c.title) + '</b> <span class="lvl">' + esc(c.level) + '</span><p>' + esc(c.brief) + '</p></div><button class="btn" data-start="' + c.id + '">Start</button></div>').join('') + '</div>');
  }
  modalBody.addEventListener('click', e => { const b = e.target.closest('[data-start]'); if (b) { startChallenge(b.dataset.start); closeModal(); } });
  $('#btnChal').addEventListener('click', openChallenges);
  function startChallenge(id) {
    const ch = L.CHALLENGES.find(c => c.id === id); if (!ch) return; active = ch; lastResult = null; chalMin = false;
    App.loadBuilt({ name: ch.title, users: ch.users, build: App.TPL[ch.start].build }, ch.client);
    $('#hint').hidden = true; renderChal(); renderDock();
  }
  function renderChal() {
    if (!active || chalMin) { chalEl.hidden = true; renderDock(); return; }
    const ch = active, res = lastResult;
    chalEl.innerHTML = '<div class="card-h"><b>' + esc(ch.title) + ' <span class="lvl">' + esc(ch.level) + '</span></b><button class="cx" data-min title="Minimise" aria-label="Minimise">&ndash;</button></div><p class="cbrief">' + esc(ch.brief) + '</p>' +
      '<ul class="chk">' + ch.checks.map((c, i) => { const r = res && res.results[i]; return '<li class="' + (r ? (r.pass ? 'ok' : 'no') : '') + '"><i>' + (r ? (r.pass ? '&#10003;' : '&#10007;') : '&#9675;') + '</i><span>' + esc(c.label) + (r ? '<em>' + esc(r.detail) + '</em>' : '') + '</span></li>'; }).join('') + '</ul>' +
      (res ? '<div class="verdict ' + (res.pass ? 'ok' : 'no') + '">' + (res.pass ? 'Challenge passed. Estimated cost ' + L.usd(res.budget.total) + '/month.' : 'Not yet. Fix the failing requirements and run the test again.') + '</div>' : '') +
      (res && !res.pass && res.worst.length ? '<div class="cworst"><b>Biggest problem during the test</b>' + res.worst.map(w => '<div class="rv bad"><i></i><span>' + esc(w.text) + (L.EXPLAIN[w.key] ? ' <button class="lnk" data-why="' + w.key + '" data-text="' + esc(w.text) + '">Why?</button>' : '') + '</span></div>').join('') + '</div>' : '') +
      '<div class="brow"><button class="btn sm" id="chRun">Run test</button><button class="btn sm" id="chExit">Exit</button></div>';
    chalEl.hidden = false; renderDock();
  }
  chalEl.addEventListener('click', e => {
    const w = e.target.closest('[data-why]'); if (w) { showWhy(w.dataset.why, w.dataset.text); return; }
    if (e.target.closest('[data-min]')) { chalMin = true; renderChal(); }
    else if (e.target.id === 'chExit') { active = null; lastResult = null; chalMin = false; renderChal(); renderDock(); }
    else if (e.target.id === 'chRun') {
      e.target.textContent = 'Testing...'; e.target.disabled = true;
      setTimeout(() => { try { lastResult = L.runChallenge(active, model); } catch (x) { App.toast('Test failed to run: ' + x.message); } renderChal(); }, 30);
    }
  });

  /* ---------- back-of-envelope estimator ---------- */
  const est = Object.assign({}, L.EST_DEF);
  const FIELDS = [
    ['dau', 'Daily active users', '', 1000, 1e9], ['rpu', 'Requests per user per day', '', 0.1, 10000], ['read', 'Reads (rest are writes)', '%', 0, 100],
    ['peak', 'Peak / average ratio', 'x', 1, 50], ['online', 'Share of daily users online at peak', '%', 0.1, 100], ['respKB', 'Average response size', 'KB', 0.1, 100000],
    ['recKB', 'Data stored per write', 'KB', 0.01, 100000], ['years', 'Retention', 'years', 0.1, 50], ['repl', 'Replication factor', 'x', 1, 10]
  ];
  const big = (v, unit) => v >= 1000 ? (v / 1000).toFixed(v >= 1e4 ? 0 : 1) + ' P' + unit : v >= 1 ? v.toFixed(v >= 100 ? 0 : 1) + ' T' + unit : (v * 1000).toFixed(v * 1000 >= 100 ? 0 : 1) + ' G' + unit;
  function estHTML() {
    const r = L.estimate(est, model), cap = r.cap, c = L.cost(model, r.concurrent);
    const row = (k, v, hint) => '<div class="er"><span>' + k + (hint ? '<small>' + hint + '</small>' : '') + '</span><b>' + v + '</b></div>';
    const chk = (k, have, need) => '<div class="er ' + (have >= need ? 'ok' : 'no') + '"><span>' + k + '<small>capacity at 70% utilisation vs needed</small></span><b>' + (have >= need ? '&#10003; ' : '&#10007; ') + fmtN(have) + ' / ' + fmtN(need) + '</b></div>';
    const hasDb = model.nodes.some(n => n.type === 'sql' || n.type === 'nosql'), hasApp = cap.app > 0;
    return row('Average requests / s', fmtN(r.avg)) + row('Peak requests / s', fmtN(r.peak), 'average x ' + est.peak) + row('Peak reads / writes per s', fmtN(r.rd) + ' / ' + fmtN(r.wr)) +
      row('Peak bandwidth', r.bw.toFixed(1) + ' MB/s', '= ' + (r.bw * 8 / 1000).toFixed(2) + ' Gbit/s') + row('Storage added per year', big(r.storYear, 'B')) +
      row('Total storage needed', big(r.storTotal, 'B'), est.years + ' years x ' + est.repl + ' copies') + row('Cache size (20% of daily reads)', r.cacheGB.toFixed(r.cacheGB < 10 ? 1 : 0) + ' GB', 'the 80/20 rule') +
      row('App servers needed', r.servers + '', fmtN(r.perServer) + ' req/s each at 70% load, +30% headroom, +1 spare') + row('Users online at peak', fmtN(r.concurrent)) +
      '<h4>Your design against this load</h4>' + (hasApp ? chk('App tier', cap.app * 0.7, r.appNeed) : '<div class="er"><span>Add an app server to compare capacity.</span></div>') +
      (hasDb ? chk('Database reads', cap.dbR * 0.7, r.dbRNeed) + chk('Database writes', cap.dbW * 0.7, r.dbWNeed) : '') +
      row('Estimated monthly cost', L.usd(c.total), 'at ' + fmtN(r.concurrent) + ' concurrent users');
  }
  function openEstimator() {
    openModal('<h2>Back-of-envelope estimator</h2><p class="mdesc">The numbers interviewers ask for. Change the assumptions on the left; results update live and are compared with your current design.</p>' +
      '<div class="est"><div class="eform">' + FIELDS.map(f => '<label class="f">' + f[1] + '<div class="fi"><input type="number" data-e="' + f[0] + '" min="' + f[3] + '" max="' + f[4] + '" step="any" value="' + est[f[0]] + '">' + (f[2] ? '<span class="u">' + f[2] + '</span>' : '') + '</div></label>').join('') +
      '<button class="btn" id="estApply">Apply to simulator</button></div><div class="eout" id="estOut">' + estHTML() + '</div></div>');
  }
  $('#btnEst').addEventListener('click', openEstimator);
  modalBody.addEventListener('input', e => {
    const k = e.target.dataset && e.target.dataset.e; if (!k) return; const v = parseFloat(e.target.value); if (isNaN(v) || v < 0) return; est[k] = v; $('#estOut').innerHTML = estHTML();
  });
  modalBody.addEventListener('click', e => {
    if (e.target.id !== 'estApply') return;
    const r = L.estimate(est, model), users = Math.max(100, r.concurrent);
    App.applyClientProps({ reqMin: Math.max(0.1, Math.min(120, +(r.peak / users * 60).toFixed(2))), readPct: est.read });
    App.setUsers(users); closeModal(); App.toast('Simulator set to ' + fmtN(users) + ' users and ' + fmtN(r.peak) + ' peak requests/s.');
  });
})();

/* ---------- collapsible panels and footer ---------- */
(function () {
  const $ = s => document.querySelector(s), app = $('.app'), App = window.SysSimApp, sim = App.sim, fmtN = window.fmtN;
  let st = {}; try { st = JSON.parse(localStorage.getItem('syssim.layout') || '{}') || {}; } catch (e) { st = {}; }
  function apply() {
    app.classList.toggle('nopal', !!st.nopal); app.classList.toggle('noprops', !!st.noprops); app.classList.toggle('nofoot', !!st.nofoot);
    $('#togPal').textContent = st.nopal ? '›' : '‹'; $('#togPal').setAttribute('aria-label', st.nopal ? 'Show components' : 'Hide components');
    $('#togProps').textContent = st.noprops ? '‹' : '›'; $('#togProps').setAttribute('aria-label', st.noprops ? 'Show details' : 'Hide details');
    $('#togFoot').firstElementChild.textContent = st.nofoot ? '▴' : '▾'; $('#togFoot').setAttribute('aria-expanded', String(!st.nofoot));
    try { localStorage.setItem('syssim.layout', JSON.stringify(st)); } catch (e) { /* ignore */ }
  }
  $('#togPal').addEventListener('click', () => { st.nopal = !st.nopal; apply(); });
  $('#togProps').addEventListener('click', () => { st.noprops = !st.noprops; apply(); });
  $('#togFoot').addEventListener('click', () => { st.nofoot = !st.nofoot; apply(); });
  apply();
  setInterval(() => {
    const M = sim.M, u = sim.users.toLocaleString('en-US');
    $('#fbSum').textContent = sim.t > 0 ? 'Served ' + fmtN(M.ok) + '/s  ·  p95 ' + (M.ok > 0.5 ? (M.p95 < 1 ? Math.round(M.p95 * 1000) + ' ms' : M.p95.toFixed(1) + ' s') : '-') + '  ·  errors ' + (M.errPct * 100).toFixed(1) + '%  ·  ' + u + ' users' : u + ' users  ·  not running';
  }, 500);
})();
