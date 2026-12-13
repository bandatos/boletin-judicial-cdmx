// ayuda.js — copiado de abrimos-web-modules/static/abrimos/js/ayuda.js (Abrimos.info,
// commit ab27cf4). Cambio: en un globo que envuelve un control con texto propio
// (+conAyuda), el control queda descrito por el globo (aria-describedby).

// +abAyuda: Escape, touch toggle and position of the bubble. Without this file CSS shows it with :hover and
// :focus-within. With it: Escape closes (the focus stays where it is), a touch toggles it, touching outside or
// leaving with the pointer or the focus closes it, and the bubble goes above the control, below if it does not
// fit, and never leaves the viewport. No eval, no inline handlers, no HTML from text.
(function () {
  "use strict";
  // once, also when a page links it twice (the base layout and a site that calls +abAyudaAssets)
  if (window.abAyuda) return;

  var MARGIN = 8;
  var SEL = "[data-ab-ayuda]";

  function globo(wrap) {
    return wrap.querySelector(".ab-ayuda__globo");
  }

  function visible(wrap) {
    if (wrap.hasAttribute("data-ab-cerrado")) return false;
    return wrap.hasAttribute("data-ab-abierto") || wrap.matches(":hover") || wrap.matches(":focus-within");
  }

  // The bands pinned at the top of the window (the header of the site, the pinned breadcrumbs, the pinned search bar of
  // filters.js): a bubble above a control under them would sit on top of them, so their bottom is the top edge. Not the bands
  // that hold the control (the actions in the pinned breadcrumbs open their bubble below, over the page).
  var BANDS = '[data-ab-pegado="encabezado"], .ab-migas--pegada, .ab-filters--pegada';
  function topEdge(wrap, c) {
    var edge = 0;
    var list = document.querySelectorAll(BANDS);
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (b.contains(wrap)) continue;
      var p = getComputedStyle(b).position;
      if (p !== "sticky" && p !== "fixed") continue;
      var r = b.getBoundingClientRect();
      // only a band that is stuck at the top now and above the control
      if (r.height && r.top < window.innerHeight / 3 && r.bottom <= c.top + 1) edge = Math.max(edge, r.bottom);
    }
    return edge;
  }

  // A box that is not the viewport and holds the bubble (an ancestor with transform, filter or contain: a popover that moves in)
  // moves the fixed bubble, and if that box or one inside it cuts its overflow, it cuts the bubble too. The top layer (the
  // Popover API) is out of both: the bubble goes there, with the same DOM, so the CSS of the page still applies.
  var TOP_LAYER = typeof HTMLElement !== "undefined" && typeof HTMLElement.prototype.showPopover === "function";
  function toTopLayer(g) {
    if (!TOP_LAYER) return false;
    if (!g.hasAttribute("popover")) g.setAttribute("popover", "manual");
    try { if (!g.matches(":popover-open")) g.showPopover(); } catch (e) { return false; }
    return true;
  }

  function place(wrap) {
    var g = globo(wrap);
    if (!g) return;
    // once in the top layer it stays there: open it before measuring (closed, a popover has no box)
    if (g.hasAttribute("popover")) toTopLayer(g);
    var c = wrap.getBoundingClientRect();
    var vw = document.documentElement.clientWidth;
    var vh = document.documentElement.clientHeight;
    var w = g.offsetWidth;
    var h = g.offsetHeight;
    var top = topEdge(wrap, c);
    var pref = wrap.getAttribute("data-ab-pos") === "abajo" ? "abajo" : "arriba";
    var lado = pref;
    var room = { arriba: c.top - h >= top + MARGIN, abajo: c.bottom + h <= vh - MARGIN };
    if (!room[pref] && room[pref === "arriba" ? "abajo" : "arriba"]) lado = pref === "arriba" ? "abajo" : "arriba";
    else if (!room[pref]) lado = c.top - top > vh - c.bottom ? "arriba" : "abajo";
    wrap.setAttribute("data-ab-lado", lado);
    var x = Math.max(MARGIN, Math.min(c.left + c.width / 2 - w / 2, vw - w - MARGIN));
    var y = lado === "arriba" ? c.top - h : c.bottom;
    wrap.style.setProperty("--ab-ayuda-x", x + "px");
    wrap.style.setProperty("--ab-ayuda-y", y + "px");
    var r = g.getBoundingClientRect();
    if (Math.abs(r.left - x) <= 1 && Math.abs(r.top - y) <= 1) return;
    // A containing block that is not the viewport: to the top layer, and if the browser has no Popover API, correct the offset
    if (toTopLayer(g)) {
      r = g.getBoundingClientRect();
      if (Math.abs(r.left - x) <= 1 && Math.abs(r.top - y) <= 1) return;
    }
    wrap.style.setProperty("--ab-ayuda-x", x + (x - r.left) + "px");
    wrap.style.setProperty("--ab-ayuda-y", y + (y - r.top) + "px");
  }

  function show(wrap) {
    wrap.removeAttribute("data-ab-cerrado");
    place(wrap);
  }

  function hide(wrap) {
    wrap.removeAttribute("data-ab-abierto");
    wrap.setAttribute("data-ab-cerrado", "");
    var g = globo(wrap);
    try { if (g && g.hasAttribute("popover") && g.matches(":popover-open")) g.hidePopover(); } catch (e) { /* closed already */ }
  }

  function init(wrap) {
    if (wrap.hasAttribute("data-ab-ayuda-listo")) return;
    var g = globo(wrap);
    if (!g) return;
    wrap.setAttribute("data-ab-ayuda-listo", "");
    wrap.classList.add("ab-ayuda--js");
    // Mode 1 without aria-label on the control: it takes the text of the bubble (textContent, never HTML)
    if (!wrap.classList.contains("ab-ayuda--info")) {
      var ctl = wrap.querySelector("a, button, input, select, textarea, [tabindex]");
      if (ctl && !ctl.hasAttribute("aria-label") && !ctl.hasAttribute("aria-labelledby") && !ctl.textContent.trim()) {
        ctl.setAttribute("aria-label", g.textContent.trim());
      } else if (ctl && g.id && !ctl.hasAttribute("aria-describedby")) {
        ctl.setAttribute("aria-describedby", g.id);
      }
    }
    wrap.addEventListener("pointerenter", function (e) {
      if (e.pointerType === "touch") return;
      show(wrap);
    });
    wrap.addEventListener("pointerleave", function (e) {
      if (e.pointerType === "touch") return;
      wrap.removeAttribute("data-ab-abierto");
      // A focus left by a mouse click does not keep it open; a focus by keyboard does
      if (!wrap.matches(":focus-within") || !wrap.querySelector(":focus-visible")) hide(wrap);
    });
    wrap.addEventListener("focusin", function () {
      show(wrap);
    });
    wrap.addEventListener("focusout", function (e) {
      if (!wrap.contains(e.relatedTarget)) {
        wrap.removeAttribute("data-ab-abierto");
        if (!wrap.matches(":hover")) hide(wrap);
      }
    });
    wrap.addEventListener("click", function (e) {
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      // a control that is its own .ab-ayuda (the menu button): touching it does its thing, the globe stays closed
      if (wrap.matches("a, button")) return;
      var info = wrap.classList.contains("ab-ayuda--info");
      if (info && wrap.hasAttribute("data-ab-abierto") && !wrap.hasAttribute("data-ab-cerrado")) {
        hide(wrap);
      } else {
        wrap.setAttribute("data-ab-abierto", "");
        show(wrap);
      }
    });
  }

  function initAll(root) {
    var list = (root || document).querySelectorAll(SEL);
    for (var i = 0; i < list.length; i++) init(list[i]);
  }

  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    var list = document.querySelectorAll(SEL);
    for (var i = 0; i < list.length; i++) if (visible(list[i])) hide(list[i]);
  });

  document.addEventListener("pointerdown", function (e) {
    var list = document.querySelectorAll(SEL + "[data-ab-abierto], " + SEL + "[data-ab-cerrado]");
    for (var i = 0; i < list.length; i++) {
      if (list[i].contains(e.target)) continue;
      list[i].removeAttribute("data-ab-abierto");
      list[i].removeAttribute("data-ab-cerrado");
      if (e.pointerType === "touch" && list[i].contains(document.activeElement)) document.activeElement.blur();
    }
  });

  function reposition() {
    var list = document.querySelectorAll(SEL + "[data-ab-ayuda-listo]");
    for (var i = 0; i < list.length; i++) if (visible(list[i])) place(list[i]);
  }
  window.addEventListener("resize", reposition);
  window.addEventListener("scroll", reposition, true);

  // for the controls that other scripts add later (the actions in the pinned breadcrumbs, pegado.js)
  window.abAyuda = { init: initAll };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { initAll(); });
  else initAll();
})();
