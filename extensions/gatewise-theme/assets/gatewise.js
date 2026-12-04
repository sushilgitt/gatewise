/* Gatewise storefront script. Config comes from blocks/gate_embed.liquid. */
(function () {
  var gw = window.Gatewise;
  if (!gw) return;
  var MAIN = gw.main || "main, #MainContent, [role='main']";
  var ATTR = "_gw";
  var MAX_TOKENS = 20;
  var root = (window.Shopify && window.Shopify.routes && window.Shopify.routes.root) || "/";

  // --- Hiding links ---------------------------------------------------------

  // "/fr/products/x/" -> "/products/x", so locale-prefixed links still match.
  function pathOf(href) {
    try {
      return new URL(href, location.origin).pathname
        .replace(/^\/[a-z]{2}(-[a-z]{2})?(?=\/)/i, "")
        .replace(/\/$/, "");
    } catch (e) {
      return "";
    }
  }

  function matches(list, href) {
    var p = pathOf(href);
    for (var i = 0; i < list.length; i++) if (list[i] && p === list[i]) return true;
    return false;
  }

  function hideLinks(node) {
    if (!node.querySelectorAll) return;
    var links = node.querySelectorAll("a[href]");
    for (var i = 0; i < links.length; i++) {
      var a = links[i];
      var href = a.getAttribute("href");
      var inNav = a.closest("header, nav, [role='navigation'], .header, .menu-drawer");
      if (inNav && matches(gw.nav, href)) {
        (a.closest("li") || a).style.display = "none";
      } else if (!inNav && matches(gw.hide, href)) {
        var card =
          a.closest("li, .grid__item, .card-wrapper, .product-card, .product-item, .predictive-search__list-item") || a;
        card.style.display = "none";
      }
    }
  }

  // --- Unlock tokens --------------------------------------------------------

  // Adds tokens to the `_gw` cart attribute, replacing older tokens for the same
  // condition and dropping expired ones.
  function saveTokens(tokens) {
    var now = Date.now() / 1000;
    var uids = tokens.map(function (t) { return t.split(".")[0]; });
    return fetch(root + "cart.js", { credentials: "same-origin" })
      .then(function (r) { return r.json(); })
      .then(function (cart) {
        var kept = ((cart.attributes || {})[ATTR] || "").split(" ").filter(function (t) {
          var p = t.split(".");
          return p.length === 3 && uids.indexOf(p[0]) === -1 && Number(p[1]) > now;
        });
        var attributes = {};
        attributes[ATTR] = kept.concat(tokens).slice(-MAX_TOKENS).join(" ");
        return fetch(root + "cart/update.js", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ attributes: attributes })
        });
      });
  }

  function proxy(path, body) {
    return fetch(gw.proxy + path, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body)
    }).then(function (r) { return r.json(); });
  }

  function afterUnlock(redirect) {
    return function () {
      if (redirect) location.assign(redirect);
      else location.reload();
    };
  }

  // --- Denied view ----------------------------------------------------------

  function el(tag, attrs, text) {
    var node = document.createElement(tag);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (text) node.textContent = text;
    return node;
  }

  function passcodeForm(cond) {
    var form = el("form", { "class": "gatewise-form", style: "display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap;margin:1rem 0" });
    var input = el("input", {
      type: "password",
      autocomplete: "off",
      required: "",
      "aria-label": gw.t.passcode,
      "class": "field__input",
      style: "max-width:16rem;padding:.6rem"
    });
    var button = el("button", { type: "submit", "class": "button button--primary btn" }, gw.t.passcodeButton);
    var error = el("p", { role: "alert", style: "width:100%;margin:.5rem 0 0;color:#b00020" });
    form.appendChild(input);
    form.appendChild(button);
    form.appendChild(error);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      button.disabled = true;
      error.textContent = "";
      proxy("/unlock", { uid: cond.id, value: input.value })
        .then(function (res) {
          if (!res.ok) throw new Error(res.error);
          return saveTokens([res.token]).then(afterUnlock(res.redirect));
        })
        .catch(function () {
          error.textContent = gw.t.passcodeError;
          button.disabled = false;
          input.select();
        });
    });
    return form;
  }

  function confirmButton(cond) {
    var wrap = el("div", { style: "margin:1rem 0" });
    if (cond.p) wrap.appendChild(el("p", { style: "white-space:pre-line" }, cond.p));
    var button = el("button", { type: "button", "class": "button button--primary btn" }, gw.t.confirmButton);
    button.addEventListener("click", function () {
      button.disabled = true;
      proxy("/unlock", { uid: cond.id })
        .then(function (res) {
          if (!res.ok) throw new Error(res.error);
          return saveTokens([res.token]).then(afterUnlock(res.redirect));
        })
        .catch(function () { button.disabled = false; });
    });
    wrap.appendChild(button);
    return wrap;
  }

  function newsletterForm(cond) {
    var form = el("form", { "class": "gatewise-form", style: "display:flex;gap:.5rem;justify-content:center;flex-wrap:wrap;margin:1rem 0" });
    var input = el("input", {
      type: "email",
      autocomplete: "email",
      required: "",
      "aria-label": gw.t.newsletter,
      "class": "field__input",
      style: "max-width:16rem;padding:.6rem"
    });
    var button = el("button", { type: "submit", "class": "button button--primary btn" }, gw.t.newsletterButton);
    var error = el("p", { role: "alert", style: "width:100%;margin:.5rem 0 0;color:#b00020" });
    form.appendChild(input);
    form.appendChild(button);
    form.appendChild(error);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      button.disabled = true;
      error.textContent = "";
      proxy("/subscribe", { uid: cond.id, email: input.value })
        .then(function (res) {
          if (!res.ok) throw new Error(res.error);
          return saveTokens([res.token]).then(afterUnlock());
        })
        .catch(function () {
          error.textContent = gw.t.newsletterError;
          button.disabled = false;
        });
    });
    return form;
  }

  function renderDenied() {
    var remote = gw.remote || [];
    var has = function (t) { return remote.some(function (c) { return c.t === t; }); };
    var guestLogin = gw.action === "login" && !gw.signedIn;

    var message = gw.message;
    if (!message) {
      if (has("passcode")) message = gw.t.passcode;
      else if (has("newsletter")) message = gw.t.newsletter;
      else if (guestLogin) message = gw.t.login;
      else if (has("confirm")) message = remote.some(function (c) { return c.t === "confirm" && c.p; }) ? "" : gw.t.confirm;
      else message = gw.t.denied;
    }

    var box = el("div", {
      "class": "gatewise-denied",
      role: "region",
      "aria-live": "polite",
      style: "max-width:36rem;margin:4rem auto;padding:2rem 1rem;text-align:center"
    });
    if (message) box.appendChild(el("p", { style: "white-space:pre-line;margin:0 0 1rem" }, message));
    remote.forEach(function (c) {
      if (c.t === "passcode") box.appendChild(passcodeForm(c));
      if (c.t === "confirm") box.appendChild(confirmButton(c));
      if (c.t === "newsletter") box.appendChild(newsletterForm(c));
    });
    if (guestLogin) {
      box.appendChild(
        el("a", { href: gw.loginUrl, "class": "button btn" + (has("passcode") ? "" : " button--primary") }, gw.t.loginButton)
      );
    }

    if (gw.mode === "commerce") {
      // Price and buy buttons are hidden by CSS; show the prompt where the buy form was.
      box.style.margin = "1rem 0";
      box.style.padding = "1rem 0";
      box.style.textAlign = "left";
      var form = document.querySelector('form[action*="/cart/add"]');
      if (form && form.parentNode) form.parentNode.insertBefore(box, form);
      return;
    }

    var main = document.querySelector(MAIN);
    if (main) {
      main.innerHTML = "";
      main.appendChild(box);
      main.style.setProperty("visibility", "visible", "important");
    } else {
      document.body.innerHTML = "";
      document.body.appendChild(box);
    }
  }

  // IP conditions need no input: ask the server once per session and reload if
  // anything unlocks. Returns true while a check is in flight.
  function checkIp() {
    var ids = (gw.remote || []).filter(function (c) { return c.t === "ip"; }).map(function (c) { return c.id; });
    if (!ids.length) return false;
    var flag = "gatewise-ip:" + ids.join(",");
    try {
      if (sessionStorage.getItem(flag)) return false;
      sessionStorage.setItem(flag, "1");
    } catch (e) {
      // Storage blocked (private mode): check on every page view instead.
    }
    proxy("/ip", { uids: ids })
      .then(function (res) {
        if (res.ok && res.tokens && res.tokens.length) return saveTokens(res.tokens).then(afterUnlock());
        if (gw.action === "redirect" && gw.redirectUrl && !hasPrompts()) location.replace(gw.redirectUrl);
      })
      .catch(function () {});
    return true;
  }

  // Klaviyo membership: the server looks up the signed-in customer's email, once per session.
  function checkMember() {
    if (!gw.signedIn) return false;
    var ids = (gw.remote || []).filter(function (c) { return c.t === "klaviyo_member"; }).map(function (c) { return c.id; });
    if (!ids.length) return false;
    var flag = "gatewise-member:" + ids.join(",");
    try {
      if (sessionStorage.getItem(flag)) return false;
      sessionStorage.setItem(flag, "1");
    } catch (e) {
      // Storage blocked: check on every page view instead.
    }
    proxy("/member", { uids: ids })
      .then(function (res) {
        if (res.ok && res.tokens && res.tokens.length) return saveTokens(res.tokens).then(afterUnlock());
      })
      .catch(function () {});
    return true;
  }

  // Conditions the visitor acts on (as opposed to ip / klaviyo_member, checked automatically).
  function hasPrompts() {
    return (gw.remote || []).some(function (c) { return c.t !== "ip" && c.t !== "klaviyo_member"; });
  }

  // --- Public JS API ----------------------------------------------------------

  // window.Gatewise.accessGranted(gateId): does this visitor pass the gate?
  // Unknown or disabled gates count as granted, like the Liquid gatewise-access snippet.
  gw.accessGranted = function (gateId) {
    var access = gw.access || {};
    return Object.prototype.hasOwnProperty.call(access, gateId) ? access[gateId] === true : true;
  };
  // window.Gatewise.onReady(callback): runs once the script has applied this page's gates.
  var ready = false;
  gw.onReady = function (callback) {
    if (ready) callback(gw);
    else document.addEventListener("gatewise:ready", function () { callback(gw); }, { once: true });
  };

  // --- Gated variants -------------------------------------------------------

  // Removes gated variants from <select name="id"> pickers and blocks adding
  // them. The checkout function enforces it too; this keeps shoppers from
  // reaching an error there.
  function guardVariants() {
    var denied = (gw.variants || []).filter(Boolean);
    if (!denied.length) return;
    var isDenied = function (id) { return denied.indexOf(String(id)) !== -1; };
    var prune = function () {
      var options = document.querySelectorAll('select[name="id"] option');
      for (var i = 0; i < options.length; i++) if (isDenied(options[i].value)) options[i].remove();
    };
    prune();
    new MutationObserver(prune).observe(document.body, { childList: true, subtree: true });
    document.addEventListener(
      "submit",
      function (e) {
        var form = e.target;
        if (!form || !form.action || form.action.indexOf("/cart/add") === -1) return;
        var input = form.querySelector('[name="id"]');
        if (input && isDenied(input.value)) {
          e.preventDefault();
          e.stopImmediatePropagation();
          var note = form.querySelector(".gatewise-variant-denied");
          if (!note) {
            note = el("p", { "class": "gatewise-variant-denied", role: "alert" }, gw.t.denied);
            form.appendChild(note);
          }
        }
      },
      true
    );
  }

  // Analytics: one beacon per gate per browsing session. Only gate ids are sent.
  function reportBlocked() {
    var ids = gw.blocked || [];
    if (!ids.length || !navigator.sendBeacon) return;
    try {
      var seen = (sessionStorage.getItem("gw_seen") || "").split(",");
      var fresh = ids.filter(function (id) { return seen.indexOf(id) === -1; });
      if (!fresh.length) return;
      navigator.sendBeacon(gw.proxy + "/event", JSON.stringify({ ids: fresh }));
      sessionStorage.setItem("gw_seen", seen.concat(fresh).join(","));
    } catch (e) {
      // Storage blocked (private mode): skip analytics.
    }
  }

  function run() {
    reportBlocked();
    guardVariants();
    if (gw.mode === "commerce" && !gw.denied) {
      checkIp();
      checkMember();
      renderDenied();
    }
    if (gw.denied) {
      var checking = checkIp();
      checking = checkMember() || checking;
      if (gw.action === "redirect" && gw.redirectUrl && !checking && !hasPrompts()) {
        location.replace(gw.redirectUrl);
        return;
      }
      renderDenied();
    }
    if (gw.hide.length || gw.nav.length) {
      hideLinks(document);
      // Catch cards added later: predictive search, infinite scroll, quick view.
      new MutationObserver(function (records) {
        for (var i = 0; i < records.length; i++) {
          var added = records[i].addedNodes;
          for (var j = 0; j < added.length; j++) if (added[j].nodeType === 1) hideLinks(added[j]);
        }
      }).observe(document.body, { childList: true, subtree: true });
    }
    ready = true;
    document.dispatchEvent(new CustomEvent("gatewise:ready", { detail: gw }));
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", run);
  else run();
})();
