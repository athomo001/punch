// Punch — Copyright (C) 2026 Athan Espinoza
// SPDX-License-Identifier: AGPL-3.0-or-later (GNU AGPL v3, ver LICENSE)
// Glosario técnico de Punch (modo "Técnico"): términos de informática que NO se traducen.
// Cómo funciona: antes de mandar el texto a Google, cada término se envuelve en <span translate="no">,
// y Google lo deja tal cual (probado: "Run the playbook" -> "Ejecute el playbook", no "libro de jugadas").
// Para agregar palabras sin tocar código: popup de Punch -> "Mis términos".
self.PunchGlossary = (() => {
  // ---------- Jerga técnica (sin distinguir mayúsculas; acepta plural con -s/-es y "a b" = "a-b") ----------
  const TERMS = [
    // DevOps, desarrollo y Git
    'playbook', 'runbook', 'pipeline', 'data pipeline', 'CI/CD pipeline', 'commit', 'pull request', 'merge request',
    'rebase', 'cherry-pick', 'checkout', 'fork', 'hotfix', 'bugfix', 'bug', 'bug bounty', 'rollback', 'rollout',
    'canary', 'canary release', 'canary deployment', 'blue-green deployment', 'feature flag', 'staging',
    'sprint', 'backlog', 'stand-up', 'standup', 'scrum', 'kanban', 'stakeholder', 'post-mortem', 'postmortem',
    'onboarding', 'offboarding', 'framework', 'backend', 'back-end', 'frontend', 'front-end', 'full stack',
    'fullstack', 'middleware', 'firmware', 'plugin', 'plug-in', 'script', 'scripting', 'runtime', 'debugger',
    'breakpoint', 'linter', 'parser', 'parsing', 'array', 'callback', 'webhook', 'endpoint', 'payload', 'token',
    'cookie', 'namespace', 'wildcard', 'regex', 'mock', 'mocking', 'stub', 'smoke test', 'toolchain',
    'tech stack', 'build pipeline', 'notebook', 'hackathon', 'cheat sheet', 'walkthrough', 'hands-on', 'know-how',
    'layout', 'responsive', 'widget', 'tooltip', 'pop-up', 'popup', 'dark web', 'deep web', 'crawler', 'scraping',
    'web scraping', 'rate limit', 'rate limiting', 'throttling', 'timeout', 'overhead', 'throughput', 'uptime',
    'downtime', 'blast radius', 'golden image', 'infrastructure as code', 'self-hosted', 'bare metal', 'serverless',
    'cloud-native', 'multi-cloud', 'on-premises', 'on-premise', 'on-prem', 'tenant', 'multi-tenant', 'bucket',
    'pod', 'ingress', 'egress', 'sidecar', 'service mesh', 'edge computing', 'snapshot', 'logs', 'log file',
    'logging', 'syslog', 'event log', 'dashboard', 'big data', 'data lake', 'lakehouse', 'data mesh', 'blockchain',
    'prompt', 'prompt engineering', 'prompt injection', 'embedding', 'fine-tuning', 'benchmark', 'jailbreak',
    'jailbreaking', 'DevOps', 'DevSecOps', 'SecOps', 'GitOps', 'MLOps', 'FinOps', 'NetOps', 'ChatOps',
    // Redes
    'handshake', 'three-way handshake', 'switch', 'core switch', 'access switch', 'layer 3 switch', 'socket', 'loopback', 'trunk', 'trunk port', 'access port', 'spanning tree',
    'peering', 'failover', 'port mirroring', 'SPAN port', 'split tunneling', 'full tunnel', 'firewall', 'sinkhole',
    'DNS sinkhole', 'hairpin', 'jumbo frame', 'jitter', 'heartbeat', 'keepalive', 'uplink', 'downlink', 'backbone',
    'hotspot', 'stateful', 'stateless', 'single sign-on', 'sign-on', 'passkey', 'proxy', 'reverse proxy',
    // Ciberseguridad
    'threat hunting', 'threat hunter', 'threat intel', 'red team', 'blue team', 'purple team', 'red teaming',
    'pentest', 'pentesting', 'pentester', 'zero-day', 'zero trust', 'honeypot', 'honeynet', 'sandbox', 'sandboxing',
    'malware', 'ransomware', 'spyware', 'adware', 'rootkit', 'bootkit', 'keylogger', 'botnet', 'backdoor',
    'phishing', 'spear phishing', 'whaling', 'smishing', 'vishing', 'pharming', 'spoofing', 'sniffing',
    'sniffer', 'tailgating', 'piggybacking', 'shoulder surfing', 'credential stuffing', 'password spraying',
    'cross-site scripting', 'cross-site request forgery', 'clickjacking', 'man-in-the-middle', 'adversary-in-the-middle',
    'watering hole', 'drive-by download', 'typosquatting', 'cryptojacking', 'shellcode', 'shell', 'web shell',
    'reverse shell', 'bind shell', 'beacon', 'beaconing', 'kill chain', 'cyber kill chain', 'dwell time',
    'hardening', 'fuzzing', 'exploit kit', 'patch management', 'allowlist', 'blocklist', 'denylist', 'hash',
    'salting', 'deepfake', 'living off the land', 'command-and-control', 'C2 server',
    'threat feed', 'threat landscape', 'security posture', 'attack surface management', 'incident handler',
  ];

  // ---------- Nombres de productos y marcas (respetando mayúsculas: "Spark" sí, "spark" no) ----------
  const NAMES = [
    // Palo Alto Networks
    'WildFire', 'GlobalProtect', 'Panorama', 'Prisma Cloud', 'Prisma Access', 'Prisma SD-WAN', 'Prisma SASE',
    'Cortex XDR', 'Cortex XSOAR', 'Cortex XSIAM', 'Cortex Xpanse', 'Cortex Data Lake', 'Cortex',
    'Strata Cloud Manager', 'Unit 42', 'App-ID', 'User-ID', 'Content-ID', 'Device-ID', 'PAN-OS', 'AutoFocus',
    'Cloud NGFW', 'Precision AI',
    // Otros fabricantes de seguridad
    'Check Point', 'Cisco Umbrella', 'Cisco Talos', 'Falcon', 'CrowdStrike Falcon', 'SentinelOne', 'Microsoft Sentinel',
    'Microsoft Defender', 'Defender for Endpoint', 'Windows Defender', 'Burp Suite', 'Metasploit', 'Kali Linux',
    'Wireshark', 'Nessus', 'Security Onion', 'Zscaler', 'Okta', 'Cisco Duo', 'Cloudflare', 'FortiGate', 'Let\'s Encrypt',
    // Microsoft / Google / AWS
    'Microsoft Teams', 'GitHub Actions', 'GitHub Copilot', 'Copilot', 'Azure DevOps', 'Azure Functions',
    'Azure Monitor', 'Azure Active Directory', 'Active Directory', 'Entra ID', 'Microsoft Entra', 'Intune',
    'Power BI', 'Power Automate', 'Power Apps', 'Power Platform', 'Logic Apps', 'Windows Server', 'Microsoft Edge',
    'Microsoft Word', 'Microsoft Excel', 'Visual Studio', 'Visual Studio Code', 'Google Cloud', 'Google Drive',
    'Google Docs', 'Google Sheets', 'Google Workspace', 'Cloud Run', 'Cloud Functions', 'Cloud Storage',
    'Compute Engine', 'App Engine', 'BigQuery', 'Amazon Web Services', 'AWS Lambda', 'CloudWatch',
    'CloudFormation', 'CloudTrail', 'Security Hub', 'GuardDuty', 'Elastic Beanstalk', 'Route 53', 'Direct Connect',
    'Transit Gateway', 'Control Tower', 'Systems Manager', 'Secrets Manager', 'Key Vault',
    // Herramientas y plataformas
    'Spring Boot', 'Spring', 'React', 'React Native', 'Node.js', 'Ruby on Rails', 'Rails', 'Swift', 'Rust',
    'Puppet', 'Chef', 'Helm', 'Vault', 'Consul', 'Packer', 'Nomad', 'Terraform', 'Ansible', 'Jenkins', 'GitLab',
    'GitHub', 'Bitbucket', 'Jira', 'Confluence', 'Slack', 'Splunk', 'Elastic', 'Elasticsearch', 'Kibana',
    'Logstash', 'Grafana', 'Prometheus', 'Datadog', 'New Relic', 'PagerDuty', 'ServiceNow', 'Snowflake',
    'Databricks', 'Airflow', 'Kafka', 'Spark', 'Apache Spark', 'Hadoop', 'Apache Hive', 'Redis', 'MongoDB', 'Docker', 'Docker Compose',
    'Docker Hub', 'Kubernetes', 'OpenShift', 'Istio', 'Envoy Proxy', 'Argo CD', 'Stack Overflow', 'Hacker News',
    'Visual Basic', 'PowerShell', 'Windows Terminal', 'Postman', 'Trello', 'Asana',
  ];

  // ---------- Cosas que parecen código dentro de una frase ----------
  const PATTERNS = [
    /\b[a-z]+[A-Z][A-Za-z0-9]*\b/g, // camelCase: getUserName, iPhone
    /\b[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+\b/g, // snake_case, MAX_RETRIES
    /(?<![\w-])--?[a-z][\w-]*/g, // opciones de consola: --force, -v
    /(?<![\w!])![A-Za-z][\w-]*/g, // comandos de XSOAR / bots: !ad-get-user
    // parámetros clave=valor sin espacios: name="John", attributes=displayname (sin el punto final de la frase)
    /(?<![\w.-])[A-Za-z_][\w.-]*=(?:"[^"]*"|'[^']*'|[^\s"',;()]*[^\s"',;().:!?])/g,
    /\$\{[^}\n]*\}|\{\{[^}\n]*\}\}/g, // variables de plantilla: ${incident.id}, {{ user.name }}
    /(?<![\w/])(?:\/[\w.-]+){2,}\/?/g, // rutas: /etc/ssh/sshd_config
    /\b[\w-]+\.(?:js|ts|py|sh|ps1|json|ya?ml|xml|conf|cfg|ini|log|txt|csv|exe|dll|msi|zip|tar|gz|md|html|css|sql|env)\b/g,
  ];

  // ---------- Usos como verbo que SÍ hay que traducir ("The wizard prompts you for..." -> "le solicita") ----------
  const EXCLUDE = [
    /\bprompt(?:s|ed|ing)?(?=\s+(?:you|the|for|to|users?|them|him|her|me|us|an?)\b)/gi,
    /\bcommit(?:s|ted|ting)?(?=\s+to\s+(?:memory|a|an|this|that|doing|helping|providing|improving|our|your|their)\b)/gi,
    /\bswitch(?:es|ed|ing)?(?=\s+(?:to|between|from|off|on|over|back|in|out|it|them|your|the\s+(?:view|mode|tab|language|account))\b)/gi,
    /\bswitch\b(?<=(?:^|[.!?:]\s{1,3})switch)/gi, // "Switch the..." al inicio de frase = verbo
    /\bshell(?:s|ed)?(?=\s+out\b)/gi,
    /\bfork(?:s|ed)?(?=\s+(?:over|out)\b)/gi,
  ];

  // ---------- Construcción de expresiones ----------
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // "pull request" también encuentra "pull-request" y "pull requests".
  const termSrc = (t, plural) =>
    escRe(t).replace(/[ -]/g, '[\\s-]') + (plural && /[a-z]$/i.test(t) ? '(?:e?s)?' : '');
  const build = (list, flags, plural) =>
    list.length
      ? new RegExp(
          '(?<![\\w])(?:' + [...list].sort((a, b) => b.length - a.length).map((t) => termSrc(t, plural)).join('|') + ')(?![\\w])',
          flags
        )
      : null;

  const termsRe = build(TERMS, 'gi', true);
  const namesRe = build(NAMES, 'g', false);

  // Términos técnicos que Google suele traducir mal y conviene fijar en español.
  const BUILTIN_MAP = {
    spawner: 'proceso lanzador',
    spawners: 'proceso lanzador',
  };
  const builtinMap = {
    re: build(Object.keys(BUILTIN_MAP), 'gi', false),
    map: new Map(Object.entries(BUILTIN_MAP)),
  };

  // "Pull-Request", "pull  request" y "pull request" son la misma entrada.
  const norm = (s) => s.toLowerCase().replace(/[\s-]+/g, ' ');

  // Líneas del popup: "término" (no traducir) o "término = traducción que prefiero".
  let customKey = null;
  let custom = { re: null, map: new Map() };
  function parseCustom(text) {
    if (text === customKey) return custom;
    customKey = text;
    const keep = [];
    const map = new Map();
    for (const line of String(text || '').split(/\r?\n/)) {
      const l = line.trim();
      if (!l || l.startsWith('#')) continue;
      const i = l.indexOf('=');
      const en = (i < 0 ? l : l.slice(0, i)).trim();
      if (!en) continue;
      keep.push(en);
      if (i >= 0 && l.slice(i + 1).trim()) map.set(norm(en), l.slice(i + 1).trim());
    }
    custom = { re: build(keep, 'gi', true), map };
    return custom;
  }

  // Plural español sencillo: despliegue -> despliegues, canalización -> canalizaciones, clúster -> clústeres.
  function pluralEs(es) {
    if (/\s/.test(es)) return null; // "registro de eventos": no se adivina, mejor dejar el inglés
    if (/[aeiouáéó]$/i.test(es)) return es + 's';
    if (/ión$/i.test(es)) return es.slice(0, -3) + 'iones';
    if (/z$/i.test(es)) return es.slice(0, -1) + 'ces';
    return es + 'es';
  }

  function customOut(word, c, fallbackSing = false) {
    const w = norm(word);
    let es = c.map.get(w);
    if (es == null) {
      // Coincidió en plural ("pipelines") con la regla en singular ("pipeline = canalización").
      const sing = c.map.get(w.replace(/es$/, '')) ?? c.map.get(w.replace(/s$/, ''));
      es = sing == null ? null : pluralEs(sing) ?? (fallbackSing ? sing : null);
    }
    if (es == null) return word; // regla sin traducción ("runbook") o plural que no se adivina
    if (/^[A-Z]/.test(word)) es = es[0].toUpperCase() + es.slice(1);
    return es;
  }

  // ---------- Proteger / desproteger ----------
  const escHtml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const OPEN = '<span translate="no">';

  function findAll(re, text, prio, out, mapFn) {
    if (!re) return;
    re.lastIndex = 0;
    for (let m; (m = re.exec(text)); ) {
      if (!m[0]) {
        re.lastIndex++;
        continue;
      }
      out.push({ start: m.index, end: m.index + m[0].length, prio, out: mapFn ? mapFn(m[0]) : m[0] });
    }
  }

  // Devuelve el texto en HTML con los términos técnicos marcados para que Google no los toque.
  //   opts.builtin = false -> sin el glosario incorporado (modo Literal)
  //   opts.keep = [frases] -> además, estas frases exactas quedan en inglés (excepciones del sitio)
  //   opts.suggestions = compileSuggestions(...) -> sugerencias aprendidas del usuario (prioridad máxima)
  function protect(text, customText, opts = {}) {
    const c = parseCustom(customText);
    const found = [];
    if (opts.keep?.length) findAll(build(opts.keep, 'gi', false), text, 0, found);
    if (opts.suggestions?.phrase?.re) {
      const p = opts.suggestions.phrase;
      findAll(p.re, text, 0, found, (w) => {
        const nw = norm(w);
        const id = p.ids.get(nw) ?? p.ids.get(nw.replace(/es$/, '')) ?? p.ids.get(nw.replace(/s$/, ''));
        if (id && opts.matchedIds) opts.matchedIds.add(id);
        return customOut(w, p, true);
      });
    }
    findAll(c.re, text, 0, found, (w) => customOut(w, c)); // lo tuyo manda
    if (opts.builtin !== false) {
      findAll(builtinMap.re, text, 1, found, (w) => customOut(w, builtinMap, true));
      findAll(namesRe, text, 1, found);
      findAll(termsRe, text, 1, found);
      PATTERNS.forEach((re) => findAll(re, text, 2, found));
    }
    found.sort((a, b) => a.prio - b.prio || b.end - b.start - (a.end - a.start));
    // Los verbos excluidos bloquean el glosario incorporado, pero no "Mis términos" (prioridad 0).
    const blocks = [];
    EXCLUDE.forEach((re) => findAll(re, text, 1, blocks));
    const taken = [];
    const overlaps = (f, list) => list.some((t) => f.start < t.end && t.start < f.end);
    for (const f of found) {
      if (overlaps(f, taken) || (f.prio > 0 && overlaps(f, blocks))) continue;
      taken.push(f);
    }
    taken.sort((a, b) => a.start - b.start);
    let html = '';
    let pos = 0;
    for (const t of taken) {
      html += escHtml(text.slice(pos, t.start)) + OPEN + escHtml(t.out) + '</span>';
      pos = t.end;
    }
    return html + escHtml(text.slice(pos));
  }

  const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
  const decode = (s) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
      if (e[0] === '#') {
        const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return n >= 0 && n <= 0x10ffff ? String.fromCodePoint(n) : m; // fuera de rango lanzaría RangeError
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    });

  // Saca las marcas y arregla los espacios que Google mete alrededor ("del endpoint ," -> "del endpoint,").
  function unprotect(html) {
    if (html == null) return html;
    return decode(
      html
        .replace(/<\/span>\s+(?=[.,;:!?)\]}%»”](?:\s|$|[.,;:!?)\]}»”]))/g, '</span>')
        .replace(/([(\[{¿¡«“])\s+(?=<span translate="no">)/g, '$1')
        .replace(/<span translate="no">([\s\S]*?)<\/span>/g, '$1')
        .replace(/<\/?[a-z][^>]*>/gi, '') // por si quedó alguna etiqueta suelta
    );
  }

  // ---------- Alinear: qué palabras del inglés corresponden a un pedazo traducido ----------
  // sentence = texto original en inglés; phrase = el pedazo seleccionado, retraducido al inglés.
  // Devuelve el fragmento EXACTO del original (mismas mayúsculas) o null si no hay uno parecido.
  function align(sentence, phrase) {
    const p = String(phrase || '').trim();
    if (!p) return null;
    // Exacto, pero con palabras completas ("pipe" no debe cortar "pipeline" por la mitad).
    const exact = new RegExp('(?<![\\w])' + escRe(p).replace(/\s+/g, '\\s+') + '(?![\\w])', 'i').exec(sentence);
    if (exact) return exact[0];
    const words = [...sentence.matchAll(/[\w'’-]+(?:\.[\w'’-]+)*/g)].map((m) => ({
      w: m[0].toLowerCase(),
      s: m.index,
      e: m.index + m[0].length,
    }));
    const P = p.toLowerCase().match(/[\w'’-]+(?:\.[\w'’-]+)*/g) || [];
    if (!P.length || !words.length) return null;
    const compact = (s) => s.replace(/[\s-]+/g, '');
    // "pipe" ~ "pipeline", "extended" ~ "extend": mismo comienzo y al menos 4 letras.
    const like = (a, b) => a === b || (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a)));
    let best = null;
    let bestScore = 0;
    for (let n = Math.max(1, P.length - 1); n <= P.length + 1; n++) {
      for (let s = 0; s + n <= words.length; s++) {
        const g = words.slice(s, s + n);
        let score;
        if (compact(g.map((x) => x.w).join('')) === compact(P.join(''))) score = 1; // "check box" = "checkbox"
        else {
          const used = new Set();
          let hits = 0;
          for (const w of P) {
            const j = g.findIndex((x, k) => !used.has(k) && like(x.w, w));
            if (j >= 0) {
              used.add(j);
              hits++;
            }
          }
          score = hits / Math.max(n, P.length);
        }
        if (score > bestScore) [best, bestScore] = [g, score];
      }
    }
    return best && bestScore >= 0.6 ? sentence.slice(best[0].s, best.at(-1).e) : null;
  }

  // ---------- Sugerencias de traducción (reglas aprendidas para situaciones parecidas) ----------
  const VAR_SRC = String.raw`[\w.+-]+@[\w-]+\.[\w.]+|https?:\/\/\S+|"[^"]*"|'[^']*'|\$\{[^}]+\}|\{\{[^}]+\}\}|#?\d+(?:[.,:/-]\d+)*`;
  const VAR_RE = new RegExp(VAR_SRC, 'g');
  const normSentence = (s) => String(s || '').trim().replace(/[\s-]+/g, ' ').replace(/[.,;:!?…]+$/, '').trim().toLowerCase();
  const endPunct = (s) => (String(s || '').trim().match(/([.,;:!?…]+)$/) || ['', ''])[1];
  const sugSrc = (t, plural) => (/^\w/.test(t) ? '(?<![\\w])' : '') + termSrc(t, plural) + (/\w$/.test(t) ? '(?![\\w])' : '');
  const buildSugRe = (list) =>
    list.length
      ? new RegExp('(?:' + [...list].sort((a, b) => b.length - a.length).map((t) => sugSrc(t, true)).join('|') + ')', 'gi')
      : null;

  function buildTemplate(en, es) {
    const trimmed = en.trim();
    const punct = endPunct(trimmed);
    const core = punct ? trimmed.slice(0, -punct.length).trimEnd() : trimmed;
    const vars = [...core.matchAll(VAR_RE)];
    if (!vars.length) return null;
    let src = '^';
    let pos = 0;
    for (const v of vars) {
      src += escRe(core.slice(pos, v.index)).replace(/[\s-]+/g, '[\\s-]+');
      src += '(' + VAR_SRC + ')';
      pos = v.index + v[0].length;
    }
    src += escRe(core.slice(pos)).replace(/[\s-]+/g, '[\\s-]+') + '([.,;:!?…]*)$';
    // Mapea dónde aparece cada variable original dentro de la traducción sugerida.
    const parts = [];
    let esPos = 0;
    const esTrim = es.trim();
    vars.forEach((v, idx) => {
      const foundAt = esTrim.indexOf(v[0], esPos);
      if (foundAt >= 0) {
        if (foundAt > esPos) parts.push(esTrim.slice(esPos, foundAt));
        parts.push(idx);
        esPos = foundAt + v[0].length;
      }
    });
    if (esPos < esTrim.length) parts.push(esTrim.slice(esPos));
    return { re: new RegExp(src, 'i'), parts };
  }

  let sugCacheKey = null;
  let sugCompiled = null;

  function compileSuggestions(list) {
    const arr = Array.isArray(list) ? list.filter((s) => s && s.enabled !== false && s.en?.trim() && s.es?.trim()) : [];
    const key = JSON.stringify(arr);
    if (key === sugCacheKey && sugCompiled) return sugCompiled;
    sugCacheKey = key;

    const whole = [];
    const phraseKeep = [];
    const phraseMap = new Map();
    const phraseIds = new Map();
    const spanish = [];
    const spanishMap = new Map();

    for (const s of arr) {
      const mode = s.mode || 'phrase';
      const en = s.en.trim();
      const es = s.es.trim();
      const id = s.id || en;
      const nEn = normSentence(en);

      const tpl = mode === 'similar' ? buildTemplate(en, es) : null;
      whole.push({ id, en, es, mode, normEn: nEn, tpl });

      // Las sugerencias 'phrase' (y las 'similar' sin variables) también aplican dentro de frases más largas.
      if (mode === 'phrase' || (mode === 'similar' && !tpl)) {
        const k = norm(en);
        phraseKeep.push(en);
        phraseMap.set(k, es);
        phraseIds.set(k, id);
      }

      if (s.fixSpanish && s.badEs?.trim() && norm(s.badEs.trim()) !== norm(es)) {
        const bad = s.badEs.trim();
        const k = norm(bad);
        spanish.push(bad);
        spanishMap.set(k, { id, badEs: bad, es });
      }
    }

    const spanishRe = spanish.length
      ? new RegExp(
          '(?<![\\p{L}\\p{N}_])(?:' +
            [...new Set(spanish)].sort((a, b) => b.length - a.length).map((t) => escRe(t).replace(/[ -]/g, '[\\s-]+')).join('|') +
            ')(?![\\p{L}\\p{N}_])',
          'giu'
        )
      : null;

    sugCompiled = {
      whole,
      phrase: { re: buildSugRe(phraseKeep), map: phraseMap, ids: phraseIds },
      spanishRe,
      spanishMap,
    };
    return sugCompiled;
  }

  // Devuelve { text, id } si el texto completo coincide con una sugerencia directa o plantilla similar.
  function matchWhole(text, compiled) {
    if (!compiled?.whole?.length || !text) return null;
    const trimmed = text.trim();
    const nText = normSentence(trimmed);
    const punct = endPunct(trimmed);
    for (const r of compiled.whole) {
      if (r.tpl) {
        const m = r.tpl.re.exec(trimmed);
        if (m) {
          let out = r.tpl.parts.map((p) => (typeof p === 'number' ? m[p + 1] : p)).join('');
          if (m[m.length - 1] && !endPunct(out)) out += m[m.length - 1];
          return { text: out, id: r.id };
        }
      }
      if (nText && nText === r.normEn) {
        let out = r.es;
        if (/^[A-Z]/.test(trimmed) && /^[a-záéíóúüñ]/i.test(out)) out = out[0].toUpperCase() + out.slice(1);
        if (punct && !endPunct(out)) out += punct;
        return { text: out, id: r.id };
      }
    }
    return null;
  }

  function applySpanishFixes(esText, compiled, skipIds) {
    if (!compiled?.spanishRe || !esText) return esText;
    compiled.spanishRe.lastIndex = 0;
    return esText.replace(compiled.spanishRe, (m, offset) => {
      const rule = compiled.spanishMap.get(norm(m));
      if (!rule || skipIds?.has(rule.id)) return m;
      // Evita doble reemplazo si la frase encontrada ya forma parte de rule.es ("flujo" dentro de "flujo de trabajo").
      const idx = rule.es.toLowerCase().indexOf(m.toLowerCase());
      if (idx >= 0) {
        const start = offset - idx;
        if (start >= 0 && esText.slice(start, start + rule.es.length).toLowerCase() === rule.es.toLowerCase()) return m;
      }
      let out = rule.es;
      if (/^\p{Lu}/u.test(m) && /^\p{Ll}/u.test(out)) out = out[0].toUpperCase() + out.slice(1);
      return out;
    });
  }

  return { protect, unprotect, align, compileSuggestions, matchWhole, applySpanishFixes, TERMS, NAMES };
})();
