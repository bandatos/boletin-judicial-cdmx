// event-logs.js — copiado de abrimos-web-modules/lib/event-logs/index.js
// (Abrimos.info, commit ab27cf4, 2026-12), sin cambios salvo este encabezado.
// Logs en archivo, una línea por evento, con tope por hora opcional.

// Dedicated logs for low-volume events, apart from the pm2 log. Ported from
// sociedad-web-front/lib/event-logs.js (and its copies in Pídala and
// Gobernantes):
// - One line per event, `ISO_timestamp + "  " + line`, appended so
//   logrotate's copytruncate is safe.
// - createCappedLog adds an hourly cap so a flood (a page with many CSP
//   violations, or someone posting fake reports) cannot fill the disk. The
//   first line over the cap says so, the rest of the hour is dropped.
// - `instance` adds a suffix per pm2 cluster worker (Sociedad passes
//   NODE_APP_INSTANCE), so two workers never write the same file.
// - The directory is created on the first write.
// The module reads no environment variable and has no state of its own: each
// app builds its logs with its own directory.

const fs = require("fs");
const path = require("path");

function logPathFor(dir, name, instance) {
    if (typeof dir !== "string" || dir === "") throw new TypeError("event-logs: `dir` is required");
    if (typeof name !== "string" || name === "") throw new TypeError("event-logs: `name` is required");
    const suffix = instance !== undefined && instance !== null && instance !== "" ? "." + instance : "";
    return path.join(dir, name + suffix + ".log");
}

// Plain appender: every call writes one line. Writes are chained so lines
// keep their order; flush() resolves when everything queued is on disk.
function createLog(name, options = {}) {
    const { dir, instance, now = () => new Date() } = options;
    const logPath = logPathFor(dir, name, instance);
    let dirReady = false;
    let pending = Promise.resolve();

    function writeLine(line, date = now()) {
        if (!dirReady) {
            try {
                fs.mkdirSync(dir, { recursive: true });
            }
            catch (e) {
                console.error(new Date(), "event-logs: cannot create", dir, e.message);
            }
            dirReady = true;
        }
        const text = date.toISOString() + "  " + line + "\n";
        pending = pending.then(() => fs.promises.appendFile(logPath, text)).catch(() => {});
    }

    return { write: writeLine, flush: () => pending, path: logPath };
}

function serialize(meta) {
    if (typeof meta === "string") return meta;
    try {
        return JSON.stringify(meta);
    }
    catch (e) {
        return "[unserializable meta]";
    }
}

// Returns write(meta), with write.flush() and write.path. `tag` goes in
// brackets at the start of each line, `maxPerHour` lines per UTC hour.
function createCappedLog(name, options = {}) {
    const { tag = name.toUpperCase(), maxPerHour = 2000, now = () => new Date() } = options;
    const log = createLog(name, options);
    let hourKey = null;
    let count = 0;

    function write(meta) {
        const date = now();
        const key = date.toISOString().slice(0, 13);
        if (key !== hourKey) {
            hourKey = key;
            count = 0;
        }
        count++;
        if (count > maxPerHour + 1) return;
        let line;
        if (count === maxPerHour + 1) {
            line = "[" + tag + "] cap of " + maxPerHour + "/hour reached, dropping until next hour";
        }
        else {
            line = "[" + tag + "] " + serialize(meta);
        }
        log.write(line, date);
    }
    write.flush = log.flush;
    write.path = log.path;
    return write;
}

// Keep only scheme + host (+ path when keepPath) of a URL. Reports carry full
// URLs with query strings (search terms, tokens), which we don't need.
// Non-URL values ("inline", "eval", "data") pass through.
function trimUrl(value, keepPath = false) {
    if (!value || typeof value !== "string") return value || null;
    try {
        const u = new URL(value);
        return keepPath ? u.origin + u.pathname : u.origin;
    }
    catch (e) {
        return value.slice(0, 100);
    }
}

module.exports = { createLog, createCappedLog, trimUrl };
