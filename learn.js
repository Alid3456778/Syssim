'use strict';
/* Learning layer: failure explanations, cost model, back-of-envelope maths, challenge scenarios + test runner. */
(function (root) {
  const CAT = root.CAT, U = root.simUtil, fmtN = root.fmtN;

  /* ---------- failure explanations ---------- */
  const EXPLAIN = {
    spof: { t: 'Single point of failure', why: 'One copy of a component sits on the critical path. If it crashes, is upgraded or loses its host, every request fails, no matter how many servers are behind it.', fix: ['Run 2 or more instances of it (load balancers, gateways, app servers).', 'Put them in different availability zones so one data-centre problem cannot take both.', 'For databases use a standby with automatic failover.'], c: 'Availability = redundancy at every layer. A chain is only as strong as its single weakest link.' },
    exposed: { t: 'Servers exposed directly to users', why: 'With nothing in front, every user talks to one server. You cannot add or remove servers safely, cannot absorb floods, and cannot route around failures.', fix: ['Put a load balancer in front and register the servers behind it.', 'Add a WAF or API gateway for filtering and authentication.'], c: 'The load balancer is the front door of horizontal scaling.' },
    nocache: { t: 'Reads go straight to the database', why: 'Most apps are read-heavy, and many reads ask for the same data again and again. Without a cache the database repeats the same work for every request.', fix: ['Add Redis between the app and the database (cache-aside).', 'Keep the hot data set smaller than the cache RAM so the hit ratio stays high.', 'Use a CDN for static or public content.'], c: 'Caching trades a little memory and staleness for a large drop in database load.' },
    noreplica: { t: 'No read replica', why: 'A single database must serve all reads and writes, and its failure means a total outage. Reads cannot scale beyond one machine.', fix: ['Add a Read Replica and connect the primary database to it.', 'Enable standby failover on the primary.'], c: 'Replication gives read scalability and durability, at the cost of replication lag.' },
    sqli_open: { t: 'No protection against SQL injection', why: 'If user input is glued into queries, an attacker can rewrite the query and read or delete data.', fix: ['Turn on "Input validation / parameterised queries" on the app.', 'Put a WAF in front to block known attack patterns.'], c: 'Defence in depth: fix the code (parameterised queries) and filter at the edge (WAF).' },
    noindex: { t: 'Missing database indexes', why: 'Without an index the database scans the whole table for every lookup. Cost grows with table size, so queries get slower as data grows.', fix: ['Turn "Proper indexes" back on for the columns you filter or join by.', 'Remember indexes cost extra storage and slow writes slightly.'], c: 'Index = book index. Seek the page instead of reading every page.' },
    dbram: { t: 'Database RAM smaller than the working data set', why: 'The database keeps hot pages in memory. When they do not fit, reads go to disk, which is orders of magnitude slower.', fix: ['Increase RAM until it covers the working data set.', 'Shard the data so each shard fits in memory.', 'Cache hot reads in Redis.'], c: 'Memory vs disk latency is the biggest cliff in database performance.' },
    cacheram: { t: 'Cache smaller than the hot data set', why: 'The cache must evict entries to make room, so popular items keep getting dropped and reloaded. The hit ratio falls and the database sees more traffic.', fix: ['Add RAM or nodes to the cache.', 'Cache only what is actually hot, with sensible expiry.'], c: 'Hit ratio depends on cache size relative to the hot data set.' },
    nowaf: { t: 'No edge protection', why: 'Attack traffic travels the same path as real users and consumes the same capacity, so the app has to process every malicious request.', fix: ['Add a WAF to block malicious patterns.', 'Add a rate limiter with per-IP limits.', 'Put a CDN in front to absorb floods.'], c: 'Stop bad traffic as early and as cheaply as possible.' },
    loop: { t: 'Loop in the design', why: 'Requests going around a cycle never terminate in a real system without extra rules (TTLs, circuit breakers).', fix: ['Remove the connection that closes the loop.'], c: 'Most architectures are directed graphs from clients down to storage.' },
    down: { t: 'A component is down', why: 'A crash, restart or kill made this component unavailable. Everything that depends on it fails until it comes back, unless a redundant copy takes over.', fix: ['Run more than one instance so the others keep serving.', 'Enable health checks on the load balancer so dead targets are skipped.', 'Add failover (standby) for databases.'], c: 'Design for failure: assume every component will fail and ask what happens next.' },
    db_sat: { t: 'The database is the bottleneck', why: 'Requests arrive faster than the database can run queries, so queues and connection pools fill up. New requests are rejected or time out, and the app above it fails too.', fix: ['Add a cache so most reads never reach it.', 'Send reads to read replicas.', 'Add indexes, more vCPU/RAM, or shard the data.', 'Move non-urgent writes through a queue (write-behind).'], c: 'The database is usually the hardest tier to scale, so protect it first.' },
    app_sat: { t: 'App servers are saturated', why: 'Total CPU time needed per second is more than all instances can supply. A queue builds, latency grows, and once connections run out requests are rejected.', fix: ['Add instances or vCPUs (scale out is better than up).', 'Turn on autoscaling.', 'Reduce work per request with a cache or a faster code path.', 'Use a CDN so fewer requests reach the app.'], c: 'Capacity = cores divided by CPU time per request. Latency explodes as utilisation approaches 100%.' },
    overload: { t: 'A component is overloaded', why: 'It receives more traffic than its rated capacity, so it rejects the excess.', fix: ['Add instances or raise its capacity.', 'Spread traffic with a load balancer.'], c: 'Every component has a throughput limit. Find the first one you hit.' },
    oom_risk: { t: 'Close to running out of memory', why: 'Each in-flight request uses memory. Under load, requests wait longer and more of them are in flight at once, so memory rises until the OS kills the process.', fix: ['Add RAM per instance or more instances.', 'Lower the connection limit so excess requests are refused instead of piling up.', 'Fix slow dependencies: they keep requests in flight longer.'], c: 'Little\'s Law: requests in flight = arrival rate x time in system.' },
    oom: { t: 'Process killed for running out of memory (OOM)', why: 'Slow responses kept many requests in flight. Memory use passed the instance limit, so the process was killed and restarted, dropping every request in flight. After restart the backlog hits again, which can cause a crash loop.', fix: ['Increase RAM or add instances so each handles fewer in-flight requests.', 'Lower max connections so the server sheds load instead of dying.', 'Add autoscaling and a load balancer with health checks.'], c: 'An overloaded system that crashes is worse than one that politely rejects work.' },
    db_crash: { t: 'Database crashed under connection pressure', why: 'The connection pool stayed full for too long. Each connection uses memory, so the database ran out of resources and restarted. During the restart nothing can be read or written.', fix: ['Reduce load first: cache, replicas, queue for writes.', 'Add a connection pooler and sensible limits.', 'Enable standby failover to cut downtime.'], c: 'A saturated database fails slowly, then all at once.' },
    cache_low: { t: 'Low cache hit ratio', why: 'Most reads miss the cache and fall through to the database, so the cache adds latency without saving much load.', fix: ['Give the cache more RAM, or reduce the hot data set.', 'Check what you cache and for how long.'], c: 'A cache only helps when most requests hit it.' },
    cold_cache: { t: 'Cold cache after a restart', why: 'A freshly started cache is empty. Until it fills, every read misses and the database takes the full load (a "cache stampede"). The database can fail exactly when you restart the cache.', fix: ['Warm the cache before sending traffic.', 'Run cache replicas so a restart is never fully cold.', 'Size the database to survive a cold cache.'], c: 'Never size the database assuming a perfect cache hit ratio.' },
    queue_lag: { t: 'Consumers cannot keep up', why: 'Messages arrive faster than workers process them, so the backlog (lag) grows. Delay rises, and if it keeps growing the queue eventually fills.', fix: ['Add workers (Kafka: no more consumers than partitions).', 'Add partitions to raise the parallelism limit.', 'Make each job cheaper.'], c: 'Queues absorb bursts, not sustained overload.' },
    queue_loss: { t: 'Messages lost on queue overflow', why: 'The queue hit its size limit. Producers either block or messages are dropped.', fix: ['Add consumers so the backlog drains.', 'Raise retention or queue length, but only as a buffer.', 'Apply back-pressure to producers.'], c: 'Every queue must have a plan for when it is full.' },
    sqli_leak: { t: 'SQL injection succeeded', why: 'Malicious queries reached the database. Without parameterised queries the attacker\'s input became part of the SQL and exposed rows.', fix: ['Turn on input validation / parameterised queries on every app.', 'Add a WAF with SQL injection rules.', 'Give the database user minimal privileges.'], c: 'Injection is fixed in code; the WAF is only a safety net.' },
    brute_crack: { t: 'Accounts compromised by brute force', why: 'Attackers guessed passwords at high speed. Every attempt costs you CPU and each has a small chance to succeed.', fix: ['Add a rate limiter with per-IP limits.', 'Turn on login lockout and MFA.', 'Hash passwords with a slow algorithm (the simulator already makes logins expensive).'], c: 'Limit guesses and add a second factor.' },
    ddos_open: { t: 'Attack traffic reaches your servers', why: 'Application-layer floods look like normal requests, so they pass through unless something filters them. Your servers spend capacity on them and real users suffer.', fix: ['Put a CDN in front to absorb the flood.', 'Add per-IP rate limiting and WAF rules.', 'Enable autoscaling as a last line of defence (it costs money).'], c: 'You cannot out-scale an attacker cheaply, so filter at the edge.' },
    timeout: { t: 'Users give up waiting', why: 'Latency passed what clients tolerate. Those requests count as failures even if the server eventually answers, and it still wastes server work.', fix: ['Remove the bottleneck that adds the queue wait.', 'Add caching to cut latency.', 'Shed load early instead of making everyone wait.'], c: 'Latency is part of availability. A site that answers in 30 s is down.' },
    rl_collateral: { t: 'Rate limiter blocking real users', why: 'The global limit is lower than total traffic, so real users are rejected along with attackers.', fix: ['Raise the global limit to above normal peak traffic.', 'Rely on per-IP limiting to catch abusers.'], c: 'Limits must be set from measured peak traffic, with headroom.' },
    no_hc: { t: 'Load balancer sends traffic to dead servers', why: 'Without health checks the balancer cannot tell a target is down, so its share of requests fails until you notice.', fix: ['Turn on health checks on the load balancer.', 'Use least connections so busy targets get fewer requests.'], c: 'A load balancer without health checks balances failures too.' },
    scale_lag: { t: 'Autoscaling is too slow for this spike', why: 'New instances take time to start. Until they are ready the existing ones are overloaded, so a sudden spike can break the system before scaling helps.', fix: ['Raise the minimum instances before known events.', 'Lower the CPU target so scaling starts earlier.', 'Buffer spikes with a queue or CDN.'], c: 'Autoscaling handles growth, not instant spikes.' }
  };

  /* ---------- cost model (rough monthly on-demand prices) ---------- */
  function cost(model, users) {
    const cl = model.nodes.filter(n => n.type === 'client'), rpm = cl.length ? cl.reduce((a, n) => a + n.p.reqMin, 0) / cl.length : 6;
    const rps = (users || 0) * rpm / 60, items = []; let total = 0;
    for (const n of model.nodes) {
      const p = n.p; let c = 0;
      switch (n.type) {
        case 'server': case 'docker': case 'k8s': c = (p.auto ? Math.max(p.inst, p.amin) : p.inst) * (p.vcpu * 28 + p.ram * 4); break;
        case 'worker': c = (p.auto ? Math.max(p.inst, p.amin) : p.inst) * p.vcpu * 28; break;
        case 'fn': c = rps * 2.592 * 0.2 + rps * 2.592e6 * (p.dur / 1000) * 0.25 * 0.0000167; break;
        case 'lb': c = p.inst * 25; break;
        case 'gateway': c = p.inst * 35; break;
        case 'waf': c = p.inst * 30; break;
        case 'rl': c = 10; break;
        case 'dns': c = 2; break;
        case 'cdn': c = 20 + rps * (p.hit / 100) * 2.592 * 1.05; break;
        case 'sql': case 'nosql': c = p.shards * (p.vcpu * 45 + p.ram * 5) * (p.fo ? 1.8 : 1); break;
        case 'replica': c = p.count * (p.vcpu * 45 + p.ram * 5); break;
        case 'cache': c = p.inst * (p.ram * 14 + 15); break;
        case 'kafka': c = p.brokers * 180; break;
        case 'queue': c = p.inst * 30; break;
        case 'storage': c = 25; break;
      }
      if (c > 0) { items.push({ name: n.p.name || CAT[n.type].label, usd: c }); total += c; }
    }
    return { total, items };
  }
  const usd = v => '$' + Math.round(v).toLocaleString('en-US');

  /* ---------- back-of-envelope ---------- */
  const EST_DEF = { dau: 1000000, rpu: 20, read: 90, peak: 3, online: 5, respKB: 20, recKB: 2, years: 3, repl: 3 };
  function appUnit(model) {
    const c = model.nodes.find(n => CAT[n.type].fam === 'compute');
    return c ? c.p.vcpu / (c.p.cpu / 1000) : 2 / 0.012;
  }
  function designCapacity(model) {
    let app = 0, dbW = 0, dbR = 0, cdnHit = 0, cacheHit = 0;
    for (const n of model.nodes) {
      const p = n.p, F = CAT[n.type].fam;
      if (F === 'compute') app += (p.auto ? Math.max(p.inst, p.amin) : p.inst) * p.vcpu / (p.cpu / 1000);
      else if (F === 'fn') app += p.conc / (p.dur / 1000);
      else if (n.type === 'sql' || n.type === 'nosql') { const sk = p.shards > 1 ? 1 + p.skew / 100 : 1, cores = p.shards * p.vcpu / sk; dbW += cores / (p.wr / 1000); dbR += cores / (p.rd / 1000); }
      else if (n.type === 'replica') dbR += p.count * p.vcpu / (p.rd / 1000);
      else if (n.type === 'cdn') cdnHit = Math.max(cdnHit, p.hit / 100);
      else if (n.type === 'cache') cacheHit = Math.max(cacheHit, p.hit / 100 * Math.pow(Math.min(1, p.ram / p.dataset), 0.7));
    }
    return { app, dbW, dbR, cdnHit, cacheHit };
  }
  function estimate(i, model) {
    const daily = i.dau * i.rpu, avg = daily / 86400, peak = avg * i.peak, rd = peak * i.read / 100, wr = peak - rd;
    const writesDay = daily * (1 - i.read / 100), storYear = writesDay * 365 * i.recKB / 1e9;
    const per = appUnit(model) * 0.7, servers = Math.ceil(peak / per * 1.3) + 1;
    const cap = designCapacity(model), appNeed = peak * (1 - cap.cdnHit), dbRNeed = rd * (1 - cap.cdnHit) * (1 - cap.cacheHit), dbWNeed = wr;
    return {
      avg, peak, rd, wr, bw: peak * i.respKB / 1024, storYear, storTotal: storYear * i.years * i.repl,
      cacheGB: daily * (i.read / 100) * i.respKB * 0.2 / 1e6, servers, concurrent: Math.round(i.dau * i.online / 100), perServer: per,
      cap, appNeed, dbRNeed, dbWNeed
    };
  }

  /* ---------- challenges ---------- */
  const CHALLENGES = [
    { id: 'launch', title: 'Launch day', level: 'Beginner', start: 'starter', users: 5000, client: {}, duration: 90, script: [],
      brief: 'Your startup just launched and 5,000 people are online. One small server will not cope. Keep the site fast and available without overspending.',
      checks: [{ k: 'avail', from: 30, to: 90, min: 0.99, label: 'At least 99% of requests succeed' }, { k: 'p95', from: 30, to: 90, max: 500, label: 'p95 latency under 500 ms' }, { k: 'budget', max: 1500, label: 'Monthly cost under $1,500' }] },
    { id: 'shortener', title: 'URL shortener', level: 'Beginner', start: 'starter', users: 100000, client: { readPct: 98, reqMin: 1.5 }, duration: 100, script: [],
      brief: '100,000 users, 98% of requests are lookups of existing links. Think about what is cheap to serve and what is expensive.',
      checks: [{ k: 'avail', from: 40, to: 100, min: 0.995, label: '99.5% of requests succeed' }, { k: 'p95', from: 40, to: 100, max: 300, label: 'p95 latency under 300 ms' }, { k: 'budget', max: 4000, label: 'Monthly cost under $4,000' }] },
    { id: 'blackfriday', title: 'Black Friday', level: 'Intermediate', start: 'three', users: 30000, client: {}, duration: 120, script: [{ at: 75, killInst: true, secs: 40 }],
      brief: '30,000 shoppers, and at 75 s one app instance will be killed. The site must stay up and have no single point of failure.',
      checks: [{ k: 'avail', from: 40, to: 70, min: 0.99, label: '99% of requests succeed under peak load' }, { k: 'p95', from: 40, to: 70, max: 800, label: 'p95 latency under 800 ms' }, { k: 'avail', from: 78, to: 115, min: 0.97, label: 'Survives losing one app instance (97%)' }, { k: 'spof', label: 'No single point of failure' }, { k: 'budget', max: 10000, label: 'Monthly cost under $10,000' }] },
    { id: 'attack', title: 'Under attack', level: 'Intermediate', start: 'three', users: 10000, client: {}, duration: 110,
      script: [{ at: 30, attack: 'ddos', rps: 20000, until: 105 }, { at: 40, attack: 'sqli', rps: 300, until: 105 }, { at: 50, attack: 'brute', rps: 2000, until: 105 }],
      brief: 'At 30 s a DDoS starts, then SQL injection, then brute-force logins. Real users must stay served and nothing may leak.',
      checks: [{ k: 'avail', from: 55, to: 105, min: 0.98, label: '98% of real requests succeed during the attack' }, { k: 'p95', from: 55, to: 105, max: 1000, label: 'p95 latency under 1 s' }, { k: 'noLeak', label: 'No records leaked' }, { k: 'noCrack', label: 'No accounts compromised' }] },
    { id: 'pipeline', title: 'Flash sale orders', level: 'Advanced', start: 'three', users: 10000, client: { readPct: 30, reqMin: 3 }, duration: 120,
      script: [{ at: 40, users: 40000 }, { at: 75, users: 10000 }],
      brief: 'Most requests are writes (orders). At 40 s traffic quadruples for 35 seconds. No order may be lost, and the database must not melt down.',
      checks: [{ k: 'avail', from: 45, to: 120, min: 0.99, label: '99% of requests succeed, including the spike' }, { k: 'p95', from: 45, to: 120, max: 1000, label: 'p95 latency under 1 s' }, { k: 'dbSafe', label: 'Database never above capacity' }, { k: 'noLoss', label: 'No messages lost' }] }
  ];

  function spofList(model) {
    const out = [];
    for (const n of model.nodes) {
      const p = n.p, nm = n.p.name || CAT[n.type].label;
      if ((n.type === 'lb' || n.type === 'gateway' || n.type === 'waf') && p.inst < 2) out.push(nm);
      else if (CAT[n.type].fam === 'compute' && p.inst < 2 && !p.auto) out.push(nm);
      else if ((n.type === 'sql' || n.type === 'nosql') && !p.fo && p.shards < 2) out.push(nm);
    }
    return out;
  }
  function ensureAttacker(m, type, rps) {
    if (m.nodes.some(n => n.type === 'attacker' && n.p.atk === type)) { m.nodes.filter(n => n.type === 'attacker' && n.p.atk === type).forEach(n => { n.p.rps = rps; }); return; }
    const c = m.nodes.find(n => n.type === 'client'); if (!c) return;
    const a = { id: 'atk_' + type, type: 'attacker', x: 0, y: 0, p: Object.assign({}, CAT.attacker.def, { atk: type, rps }) }; m.nodes.push(a);
    for (const e of m.edges.filter(x => x.a === c.id)) m.edges.push({ id: 'ea_' + type + e.id, a: a.id, b: e.b });
  }
  function runChallenge(ch, model) {
    const m = JSON.parse(JSON.stringify({ nodes: model.nodes, edges: model.edges }));
    for (const n of m.nodes) if (n.type === 'client') Object.assign(n.p, ch.client || {});
    const script = ch.script.map(a => Object.assign({}, a)); script.filter(a => a.attack).forEach(a => ensureAttacker(m, a.attack, a.rps));
    const sim = new Sim(m); sim.users = ch.users; const samples = []; let worst = null;
    for (let i = 0; i < ch.duration * 10; i++) {
      const t = i / 10;
      for (const a of script) {
        if (a.attack && !a.on && t >= a.at) { a.on = true; sim.attack[a.attack] = true; }
        if (a.attack && a.on && !a.off && t >= a.until) { a.off = true; sim.attack[a.attack] = false; }
        if (a.killInst && !a.done && t >= a.at) { a.done = true; for (const n of m.nodes) if (CAT[n.type].fam === 'compute' && n.p.inst >= 2) sim.killInstance(n, a.secs || 40); }
        if (a.users && !a.done && t >= a.at) { a.done = true; sim.users = a.users; }
      }
      sim.step(0.1);
      if (i % 10 === 9) {
        const M = sim.M; let dbMax = 0;
        for (const n of m.nodes) if (CAT[n.type].fam === 'db') dbMax = Math.max(dbMax, sim.st(n).util);
        const avail = M.off > 1 ? M.ok / M.off : 1; samples.push({ t: t + 1, avail, p95: M.p95 * 1000, dbMax, ok: M.ok, off: M.off });
        if (t > 25 && (!worst || avail < worst.avail)) worst = { avail, items: sim.review().filter(x => x.sev === 'bad' && x.key) };
      }
    }
    const win = (a, b) => samples.filter(s => s.t >= a && s.t < b), results = [], budget = cost(m, ch.users);
    for (const c of ch.checks) {
      let pass = true, detail = '';
      if (c.k === 'avail') { const w = win(c.from, c.to), v = Math.min(...w.map(s => s.avail)); pass = v >= c.min; detail = 'lowest ' + (v * 100).toFixed(1) + '%'; }
      else if (c.k === 'p95') { const w = win(c.from, c.to), v = Math.max(...w.map(s => s.p95)); pass = v <= c.max; detail = 'worst ' + Math.round(v) + ' ms'; }
      else if (c.k === 'budget') { pass = budget.total <= c.max; detail = usd(budget.total) + ' / month'; }
      else if (c.k === 'spof') { const l = spofList(m); pass = l.length === 0; detail = l.length ? 'single: ' + l.slice(0, 3).join(', ') : 'all tiers redundant'; }
      else if (c.k === 'noLeak') { pass = sim.leaked === 0; detail = pass ? 'nothing leaked' : fmtN(sim.leaked) + ' records leaked'; }
      else if (c.k === 'noCrack') { pass = sim.cracked < 1; detail = pass ? 'no accounts cracked' : Math.floor(sim.cracked) + ' accounts cracked'; }
      else if (c.k === 'noLoss') { pass = sim.lost === 0; detail = pass ? 'no messages lost' : fmtN(sim.lost) + ' messages lost'; }
      else if (c.k === 'dbSafe') { const v = Math.max(...samples.map(s => s.dbMax)); pass = v <= 1.05; detail = 'peak ' + Math.round(v * 100) + '% of capacity'; }
      results.push({ label: c.label, pass, detail });
    }
    return { results, pass: results.every(r => r.pass), worst: worst ? worst.items.slice(0, 2) : [], budget, samples };
  }

  root.Learn = { EXPLAIN, cost, usd, EST_DEF, estimate, designCapacity, CHALLENGES, runChallenge, spofList };
})(typeof window !== 'undefined' ? window : globalThis);
