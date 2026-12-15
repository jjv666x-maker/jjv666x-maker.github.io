/* MADAR owner view toggle - minimal single-button injector.
 * Inserts ONE button only, immediately after the existing
 * "تسجيل خروج المدير" pill (or the customer logout button).
 * On click it calls the app bridge (window.__MADAR_VIEW_SWITCH__)
 * to switch the real view and load customer data; it never touches auth.
 * Visible only when the owner logout pill exists in the DOM (owner-verified).
 * Profile card DOM is never moved, restyled or hidden.
 */
(function () {
  "use strict";

  var LS_KEY = "madar_view_mode";
  var LOGOUT_SELECTOR = 'button[aria-label="تسجيل خروج المدير"]';
  var CUST_LOGOUT_SELECTOR = "button.customer-profile-logout";
  var BRIDGE_NAME = "__MADAR_VIEW_SWITCH__";
  var lastPillClass = "";
  var synced = false;
  var TOGGLE_ID = "madar-view-toggle";
  var STYLE_ID = "madar-view-toggle-style";
  var LABELS = {
    owner: "تبديل إلى حساب الزبون",
    customer: "تبديل إلى حساب المالك"
  };

  function getMode() {
    try {
      return localStorage.getItem(LS_KEY) === "customer" ? "customer" : "owner";
    } catch (e) {
      return "owner";
    }
  }

  function setMode(mode) {
    try {
      localStorage.setItem(LS_KEY, mode);
    } catch (e) {}
  }

  function findLogout() {
    return (
      document.querySelector(LOGOUT_SELECTOR) ||
      document.querySelector(CUST_LOGOUT_SELECTOR)
    );
  }

  function switchView(mode) {
    var tries = 0;
    function attempt() {
      var bridge = null;
      try { bridge = window[BRIDGE_NAME]; } catch (e) {}
      if (bridge) {
        try {
          if (mode === "customer") { if (bridge.openCustomer) bridge.openCustomer(); }
          else { if (bridge.openOwner) bridge.openOwner(); }
        } catch (e) {}
        return;
      }
      if (++tries < 50) setTimeout(attempt, 100);
    }
    attempt();
  }

  function updateLabel() {
    var btn = document.getElementById(TOGGLE_ID);
    if (!btn) return;
    var label = LABELS[getMode()];
    /* Guard: assigning textContent always creates a childList mutation,
     * even when identical. Our MutationObserver watches childList, so an
     * unconditional assignment re-triggers itself forever and freezes the
     * main thread (verified live: tab froze on "checking session").
     * Only touch the DOM when the label actually changes. */
    if (btn.textContent !== label) btn.textContent = label;
  }

  /* Customer hiding applies ONLY outside the profile page.
   * Never touch anything inside #madar-manager-profile, #madar-manager-tools
   * or main.profile-scope, so the profile screen stays pixel-identical. */
  function tagOutsideControls() {
    var buttons = document.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      var b = buttons[i];
      if (b.id === TOGGLE_ID) continue;
      var insideProfile = false;
      try {
        insideProfile =
          !!b.closest("#madar-manager-profile") ||
          !!b.closest("#madar-manager-tools") ||
          !!b.closest("main.profile-scope");
      } catch (e) {
        insideProfile = true; /* fail safe: do not hide */
      }
      if (insideProfile) continue;
      var t = (b.textContent || "").trim();
      if (
        t === "تعديل" || t === "إخفاء" || t === "إظهار" ||
        t === "حذف" || t === "حذف نهائي" || t === "استعادة"
      ) {
        b.classList.add("madar-customer-hide");
      }
    }
  }

  function applyMode(mode) {
    var m = mode === "customer" ? "customer" : "owner";
    if (document.documentElement) document.documentElement.dataset.madarView = m;
    if (document.body) document.body.dataset.madarView = m;
    updateLabel();
    tagOutsideControls();
  }

  function injectStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement("style");
    s.id = STYLE_ID;
    s.textContent = 'body[data-madar-view="customer"] .madar-customer-hide{display:none!important}';
    if (document.head) document.head.appendChild(s);
  }

  function ensureToggle() {
    var logout = findLogout();
    var existing = document.getElementById(TOGGLE_ID);
    if (!logout) {
      if (existing && existing.remove) existing.remove();
      return null;
    }
    if (existing) {
      if (existing.previousElementSibling !== logout) logout.after(existing);
      return existing;
    }
    var btn = document.createElement("button");
    btn.id = TOGGLE_ID;
    btn.type = "button";
    btn.setAttribute("aria-label", LABELS[getMode()]);
    /* Reuse the manager logout pill's exact classes; if first seen in the
     * customer view, fall back to the saved pill classes. */
    if (logout.getAttribute("aria-label") === "تسجيل خروج المدير") lastPillClass = logout.className;
    btn.className = lastPillClass || logout.className;
    btn.textContent = LABELS[getMode()];
    btn.addEventListener("click", function () {
      var next = getMode() === "owner" ? "customer" : "owner";
      setMode(next);
      btn.setAttribute("aria-label", LABELS[next]);
      applyMode(next);
      switchView(next);
    });
    logout.after(btn);
    return btn;
  }

  function init() {
    injectStyle();
    ensureToggle();
    applyMode(getMode());
    if (!synced && getMode() === "customer") {
      synced = true;
      switchView("customer");
    }
    /* React renders the logout pill after mount; watch for it. */
    if (typeof MutationObserver !== "undefined" && document.body) {
      var mo = new MutationObserver(function () {
        ensureToggle();
        applyMode(getMode());
      });
      mo.observe(document.body, { childList: true, subtree: true });
    }
  }

  var api = {
    getMode: getMode,
    setMode: setMode,
    applyMode: applyMode,
    findLogout: findLogout,
    switchView: switchView,
    ensureToggle: ensureToggle,
    LABELS: LABELS,
    LOGOUT_SELECTOR: LOGOUT_SELECTOR,
    TOGGLE_ID: TOGGLE_ID,
    LS_KEY: LS_KEY
  };

  if (typeof window !== "undefined") window.MadarOwnerToggle = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  if (typeof document !== "undefined") {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", init);
    } else {
      init();
    }
  }
})();
