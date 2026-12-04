'use strict';
/* Fluid queueing simulation of a system design.
   Every tick: flows are pushed through the graph in topological order, each node applies its
   capacity (CPU cores, connection limits, RAM, shards, throughput caps), then a backward pass
   computes end-to-end success and latency as users experience it. */
(function (root) {
  const CAT = root.CAT;
  const CLS = ['read', 'write', 'ddos', 'sqli', 'brute', 'job'];
  const Z = () => ({ read: 0, write: 0, ddos: 0, sqli: 0, brute: 0, job: 0 });
  const tot = f => f.read + f.write + f.ddos + f.sqli + f.brute + f.job;
  const mul = (f, k) => { const o = Z(); for (const c of CLS) o[c] = f[c] * k; return o; };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fmtN = v => { v = Math.round(v); if (v >= 1e7) return Math.round(v / 1e6) + 'M'; if (v >= 1e6) return (v / 1e6).toFixed(1) + 'M'; if (v >= 1e4) return Math.round(v / 1e3) + 'k'; if (v >= 1e3) return (v / 1e3).toFixed(1) + 'k'; return String(v); };
  const nm = n => n.p.name || CAT[n.type].label;
  const fam = n => CAT[n.type].fam;
  const pctS = v => Math.round(v * 100) + '%';

  class Sim {
    constructor(model) {
      this.m = model; this.users = 10000; this.attack = { ddos: false, sqli: false, brute: false };
      this.reset();
    }
    reset() {
      this.t = 0; this.S = new Map(); this.events = []; this.hist = []; this.hacc = 0; this.ef = new Map();
      this.leaked = 0; this.cracked = 0; this.lost = 0; this.cycle = false; this.lastCrash = null;
      this.M = { off: 0, ok: 0, err: 0, errPct: 0, lat: 0, p95: 0, to: 0, atkIn: 0, atkBlocked: 0, hc: { ok: 0, warn: 0, bad: 0, down: 0 } };
      this.byId = new Map(); this.adj = new Map(); this.memo = new Map(); this.order = [];
    }
    st(n) {
      let s = this.S.get(n.id);
      if (!s) {
        s = { in: Z(), served: Z(), acc: 1, lat: 0, wait: 0, util: 0, q: 0, sat: 0, load: 0, cap: 0, cost: 0, killedUntil: 0, crashedUntil: 0, deadFor: 0, down: false, health: 'ok', warm: 1, B: 0, lost: 0, hit: 0, inst: null, want: null, pending: [], lastLog: -99, blocked: 0, mem: 0, memPct: 0, offered: 0, outs: null, route: null, legitPass: 1, qFull: false, deliver: 0, utilAvg: 0, lowSince: null, nextScale: 0 };
        this.S.set(n.id, s);
      }
      return s;
    }
    log(text, sev) { this.events.push({ t: this.t, text, sev: sev || 'info' }); if (this.events.length > 300) this.events.shift(); }
    kids(n) { return (this.adj.get(n.id) || []).map(id => this.byId.get(id)); }
    kill(n, secs) { const s = this.st(n); s.killedUntil = this.t + (secs || 60); this.log(nm(n) + ' was killed (chaos test)', 'bad'); }
    restore(n) { const s = this.st(n); s.killedUntil = 0; s.crashedUntil = 0; this.log(nm(n) + ' restored manually', 'ok'); }
    killInstance(n, secs) { const s = this.st(n); s.lost = 1; s.lostUntil = this.t + (secs || 60); this.log('One instance of ' + nm(n) + ' was killed (chaos test)', 'bad'); }
    crash(n, s, secs, why, key) {
      this.lastCrash = { t: this.t, name: nm(n), why, key, id: n.id };
      s.crashedUntil = this.t + secs; s.q = 0; s.inst = 0; s.sat = 0; s.acc = 0; s.served = Z(); s.pending = [];
      this.log(nm(n) + ' ' + why + ' - restarting in ' + secs + 's', 'bad');
    }
    recover(n, s) {
      s.q = 0; s.sat = 0; s.warm = 0; s.pending = [];
      if (s.want != null) s.inst = s.want;
      this.log(nm(n) + ' is back online', 'ok');
    }
    send(a, b, fl) {
      const s = this.st(b); for (const c of CLS) s.in[c] += fl[c];
      const k = a.id + '>' + b.id; let e = this.ef.get(k); if (!e) { e = Z(); this.ef.set(k, e); }
      for (const c of CLS) e[c] += fl[c];
    }
    split(a, ks, fl, w) { ks.forEach((k, i) => this.send(a, k, mul(fl, w ? w[i] : 1 / ks.length))); }
    fwd(n, s, fl, ks, w) {
      ks = ks || this.kids(n); if (!ks.length) { s.outs = []; return; }
      w = w || ks.map(() => 1 / ks.length);
      s.outs = ks.map((k, i) => ({ id: k.id, w: w[i] }));
      this.split(n, ks, fl, w);
    }
    lbPick(ks, hc, algo) {
      let use = ks;
      if (hc) { const a = ks.filter(k => this.st(k).deadFor <= 2); if (a.length) use = a; }
      let w = use.map(k => algo === 'least_conn' ? Math.max(1, this.st(k).cap || 1) : 1);
      const sw = w.reduce((a, b) => a + b, 0); w = w.map(x => x / sw);
      return [use, w];
    }
    lite(s, L, cap, baseMs) {
      s.cap = cap; s.util = cap > 0 ? L / cap : 0; s.acc = L > cap ? cap / L : 1;
      const base = baseMs / 1000, r = Math.min(s.util, 0.98);
      s.wait = base * r / (1 - r) * 0.5; if (s.util > 0.98) s.wait = base * 25;
      s.lat = base + s.wait;
    }
    /* multi-core queue with finite connection limit (Sakasegawa M/M/c approximation + fluid backlog) */
    qm(s, L, work, cores, conn, base) {
      const dt = this.dt, cost = L > 0 ? work / L : base; s.cost = cost;
      const mu = cores > 0 ? cores / cost : 0; s.cap = mu;
      const qMax = Math.max(1, conn - cores);
      s.q += (L - mu) * dt; let drop = 0;
      if (s.q < 0) s.q = 0;
      if (s.q > qMax) { drop = (s.q - qMax) / dt; s.q = qMax; }
      s.acc = cores <= 0 ? 0 : (L > 0 ? clamp(1 - drop / L, 0, 1) : 1);
      const rho = cores > 0 ? work / cores : 0; s.util = rho;
      const c = Math.max(1, cores), r = Math.min(rho, 0.99);
      const wq = cost * Math.pow(r, Math.sqrt(2 * (c + 1)) - 1) / (c * (1 - r));
      s.wait = wq + (mu > 0 ? s.q / mu : 0);
      s.lat = cost + s.wait + 0.001;
      s.qFull = s.q >= qMax * 0.95;
    }
    mgr(n, s, p) {
      const t = this.t;
      if (s.want == null) { s.want = p.inst; s.inst = p.inst; }
      if (!p.auto) s.want = p.inst; else s.want = clamp(s.want, p.amin, Math.max(p.amin, p.amax));
      s.pending = s.pending.filter(r => { if (t >= r) { s.inst++; return false; } return true; });
      const have = s.inst + s.pending.length;
      if (have < s.want) { for (let i = 0; i < s.want - have; i++) s.pending.push(t + (p.boot || 30)); }
      while (s.inst + s.pending.length > s.want && s.pending.length) s.pending.pop();
      if (s.inst > s.want) s.inst = s.want;
    }
    autoscale(n, s, p) {
      if (!p.auto) return;
      s.utilAvg += (s.util - s.utilAvg) * Math.min(1, this.dt / 5);
      if (this.t < s.nextScale) return;
      const tg = p.target / 100;
      if (s.utilAvg > tg && s.want < p.amax) {
        const nw = Math.min(p.amax, Math.max(s.want + 1, Math.ceil(s.want * s.utilAvg / tg)), s.want * 2);
        this.log(nm(n) + ': autoscaling ' + s.want + ' to ' + nw + ' instances', 'warn'); s.want = nw; s.nextScale = this.t + 15; s.lowSince = null;
      } else if (s.utilAvg < tg * 0.5 && s.want > p.amin) {
        if (s.lowSince == null) s.lowSince = this.t;
        if (this.t - s.lowSince > 30) { s.want--; s.nextScale = this.t + 20; s.lowSince = null; this.log(nm(n) + ': scaled in to ' + s.want, 'info'); }
      } else s.lowSince = null;
    }

    step(dt) {
      this.dt = dt; this.t += dt;
      const m = this.m, byId = this.byId = new Map(m.nodes.map(n => [n.id, n]));
      const adj = this.adj = new Map(m.nodes.map(n => [n.id, []])), indeg = new Map(m.nodes.map(n => [n.id, 0]));
      for (const e of m.edges) { if (!byId.has(e.a) || !byId.has(e.b)) continue; adj.get(e.a).push(e.b); indeg.set(e.b, indeg.get(e.b) + 1); }
      const order = [], q = m.nodes.filter(n => indeg.get(n.id) === 0).map(n => n.id), seen = new Set();
      while (q.length) {
        const id = q.shift(); if (seen.has(id)) continue; seen.add(id); order.push(byId.get(id));
        for (const b of adj.get(id)) { indeg.set(b, indeg.get(b) - 1); if (indeg.get(b) === 0) q.push(b); }
      }
      let cyc = false; for (const n of m.nodes) if (!seen.has(n.id)) { order.push(n); cyc = true; }
      this.cycle = cyc; this.order = order; this.ef = new Map();
      for (const n of m.nodes) { const s = this.st(n); s.in = Z(); s.blocked = 0; }
      const clients = m.nodes.filter(n => n.type === 'client');
      this.nClients = Math.max(1, clients.length);
      for (const n of order) this.proc(n);
      this.evaluate(clients);
      this.after();
    }

    proc(n) {
      const s = this.st(n), p = n.p, d = CAT[n.type], t = this.t, dt = this.dt, F = d.fam;
      const down = t < s.killedUntil || t < s.crashedUntil;
      s.deadFor = down ? s.deadFor + dt : 0;
      if (s.down && !down) this.recover(n, s);
      s.down = down; s.outs = null; s.legitPass = 1;
      const f = s.in; s.load = tot(f);
      if (F === 'client') {
        const rps = this.users / this.nClients * p.reqMin / 60, fl = Z();
        fl.read = rps * p.readPct / 100; fl.write = rps - fl.read; s.offered = rps; s.served = fl; s.acc = 1;
        this.fwd(n, s, fl); return;
      }
      if (F === 'attacker') {
        const on = this.attack[p.atk], fl = Z(); if (on) fl[p.atk] = p.rps;
        s.offered = on ? p.rps : 0; s.served = fl; s.acc = 1; if (on) this.fwd(n, s, fl); else s.outs = []; return;
      }
      if (down) {
        s.acc = 0; s.util = 0; s.lat = 0; s.wait = 0; s.served = Z(); s.cap = 0; s.hit = 0; s.memPct = 0; s.deliver = 0; return;
      }
      switch (F) {
        case 'dns': this.lite(s, s.load, 1e7, p.lat); s.served = mul(f, s.acc); this.fwd(n, s, s.served); break;
        case 'cdn': {
          const h = p.hit / 100; this.lite(s, s.load, p.cap, p.lat); s.hitFrac = h;
          const o = Z(); o.read = f.read * (1 - h); o.write = f.write; o.ddos = f.ddos * 0.15; o.sqli = f.sqli; o.brute = f.brute;
          s.blocked = f.ddos * 0.85 * s.acc; s.served = mul(o, s.acc); this.fwd(n, s, s.served); break;
        }
        case 'lb': {
          this.lite(s, s.load, p.inst * (p.cap || 8000), p.lat); s.served = mul(f, s.acc);
          const ks = this.kids(n); if (!ks.length) { s.outs = []; break; }
          const [use, w] = this.lbPick(ks, n.type === 'gateway' || p.hc, p.algo); this.fwd(n, s, s.served, use, w); break;
        }
        case 'waf': {
          const b = p.block / 100; this.lite(s, s.load, p.inst * p.cap, p.lat); s.legitPass = 0.995;
          const o = Z(); o.read = f.read * 0.995; o.write = f.write * 0.995; o.ddos = f.ddos * (1 - 0.6 * b); o.sqli = f.sqli * (1 - b); o.brute = f.brute * (1 - 0.3 * b);
          s.blocked = ((f.ddos - o.ddos) + (f.sqli - o.sqli) + (f.brute - o.brute)) * s.acc; s.served = mul(o, s.acc); this.fwd(n, s, s.served); break;
        }
        case 'rl': {
          const o = mul(f, 1); if (p.perip) { o.ddos *= 0.4; o.brute *= 0.05; o.sqli *= 0.8; }
          const t2 = tot(o), k = t2 > p.max ? p.max / t2 : 1;
          s.util = p.max > 0 ? t2 / p.max : 0; s.cap = p.max; s.acc = 1; s.lat = p.lat / 1000; s.wait = 0; s.legitPass = k;
          const out = mul(o, k); s.blocked = (f.ddos + f.sqli + f.brute) - (out.ddos + out.sqli + out.brute); s.served = out; this.fwd(n, s, out); break;
        }
        case 'compute': this.compute(n, s, p, d); break;
        case 'fn': this.serverless(n, s, p); break;
        case 'worker': this.worker(n, s, p); break;
        case 'db': this.db(n, s, p); break;
        case 'cache': this.cache(n, s, p); break;
        case 'queue': this.queue(n, s, p); break;
        case 'storage': this.lite(s, f.read, p.cap, p.lat); s.served = mul(f, s.acc); break;
      }
    }

    compute(n, s, p, d) {
      this.mgr(n, s, p);
      const eff = Math.max(0, s.inst - (this.t < (s.lostUntil || 0) ? (s.lost || 0) : 0));
      const f = s.in, cores = eff * p.vcpu, cr = p.cpu / 1000;
      const work = f.read * cr + f.write * cr * 1.5 + f.ddos * cr + f.brute * cr * 4 + f.sqli * cr;
      const L = f.read + f.write + f.ddos + f.brute + f.sqli;
      this.qm(s, L, work, cores, p.conn * eff, cr);
      const N = L * s.acc * s.lat, per = eff > 0 ? N / eff : 0;
      s.mem = d.base + per * p.mpr; s.memPct = s.mem / (p.ram * 1024);
      if (s.memPct > 1) { this.crash(n, s, p.restart, 'ran out of memory (OOM-killed)', 'oom'); return; }
      this.autoscale(n, s, p);
      s.served = mul(f, s.acc); this.appRoute(n, s, p);
    }
    serverless(n, s, p) {
      const f = s.in, L = f.read + f.write + f.ddos + f.brute + f.sqli, dur = p.dur / 1000;
      const cap = p.conc / dur; s.cap = cap; s.util = cap > 0 ? L / cap : 0; s.acc = L > cap ? cap / L : 1; s.wait = 0;
      s.lat = dur + p.coldPct / 100 * p.cold / 1000; s.inst = Math.round(Math.min(L, cap) * dur); s.want = s.inst;
      s.served = mul(f, s.acc); this.appRoute(n, s, p);
    }
    appRoute(n, s, p) {
      const ks = this.kids(n), sv = s.served;
      const caches = ks.filter(k => fam(k) === 'cache'), dbs = ks.filter(k => fam(k) === 'db' && k.type !== 'replica');
      const sts = ks.filter(k => k.type === 'storage'), qs = ks.filter(k => fam(k) === 'queue');
      const subs = ks.filter(k => fam(k) === 'compute' || fam(k) === 'fn');
      let reps = [];
      if (p.rr !== false) {
        reps = ks.filter(k => k.type === 'replica');
        for (const d of dbs) for (const r of this.kids(d)) if (r.type === 'replica' && !reps.includes(r)) reps.push(r);
        reps = reps.filter(r => this.st(r).deadFor <= 2);
      }
      const readT = reps.length ? reps : dbs;
      const stShare = sts.length ? (p.media || 0) / 100 : 0;
      const rd = sv.read + sv.ddos, rdCore = rd * (1 - stShare);
      let pc = 0;
      if (caches.length) {
        let a = 0; for (const c of caches) { const cs = this.st(c); a += (cs.down ? 0 : cs.acc) * (cs.hit || 0); }
        pc = a / caches.length; const fl = Z(); fl.read = rdCore; this.split(n, caches, fl);
      }
      if (readT.length) { const fl = Z(); fl.read = rdCore * (1 - pc) + sv.brute; this.split(n, readT, fl); }
      if (dbs.length) { const fl = Z(); fl.write = sv.write * (1 - (p.async || 0) / 100); fl.sqli = p.validate ? 0 : sv.sqli; this.split(n, dbs, fl); }
      if (sts.length) { const fl = Z(); fl.read = rd * stShare; this.split(n, sts, fl); }
      if (qs.length) { const fl = Z(); fl.job = sv.write * Math.max(p.pub == null ? 100 : p.pub, p.async || 0) / 100; this.split(n, qs, fl); }
      if (subs.length) { const fl = Z(); fl.read = sv.read; fl.write = sv.write; fl.ddos = sv.ddos; fl.sqli = sv.sqli; fl.brute = sv.brute; this.split(n, subs, fl); }
      s.route = { caches, dbs, readT, sts, qs, subs, pc, st: stShare, qs2: Math.max(p.pub == null ? 100 : p.pub, p.async || 0) / 100, as: (p.async || 0) / 100 };
      this.cracked += sv.brute * (p.lockout ? 2e-8 : 2e-5) * this.dt;
    }
    worker(n, s, p) {
      this.mgr(n, s, p);
      const f = s.in, jc = p.job / 1000, cores = s.inst * p.vcpu;
      s.cap = cores / jc; const L = f.job;
      s.util = s.cap > 0 ? Math.max(L, s.deliver || 0) / s.cap : 0; s.acc = L > s.cap ? s.cap / L : 1; s.lat = jc; s.wait = 0;
      this.autoscale(n, s, p);
      const served = L * s.acc; s.served = Z(); s.served.job = served;
      const dbs = this.kids(n).filter(k => fam(k) === 'db' && k.type !== 'replica');
      if (dbs.length && p.dbw > 0) { const fl = Z(); fl.write = served * p.dbw; this.split(n, dbs, fl); }
    }
    db(n, s, p) {
      const f = s.in, isRep = n.type === 'replica', units = isRep ? p.count : p.shards;
      const skew = (!isRep && units > 1) ? 1 + p.skew / 100 : 1, cores = units * p.vcpu / skew;
      const buf = Math.min(1, p.ram / p.dataset), mult = 1 + 8 * (1 - buf), idx = p.indexed === false ? 15 : 1;
      const cr = p.rd / 1000 * mult * idx, cw = (p.wr || 0) / 1000 * (1 + 2 * (1 - buf));
      const work = f.read * cr + f.write * cw + f.sqli * cr * 8, L = f.read + f.write + f.sqli;
      this.qm(s, L, work, cores, p.conn * units, cr);
      s.mem = buf; s.memPct = 0;
      if (s.qFull) s.sat += this.dt; else s.sat = Math.max(0, s.sat - 2 * this.dt);
      if (s.sat > 30) { this.crash(n, s, p.fo ? 10 : p.restart, 'crashed (connections exhausted / out of memory)', 'db_crash'); return; }
      s.served = mul(f, s.acc);
      if (s.served.sqli > 0) this.leaked += s.served.sqli * 400 * this.dt;
    }
    cache(n, s, p) {
      const f = s.in, L = f.read, cap = p.inst * p.cap;
      s.warm = Math.min(1, s.warm + this.dt / 30);
      s.memF = Math.pow(Math.min(1, p.ram / p.dataset), 0.7); s.hit = p.hit / 100 * s.memF * s.warm;
      this.lite(s, L, cap, p.lat); s.served = mul(f, s.acc);
    }
    queue(n, s, p) {
      const dt = this.dt, f = s.in, isK = n.type === 'kafka', cap = isK ? p.brokers * p.cap : p.inst * p.cap, L = f.job;
      s.cap = cap; s.util = cap > 0 ? L / cap : 0;
      let adm = L * (L > cap ? cap / L : 1); s.B += adm * dt;
      const maxB = isK ? p.max * 1e6 : p.max * 1e3;
      if (s.B > maxB) { const over = s.B - maxB; s.B = maxB; s.lost += over; this.lost += over; adm -= over / dt; }
      s.acc = L > 0 ? clamp(adm / L, 0, 1) : 1;
      const base = p.lat / 1000, r = Math.min(s.util, 0.98); s.wait = base * r / (1 - r) * 0.5; s.lat = base + s.wait;
      const ws = this.kids(n).filter(k => k.type === 'worker' && !this.st(k).down);
      const wc = ws.map(w => this.st(w).cap || 0), totC = wc.reduce((a, b) => a + b, 0);
      let factor = 1; if (isK) { const ti = ws.reduce((a, w) => a + (this.st(w).inst || 0), 0); factor = ti > p.part ? p.part / ti : 1; }
      const deliver = Math.min(s.B / dt, totC * factor); s.B -= deliver * dt; if (s.B < 0) s.B = 0; s.deliver = deliver;
      s.msgLat = deliver > 0 ? s.B / deliver : (s.B > 0 ? Infinity : 0);
      s.served = Z(); s.served.job = adm;
      if (totC > 0) ws.forEach((w, i) => { const fl = Z(); fl.job = deliver * wc[i] / totC; this.send(n, w, fl); });
    }

    /* ---- backward pass: what do users actually experience? ---- */
    avgEv(list, cls, depth) {
      if (!list.length) return { s: 1, l: 0, w: 0 };
      let S = 0, Lt = 0, W = 0;
      for (const k of list) { const e = this.ev(k, cls, depth + 1); S += e.s; Lt += e.s * e.l; W += e.s * e.w; }
      return { s: S / list.length, l: S > 0 ? Lt / S : 0, w: S > 0 ? W / S : 0 };
    }
    ev(n, cls, depth) {
      const s = this.st(n), key = n.id + cls, F = fam(n);
      if (this.memo.has(key)) return this.memo.get(key);
      const zero = { s: 0, l: 0, w: 0 };
      if (depth > 14 || s.down) return zero;
      this.memo.set(key, zero);
      let r;
      if (F === 'dns' || F === 'cdn' || F === 'lb' || F === 'waf' || F === 'rl') {
        let S = 0, Lt = 0, W = 0;
        for (const o of (s.outs || [])) { const e = this.ev(this.byId.get(o.id), cls, depth + 1); S += o.w * e.s; Lt += o.w * e.s * e.l; W += o.w * e.s * e.w; }
        const sub = S > 0 ? { s: S, l: Lt / S, w: W / S } : zero, pass = s.acc * s.legitPass;
        if (F === 'cdn' && cls === 'read') { const h = s.hitFrac || 0; r = { s: pass * (h + (1 - h) * sub.s), l: s.lat + (1 - h) * sub.l, w: s.wait + (1 - h) * sub.w }; }
        else r = { s: pass * sub.s, l: s.lat + sub.l, w: s.wait + sub.w };
      } else if (F === 'compute' || F === 'fn') {
        const R = s.route;
        if (!R) r = { s: s.acc, l: s.lat, w: s.wait };
        else {
          let core;
          if (cls === 'read') {
            const dbE = this.avgEv(R.readT, 'read', depth);
            if (R.caches.length) { const cE = this.avgEv(R.caches, 'read', depth); core = { s: R.pc + (1 - R.pc) * dbE.s, l: cE.l + (1 - R.pc) * dbE.l, w: cE.w + (1 - R.pc) * dbE.w }; }
            else core = dbE;
            if (R.sts.length) { const sE = this.avgEv(R.sts, 'read', depth), x = R.st; core = { s: (1 - x) * core.s + x * sE.s, l: (1 - x) * core.l + x * sE.l, w: (1 - x) * core.w + x * sE.w }; }
          } else {
            const dbW = this.avgEv(R.dbs, 'write', depth); core = { s: (1 - R.as) * dbW.s + R.as, l: (1 - R.as) * dbW.l, w: (1 - R.as) * dbW.w };
            if (R.qs.length) { const qE = this.avgEv(R.qs, 'write', depth), q = R.qs2; core = { s: core.s * ((1 - q) + q * qE.s), l: core.l + q * qE.l, w: core.w + q * qE.w }; }
          }
          const sub = this.avgEv(R.subs, cls, depth);
          r = { s: s.acc * core.s * sub.s, l: s.lat + core.l + sub.l, w: s.wait + core.w + sub.w };
        }
      } else r = { s: s.acc, l: s.lat, w: s.wait };
      this.memo.set(key, r); return r;
    }
    evaluate(clients) {
      this.memo = new Map();
      let off = 0, ok = 0, to = 0, lat = 0, wait = 0;
      for (const c of clients) {
        const s = this.st(c), T = c.p.timeout, ks = this.kids(c);
        if (!ks.length) { off += s.offered; continue; }
        for (const cls of ['read', 'write']) {
          const r = s.served[cls]; if (r <= 0) continue;
          let S = 0, Lt = 0, W = 0;
          for (const k of ks) { const e = this.ev(k, cls, 0); S += e.s / ks.length; Lt += e.s * e.l / ks.length; W += e.s * e.w / ks.length; }
          const l = S > 0 ? Lt / S : 0, w = S > 0 ? W / S : 0, tf = clamp((l - 0.7 * T) / (0.6 * T), 0, 1), good = S * (1 - tf);
          off += r; ok += r * good; to += r * S * tf; lat += r * good * l; wait += r * good * w;
        }
      }
      const a = 0.35, M = this.M, ema = (o, v) => o + (v - o) * a;
      M.off = ema(M.off, off); M.ok = ema(M.ok, ok); M.err = ema(M.err, Math.max(0, off - ok)); M.to = ema(M.to, to);
      M.errPct = M.off > 0.5 ? clamp(M.err / M.off, 0, 1) : 0;
      M.lat = ema(M.lat, ok > 0 ? lat / ok : 0); M.p95 = ema(M.p95, ok > 0 ? lat / ok + 2.2 * wait / ok : 0);
      let ai = 0, ab = 0;
      for (const n of this.m.nodes) { const s = this.st(n); if (n.type === 'attacker') ai += s.offered; ab += s.blocked; }
      M.atkIn = ai; M.atkBlocked = ab;
    }
    after() {
      const hc = { ok: 0, warn: 0, bad: 0, down: 0 };
      for (const n of this.m.nodes) {
        const s = this.st(n), F = fam(n); let h = 'ok';
        if (F === 'client' || F === 'attacker') { hc.ok++; s.health = 'ok'; continue; }
        if (s.down) h = 'down';
        else if (s.load > 0.01) {
          if (s.acc < 0.9 || s.util > 1.02 || s.sat > 10) h = 'bad';
          else if (s.util > 0.8 || s.acc < 0.995 || s.q > 1 || s.memPct > 0.85) h = 'warn';
        }
        if (h !== s.health && this.t - s.lastLog > 6) {
          if (h === 'bad') { this.log(nm(n) + ' is overloaded (' + pctS(s.util) + ' utilisation, rejecting ' + pctS(1 - s.acc) + ')', 'bad'); s.lastLog = this.t; }
          else if (h === 'ok' && (s.health === 'bad')) { this.log(nm(n) + ' recovered', 'ok'); s.lastLog = this.t; }
        }
        s.health = h; hc[h]++;
      }
      this.M.hc = hc;
      this.hacc += this.dt;
      if (this.hacc >= 0.5) { this.hacc = 0; this.hist.push({ ok: this.M.ok, err: this.M.err, p95: this.M.p95 }); if (this.hist.length > 240) this.hist.shift(); }
    }

    /* ---- design review: static advice + live bottleneck detection (items carry a key for explanations) ---- */
    review() {
      const m = this.m, by = new Map(m.nodes.map(n => [n.id, n]));
      const kids = n => m.edges.filter(e => e.a === n.id && by.has(e.b)).map(e => by.get(e.b));
      const ins = n => m.edges.filter(e => e.b === n.id && by.has(e.a)).map(e => by.get(e.a));
      const F = fam, out = [], seen = new Set();
      const push = (sev, text, key, nid) => { if (!seen.has(text)) { seen.add(text); out.push({ sev, text, key, nid }); } };
      const has = t => m.nodes.some(n => n.type === t);
      if (!m.nodes.some(n => n.type === 'client')) push('info', 'Add a Users component and connect it to your system so traffic can flow.');
      if (this.cycle) push('warn', 'The graph contains a loop. Traffic going around a loop is ignored by the simulator.', 'loop');
      for (const n of m.nodes) {
        const fm = F(n), ks = kids(n);
        if (n.type === 'lb' && n.p.inst < 2) push('warn', nm(n) + ' is a single point of failure. Run 2 or more instances.', 'spof', n.id);
        if (fm === 'compute' || fm === 'fn') {
          if (ins(n).some(x => F(x) === 'client')) push('warn', nm(n) + ' is exposed directly to users. Put a load balancer (and a WAF) in front.', 'exposed', n.id);
          if (fm === 'compute' && n.p.inst < 2 && !n.p.auto) push('info', nm(n) + ' runs a single instance: any crash is a full outage.', 'spof', n.id);
          const dbs = ks.filter(k => F(k) === 'db' && k.type !== 'replica');
          if (dbs.length && !ks.some(k => F(k) === 'cache')) push('info', nm(n) + ' reads straight from the database. A cache (Redis) would absorb most reads.', 'nocache', n.id);
          if (dbs.length && !dbs.some(d => kids(d).some(k => k.type === 'replica')) && !ks.some(k => k.type === 'replica')) push('info', 'The database has no read replica: it is both a bottleneck and a single point of failure.', 'noreplica', dbs[0].id);
          if (this.attack.sqli && !n.p.validate) push('warn', nm(n) + ' has no input validation, so SQL injection can reach the database.', 'sqli_open', n.id);
        }
        if (n.type === 'sql' && n.p.indexed === false) push('warn', nm(n) + ' has no indexes: every read is a full table scan.', 'noindex', n.id);
        if ((n.type === 'sql' || n.type === 'nosql') && n.p.ram < n.p.dataset) push('warn', nm(n) + ' has less RAM than its working data set, so reads often go to disk.', 'dbram', n.id);
        if (fm === 'cache' && n.p.ram < n.p.dataset) push('info', nm(n) + ' cannot hold the whole hot data set, so its hit ratio drops.', 'cacheram', n.id);
      }
      if ((this.attack.ddos || this.attack.sqli || this.attack.brute) && !has('waf') && !has('rl') && !has('cdn')) push('warn', 'No WAF, rate limiter or CDN on the path: attack traffic goes straight to your servers.', 'nowaf');
      if (this.t > 3) {
        const lc = this.lastCrash;
        if (lc && lc.key && this.t - lc.t < 90) push('bad', lc.name + ' ' + lc.why + ' ' + Math.round(this.t - lc.t) + 's ago.', lc.key, lc.id);
        const M = this.M;
        if (this.attack.ddos && M.atkIn > 0 && M.atkBlocked / M.atkIn < 0.5) push('bad', Math.round((1 - M.atkBlocked / M.atkIn) * 100) + '% of the attack traffic reaches your servers.', 'ddos_open');
        if (M.off > 5 && M.to / M.off > 0.05) push('warn', Math.round(M.to / M.off * 100) + '% of users give up waiting (request timeouts).', 'timeout');
        for (const n of m.nodes) {
          const s = this.st(n), F2 = fam(n);
          if (F2 === 'client' || F2 === 'attacker') continue;
          if (s.down) push('bad', nm(n) + ' is down.', 'down', n.id);
          else if (s.health === 'bad') {
            if (F2 === 'db') push('bad', nm(n) + ' is the bottleneck: ' + pctS(s.util) + ' CPU, rejecting ' + pctS(1 - s.acc) + '. Add a cache or replicas, shard it, or add indexes.', 'db_sat', n.id);
            else if (F2 === 'compute') push('bad', nm(n) + ' is saturated (' + pctS(s.util) + ' CPU, rejecting ' + pctS(1 - s.acc) + '). Add instances/vCPU or enable autoscaling.', 'app_sat', n.id);
            else push('bad', nm(n) + ' is overloaded (' + pctS(s.util) + ' of capacity). Add instances or capacity.', 'overload', n.id);
          } else if (F2 === 'compute' && s.memPct > 0.85) push('warn', nm(n) + ' is using ' + pctS(s.memPct) + ' of its RAM and may be OOM-killed.', 'oom_risk', n.id);
          if (F2 === 'compute' && n.p.auto && s.pending.length && s.util > 1) push('warn', nm(n) + ' is overloaded while ' + s.pending.length + ' new instances are still starting.', 'scale_lag', n.id);
          if (F2 === 'cache' && !s.down && s.load > 10 && s.warm < 1) push('info', nm(n) + ' is cold (' + pctS(s.warm) + ' warmed up): the database takes the extra load meanwhile.', 'cold_cache', n.id);
          else if (F2 === 'cache' && s.load > 10 && s.hit < 0.5 && !s.down) push('warn', nm(n) + ' hit ratio is only ' + pctS(s.hit) + ': most reads fall through to the database.', 'cache_low', n.id);
          if (F2 === 'queue' && s.deliver > 0 && s.B > s.deliver * 10) push('warn', nm(n) + ' consumer lag is ' + fmtN(s.B) + ' messages. Add workers' + (n.type === 'kafka' ? ' (up to the partition count)' : '') + '.', 'queue_lag', n.id);
          if (F2 === 'queue' && s.B > 0 && s.deliver === 0 && s.load > 0) push('warn', nm(n) + ' has no running consumers. Messages are piling up.', 'queue_lag', n.id);
          if (F2 === 'rl' && s.legitPass < 0.99 && s.load > 0) push('warn', nm(n) + ' is rejecting ' + pctS(1 - s.legitPass) + ' of real users along with the attackers.', 'rl_collateral', n.id);
          if (F2 === 'lb' && n.type === 'lb' && !n.p.hc && s.load > 0 && this.kids(n).some(k => this.st(k).down && this.st(k).deadFor > 2)) push('bad', nm(n) + ' keeps sending traffic to a dead target because health checks are off.', 'no_hc', n.id);
        }
        if (this.leaked > 0) push('bad', 'SQL injection succeeded: about ' + fmtN(this.leaked) + ' records leaked. Add a WAF and parameterised queries.', 'sqli_leak');
        if (this.cracked >= 1) push('bad', Math.floor(this.cracked) + ' accounts compromised by brute force. Add rate limiting and lockout/MFA.', 'brute_crack');
        if (this.lost > 0) push('bad', 'Queue overflow: ' + fmtN(this.lost) + ' messages lost.', 'queue_loss');
      }
      const rank = { bad: 0, warn: 1, info: 2 };
      out.sort((a, b) => rank[a.sev] - rank[b.sev]);
      return out.slice(0, 10);
    }
  }
  root.Sim = Sim; root.fmtN = fmtN; root.simUtil = { Z, tot, clamp, nm, fam, pctS };
})(typeof window !== 'undefined' ? window : globalThis);
