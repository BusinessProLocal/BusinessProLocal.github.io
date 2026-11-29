// 11/29 (Tom): count who visits businessprolocal.com. Sends the page and where they came from
// (no names, no IP kept) so Tom gets a text for each new person and a morning email.
// Tom's own phone/PC: open businessprolocal.com/?me=1 once on each one and it stops counting it
// (?me=0 turns counting back on).
(function () {
  "use strict";
  try {
    if (!/(^|\.)businessprolocal\.com$/.test(location.hostname)) return; // not the mirror, demos or tests
    const params = new URLSearchParams(location.search);
    if (params.get("me") === "1") localStorage.setItem("bp_me", "1");
    if (params.get("me") === "0") localStorage.removeItem("bp_me");
    if (localStorage.getItem("bp_me") === "1" || navigator.webdriver) return;
    let vid = localStorage.getItem("bp_vid");
    if (!vid) {
      vid = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now()).replace(/[^A-Za-z0-9]/g, "").slice(0, 32);
      localStorage.setItem("bp_vid", vid);
    }
    const body = JSON.stringify({ vid, page: location.pathname, ref: document.referrer || "", utm: params.get("utm_source") || "" });
    const url = "https://business-pro-local.onrender.com/visit";
    if (navigator.sendBeacon) navigator.sendBeacon(url, new Blob([body], { type: "text/plain" }));
    else fetch(url, { method: "POST", body, keepalive: true, mode: "cors", headers: { "Content-Type": "text/plain" } }).catch(() => {});
  } catch (e) { /* counting never gets in the way of the page */ }
})();
