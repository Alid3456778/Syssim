'use strict';
/* Component catalog: labels, icons, property schemas and realistic defaults. */
(function (root) {
  const N = (k, l, min, max, step, u, o) => Object.assign({ k, l, t: 'num', min, max, step: step || 1, u: u || '' }, o || {});
  const B = (k, l, o) => Object.assign({ k, l, t: 'bool' }, o || {});
  const S = (k, l, opts) => ({ k, l, t: 'sel', o: opts });

  const computeProps = [
    N('inst', 'Instances', 1, 500),
    N('vcpu', 'vCPU per instance', 0.25, 64, 0.25),
    N('ram', 'RAM per instance', 0.25, 512, 0.25, 'GB'),
    N('cpu', 'CPU time per request', 0.5, 500, 0.5, 'ms'),
    B('auto', 'Autoscaling'),
    N('amin', 'Min instances', 1, 500, 1, '', { if: 'auto' }),
    N('amax', 'Max instances', 1, 500, 1, '', { if: 'auto' }),
    N('target', 'CPU target', 20, 95, 5, '%', { if: 'auto' }),
    B('validate', 'Input validation / parameterised queries'),
    B('lockout', 'Login lockout + MFA'),
    N('conn', 'Max connections / instance', 10, 20000, 10, '', { adv: 1 }),
    N('mpr', 'Memory per in-flight request', 0.1, 100, 0.1, 'MB', { adv: 1 }),
    N('boot', 'Start-up time', 1, 300, 1, 's', { adv: 1 }),
    N('restart', 'Crash restart time', 1, 300, 1, 's', { adv: 1 }),
    B('rr', 'Read from replicas', { adv: 1 }),
    N('media', 'Reads served from object storage', 0, 100, 5, '%', { adv: 1 }),
    N('pub', 'Writes published to queue', 0, 100, 10, '%', { adv: 1 }),
    N('async', 'Writes via queue only (write-behind)', 0, 100, 10, '%', { adv: 1 })
  ];
  const appDef = { inst: 3, vcpu: 2, ram: 4, cpu: 12, auto: false, amin: 2, amax: 12, target: 70, validate: false, lockout: false, conn: 400, mpr: 3, boot: 60, restart: 25, rr: true, media: 15, pub: 100, async: 0 };

  const CAT = {
    client: {
      label: 'Users', cat: 'Clients', fam: 'client', color: '#94a3b8', noIn: 1,
      icon: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
      d: 'Real users sending requests. Total concurrent users come from the traffic slider below.',
      props: [N('reqMin', 'Requests per user per minute', 0.5, 120, 0.5), N('readPct', 'Reads (rest are writes)', 0, 100, 5, '%'), N('timeout', 'Client timeout', 0.5, 30, 0.5, 's')],
      def: { reqMin: 6, readPct: 80, timeout: 3 }
    },
    attacker: {
      label: 'Attacker', cat: 'Clients', fam: 'attacker', color: '#f87171', noIn: 1,
      icon: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
      d: 'Hostile traffic source. Switch it on with the DDoS, SQL injection or Brute force buttons.',
      props: [S('atk', 'Attack type', [['ddos', 'DDoS (HTTP flood)'], ['sqli', 'SQL injection'], ['brute', 'Brute-force logins']]), N('rps', 'Attack rate', 1, 2000000, 100, 'req/s')],
      def: { atk: 'ddos', rps: 20000 }
    },
    dns: {
      label: 'DNS', cat: 'Network', fam: 'dns', color: '#60a5fa',
      icon: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
      d: 'Resolves the domain. Splits traffic across its targets (round-robin DNS) but cannot detect failures quickly.',
      props: [N('lat', 'Lookup latency', 1, 500, 1, 'ms')], def: { lat: 10 }
    },
    cdn: {
      label: 'CDN', cat: 'Network', fam: 'cdn', color: '#60a5fa',
      icon: '<path d="M7 18a4 4 0 010-8 5 5 0 019.6-1A4.5 4.5 0 0117 18z"/>',
      d: 'Edge cache for static content. Serves hits itself and absorbs most HTTP floods.',
      props: [N('hit', 'Cache hit ratio (reads)', 0, 100, 5, '%'), N('cap', 'Capacity', 1000, 5000000, 1000, 'req/s'), N('lat', 'Edge latency', 1, 500, 1, 'ms')],
      def: { hit: 70, cap: 200000, lat: 20 }
    },
    lb: {
      label: 'Load Balancer', cat: 'Network', fam: 'lb', color: '#60a5fa',
      icon: '<circle cx="5" cy="12" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="19" cy="19" r="2"/><path d="M7 12h3l7-6M10 12l7 6"/>',
      d: 'Spreads requests across servers. A single load balancer is itself a single point of failure.',
      props: [N('inst', 'Instances', 1, 20), S('algo', 'Algorithm', [['round_robin', 'Round robin'], ['least_conn', 'Weighted / least connections']]), B('hc', 'Health checks'), N('cap', 'Capacity per instance', 500, 1000000, 500, 'req/s'), N('lat', 'Added latency', 0.1, 100, 0.1, 'ms')],
      def: { inst: 1, algo: 'round_robin', hc: true, cap: 25000, lat: 1 }
    },
    gateway: {
      label: 'API Gateway', cat: 'Network', fam: 'lb', color: '#60a5fa',
      icon: '<path d="M4 20V8l8-5 8 5v12z"/><path d="M9 20v-6h6v6"/>',
      d: 'Single entry point: auth, routing and throttling. Routes only to healthy targets.',
      props: [N('inst', 'Instances', 1, 50), N('cap', 'Capacity per instance', 500, 500000, 500, 'req/s'), N('lat', 'Added latency', 0.5, 200, 0.5, 'ms')],
      def: { inst: 2, cap: 8000, lat: 6 }
    },
    waf: {
      label: 'WAF / Firewall', cat: 'Network', fam: 'waf', color: '#60a5fa',
      icon: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
      d: 'Filters malicious requests (SQL injection, floods, bad bots). Slightly blocks some legitimate traffic.',
      props: [N('block', 'Rule effectiveness', 0, 100, 5, '%'), N('inst', 'Instances', 1, 20), N('cap', 'Capacity per instance', 1000, 1000000, 1000, 'req/s'), N('lat', 'Added latency', 0.1, 100, 0.1, 'ms')],
      def: { block: 90, inst: 1, cap: 30000, lat: 2 }
    },
    rl: {
      label: 'Rate Limiter', cat: 'Network', fam: 'rl', color: '#60a5fa',
      icon: '<path d="M4 17a8 8 0 1116 0"/><path d="M12 17l4-5"/>',
      d: 'Caps request volume. Per-IP mode stops floods and brute force; the global cap also rejects real users beyond the limit.',
      props: [N('max', 'Global limit', 100, 5000000, 100, 'req/s'), B('perip', 'Per-IP limiting'), N('lat', 'Added latency', 0.1, 50, 0.1, 'ms')],
      def: { max: 15000, perip: true, lat: 1 }
    },
    server: {
      label: 'App Server', cat: 'Compute', fam: 'compute', color: '#2dd4bf', base: 500,
      icon: '<rect x="3" y="4" width="18" height="6" rx="1.5"/><rect x="3" y="14" width="18" height="6" rx="1.5"/><path d="M7 7h.01M7 17h.01"/>',
      d: 'Backend application on VMs. CPU limits throughput, RAM limits concurrent requests; too little RAM means crash.',
      props: computeProps, def: Object.assign({}, appDef)
    },
    docker: {
      label: 'Docker', cat: 'Compute', fam: 'compute', color: '#2dd4bf', base: 120,
      icon: '<rect x="3" y="11" width="18" height="8" rx="1"/><path d="M6 11V8h3v3M10 11V8h3v3M14 11V8h3v3M10 8V5h3v3"/>',
      d: 'Containers with hard CPU/RAM limits. Restart very fast after an OOM kill, but you scale replicas yourself.',
      props: computeProps, def: Object.assign({}, appDef, { vcpu: 1, ram: 1, conn: 300, boot: 5, restart: 3 })
    },
    k8s: {
      label: 'Kubernetes', cat: 'Compute', fam: 'compute', color: '#2dd4bf', base: 150,
      icon: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2.5"/><path d="M12 3v6.5M12 14.5V21M4.2 7.5l5.6 3.2M14.2 13.3l5.6 3.2M4.2 16.5l5.6-3.2M14.2 10.7l5.6-3.2"/>',
      d: 'Pods with autoscaling (HPA). Scales out when CPU passes the target, but new pods need time to start.',
      props: computeProps, def: Object.assign({}, appDef, { vcpu: 1, ram: 2, conn: 300, auto: true, amin: 2, amax: 20, boot: 20, restart: 8 })
    },
    fn: {
      label: 'Serverless', cat: 'Compute', fam: 'fn', color: '#2dd4bf',
      icon: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
      d: 'Functions that scale per request up to a concurrency limit. Cold starts add latency; excess is throttled.',
      props: [N('conc', 'Concurrency limit', 1, 100000, 10), N('dur', 'Execution time', 1, 5000, 1, 'ms'), N('coldPct', 'Cold-start share', 0, 100, 1, '%'), N('cold', 'Cold-start time', 10, 5000, 10, 'ms'), B('validate', 'Input validation / parameterised queries'), B('lockout', 'Login lockout + MFA'), B('rr', 'Read from replicas', { adv: 1 }), N('media', 'Reads served from object storage', 0, 100, 5, '%', { adv: 1 }), N('pub', 'Writes published to queue', 0, 100, 10, '%', { adv: 1 }), N('async', 'Writes via queue only (write-behind)', 0, 100, 10, '%', { adv: 1 })],
      def: { conc: 1000, dur: 120, coldPct: 5, cold: 400, validate: false, lockout: false, rr: true, media: 15, pub: 100, async: 0 }
    },
    worker: {
      label: 'Worker', cat: 'Compute', fam: 'worker', color: '#2dd4bf',
      icon: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
      d: 'Background job consumer. Pulls messages from a queue/Kafka and writes results to the database.',
      props: [N('inst', 'Instances', 1, 500), N('vcpu', 'vCPU per instance', 0.25, 64, 0.25), N('job', 'CPU time per job', 1, 5000, 1, 'ms'), N('dbw', 'DB writes per job', 0, 10, 1), B('auto', 'Autoscaling'), N('amin', 'Min instances', 1, 500, 1, '', { if: 'auto' }), N('amax', 'Max instances', 1, 500, 1, '', { if: 'auto' }), N('target', 'CPU target', 20, 95, 5, '%', { if: 'auto' }), N('boot', 'Start-up time', 1, 300, 1, 's', { adv: 1 }), N('restart', 'Crash restart time', 1, 300, 1, 's', { adv: 1 })],
      def: { inst: 2, vcpu: 1, job: 40, dbw: 1, auto: false, amin: 1, amax: 40, target: 70, boot: 30, restart: 20 }
    },
    sql: {
      label: 'SQL Database', cat: 'Data', fam: 'db', color: '#a78bfa',
      icon: '<ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/>',
      d: 'Relational database (PostgreSQL/MySQL). Limited by CPU, RAM vs data size, and the connection pool.',
      props: [N('shards', 'Shards', 1, 64), N('vcpu', 'vCPU per shard', 0.5, 128, 0.5), N('ram', 'RAM per shard', 0.5, 2048, 0.5, 'GB'), N('dataset', 'Working data set', 0.1, 10000, 0.5, 'GB'), N('rd', 'Read query time', 0.1, 500, 0.1, 'ms'), N('wr', 'Write query time', 0.1, 500, 0.1, 'ms'), N('conn', 'Max connections / shard', 10, 20000, 10), N('skew', 'Hot-shard skew', 0, 300, 10, '%', { adv: 1 }), B('indexed', 'Proper indexes', { adv: 1 }), B('fo', 'Standby failover', { adv: 1 }), N('restart', 'Crash restart time', 1, 600, 1, 's', { adv: 1 })],
      def: { shards: 1, vcpu: 4, ram: 16, dataset: 10, rd: 4, wr: 12, conn: 200, skew: 30, indexed: true, fo: false, restart: 45 }
    },
    nosql: {
      label: 'NoSQL Database', cat: 'Data', fam: 'db', color: '#a78bfa',
      icon: '<path d="M5 4h14v4H5zM5 10h14v4H5zM5 16h14v4H5z"/>',
      d: 'Sharded key-value / document store (Cassandra, DynamoDB, MongoDB). Scales writes by adding shards.',
      props: [N('shards', 'Shards', 1, 64), N('vcpu', 'vCPU per shard', 0.5, 128, 0.5), N('ram', 'RAM per shard', 0.5, 2048, 0.5, 'GB'), N('dataset', 'Working data set', 0.1, 10000, 0.5, 'GB'), N('rd', 'Read query time', 0.1, 500, 0.1, 'ms'), N('wr', 'Write query time', 0.1, 500, 0.1, 'ms'), N('conn', 'Max connections / shard', 10, 20000, 10), N('skew', 'Hot-shard skew', 0, 300, 10, '%', { adv: 1 }), B('fo', 'Standby failover', { adv: 1 }), N('restart', 'Crash restart time', 1, 600, 1, 's', { adv: 1 })],
      def: { shards: 3, vcpu: 4, ram: 16, dataset: 20, rd: 2, wr: 3, conn: 500, skew: 30, indexed: true, fo: false, restart: 30 }
    },
    replica: {
      label: 'Read Replica', cat: 'Data', fam: 'db', color: '#a78bfa', noOut: 1,
      icon: '<ellipse cx="9" cy="7" rx="6" ry="2.5"/><path d="M3 7v8c0 1.4 2.7 2.5 6 2.5s6-1.1 6-2.5V7"/><path d="M15 12c3 .2 6 1 6 2.4V19c0 1.2-2.5 2.2-5.5 2.2"/>',
      d: 'Copies of the primary that serve reads only. Connect the primary database to it; apps then read from replicas.',
      props: [N('count', 'Replicas', 1, 32), N('vcpu', 'vCPU per replica', 0.5, 128, 0.5), N('ram', 'RAM per replica', 0.5, 2048, 0.5, 'GB'), N('dataset', 'Working data set', 0.1, 10000, 0.5, 'GB'), N('rd', 'Read query time', 0.1, 500, 0.1, 'ms'), N('conn', 'Max connections / replica', 10, 20000, 10), N('restart', 'Crash restart time', 1, 600, 1, 's', { adv: 1 })],
      def: { count: 2, vcpu: 4, ram: 16, dataset: 10, rd: 4, conn: 200, restart: 45 }
    },
    cache: {
      label: 'Redis Cache', cat: 'Data', fam: 'cache', color: '#a78bfa', noOut: 1,
      icon: '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M13 6l-4 7h4l-1 5 4-7h-4z"/>',
      d: 'In-memory cache. Hits skip the database. Too little RAM lowers the hit rate; a restart starts cold.',
      props: [N('inst', 'Nodes', 1, 64), N('ram', 'RAM per node', 0.25, 512, 0.25, 'GB'), N('dataset', 'Hot data set', 0.1, 5000, 0.1, 'GB'), N('hit', 'Hit ratio with enough RAM', 0, 100, 1, '%'), N('cap', 'Throughput per node', 1000, 1000000, 1000, 'ops/s'), N('lat', 'Latency', 0.1, 50, 0.1, 'ms'), N('restart', 'Crash restart time', 1, 300, 1, 's', { adv: 1 })],
      def: { inst: 1, ram: 4, dataset: 6, hit: 85, cap: 100000, lat: 0.5, restart: 15 }
    },
    kafka: {
      label: 'Kafka', cat: 'Messaging', fam: 'queue', color: '#f472b6',
      icon: '<path d="M3 7h14M3 12h18M3 17h14"/><path d="M17 4l3 3-3 3"/>',
      d: 'Durable event log. Absorbs spikes as backlog (lag). Consumers cannot exceed the partition count.',
      props: [N('brokers', 'Brokers', 1, 50), N('part', 'Partitions', 1, 1000), N('cap', 'Throughput per broker', 1000, 1000000, 1000, 'msg/s'), N('max', 'Retention capacity', 0.1, 1000, 0.5, 'M msgs'), N('lat', 'Publish latency', 1, 500, 1, 'ms')],
      def: { brokers: 3, part: 12, cap: 40000, max: 5, lat: 5 }
    },
    queue: {
      label: 'Message Queue', cat: 'Messaging', fam: 'queue', color: '#f472b6',
      icon: '<rect x="2" y="8" width="5" height="8" rx="1"/><rect x="9.5" y="8" width="5" height="8" rx="1"/><rect x="17" y="8" width="5" height="8" rx="1"/>',
      d: 'Work queue (RabbitMQ/SQS). Smooths bursts; if it fills up, new messages are lost.',
      props: [N('inst', 'Nodes', 1, 20), N('cap', 'Throughput per node', 500, 500000, 500, 'msg/s'), N('max', 'Max queue length', 1, 100000, 10, 'k msgs'), N('lat', 'Publish latency', 1, 500, 1, 'ms')],
      def: { inst: 1, cap: 15000, max: 100, lat: 3 }
    },
    storage: {
      label: 'Object Storage', cat: 'Storage', fam: 'storage', color: '#a3e635', noOut: 1,
      icon: '<path d="M5 7c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3z"/><path d="M5 7l2 13h10l2-13"/>',
      d: 'S3-style blob storage for images and files. Very durable, higher latency. Used by servers for media reads.',
      props: [N('cap', 'Capacity', 100, 1000000, 100, 'req/s'), N('lat', 'Latency', 1, 1000, 1, 'ms')],
      def: { cap: 20000, lat: 40 }
    }
  };
  const IMG = { client: 'users', attacker: 'attacker', dns: 'dns', cdn: 'cdn', lb: 'load-balancer', gateway: 'api-gateway', waf: 'waf', rl: 'rate-limiter', server: 'app-server', docker: 'docker', k8s: 'kubernetes', fn: 'serverless', worker: 'worker', sql: 'sql-database', nosql: 'nosql-database', replica: 'read-replica', cache: 'redis', kafka: 'kafka', queue: 'message-queue', storage: 'object-storage' };
  for (const t in IMG) CAT[t].img = IMG[t];
  CAT.order = ['client', 'attacker', 'dns', 'cdn', 'lb', 'gateway', 'waf', 'rl', 'server', 'docker', 'k8s', 'fn', 'worker', 'sql', 'nosql', 'replica', 'cache', 'kafka', 'queue', 'storage'];
  root.CAT = CAT;
})(typeof window !== 'undefined' ? window : globalThis);
