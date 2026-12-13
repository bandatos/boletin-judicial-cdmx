"use strict";

// Copiado de abrimos-web-modules (Abrimos.info, commit ab27cf4), lib/icons,
// con data.js y LICENSES.txt (Lucide, ISC/MIT). Sin cambios.

// @abrimos/web-modules/icons. The icon set of the sites: inline SVG with
// names in Spanish, 1em, color of the text (currentColor). The same function
// feeds +abIcono (templates/mixins/icono.pug, as ab.icono) and the views that
// build HTML in JS (Gobernantes' svgIcon, QQW's classification icons).
// Shapes and licenses: ./data.js and ./LICENSES.txt.
//
//   const { icono } = require("@abrimos/web-modules/icons");
//   icono("buscar")                                  // decorative: aria-hidden
//   icono("info", { etiqueta: "Más información" })   // role="img" + aria-label + <title>
//   icono("x", { tamano: 1.5, clase: "red" })        // 1.5em, extra class

const { LUCIDE, MARCAS, FEATHER, ORIGEN } = require("./data");

const NAME = /^[a-z][a-z0-9-]*$/;
const warned = new Set();

function escapeAttr(value) {
    return String(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** True if the name is in the set. */
function existe(nombre) {
    return typeof nombre === "string" && (Object.hasOwn(LUCIDE, nombre) || Object.hasOwn(MARCAS, nombre) || Object.hasOwn(FEATHER, nombre));
}

/** True if the text has the shape of an icon name (what +abIcono takes as a name and not as text). */
function pareceNombre(valor) {
    return typeof valor === "string" && NAME.test(valor);
}

/** Names of the set, sorted. */
function nombres() {
    return [...new Set([...Object.keys(LUCIDE), ...Object.keys(MARCAS), ...Object.keys(FEATHER)])].sort();
}

/** Names of the logos of networks. */
function marcas() {
    return Object.keys(MARCAS).sort();
}

/**
 * SVG of an icon.
 * @param {string} nombre - name in Spanish ("buscar", "flecha-derecha", "whatsapp"…)
 * @param {Object} [opciones]
 * @param {string} [opciones.etiqueta] - what the icon says when there is no text next to it:
 *   role="img", aria-label and <title>. Without it the icon is decorative (aria-hidden)
 * @param {number|string} [opciones.tamano=1] - width and height, in em
 * @param {string} [opciones.clase] - extra class of the <svg>
 * @returns {string} the <svg>, or "" (and a warning, once) when the name is not in the set
 */
function icono(nombre, opciones) {
    const o = opciones && typeof opciones === "object" ? opciones : {};
    const key = typeof nombre === "string" ? nombre.trim().toLowerCase() : "";
    if (!existe(key)) {
        if (!warned.has(key)) {
            warned.add(key);
            console.warn("@abrimos/web-modules/icons: unknown icon " + JSON.stringify(nombre) + ", nothing is drawn");
        }
        return "";
    }
    const size = Number(o.tamano) > 0 ? Number(o.tamano) + "em" : "1em";
    const brand = Object.hasOwn(MARCAS, key);
    const shapes = brand ? '<path d="' + MARCAS[key] + '"/>' : Object.hasOwn(LUCIDE, key) ? LUCIDE[key] : FEATHER[key];
    const paint = brand ? 'fill="currentColor"' : 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';
    const label = o.etiqueta === undefined || o.etiqueta === null ? "" : String(o.etiqueta).trim();
    const a11y = label
        ? 'role="img" aria-label="' + escapeAttr(label) + '"'
        : 'aria-hidden="true" focusable="false"';
    const cls = "ab-icono-svg ab-icono-svg--" + key + (o.clase ? " " + String(o.clase).replace(/[^\w\s-]/g, "") : "");
    return '<svg class="' + cls + '" viewBox="0 0 24 24" width="' + size + '" height="' + size + '" ' + paint + " " + a11y + ">" + (label ? "<title>" + escapeAttr(label) + "</title>" : "") + shapes + "</svg>";
}

module.exports = { icono, existe, pareceNombre, nombres, marcas, ORIGEN };
