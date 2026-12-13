// Copiado sin cambios de abrimos-web-limiter (Abrimos.info), lib/check.js, commit 843e324.
// Para actualizar: copiar el archivo de nuevo y conservar este encabezado.
"use strict";

// The per-request decision of GET /check. Same sequence as the limiter block
// of the app's router it was taken from, with the request
// data coming from the headers nginx sets on the auth_request subrequest
// instead of the app's req. The first rule that blocks wins:
//
//   1. allow list (own IPs, monitoring): pass, not counted
//   2. `skip` paths of the site (static, health): pass, not counted
//   3. agent type by UA (preview, crawler, bot, null)
//   4. country: hard (444) or soft (429 per IP). preview is exempt
//   5. rule of the agent type, per IP. Webhooks are exempt
//   6. expensive routes of the site (item_lookup), off unless enabled
//   7. global per IP (IPv6 by /64). Webhooks are exempt
//   8. subnet /24 and /16, only UAs that don't declare themselves bots
//   9. ASN + country, same condition. Webhooks are exempt
//  10. bots sending POST: 403, except webhooks
//
// Webhooks are the exact paths of `webhooks` in the site config, what
// the app's webhook path list was. Like there, they still go through the
// country and subnet rules.
//
// The client IP is X-Real-IP only. nginx sets it from $remote_addr, which
// real_ip already took from CF-Connecting-IP for Cloudflare ranges
// (real_ip_header in nginx.conf). The app's getClientIP also trusted
// cf-connecting-ip and x-forwarded-for, which a client reaching nginx without
// Cloudflare can forge.

const net = require("net");
const { ipKey, getAgentType, summarizeUA } = require("./core");

const LIMIT_TAGS = { preview: "A=PRV", crawler: "A=CRW", bot: "A=BOT" };

function pathOf(uri) {
    if (!uri || typeof uri !== "string") return "/";
    const q = uri.indexOf("?");
    return q === -1 ? uri : uri.slice(0, q);
}

// "10.0.0.0/8", "2001:db8::/32" or a single address
function buildAllowList(entries = []) {
    const list = new net.BlockList();
    for (const entry of entries) {
        const [addr, bits] = String(entry).split("/");
        const type = net.isIPv6(addr) ? "ipv6" : "ipv4";
        if (!net.isIP(addr)) throw new Error("limitador: invalid allow entry " + JSON.stringify(entry));
        if (bits === undefined) list.addAddress(addr, type);
        else list.addSubnet(addr, Number(bits), type);
    }
    return list;
}

function isAllowed(list, ip) {
    if (!ip || !net.isIP(ip)) return false;
    const plain = /^::ffff:\d+\.\d+\.\d+\.\d+$/i.test(ip) ? ip.slice(7) : ip;
    return list.check(plain, net.isIPv6(plain) ? "ipv6" : "ipv4");
}

// Site config for a host: the entry of `sites` that lists it, or `default`.
function compileSites(config) {
    const byHost = new Map();
    const compile = (name, site = {}) => {
        if (site.mode !== undefined && site.mode !== "shadow" && site.mode !== "enforce") {
            throw new Error(`limitador: mode of site ${name} must be shadow or enforce`);
        }
        return {
        name,
        // Optional per-site mode: overrides the decisor's MODE for this site, to
        // move vhosts from shadow to enforce one by one (docs/diseno.md).
        mode: site.mode || null,
        skip: site.skip || [],
        webhooks: new Set(site.webhooks || []),
        routes: (site.routes || [])
            .filter((r) => r.enabled)
            .map((r) => ({ re: new RegExp(r.pattern), rule: r.rule, agents: r.agents || [null, "bot"] })),
        };
    };
    const fallback = compile("default", (config.sites || {}).default);
    for (const [name, site] of Object.entries(config.sites || {})) {
        if (name === "default") continue;
        const compiled = compile(name, site);
        for (const host of site.hosts || []) byHost.set(host.toLowerCase(), compiled);
    }
    const siteFor = (host) => byHost.get(String(host || "").toLowerCase().split(":")[0]) || fallback;
    siteFor.fallback = fallback;
    return siteFor;
}

/**
 * Reads the request data from the headers of the auth_request subrequest.
 * nginx forwards the original request headers (user-agent, accept-language)
 * and adds the X-* ones in snippets/limitador-server.conf.
 */
function requestFromHeaders(headers) {
    return {
        ip: headers["x-real-ip"] || "",
        site: headers["x-site"] || "",
        uri: headers["x-original-uri"] || "/",
        method: (headers["x-original-method"] || "GET").toUpperCase(),
        ua: headers["user-agent"] || "",
        acceptLanguage: headers["accept-language"] || "",
        country: (headers["x-country-code"] || "").toUpperCase(),
        asn: /^\d+$/.test(headers["x-asn"] || "") ? headers["x-asn"] : "",
        asnOrg: headers["x-asn-org"] || "",
        // Encabezados del navegador para las señales en sombra (senales.js). nginx
        // le pasa al subrequest los del pedido original.
        secFetchMode: headers["sec-fetch-mode"] || "",
        secChUa: headers["sec-ch-ua"] ? true : false,
    };
}

/**
 * @param {Object} limiter - createLimiter() instance
 * @param {Object} config - parsed limitador config (allow, sites)
 * @param {{dev?: boolean, onDefaultHost?: Function}} [options] - dev: localhost skips the subnet rule and Playwright UAs aren't classified, like the app outside production. onDefaultHost(host): a request for a host that no site lists, so it got the `default` site
 * @returns {(request) => null | { action, retryAfter, rule, agent }}
 */
function createChecker(limiter, config, options = {}) {
    const allow = buildAllowList(config.allow);
    const siteFor = compileSites(config);
    const dev = options.dev === true;

    function check(request) {
        const { ip, site: host, uri, method, ua, acceptLanguage, country, asn, asnOrg } = request;
        const site = siteFor(host);
        if (site === siteFor.fallback && options.onDefaultHost) options.onDefaultHost(host || "(sin host)");
        const pathname = pathOf(uri);
        const siteName = host || site.name;

        // What senales.js needs to know about this request, on the request itself
        request.pathname = pathname;
        if (isAllowed(allow, ip) || site.skip.some((prefix) => pathname.startsWith(prefix))) {
            request.exempt = true;
            return null;
        }

        const ipLimitKey = ipKey(ip);
        const limitType = getAgentType({ headers: { "user-agent": ua, "accept-language": acceptLanguage } }, { dev });
        const limitTag = LIMIT_TAGS[limitType] || "A=NON";
        const isWebhook = site.webhooks.has(pathname);
        request.agentType = limitType;
        request.isWebhook = isWebhook;
        const blocked = (action, retryAfter, rule) => {
            limiter.trackCountryBlock(country, limitTag, ip, asn, asnOrg);
            return { action, retryAfter: retryAfter || 0, rule, agent: limitType };
        };

        limiter.trackCountry(country, limitTag, ip, asn, asnOrg);

        // Country block: hard = 444 (silent drop), soft = 429 with Retry-After.
        // Link-preview crawlers (FB/IG/Slack/X/etc.) and AI indexers (GPTBot) are
        // exempted — they often hit from cloud-region IPs (e.g. FB-NL) that would
        // otherwise be caught by the country soft-block before their own bucket.
        const countryCheck = limitType === "preview"
            ? { allowed: true }
            : limiter.checkCountryBlock(country, ipLimitKey, ua, siteName);
        if (!countryCheck.allowed) {
            return blocked(countryCheck.hard ? 444 : 429, countryCheck.retryAfter, "country");
        }

        // Webhook endpoints (Stripe, /api/track) are exempt from the per-IP
        // limitType/global buckets: /api/track is fired several times per real
        // page view.
        if (limitType && !isWebhook) {
            const c = limiter.checkRateLimit(ipLimitKey, limitType, ua, country, undefined, siteName);
            if (!c.allowed) return blocked(429, c.retryAfter, limitType);
        }

        // Expensive routes (item_lookup in the original app, commented out there since
        // it blocked real users). Only routes with `enabled: true` in the config.
        for (const route of site.routes) {
            if (route.agents.includes(limitType) && route.re.test(pathname)) {
                const c = limiter.checkRateLimit(ipLimitKey, route.rule, ua, country, undefined, siteName);
                if (!c.allowed) return blocked(429, c.retryAfter, route.rule);
            }
        }

        if (!isWebhook) {
            const c = limiter.checkRateLimit(ipLimitKey, "global", ua, country, undefined, siteName);
            if (!c.allowed) return blocked(429, c.retryAfter, "global");
        }

        // Subnet-based rate limit (non-bot UAs only — catches rotating-IP scrapers).
        // Webhooks don't count (2026-11-21): /api/track fires one or two times per
        // page view, so a person paging through results quickly (20 pages a minute)
        // doubled their count and hit the /24 cap alone. The original app's router counts
        // them too; its 2 workers hid it by splitting the counter.
        const isLocalhostInDev = dev && (ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1");
        if (!limitType && !isLocalhostInDev) {
            const s = isWebhook ? { allowed: true } : limiter.checkSubnetRateLimit(ip, ua, country, undefined, siteName);
            if (!s.allowed) return blocked(429, s.retryAfter, "subnet");

            // ASN, keyed by ASN and country. Webhooks don't count: /api/track
            // inflated the ASN count (2026-10-14).
            if (!isWebhook) {
                const a = limiter.checkAsnRateLimit(asn, ua, country, undefined, siteName);
                if (!a.allowed) return blocked(429, a.retryAfter, "asn");
            }
        }

        // Block bots from submitting forms. Machine-to-machine webhooks
        // (Stripe) POST without Accept-Language and are classified as bots.
        if (limitType && method === "POST" && !isWebhook) {
            return { action: 403, retryAfter: 0, rule: "bot_post", agent: limitType };
        }

        return null;
    }
    // Mode of the site of a host: "shadow", "enforce" or null (the decisor's MODE)
    check.modeFor = (host) => siteFor(host).mode;

    // Agent type for the app, sent back to nginx as X-Limit-Agent: "human",
    // "preview", "crawler" or "bot". Every request gets one, also the allow
    // list and the `skip` paths. On webhooks only the User-Agent decides: a
    // page beacon (sendBeacon to /api/track) may come without Accept-Language,
    // which the rules count as a bot. The apps' track did the same.
    check.classify = (request) => {
        const site = siteFor(request.site);
        const acceptLanguage = site.webhooks.has(pathOf(request.uri)) ? request.acceptLanguage || "-" : request.acceptLanguage;
        return getAgentType({ headers: { "user-agent": request.ua, "accept-language": acceptLanguage } }, { dev }) || "human";
    };
    return check;
}

module.exports = { createChecker, requestFromHeaders, buildAllowList, isAllowed, pathOf, summarizeUA };
