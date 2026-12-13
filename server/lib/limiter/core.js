// Copiado sin cambios de abrimos-web-limiter (Abrimos.info), lib/core.js, commit 843e324.
// Para actualizar: copiar el archivo de nuevo y conservar este encabezado.
"use strict";

// Rate limiter of the decisor. Copied from sociedad-web-front/lib/rate-limiter.js
// (2026-10-14, the most complete of the four sites) and turned into a factory:
// - No side effects on require. createLimiter() builds the stores, start()
//   arms the timers (unref'd), stop() clears them.
// - Rules come from DEFAULT_RULES plus the `rules` of the config. Gobernantes'
//   action rules (newsletter, contact, data) are in the defaults.
// - Keys carry no site: one counter per key for every site (abrimos-web-apps, docs/limitador-diseno.md,
//   decision 5). The site is kept in each entry and in the log.
// - No snapshot written per block and no walk of the whole store per block:
//   markDirty() lets state.js write at most every 5 s.
// - onBlock / onExpire hooks feed the Cloudflare push (cloudflare.js).
// - The clock is injectable (`now`) for the tests.
// The pure helpers (ipKey, getSubnet, getAgentType, summarizeUA...) are the same
// functions as in Sociedad and are exported on their own.

const { createLog } = require("./logs");

// Maximum escalation level. The block lasts base * 2^(level - 1), so level 6 is 32x the base
// duration. A rule can cap it lower with maxBlockMs.
const MAX_ESCALATION_LEVEL = 6;

// Escalation decays after ESCALATION_DECAY_MS of no new blocks
const ESCALATION_DECAY_MS = 6 * 60 * 60 * 1000; // 6 hours

const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;
const COUNTRY_STATS_WINDOW_MS = 30 * 60 * 1000;
const TAG_ORDER = ["U=SUB", "U=FRE", "A=NON", "A=BOT", "A=CRW"];

/**
 * Rate limit configurations. Each rule: { maxAttempts, windowMs, blockDurationMs, maxBlockMs? }.
 * The config file can override or add rules (config.rules).
 */
const DEFAULT_RULES = {
  // Login: 5 attempts per 15 minutes per IP
  login: {
    maxAttempts: 5,
    windowMs: 15 * 60 * 1000, // 15 minutes
    blockDurationMs: 15 * 60 * 1000, // Block for 15 minutes after exceeded
  },
  // Registration: 10 attempts per hour per IP
  register: {
    maxAttempts: 10,
    windowMs: 60 * 60 * 1000, // 1 hour
    blockDurationMs: 60 * 60 * 1000,
  },
  // Pin Local newsletter signup (Brevo copy): 5 per hour per IP. Separate
  // bucket so a signup never eats into the user's registration attempts.
  pinLocalSubscribe: {
    maxAttempts: 5,
    windowMs: 60 * 60 * 1000,
    blockDurationMs: 60 * 60 * 1000,
  },
  // Password reset request: 3 attempts per 15 minutes per IP
  passwordReset: {
    maxAttempts: 3,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  // Email verification: 10 attempts per 15 minutes per IP
  verifyEmail: {
    maxAttempts: 10,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  // Account-specific login: 10 attempts per 15 minutes per email (protects against credential stuffing)
  loginByEmail: {
    maxAttempts: 10,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 30 * 60 * 1000, // Longer block for account-specific attacks
  },
  // Search engine crawlers: 600 requests per minute per IP (Google, Bing, Yandex, etc.)
  crawler: {
    maxAttempts: 600,
    windowMs: 60 * 1000, // 1 minute
    blockDurationMs: 5 * 60 * 1000, // Block for 5 minutes
  },
  // SEO/scraper bots: 30 requests per minute per IP (Semrush, Ahrefs, etc.)
  bot: {
    maxAttempts: 30,
    windowMs: 60 * 1000, // 1 minute
    blockDurationMs: 5 * 60 * 1000, // Block for 5 minutes
  },
  // Any IP: 1000 requests per 5 minutes (catch aggressive bots with fake UAs)
  global: {
    maxAttempts: 1000,
    windowMs: 5 * 60 * 1000, // 5 minutes
    blockDurationMs: 10 * 60 * 1000, // Block for 10 minutes
  },
  // Link-preview crawlers (FB/IG/WhatsApp, LinkedIn, Slack, X, Telegram, Discord, etc.)
  // and AI crawlers we want to be indexed by (GPTBot/SearchGPT). Generous quota since
  // a viral share can produce a brief spike of legitimate fetches; also exempted from
  // country soft-blocks (these often hit from cloud-region IPs like FB-NL).
  preview: {
    maxAttempts: 120,
    windowMs: 60 * 1000, // 1 minute
    blockDurationMs: 5 * 60 * 1000, // Block for 5 minutes
  },
  // Resend verification email: 10 attempts per 15 minutes per IP
  resendVerification: {
    maxAttempts: 10,
    windowMs: 15 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  // Resend verification by email: 5 attempts per hour per email
  resendVerificationByEmail: {
    maxAttempts: 5,
    windowMs: 60 * 60 * 1000,
    blockDurationMs: 60 * 60 * 1000,
  },
  // Subnet /24: catches rotating IPs within same /24 block
  subnet24: {
    maxAttempts: 200,
    windowMs: 5 * 60 * 1000,
    blockDurationMs: 10 * 60 * 1000,
  },
  // Subnet /16: catches rotating IPs across a wider range
  subnet16: {
    maxAttempts: 500,
    windowMs: 5 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
  },
  // ASN: catches distributed scrapers that rotate IPs/subnets/countries but
  // still funnel through a handful of proxy/hosting ASNs (2026-08-21 storm —
  // ~6,700 distinct IPs, no single IP/subnet/country signal). Starting point
  // only — tune maxAttempts against a few days of [ASN-STATS] baseline in
  // logs/country-stats.log before trusting this to block, not just log.
  //
  // Keyed by ASN and country (asnKey) since 2026-10-14. Keyed by ASN alone, scraping from Nicaragua,
  // Costa Rica, Honduras and El Salvador through Telgua (AS14754) blocked Telgua users in Guatemala
  // 5 times in September. /api/track doesn't count (router.js), and the block stops escalating at
  // 2 hours instead of 8: a whole ASN block always takes real users with it. Normal Telgua traffic
  // peaked at 182 per worker against 300 (docs/2026-09-23-revision-tareas-s-y-decisiones-pendientes.md).
  // In Sociedad the limit was per worker (2 workers, ~600 per 5 minutes). The decisor counts once for
  // every site and also sees nginx cache hits: calibrate in shadow mode (abrimos-web-apps, docs/limitador-diseno.md, Umbrales).
  asn: {
    maxAttempts: 300,
    windowMs: 5 * 60 * 1000,
    blockDurationMs: 15 * 60 * 1000,
    maxBlockMs: 2 * 60 * 60 * 1000,
  },
  // Country-based limits. maxAttempts: 0 = hard block (444 silent drop).
  "country:SG": { maxAttempts: 0, windowMs: 0, blockDurationMs: 0 },                          // hard block
  "country:CN": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft
  "country:HK": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft
  "country:NL": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft
  "country:FR": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft
  "country:IE": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft — Dublin is major EU cloud hub (AWS, Cloudflare), 146 visits from 3 IPs observed
  "country:BD": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft — distributed scraping from BD residential proxies (2026-05-20 storm)
  "country:VN": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft — same scrape network as BD, VN exits
  "country:IN": { maxAttempts: 5, windowMs: 5 * 60 * 1000, blockDurationMs: 30 * 60 * 1000 }, // soft — same scrape network, IN exits
  // Gobernantes action rules (gobernantes-web-front/lib/rate-limiter.js), counted
  // by the app through POST /hit. Same name in two sites means one shared bucket.
  newsletter: { maxAttempts: 5, windowMs: 10 * 60 * 1000, blockDurationMs: 10 * 60 * 1000 },
  contact: { maxAttempts: 5, windowMs: 10 * 60 * 1000, blockDurationMs: 10 * 60 * 1000 },
  data: { maxAttempts: 5, windowMs: 10 * 60 * 1000, blockDurationMs: 10 * 60 * 1000 },
  // Per-IP per-minute cap for expensive item-lookup paths (supplier / contract
  // detail pages). These are scrape targets that go through queryItem →
  // OpenSearch. Applied by lib/limitador/check.js to the `routes` of each site in the
  // config (off by default, as in Sociedad's router.js:698).
  item_lookup: {
    maxAttempts: 10,
    windowMs: 60 * 1000, // 1 minute
    blockDurationMs: 10 * 60 * 1000, // 10-minute block
  },
};


// -----------------------------------------------------------------------------
// FUTURE WORK — static-asset-ratio heuristic for unmasking scrapers
// -----------------------------------------------------------------------------
// The current bot classifier (CRAWLER_UA_RE / BOT_UA_RE) catches honest UAs
// only. Distributed scrapers using realistic Chrome/Firefox UAs with valid
// Accept-Language headers escape into A=NON and hit the generous global bucket.
// Subnet /16 doesn't help when the operator rotates IPs across many /16s
// (BD/VN/IN residential proxies, May 2026 storm).
//
// A real browser loads each HTML page along with ~10–50 static assets (CSS,
// JS, images, fonts) from /static/. A scraper typically requests only the
// HTML. Tracking a rolling per-IP ratio of static-asset hits to page hits
// would flag IPs whose ratio sits near 0 for many requests — that's a strong
// scraper signal independent of UA spoofing.
//
// Suggested shape:
//   - Per-IP counters: htmlHits, staticHits, windowStart
//   - Reset window every 5 min
//   - After N htmlHits in window, if staticHits / htmlHits < 0.3 → reclassify as bot
//   - Decay or evict idle entries after 30 min
//
// Cost: one Map keyed by IP (bounded), two integer increments per request.
// Risk: false positives on aggressive caching (304s, service-worker hits) —
// must count 304s as static hits, and excluded CDN-cached assets are already
// excluded since /static/ is exempted per site in the config.
// -----------------------------------------------------------------------------

// Search engine crawlers — used for getAgentType and rate limit classification
const CRAWLER_UA_RE = /googlebot|bingbot|yandex|slurp|baiduspider|duckduckbot|mediapartners-google|adsbot-google|apis-google|applebot|google-read-aloud/i;
// Link-preview crawlers and AI indexers we want to allow through generously. Matched
// BEFORE BOT_UA_RE so that e.g. GPTBot (which would otherwise match "bot") lands in
// the preview bucket. These UAs are also exempted from country soft-blocks (check.js).
const PREVIEW_UA_RE = /facebookexternalhit|LinkedInBot|Slackbot|Twitterbot|TelegramBot|WhatsApp|Discordbot|SkypeUriPreview|Pinterestbot|GPTBot|OAI-SearchBot|ChatGPT-User|ClaudeBot|Claude-Web|Claude-User|anthropic-ai/i;
// SEO tools, scrapers & any UA containing "bot" — strict limit.
// lightpanda, amazon-qbusiness, shap-user and the iPhone OS 13_2_3 agent came
// through as people in Gobernantes' PiTrack (2026-11-04 to 11-16): a headless
// browser, two bots that run JavaScript, and a fixed old iOS string that no one
// uses anymore (gobernantes-web-front e3488b3).
const BOT_UA_RE = /bot|scrapy|semrush|ahref|bytespider|sogou|serpstat|dataforseo|headlesschrome|crawler|hubspot|newsai|lightpanda|amazon-qbusiness|shap-user|iPhone OS 13_2_3 /i;
// Headless renderers used by search engines
const RENDERER_UA_RE = /Nexus 5X Build\/MMB29P/i;

/**
 * Classify request by User-Agent for rate limiting and analytics.
 * @param {Object} req - HTTP request (with headers)
 * @param {{dev?: boolean}} [options] - dev: Playwright and headless UAs are not classified (local tests)
 * @returns {string|null} "preview" | "crawler" | "bot" | null
 */
function getAgentType(req, options = {}) {
  const ua = (req && req.headers && req.headers["user-agent"]) || "";
  const isPlaywrightInDev =
    options.dev === true &&
    /playwright|headlesschrome|headless/i.test(ua);
  if (isPlaywrightInDev) return null;
  if (PREVIEW_UA_RE.test(ua)) return "preview";
  if (CRAWLER_UA_RE.test(ua)) return "crawler";
  if (BOT_UA_RE.test(ua)) return "bot";
  if (RENDERER_UA_RE.test(ua)) return "crawler";
  if (!ua || !req.headers["accept-language"]) return "bot";
  return null;
}

/**
 * Key of the ASN bucket: ASN and country, so a scraper in one country doesn't block the same ASN in
 * another. "--" when the country is unknown.
 * @param {string} asn
 * @param {string} [country] - ISO code from x-country-code
 * @returns {string} e.g. "14754:GT"
 */
// Rules with a counting window this long or longer keep their counters across restarts (exportState)
const SAVED_COUNTER_MIN_WINDOW_MS = 10 * 60 * 1000;

function asnKey(asn, country) {
  return `${asn}:${(country || "--").toUpperCase()}`;
}

/**
 * Get client IP from request
 * Prefers proxy headers set by nginx, falls back to socket address
 * @param {Object} req - HTTP request
 * @returns {string} Client IP address
 */
function getClientIP(req) {
  // Deflect CDN sets the real client IP here; x-real-ip is the Deflect edge node
  const deflectIP = req.headers["x-deflect-client-ip"];
  if (deflectIP) return deflectIP;

  // Cloudflare sets the real client IP here; x-real-ip is the CF edge node
  const cfIP = req.headers["cf-connecting-ip"];
  if (cfIP) return cfIP;

  // Direct nginx proxy (no higher-level CDN) — x-real-ip is the client
  const realIP = req.headers["x-real-ip"];
  if (realIP) return realIP;

  // X-Forwarded-For fallback — first entry is client-supplied, take the first
  const forwardedFor = req.headers["x-forwarded-for"];
  if (forwardedFor) {
    return forwardedFor.split(",")[0].trim();
  }

  return req.socket?.remoteAddress || req.connection?.remoteAddress || "unknown";
}

// IPv6 as its 8 groups in lowercase hex without leading zeros, expanding "::". null if it isn't
// a valid IPv6 (IPv4, IPv4-mapped or malformed).
function expandIPv6(ip) {
  if (typeof ip !== "string" || !ip.includes(":") || /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return null;
  const v6 = ip.split("%")[0].toLowerCase();
  const halves = v6.split("::");
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const groups = halves.length === 2 ? head.concat(new Array(Math.max(8 - head.length - tail.length, 0)).fill("0"), tail) : head;
  if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16).toString(16));
}

// Rate limit key of a client address: IPv4 as is, IPv6 by its /64, the block a single client
// usually holds, so rotating addresses inside it doesn't dodge the per-IP buckets. With Deflect
// there were no IPv6 clients. With Cloudflare they are 13% of requests (2026-10-14,
// docs/2026-10-13-impacto-cloudflare.md). Same as gobernantes-web-front (a3d63a1).
function ipKey(ip) {
  if (typeof ip !== "string") return ip;
  if (/^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip)) return ip.slice(7);
  const groups = expandIPv6(ip);
  return groups ? groups.slice(0, 4).join(":") + "::/64" : ip;
}

/** Returns a short 3-char tag for which CDN/proxy path delivered this request. */
function getCDNSource(req) {
  if (req.headers["x-deflect-client-ip"]) return "DFL";
  if (req.headers["cf-connecting-ip"])     return "CF ";
  if (req.headers["x-real-ip"])            return "NGX";
  return "DIR";
}

/**
 * Extract a short bot/browser name from a user agent string
 */
function summarizeUA(ua) {
  if (!ua) return "";
  // Known bot patterns — extract name + version
  const botMatch = ua.match(/(googlebot|bingbot|yandexbot|semrushbot|ahrefsbot|mj12bot|dotbot|petalbot|bytespider|duckduckbot|sogou|serpstatbot|dataforseobot|zoominfobot|gptbot|oai-searchbot|mediapartners-google|adsbot-google|apis-google|facebookexternalhit|twitterbot|linkedinbot|slurp|baiduspider|applebot|google-read-aloud|headlesschrome|hubspot|newsai)[\/\s]?([^\s;)]*)?/i);
  if (botMatch) return botMatch[2] ? `${botMatch[1]}/${botMatch[2]}` : botMatch[1];
  // Browser fallback
  const browserMatch = ua.match(/(Chrome|Firefox|Safari|Edge|Opera)[\/\s]?([\d.]+)?/);
  if (browserMatch) return `${browserMatch[1]}/${browserMatch[2] || "?"}`;
  // Last resort — tail is more distinctive than the common Mozilla/5.0 prefix
  return ua.length > 40 ? "…" + ua.slice(-40) : ua;
}

/**
 * Extract subnet prefix from an IP address
 * IPv4: /24 → first 3 octets, /16 → first 2 octets
 * IPv6: /48 → first 3 groups, /32 → first 2 groups
 * @param {string} ip - IP address
 * @param {number} prefixBits - 16 or 24 for IPv4, 32 or 48 for IPv6
 * @returns {string} Subnet key (e.g. "43.173.55.x/24")
 */
function getSubnet(ip, prefixBits) {
  const normalized = ip.startsWith("::ffff:") ? ip.slice(7) : ip;

  if (normalized.includes(":")) {
    // IPv6 — map prefix bits: 24→48, 16→32. Expanded first: splitting "2a03:2880::1" on ":" without
    // expanding "::" gave keys like "2a03:2880:::/48".
    const v6Bits = prefixBits <= 24 ? prefixBits * 2 : prefixBits;
    const take = Math.floor(v6Bits / 16);
    const groups = expandIPv6(normalized) || normalized.split(":");
    return groups.slice(0, Math.min(take, groups.length)).join(":") + "::/" + v6Bits;
  }

  // IPv4
  const octets = normalized.split(".");
  const take = Math.floor(prefixBits / 8);
  return octets.slice(0, take).join(".") + ".x/" + prefixBits;
}


/**
 * @param {Object} [options]
 * @param {Object} [options.rules] - rules added to or replacing DEFAULT_RULES
 * @param {string} [options.logDir] - directory of rate-limit-blocks.log and country-stats.log; no file logs without it
 * @param {Function} [options.logger] - console line logger, console.log by default
 * @param {Function} [options.now] - clock in ms, Date.now by default
 * @param {Function} [options.onBlock] - (storeKey, entry, info) on every new block
 * @param {Function} [options.onExpire] - (storeKey, entry) when a block expires
 * @param {Function} [options.onDirty] - called when blocks or escalations changed (state.js)
 */
function createLimiter(options = {}) {
  const {
    logDir,
    logger = (line) => console.log(line),
    now: clock = () => Date.now(),
    onBlock,
    onExpire,
    onDirty,
  } = options;
  const rules = Object.assign({}, DEFAULT_RULES, options.rules || {});
  for (const [name, rule] of Object.entries(rules)) validateRule(name, rule);

  const blocksLogger = logDir ? createLog("rate-limit-blocks", { dir: logDir, now: () => new Date(clock()) }) : null;
  const statsLogger = logDir ? createLog("country-stats", { dir: logDir, now: () => new Date(clock()) }) : null;
  const blocksLog = (line) => { if (blocksLogger) blocksLogger.write(line); };
  const statsLog = (text) => { if (statsLogger) statsLogger.write(text); };

  // Store for rate limit tracking: { "{limitType}:{key}": { count, resetTime, blocked, blockUntil, ua, country, via, site } }
  const rateLimitStore = new Map();
  // Track escalation levels per key: { storeKey: { level, expiresAt } }
  const escalationStore = new Map();
  // Keys that were blocked, so exportState() doesn't walk the whole store (tens
  // of thousands of entries) every 5 s to find a few hundred blocks. Only
  // additions are tracked: expired, lifted or deleted keys are dropped when
  // exportState() finds them no longer blocked.
  const blockedKeys = new Set();
  // Counters of rules with a window of 10 minutes or more (login, register, contact...), saved
  // in the state file so a restart doesn't give a password guesser a fresh quota. The short
  // windows (bot, asn, global: 1 to 5 minutes) are not saved: a restart gives away one window
  // at most, and there are tens of thousands of them. Same pattern as blockedKeys.
  const countedKeys = new Set();
  // Country request stats: { CC: { [tag]: { vis, ips: Set<ip>, blk: Set<ip> } } }
  const countryStats = new Map();
  // ASN request stats: { ASN: { org, country, [tag]: { vis, ips: Set<ip>, blk: Set<ip> } } }
  const asnStats = new Map();
  let countryStatsWindowStart = clock();
  let timers = [];

  function markDirty() {
    if (onDirty) safe(onDirty);
  }

  function safe(fn, ...args) {
    try {
      fn(...args);
    } catch (e) {
      logger("[RATE-LIMIT] hook failed: " + e.message);
    }
  }

  /**
   * Snapshot of active blocks and escalations, written to disk by state.js
   */
  function exportState() {
    const now = clock();
    const blocks = [];
    for (const key of blockedKeys) {
      const data = rateLimitStore.get(key);
      if (!data || !data.blocked || data.blockUntil <= now) {
        blockedKeys.delete(key);
        continue;
      }
      blocks.push({
        key,
        count: data.count,
        resetTime: data.resetTime,
        blockUntil: data.blockUntil,
        ua: data.ua || "",
        via: data.via || "",
        site: data.site || "",
        escalation: (escalationStore.get(key) || {}).level || 0,
        escalationExpiresAt: (escalationStore.get(key) || {}).expiresAt || 0,
      });
    }
    // Save escalation entries that may outlive their blocks
    const escalations = [];
    for (const [key, esc] of escalationStore.entries()) {
      if (esc.expiresAt > now) {
        escalations.push({ key, level: esc.level, expiresAt: esc.expiresAt });
      }
    }
    const counters = [];
    for (const key of countedKeys) {
      const data = rateLimitStore.get(key);
      if (!data || data.resetTime <= now) {
        countedKeys.delete(key);
        continue;
      }
      if (data.blocked) continue; // already in blocks
      counters.push({ key, count: data.count, resetTime: data.resetTime, ua: data.ua || "", country: data.country || "", via: data.via || "", site: data.site || "" });
    }
    return { savedAt: new Date(now).toISOString(), blocks, escalations, counters };
  }

  /**
   * Restore blocks and escalations from a snapshot (state.js reads the file)
   */
  function importState(state) {
    try {
      if (!state) return { loaded: 0, expired: 0, escalationsLoaded: 0, countersLoaded: 0 };
      const now = clock();
      let loaded = 0;
      let expired = 0;
      for (const entry of state.blocks || []) {
        if (entry.blockUntil > now) {
          blockedKeys.add(entry.key);
          rateLimitStore.set(entry.key, {
            count: entry.count,
            resetTime: entry.resetTime,
            blocked: true,
            blockUntil: entry.blockUntil,
            ua: entry.ua || "",
            via: entry.via || "",
            site: entry.site || "",
          });
          if (entry.escalation > 0) {
            escalationStore.set(entry.key, {
              level: entry.escalation,
              expiresAt: entry.escalationExpiresAt || (entry.blockUntil + ESCALATION_DECAY_MS),
            });
          }
          loaded++;
        } else {
          expired++;
        }
      }
      // Restore escalation history (may outlive blocks)
      let escalationsLoaded = 0;
      for (const entry of state.escalations || []) {
        if (entry.expiresAt > now && !escalationStore.has(entry.key)) {
          escalationStore.set(entry.key, { level: entry.level, expiresAt: entry.expiresAt });
          escalationsLoaded++;
        }
      }
      let countersLoaded = 0;
      for (const entry of state.counters || []) {
        if (entry.resetTime > now && !rateLimitStore.has(entry.key)) {
          rateLimitStore.set(entry.key, {
            count: entry.count,
            resetTime: entry.resetTime,
            blocked: false,
            blockUntil: 0,
            ua: entry.ua || "",
            country: entry.country || "",
            via: entry.via || "",
            site: entry.site || "",
          });
          countedKeys.add(entry.key);
          countersLoaded++;
        }
      }
      if (loaded > 0 || expired > 0 || escalationsLoaded > 0 || countersLoaded > 0) {
        logger(`[RATE-LIMIT] Loaded ${loaded} active blocks, ${escalationsLoaded} escalation histories, ${countersLoaded} counters from state file (${expired} expired blocks discarded)`);
      }
      return { loaded, expired, escalationsLoaded, countersLoaded };
    } catch (e) {
      logger("[RATE-LIMIT] Failed to load blocks state: " + e.message);
      return { loaded: 0, expired: 0, escalationsLoaded: 0, countersLoaded: 0, error: e };
    }
  }

  /**
   * Drop expired blocks, rolled-over counters and decayed escalations. Runs every 5 minutes.
   */
  function cleanup() {
    const now = clock();
    for (const [key, data] of rateLimitStore.entries()) {
      if (data.blocked && data.blockUntil <= now) {
        // Block just expired — log it
        logBlockExpired(key, data);
        rateLimitStore.delete(key);
      } else if (!data.blocked && data.resetTime < now) {
        rateLimitStore.delete(key);
      }
    }
    for (const key of blockedKeys) {
      const data = rateLimitStore.get(key);
      if (!data || !data.blocked) blockedKeys.delete(key);
    }
    for (const key of countedKeys) {
      if (!rateLimitStore.has(key)) countedKeys.delete(key);
    }
    // Clean up expired escalation entries
    for (const [key, esc] of escalationStore.entries()) {
      if (esc.expiresAt < now) {
        escalationStore.delete(key);
      }
    }
    markDirty();
  }

  function _ccEntry(country, userTag) {
    let cc = countryStats.get(country);
    if (!cc) { cc = {}; countryStats.set(country, cc); }
    if (!cc[userTag]) cc[userTag] = { vis: 0, ips: new Set(), blk: new Set() };
    return cc[userTag];
  }

  function _asnEntry(asn, asnOrg, country, userTag) {
    let s = asnStats.get(asn);
    if (!s) { s = { org: asnOrg || "", country: country || "" }; asnStats.set(asn, s); }
    if (asnOrg && !s.org) s.org = asnOrg;
    if (!s[userTag]) s[userTag] = { vis: 0, ips: new Set(), blk: new Set() };
    return s[userTag];
  }

  /**
   * Record a request by country. Call once per request after userTag is known.
   * @param {string} country - ISO 3166-1 alpha-2 code
   * @param {string} userTag - "U=SUB" | "U=FRE" | "A=CRW" | "A=BOT" | "A=NON"
   * @param {string} ip
   * @param {string} [asn] - Autonomous System Number (e.g. "16509")
   * @param {string} [asnOrg] - ASN organization name (e.g. "AMAZON-02")
   */
  function trackCountry(country, userTag, ip, asn, asnOrg) {
    if (!country || !userTag || !ip) return;
    const e = _ccEntry(country, userTag);
    e.vis++;
    e.ips.add(ip);
    if (asn) {
      const a = _asnEntry(asn, asnOrg, country, userTag);
      a.vis++;
      a.ips.add(ip);
    }
  }

  /**
   * Record a blocked IP by country and userTag.
   * @param {string} country
   * @param {string} userTag - tag inferred from limitType at block site
   * @param {string} ip
   * @param {string} [asn]
   * @param {string} [asnOrg]
   */
  function trackCountryBlock(country, userTag, ip, asn, asnOrg) {
    if (!country || !userTag || !ip) return;
    const e = _ccEntry(country, userTag);
    e.blk.add(ip);
    if (asn) {
      const a = _asnEntry(asn, asnOrg, country, userTag);
      a.blk.add(ip);
    }
  }

  /**
   * Write accumulated country stats to log (every 1 min). Stats reset every 30 min.
   */
  function flushCountryStats() {
    if (countryStats.size === 0) return;

    const tagVis  = (cc, tag) => (cc[tag] ? cc[tag].vis        : 0);
    const tagUip  = (cc, tag) => (cc[tag] ? cc[tag].ips.size   : 0);
    const tagBlk  = (cc, tag) => (cc[tag] ? cc[tag].blk.size   : 0);
    const ccVis   = (cc) => TAG_ORDER.reduce((a, t) => a + tagVis(cc, t), 0);
    const ccUip   = (cc) => { const all = new Set(); TAG_ORDER.forEach((t) => cc[t] && cc[t].ips.forEach((ip) => all.add(ip))); return all.size; };
    const ccBlk   = (cc) => { const all = new Set(); TAG_ORDER.forEach((t) => cc[t] && cc[t].blk.forEach((ip) => all.add(ip))); return all.size; };

    const sorted = [...countryStats.entries()].sort((a, b) => ccVis(b[1]) - ccVis(a[1]));

    const nowDate = new Date(clock());
    const elapsedMin = Math.round((clock() - countryStatsWindowStart) / 60000);

    const pad  = (v, w) => String(v === 0 ? "-" : v).padStart(w);
    const dash = (w) => "-".repeat(w);
    const center = (label, w) => {
      const left = Math.floor((w - label.length) / 2);
      return " ".repeat(left) + label + " ".repeat(w - label.length - left);
    };

    // Only show tags that have any data
    const activeTags = TAG_ORDER.filter((tag) => sorted.some(([, cc]) => cc[tag]));

    // Sub-column width: uniform per group, max of vis/uip/blk values and min 3
    const subW = (tag) => {
      const maxVal = Math.max(
        ...sorted.flatMap(([, cc]) => [tagVis(cc, tag), tagUip(cc, tag), tagBlk(cc, tag)])
      );
      return Math.max(3, String(maxVal).length);
    };
    const tagSW = Object.fromEntries(activeTags.map((t) => [t, subW(t)]));

    // TOTAL sub-column widths (vis/uip/blk may differ)
    const totVisW = Math.max(3, String(ccVis(sorted[0][1])).length);
    const totUipW = Math.max(3, String(Math.max(...sorted.map(([, cc]) => ccUip(cc)))).length);
    const totBlkW = Math.max(3, String(Math.max(...sorted.map(([, cc]) => ccBlk(cc)))).length);

    const GAP = "   ";
    // Group content width = 3 sub-cols + 2 separators
    const groupW  = (sw) => sw * 3 + 4;
    const subHdr  = (vw, uw, bw) => `${"vis".padStart(vw)}  ${"uip".padStart(uw)}  ${"blk".padStart(bw)}`;
    const subSep  = (vw, uw, bw) => `${dash(vw)}  ${dash(uw)}  ${dash(bw)}`;
    const subCols = (vis, uip, blk, vw, uw, bw) => `${pad(vis, vw)}  ${pad(uip, uw)}  ${pad(blk, bw)}`;

    const totGW = totVisW + totUipW + totBlkW + 4;

    const header1 = [
      "  CC",
      center("TOTAL", totGW),
      ...activeTags.map((t) => center(t, groupW(tagSW[t]))),
    ].join(GAP);

    const header2 = [
      "    ",
      subHdr(totVisW, totUipW, totBlkW),
      ...activeTags.map((t) => subHdr(tagSW[t], tagSW[t], tagSW[t])),
    ].join(GAP);

    const sepLine = [
      "  ----",
      subSep(totVisW, totUipW, totBlkW),
      ...activeTags.map((t) => subSep(tagSW[t], tagSW[t], tagSW[t])),
    ].join(GAP);

    const rows = sorted.map(([cc, s]) => [
      `  ${cc}`,
      subCols(ccVis(s), ccUip(s), ccBlk(s), totVisW, totUipW, totBlkW),
      ...activeTags.map((t) => subCols(tagVis(s, t), tagUip(s, t), tagBlk(s, t), tagSW[t], tagSW[t], tagSW[t])),
    ].join(GAP));

    const lines = [
      `[COUNTRY-STATS] ${nowDate.toISOString()}  (last ${elapsedMin}m)`,
      header1, header2, sepLine, ...rows,
    ];

    // ASN table — top entries sorted by total blocked IPs, then total visits
    if (asnStats.size > 0) {
      const asnVis  = (s) => TAG_ORDER.reduce((a, t) => a + (s[t] ? s[t].vis : 0), 0);
      const asnUip  = (s) => { const all = new Set(); TAG_ORDER.forEach((t) => s[t] && s[t].ips.forEach((ip) => all.add(ip))); return all.size; };
      const asnBlk  = (s) => { const all = new Set(); TAG_ORDER.forEach((t) => s[t] && s[t].blk.forEach((ip) => all.add(ip))); return all.size; };

      const asnSorted = [...asnStats.entries()]
        .sort((a, b) => asnBlk(b[1]) - asnBlk(a[1]) || asnVis(b[1]) - asnVis(a[1]))
        .filter(([, s]) => asnVis(s) > 0 || asnBlk(s) > 0)
        .slice(0, 30);

      if (asnSorted.length > 0) {
        const aVW = Math.max(3, String(Math.max(...asnSorted.map(([, s]) => asnVis(s)))).length);
        const aUW = Math.max(3, String(Math.max(...asnSorted.map(([, s]) => asnUip(s)))).length);
        const aBW = Math.max(3, String(Math.max(...asnSorted.map(([, s]) => asnBlk(s)))).length);
        const orgW = Math.max(4, Math.min(28, Math.max(...asnSorted.map(([, s]) => (s.org || "").length))));
        const asnW = Math.max(8, Math.max(...asnSorted.map(([k]) => ("AS" + k).length)));

        const aHdr1  = `  ${"ASN".padEnd(asnW)}  ${"ORG".padEnd(orgW)}  CC   ${"vis".padStart(aVW)}  ${"uip".padStart(aUW)}  ${"blk".padStart(aBW)}`;
        const aHdr2  = `  ${"-".repeat(asnW)}  ${"-".repeat(orgW)}  --   ${"-".repeat(aVW)}  ${"-".repeat(aUW)}  ${"-".repeat(aBW)}`;
        const aRows  = asnSorted.map(([asn, s]) => {
          const org = (s.org || "").slice(0, orgW).padEnd(orgW);
          const cc  = (s.country || "--").padEnd(2).slice(0, 2);
          return `  ${"AS" + asn.padEnd(asnW - 2)}  ${org}  ${cc}   ${pad(asnVis(s), aVW)}  ${pad(asnUip(s), aUW)}  ${pad(asnBlk(s), aBW)}`;
        });
        lines.push("", "[ASN-STATS]", aHdr1, aHdr2, ...aRows);
      }
      asnStats.clear();
    }

    statsLog(lines.join("\n"));
  }

  /**
   * Log when a block expires
   */
  function logBlockExpired(storeKey, data) {
    const uaShort = summarizeUA(data.ua);
    const level = (escalationStore.get(storeKey) || {}).level || 0;
    const escalationInfo = level > 0 ? ` (escalation level ${level})` : "";
    const line = `✅ [RATE-LIMIT] Block expired ${storeKey} | ua: ${uaShort}${escalationInfo}`;
    logger(line);
    blocksLog(line);
    if (onExpire) safe(onExpire, storeKey, data);
  }

  /**
   * Rule of a limit type for a country: "asn:MX" replaces "asn" for Mexican traffic when it exists.
   * Only the ASN rule has per-country variants: its key already carries the country (asnKey), so a
   * higher limit for the big residential ASNs of the target countries doesn't loosen it elsewhere.
   * @param {string} limitType
   * @param {string} [country] - ISO code
   * @returns {Object|undefined}
   */
  function ruleFor(limitType, country) {
    if (limitType === "asn" && country) {
      const byCountry = rules[`asn:${String(country).toUpperCase()}`];
      if (byCountry) return byCountry;
    }
    return rules[limitType];
  }

  /**
   * Check if a request is rate limited
   * @param {string} key - Unique identifier (IP or email)
   * @param {string} limitType - Type of rate limit to apply
   * @param {string} [ua], [country], [via]
   * @param {string} [site] - vhost that sent the request, kept in the entry and the log, not in the key
   * @returns {Object} { allowed: boolean, remaining: number, resetTime: Date, retryAfter: number }
   */
  function checkRateLimit(key, limitType, ua, country, via, site) {
    const config = ruleFor(limitType, country);
    if (!config) {
      logger("[RATE-LIMIT] Unknown limit type: " + limitType);
      return { allowed: true, remaining: 999, resetTime: null, retryAfter: 0 };
    }

    const now = clock();
    const storeKey = `${limitType}:${key}`;
    let data = rateLimitStore.get(storeKey);

    // If no data or window has expired (and not actively blocked), create new entry.
    // Do NOT reset a block just because the rate-limit window rolled over — the block
    // duration is independent of the counting window and is often much longer.
    if (!data || (data.resetTime < now && !data.blocked)) {
      data = {
        count: 0,
        resetTime: now + config.windowMs,
        blocked: false,
        blockUntil: 0,
        ua: ua || "",
        country: country || "",
        via: via || "",
        site: site || "",
      };
    }

    // Update UA, country, via and site on each request (keep the latest)
    if (ua) data.ua = ua;
    if (country) data.country = country;
    if (via) data.via = via;
    if (site) data.site = site;

    // Check if currently blocked (no log here — logged once when limit is first exceeded)
    if (data.blocked && data.blockUntil > now) {
      const retryAfter = Math.ceil((data.blockUntil - now) / 1000);
      return {
        allowed: false,
        remaining: 0,
        resetTime: new Date(data.blockUntil),
        retryAfter,
      };
    }

    // Reset block if block duration has passed
    if (data.blocked && data.blockUntil <= now) {
      // Block just expired inline — log it
      logBlockExpired(storeKey, data);
      data.blocked = false;
      data.count = 0;
      data.resetTime = now + config.windowMs;
    }

    // Increment count
    data.count++;
    if (config.windowMs >= SAVED_COUNTER_MIN_WINDOW_MS) {
      countedKeys.add(storeKey);
      markDirty();
    }

    // Check if limit exceeded
    if (data.count > config.maxAttempts) {
      // Escalate: increase block duration based on repeat offenses
      const prevLevel = (escalationStore.get(storeKey) || {}).level || 0;
      const level = Math.min(prevLevel + 1, MAX_ESCALATION_LEVEL);
      const escalatedDuration = Math.min(config.blockDurationMs * Math.pow(2, level - 1), config.maxBlockMs || Infinity);

      data.blocked = true;
      blockedKeys.add(storeKey);
      data.blockUntil = now + escalatedDuration;
      escalationStore.set(storeKey, { level, expiresAt: data.blockUntil + ESCALATION_DECAY_MS });
      rateLimitStore.set(storeKey, data);

      const retryAfter = Math.ceil(escalatedDuration / 1000);
      // One line per new block. Sociedad also walked the whole store here to print the top offenders and
      // wrote the snapshot with writeFileSync on every block: both are gone, the decisor serves every
      // request of every site (abrimos-web-apps, docs/limitador-diseno.md, "Escalada y persistencia").
      const windowSec = Math.ceil(config.windowMs / 1000);
      const blockSec = Math.ceil(escalatedDuration / 1000);
      const baseSec = Math.ceil(config.blockDurationMs / 1000);
      const escalationInfo = level > 1 ? ` (level ${level}, base ${baseSec}s)` : "";
      const countryTag = data.country ? ` | country: ${data.country}` : "";
      const viaTag = data.via ? ` | via: ${data.via.trim()}` : "";
      const siteTag = data.site ? ` | site: ${data.site}` : "";
      const line = `⛔ [RATE-LIMIT] Blocked ${storeKey} | Rule: ${config.maxAttempts} reqs/${windowSec}s, blocked for ${blockSec}s${escalationInfo}${countryTag}${viaTag}${siteTag} | ua: ${summarizeUA(data.ua)} | ${rateLimitStore.size} tracked keys`;
      logger(line);
      blocksLog(line);
      markDirty();
      if (onBlock) safe(onBlock, storeKey, data, { rule: limitType, level, durationMs: escalatedDuration, notify: config.notify === true, maxAttempts: config.maxAttempts, windowMs: config.windowMs });

      return {
        allowed: false,
        remaining: 0,
        resetTime: new Date(data.blockUntil),
        retryAfter,
      };
    }

    rateLimitStore.set(storeKey, data);

    return {
      allowed: true,
      remaining: config.maxAttempts - data.count,
      resetTime: new Date(data.resetTime),
      retryAfter: 0,
    };
  }

  /**
   * Reset rate limit for a specific key (e.g., after successful login)
   * @param {string} key - Unique identifier
   * @param {string} limitType - Type of rate limit
   */
  function resetRateLimit(key, limitType) {
    const storeKey = `${limitType}:${key}`;
    const existed = rateLimitStore.delete(storeKey);
    // Don't reset escalation — a successful login shouldn't reset the escalation
    // for brute-force attempts. Escalation decays naturally when entries are cleaned up.
    logger(`[RATE-LIMIT] Rate limit reset ${storeKey}`);
    markDirty();
    return existed;
  }

  /**
   * Force-block an IP for a given limit type, bypassing the count window.
   * Use when a violation is detected outside the normal request flow (e.g. spam detection).
   * @param {string} ip - Client IP address
   * @param {string} limitType - Rate limit type (must exist in the rules)
   * @param {string} [site], [reason] - for the log
   */
  function forceBlockIP(ip, limitType, site, reason) {
    const config = rules[limitType];
    if (!config) return null;
    const storeKey = `${limitType}:${ip}`;
    const now = clock();
    blockedKeys.add(storeKey);
    rateLimitStore.set(storeKey, {
      count: config.maxAttempts + 1,
      resetTime: now + config.windowMs,
      blocked: true,
      blockUntil: now + config.blockDurationMs,
      ua: "",
      country: "",
      via: "",
      site: site || "",
    });
    const line = `⛔ [RATE-LIMIT] Forced block ${storeKey} for ${Math.ceil(config.blockDurationMs / 1000)}s${site ? ` | site: ${site}` : ""}${reason ? ` | reason: ${reason}` : ""}`;
    logger(line);
    blocksLog(line);
    markDirty();
    if (onBlock) safe(onBlock, storeKey, rateLimitStore.get(storeKey), { rule: limitType, level: 0, durationMs: config.blockDurationMs, reason });
    return { retryAfter: Math.ceil(config.blockDurationMs / 1000), resetTime: new Date(now + config.blockDurationMs) };
  }

  /**
   * Get current rate limit stats (for debugging/monitoring)
   * @returns {Object} Stats about current rate limits
   */
  /** Sizes of what the limiter keeps in memory, for /health and the sampling. */
  function sizes() {
    let countryIps = 0;
    for (const cc of countryStats.values()) for (const t of Object.values(cc)) if (t && t.ips) countryIps += t.ips.size + t.blk.size;
    let asnIps = 0;
    for (const a of asnStats.values()) for (const t of Object.values(a)) if (t && t.ips) asnIps += t.ips.size + t.blk.size;
    return { store: rateLimitStore.size, blockedIndex: blockedKeys.size, escalations: escalationStore.size, countries: countryStats.size, countryIps, asns: asnStats.size, asnIps };
  }

  function getRateLimitStats() {
    const stats = {
      totalEntries: rateLimitStore.size,
      entriesByType: {},
    };

    for (const [key] of rateLimitStore.entries()) {
      const type = key.split(":")[0];
      stats.entriesByType[type] = (stats.entriesByType[type] || 0) + 1;
    }

    return stats;
  }

  /**
   * Check country-based access rules (hard block or soft rate limit).
   * Soft blocks are per-IP so individual visitors each get the full quota.
   * @param {string} country - ISO 3166-1 alpha-2 code (e.g. "SG")
   * @param {string} [ip] - Client IP (used as key for per-IP soft limiting)
   * @param {string} [ua] - User-Agent (for logging)
   * @returns {{ allowed: boolean, hard?: boolean, retryAfter?: number }}
   */
  function checkCountryBlock(country, ip, ua, site) {
    if (!country) return { allowed: true };
    const config = rules[`country:${country}`];
    if (!config) return { allowed: true };
    if (config.maxAttempts === 0) return { allowed: false, hard: true };
    const result = checkRateLimit(ip ? ipKey(ip) : "all", `country:${country}`, ua, country, undefined, site);
    return { allowed: result.allowed, hard: false, retryAfter: result.retryAfter };
  }

  /**
   * Check subnet-based rate limits for an IP (catches rotating-IP scrapers)
   * @param {string} ip - Client IP address
   * @param {string} ua - User-Agent string (for logging)
   * @returns {{ allowed: boolean, retryAfter: number }}
   */
  function checkSubnetRateLimit(ip, ua, country, via, site) {
    const subnet24 = getSubnet(ip, 24);
    const result24 = checkRateLimit(subnet24, "subnet24", ua, country, via, site);
    const subnet24Count = result24.remaining !== undefined ? (rules.subnet24.maxAttempts - result24.remaining) : 0;
    if (!result24.allowed) {
      return { allowed: false, retryAfter: result24.retryAfter, subnet24Count };
    }

    const subnet16 = getSubnet(ip, 16);
    const result16 = checkRateLimit(subnet16, "subnet16", ua, country, via, site);
    if (!result16.allowed) {
      return { allowed: false, retryAfter: result16.retryAfter, subnet24Count };
    }

    return { allowed: true, retryAfter: 0, subnet24Count };
  }

  /**
   * Check ASN-based rate limit (catches distributed scrapers that rotate
   * IPs/subnets/countries but still funnel through a handful of proxy/hosting
   * ASNs). No-op when the proxy didn't supply an ASN.
   * @param {string} asn - ASN from the X-ASN header nginx sets (geoip2)
   * @param {string} ua - User-Agent string (for logging)
   * @returns {{ allowed: boolean, retryAfter: number }}
   */
  function checkAsnRateLimit(asn, ua, country, via, site) {
    if (!asn) return { allowed: true, retryAfter: 0 };
    const result = checkRateLimit(asnKey(asn, country), "asn", ua, country, via, site);
    return { allowed: result.allowed, retryAfter: result.retryAfter };
  }

  function getCountryStats() {
    return new Map(countryStats);
  }

  /** Shallow copy of ASN aggregate stats (same shape as countryStats entries per tag). */
  function getAsnStats() {
    return new Map(asnStats);
  }

  function resetCountryStats() {
    countryStats.clear();
    asnStats.clear();
    countryStatsWindowStart = clock();
  }



  /**
   * Action rule hit from an app (POST /hit). Same as Sociedad's checkAuthRateLimit: counts the IP
   * (ipKey) against `rule` and, with an email, the lowercased email against `rule + "ByEmail"`.
   * An unknown rule is allowed and logged, like checkRateLimit.
   * @returns {{ allowed, retryAfter, remaining, resetAt, scope }} scope is "ip" or "email" when blocked
   */
  function hit({ rule, ip, email, ua, site }) {
    const ipResult = checkRateLimit(ipKey(ip), rule, ua, undefined, undefined, site);
    if (!ipResult.allowed) {
      return { allowed: false, retryAfter: ipResult.retryAfter, remaining: 0, resetAt: iso(ipResult.resetTime), scope: "ip" };
    }
    if (email) {
      const keyResult = checkRateLimit(String(email).toLowerCase(), rule + "ByEmail", undefined, undefined, undefined, site);
      if (!keyResult.allowed) {
        return { allowed: false, retryAfter: keyResult.retryAfter, remaining: 0, resetAt: iso(keyResult.resetTime), scope: "email" };
      }
    }
    return { allowed: true, retryAfter: 0, remaining: ipResult.remaining, resetAt: iso(ipResult.resetTime), scope: null };
  }

  function iso(date) {
    return date instanceof Date ? date.toISOString() : null;
  }

  /** Active blocks, newest first, for /stats and DELETE /block. */
  function listBlocks() {
    const t = clock();
    const out = [];
    for (const [key, data] of rateLimitStore.entries()) {
      if (data.blocked && data.blockUntil > t) {
        out.push({
          key,
          blockUntil: new Date(data.blockUntil).toISOString(),
          retryAfter: Math.ceil((data.blockUntil - t) / 1000),
          level: (escalationStore.get(key) || {}).level || 0,
          site: data.site || "",
          country: data.country || "",
          ua: summarizeUA(data.ua),
        });
      }
    }
    return out.sort((a, b) => b.retryAfter - a.retryAfter);
  }

  /** Keys at 80% or more of their rule, what Sociedad printed on each block. */
  function nearLimit() {
    const out = [];
    for (const [key, data] of rateLimitStore.entries()) {
      if (data.blocked) continue;
      const rule = ruleFor(key.split(":")[0], data.country);
      if (rule && rule.maxAttempts > 0 && data.count >= Math.ceil(rule.maxAttempts * 0.8)) {
        out.push({ key, count: data.count, max: rule.maxAttempts, site: data.site || "" });
      }
    }
    return out.sort((a, b) => b.count / b.max - a.count / a.max);
  }

  /**
   * Lift a block by its store key ("{rule}:{key}"), or every rule of a bare key ("1.2.3.4").
   * Escalation history is kept, like resetRateLimit.
   * @returns {string[]} the store keys removed
   */
  function unblock(key) {
    const removed = [];
    for (const [storeKey, data] of rateLimitStore.entries()) {
      if (storeKey === key || storeKey.endsWith(":" + key)) {
        rateLimitStore.delete(storeKey);
        removed.push(storeKey);
        if (data.blocked) {
          const line = `✅ [RATE-LIMIT] Block lifted ${storeKey}`;
          logger(line);
          blocksLog(line);
          if (onExpire) safe(onExpire, storeKey, data);
        }
      }
    }
    if (removed.length) markDirty();
    return removed;
  }

  /** SIGHUP: replace the rules in place, counters and blocks stay. */
  function setRules(extra) {
    const next = Object.assign({}, DEFAULT_RULES, extra || {});
    for (const [name, rule] of Object.entries(next)) validateRule(name, rule);
    for (const name of Object.keys(rules)) delete rules[name];
    Object.assign(rules, next);
  }

  function start() {
    stop();
    timers = [
      setInterval(cleanup, CLEANUP_INTERVAL_MS),
      setInterval(flushCountryStats, 60 * 1000),
      setInterval(resetCountryStats, COUNTRY_STATS_WINDOW_MS),
    ];
    for (const t of timers) t.unref();
  }

  function stop() {
    for (const t of timers) clearInterval(t);
    timers = [];
  }

  async function flushLogs() {
    if (blocksLogger) await blocksLogger.flush();
    if (statsLogger) await statsLogger.flush();
  }

  return {
    rules,
    checkRateLimit,
    forceBlockIP,
    checkSubnetRateLimit,
    checkAsnRateLimit,
    checkCountryBlock,
    trackCountry,
    trackCountryBlock,
    getCountryStats,
    getAsnStats,
    resetCountryStats,
    resetRateLimit,
    getRateLimitStats,
    sizes,
    flushCountryStats,
    hit,
    listBlocks,
    nearLimit,
    unblock,
    cleanup,
    setRules,
    exportState,
    importState,
    start,
    stop,
    flushLogs,
  };
}

function validateRule(name, rule) {
  const ok = rule && typeof rule === "object" &&
    Number.isFinite(rule.maxAttempts) && rule.maxAttempts >= 0 &&
    Number.isFinite(rule.windowMs) && rule.windowMs >= 0 &&
    Number.isFinite(rule.blockDurationMs) && rule.blockDurationMs >= 0 &&
    (rule.maxBlockMs === undefined || (Number.isFinite(rule.maxBlockMs) && rule.maxBlockMs > 0));
  if (!ok) throw new Error(`limitador: invalid rule ${JSON.stringify(name)}: ${JSON.stringify(rule)}`);
}

module.exports = {
  createLimiter,
  DEFAULT_RULES,
  MAX_ESCALATION_LEVEL,
  ESCALATION_DECAY_MS,
  asnKey,
  getClientIP,
  ipKey,
  expandIPv6,
  getCDNSource,
  getSubnet,
  summarizeUA,
  getAgentType,
  CRAWLER_UA_RE,
  PREVIEW_UA_RE,
  BOT_UA_RE,
  RENDERER_UA_RE,
};
