/* ============================================================
   ZufiTech — site behaviour (v2)
   Theme toggle, scroll-reveal,
   count-up, mobile nav, open-now status,
   and the lazy loader for the 3D showroom (home page only).
   No dependencies. Runs on DOMContentLoaded.
   ============================================================ */
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The pages load this file as app.js?v=<release>. The 3D files are loaded with the same ?v=, so a
  // visitor never gets a fresh page with code saved from an older release (bump v= in the pages to release).
  var VER = "";
  try { VER = new URL(document.currentScript.src).search; } catch (e) { /* old browser: no version */ }

  var SVG_OPEN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
  var MOON_SVG = SVG_OPEN + '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';
  var SUN_SVG = SVG_OPEN + '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

  // ---- Theme toggle ----
  function currentTheme() {
    return root.getAttribute("data-theme") || "light";
  }
  function setTheme(t) {
    root.setAttribute("data-theme", t);
    try { localStorage.setItem("zt-theme", t); } catch (e) {}
    var btn = document.getElementById("themeToggle");
    if (btn) {
      btn.innerHTML = t === "dark" ? SUN_SVG : MOON_SVG; // sun shown in dark mode, moon in light
      btn.setAttribute("aria-label", t === "dark" ? "Switch to light mode" : "Switch to dark mode");
    }
  }

  // ---- Reveal on scroll ----
  // After the entrance finishes, the reveal classes are removed so they never
  // hold a transform on the element.
  function settle(el) {
    setTimeout(function () {
      el.classList.remove("reveal", "d1", "d2", "d3", "is-visible");
    }, 1300); // after the longest reveal (0.9s + 0.24s delay), so it never cuts one short
  }
  function initReveal() {
    var els = document.querySelectorAll(".reveal");
    if (!("IntersectionObserver" in window) || !els.length) {
      els.forEach(function (el) { el.classList.add("is-visible"); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) {
          en.target.classList.add("is-visible");
          io.unobserve(en.target);
          settle(en.target);
        }
      });
    }, { threshold: 0.15 });
    els.forEach(function (el) { io.observe(el); });
  }

  // ---- Count-up ----
  function animateCount(el) {
    var target = parseFloat(el.getAttribute("data-count"));
    var suffix = el.getAttribute("data-suffix") || "";
    var dur = 1100, start = null;
    function tick(ts) {
      if (!start) start = ts;
      var p = Math.min((ts - start) / dur, 1);
      var val = target * (0.5 - Math.cos(p * Math.PI) / 2); // ease-in-out
      el.textContent = (target % 1 === 0 ? Math.round(val) : val.toFixed(1)) + suffix;
      if (p < 1) requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  }
  function initCount() {
    var nums = document.querySelectorAll("[data-count]");
    if (!("IntersectionObserver" in window) || !nums.length) {
      nums.forEach(function (el) { el.textContent = el.getAttribute("data-count") + (el.getAttribute("data-suffix") || ""); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { animateCount(en.target); io.unobserve(en.target); }
      });
    }, { threshold: 0.6 });
    nums.forEach(function (el) { io.observe(el); });
  }

  // ---- Mobile nav ----
  function initNav() {
    var toggle = document.getElementById("navToggle");
    var links = document.querySelector(".nav-links");
    if (toggle && links) {
      toggle.addEventListener("click", function () { links.classList.toggle("open"); });
    }
  }

  // ---- Opening hours (shop time, Asia/Kuala_Lumpur) ----
  // Minutes from midnight; a close time above 1440 runs past midnight.
  // 0=Sun ... 6=Sat; null = closed all day. Matches the Google Business Profile:
  // Sun 10:00am-10:30pm, Mon 12:30am-1:30am, Tue-Thu 7:00pm-11:30pm, Fri closed, Sat 10:00am-11:30pm.
  var HOURS = { 0: [600, 1350], 1: [30, 90], 2: [1140, 1410], 3: [1140, 1410], 4: [1140, 1410], 5: null, 6: [600, 1410] };
  var DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  var DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  function fmtTime(mins) {
    var h = Math.floor(mins / 60) % 24, m = mins % 60;
    var suffix = h >= 12 ? "pm" : "am";
    var h12 = h % 12 === 0 ? 12 : h % 12;
    return h12 + ":" + (m < 10 ? "0" : "") + m + suffix;
  }
  function shopNow(date) {
    var parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Kuala_Lumpur", weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(date);
    var o = {};
    parts.forEach(function (p) { o[p.type] = p.value; });
    return { day: DAY_INDEX[o.weekday], t: (parseInt(o.hour, 10) % 24) * 60 + parseInt(o.minute, 10) };
  }
  function openStatus(date) {
    var n = shopNow(date || new Date());
    var today = HOURS[n.day];
    var prev = HOURS[(n.day + 6) % 7];
    if (today && n.t >= today[0] && n.t < today[1]) {
      return { open: true, text: "Open now · closes " + fmtTime(today[1]) };
    }
    if (prev && prev[1] > 1440 && n.t < prev[1] - 1440) {
      return { open: true, text: "Open now · closes " + fmtTime(prev[1]) };
    }
    for (var k = 0; k < 8; k++) { // next opening, skipping closed days
      var d = (n.day + k) % 7, h = HOURS[d];
      if (!h || (k === 0 && n.t >= h[0])) continue;
      var when = k === 0 ? "today" : k === 1 ? "tomorrow" : DAY_NAME[d];
      return { open: false, text: "Closed · opens " + when + " " + fmtTime(h[0]) };
    }
    return { open: false, text: "Closed" };
  }
  function initOpenStatus() {
    var els = document.querySelectorAll("[data-open-status]");
    if (!els.length) return;
    function paint() {
      var s;
      try { s = openStatus(new Date()); } catch (e) { return; }
      els.forEach(function (el) {
        el.textContent = s.text;
        el.classList.toggle("is-open", s.open);
        el.classList.toggle("is-closed", !s.open);
      });
    }
    paint();
    setInterval(paint, 60000);
  }
  window.ZT = { openStatus: openStatus }; // exposed for testing

  // ---- 3D showroom (home page): lazy-loaded, falls back silently ----
  function init3D() {
    if (!document.getElementById("scene3d") || !root.classList.contains("want-3d")) return;
    function go() {
      import("./hero3d.js" + VER).then(function () {
        // laptop + PC teardown sections: only once the phone showroom runs; on failure just hide them
        return import("./device3d.js" + VER).catch(function (err) {
          if (window.console) console.warn("[3D] laptop/PC disabled:", err && err.message);
          root.classList.add("no-device3d");
        });
      }).catch(function (err) {
        if (window.console) console.warn("[3D] disabled:", err && err.message);
        root.classList.remove("want-3d", "is-3d");
      });
    }
    if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 1500 });
    else setTimeout(go, 300);
  }

  document.addEventListener("DOMContentLoaded", function () {
    setTheme(currentTheme());
    var btn = document.getElementById("themeToggle");
    if (btn) btn.addEventListener("click", function () {
      setTheme(currentTheme() === "dark" ? "light" : "dark");
    });
    initNav();
    initOpenStatus();

    if (reduce) {
      document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("is-visible"); });
      document.querySelectorAll("[data-count]").forEach(function (el) {
        el.textContent = el.getAttribute("data-count") + (el.getAttribute("data-suffix") || "");
      });
    } else {
      initReveal();
      initCount();
      init3D();
    }
  });
})();
