(function () {
  "use strict";
  var LANDING_HOSTS = new Set(["custom.kolvika.jewelry", "repair.kolvika.jewelry", "quiz.kolvika.jewelry"]);
  var COOKIE_NAME = "kolvika_utm";
  var COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
  var UTM_KEY = /^utm_[a-z0-9_]{1,63}$/i;
  var CLICK_ID = /^[A-Za-z0-9_-]{1,256}$/;
  var active = { tags: {}, yclid: "", updatedAt: 0 };
  var managedLinks = new WeakMap();

  function isLanding(url) {
    return url.protocol === "https:" && (LANDING_HOSTS.has(url.hostname.toLowerCase()) ||
      (url.hostname.toLowerCase() === "kolvika-jewelry.github.io" && /^\/kolvika(?:\/|$)/.test(url.pathname)));
  }
  function validClickId(value) { return typeof value === "string" && CLICK_ID.test(value) ? value : ""; }
  function readParams(url) {
    var tags = {};
    url.searchParams.forEach(function (value, key) {
      if (UTM_KEY.test(key) && value.trim() && Object.keys(tags).length < 32) tags[key.toLowerCase()] = value.slice(0, 1024);
    });
    var clicks = url.searchParams.getAll("yclid");
    return { tags: tags, yclid: clicks.length === 1 ? validClickId(clicks[0]) : "" };
  }
  function hasMarketingParams(url) {
    var found = false;
    url.searchParams.forEach(function (_, key) { if (UTM_KEY.test(key) || key === "yclid") found = true; });
    return found;
  }
  function empty() { return { tags: {}, yclid: "", updatedAt: 0 }; }
  function readCookie() {
    try {
      var prefix = COOKIE_NAME + "=";
      var item = document.cookie.split(";").map(function (part) { return part.trim(); })
        .find(function (part) { return part.indexOf(prefix) === 0; });
      if (!item) return empty();
      var value = JSON.parse(decodeURIComponent(item.slice(prefix.length)));
      if (!value || typeof value !== "object" || !value.tags || typeof value.tags !== "object" || Array.isArray(value.tags)) return empty();
      var updatedAt = Number(value.updatedAt);
      if (!Number.isFinite(updatedAt) || updatedAt <= 0 || Date.now() - updatedAt > COOKIE_MAX_AGE * 1000 || updatedAt > Date.now() + 60000) return empty();
      var tags = {};
      Object.keys(value.tags).slice(0, 32).forEach(function (key) {
        if (UTM_KEY.test(key) && typeof value.tags[key] === "string") tags[key.toLowerCase()] = value.tags[key].slice(0, 1024);
      });
      return { tags: tags, yclid: validClickId(value.yclid), updatedAt: updatedAt };
    } catch (error) { return empty(); }
  }
  function writeCookie(value) {
    try {
      var serialized = encodeURIComponent(JSON.stringify(value));
      if (serialized.length > 3500) return;
      var legacy = window.location.hostname.toLowerCase() === "kolvika-jewelry.github.io";
      var cookie = COOKIE_NAME + "=" + serialized + "; Max-Age=" + COOKIE_MAX_AGE +
        "; Path=" + (legacy ? "/kolvika/" : "/") + "; SameSite=Lax";
      if (window.location.protocol === "https:") cookie += "; Secure";
      if (LANDING_HOSTS.has(window.location.hostname.toLowerCase())) cookie += "; Domain=.kolvika.jewelry";
      document.cookie = cookie;
    } catch (error) { /* Storage errors must not disable the form. */ }
  }
  function sync() {
    var persisted = readCookie();
    if (persisted.updatedAt > active.updatedAt) active = persisted;
    if (active.updatedAt && Date.now() - active.updatedAt > COOKIE_MAX_AGE * 1000) active = empty();
    return active;
  }
  function decorateLink(link) {
    var href = link.getAttribute("href");
    if (!href || href.charAt(0) === "#") return;
    var previous = managedLinks.get(link);
    var original = previous && previous.decorated === href ? previous.original : href;
    var url;
    try { url = new URL(original, document.baseURI); } catch (error) { return; }
    if (!isLanding(url) || hasMarketingParams(url)) return;
    var current = sync();
    Object.keys(current.tags).forEach(function (key) { url.searchParams.set(key, current.tags[key]); });
    if (current.yclid) url.searchParams.set("yclid", current.yclid);
    var decorated = Object.keys(current.tags).length || current.yclid ? url.href : original;
    managedLinks.set(link, { original: original, decorated: decorated });
    if (href !== decorated) link.setAttribute("href", decorated);
  }
  function decorateLinks(root) {
    if (root && root.matches && root.matches("a[href]")) decorateLink(root);
    if (root && root.querySelectorAll) root.querySelectorAll("a[href]").forEach(decorateLink);
  }
  var url = new URL(window.location.href);
  if (hasMarketingParams(url)) {
    // Replace the bundle atomically: no old Yandex click on a later non-Yandex entry.
    var incoming = readParams(url);
    active = { tags: incoming.tags, yclid: incoming.yclid, updatedAt: Date.now() + Math.random() };
    writeCookie(active);
  } else { active = readCookie(); }
  window.KolvikaUtm = {
    get: function () { return Object.assign({}, sync().tags); },
    getTracking: function () { var v = sync(); return { utm: Object.assign({}, v.tags), yclid: v.yclid }; },
    refreshLinks: function () { decorateLinks(document); }
  };
  decorateLinks(document);
  document.addEventListener("click", function (event) {
    var link = event.target.closest && event.target.closest("a[href]");
    if (link) decorateLink(link);
  }, true);
  if (typeof MutationObserver === "function") {
    new MutationObserver(function (records) {
      records.forEach(function (record) {
        record.addedNodes.forEach(function (node) { if (node.nodeType === 1) decorateLinks(node); });
      });
    }).observe(document.documentElement, { childList: true, subtree: true });
  }
})();
