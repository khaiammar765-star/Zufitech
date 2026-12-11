/* ============================================================
   ZufiTech — site behaviour (v2)
   Theme toggle, scroll progress + nav state, scroll-reveal,
   count-up, mobile nav, card tilt/spotlight, open-now status,
   and the lazy loader for the 3D showroom (home page only).
   No dependencies. Runs on DOMContentLoaded.
   ============================================================ */
(function () {
  "use strict";
  var root = document.documentElement;
  var reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var finePointer = window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches;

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

  // ---- Scroll progress bar + nav state ----
  function initScrollUI() {
    var nav = document.querySelector(".site-nav");
    var bar = null;
    if (!reduce) {
      bar = document.createElement("div");
      bar.className = "scroll-progress";
      bar.setAttribute("aria-hidden", "true");
      document.body.insertBefore(bar, document.body.firstChild);
    }
    var ticking = false;
    function apply() {
      ticking = false;
      var y = window.scrollY || window.pageYOffset;
      if (nav) nav.classList.toggle("is-scrolled", y > 8);
      if (bar) {
        var max = document.documentElement.scrollHeight - window.innerHeight;
        bar.style.transform = "scaleX(" + (max > 0 ? Math.min(1, y / max) : 0).toFixed(4) + ")";
      }
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; requestAnimationFrame(apply); }
    }, { passive: true });
    window.addEventListener("resize", apply);
    apply();
  }

  // ---- Reveal on scroll ----
  // After the entrance finishes, the reveal classes are removed so the card
  // tilt (which also uses transform) is not blocked by them.
  function settle(el) {
    setTimeout(function () {
      el.classList.remove("reveal", "d1", "d2", "d3", "is-visible");
    }, 1000);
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

  // ---- Card tilt + spotlight (mouse devices only) ----
  function initTilt() {
    if (reduce || !finePointer) return;
    var sel = ".service-card,.feature-item,.review-card,.dealer-card,.step-item,.supplier-card,.price-row";
    document.querySelectorAll(sel).forEach(function (el) {
      el.addEventListener("pointermove", function (e) {
        var r = el.getBoundingClientRect();
        var px = (e.clientX - r.left) / r.width;
        var py = (e.clientY - r.top) / r.height;
        el.style.setProperty("--mx", (px * 100).toFixed(1) + "%");
        el.style.setProperty("--my", (py * 100).toFixed(1) + "%");
        el.style.setProperty("--rx", ((0.5 - py) * 7).toFixed(2) + "deg");
        el.style.setProperty("--ry", ((px - 0.5) * 9).toFixed(2) + "deg");
      });
      el.addEventListener("pointerleave", function () {
        el.style.setProperty("--rx", "0deg");
        el.style.setProperty("--ry", "0deg");
      });
    });
  }

  // ---- Opening hours (shop time, Asia/Kuala_Lumpur) ----
  // Minutes from midnight; a close time above 1440 runs past midnight.
  // 0=Sun ... 6=Sat. Mon-Thu 7:00pm-11:30pm, Fri 8:00pm-12:00am, Sat-Sun 12:00pm-1:00am.
  var HOURS = { 0: [720, 1500], 1: [1140, 1410], 2: [1140, 1410], 3: [1140, 1410], 4: [1140, 1410], 5: [1200, 1440], 6: [720, 1500] };
  var DAY_INDEX = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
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
    if (n.t >= today[0] && n.t < today[1]) {
      return { open: true, text: "Open now · closes " + fmtTime(today[1]) };
    }
    if (prev[1] > 1440 && n.t < prev[1] - 1440) {
      return { open: true, text: "Open now · closes " + fmtTime(prev[1]) };
    }
    if (n.t < today[0]) {
      return { open: false, text: "Closed · opens today " + fmtTime(today[0]) };
    }
    return { open: false, text: "Closed · opens tomorrow " + fmtTime(HOURS[(n.day + 1) % 7][0]) };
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
      import("./hero3d.js").catch(function (err) {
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
    initScrollUI();
    initOpenStatus();

    if (reduce) {
      document.querySelectorAll(".reveal").forEach(function (el) { el.classList.add("is-visible"); });
      document.querySelectorAll("[data-count]").forEach(function (el) {
        el.textContent = el.getAttribute("data-count") + (el.getAttribute("data-suffix") || "");
      });
    } else {
      initReveal();
      initCount();
      initTilt();
      init3D();
    }
  });
})();
