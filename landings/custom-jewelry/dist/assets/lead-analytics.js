(function () {
  "use strict";

  var COUNTER_ID = 112938684;
  function leadEndpoint() {
    var url = new URL(window.location.href);
    if (["custom.kolvika.jewelry", "repair.kolvika.jewelry", "quiz.kolvika.jewelry"].includes(url.hostname)) return "/api/leads";
    if (url.protocol !== "https:" || url.hostname !== "kolvika-jewelry.github.io") return "";
    var path = url.pathname.replace(/index\.html$/, "").replace(/\/$/, "");
    var host = { "/kolvika": "custom", "/kolvika/repair": "repair", "/kolvika/quiz": "quiz" }[path];
    return host ? "https://" + host + ".kolvika.jewelry/api/leads" : "";
  }
  var LEAD_ENDPOINT = leadEndpoint();
  var clientId = "";
  var formStates = new WeakMap();

  function syncClientIdFields() {
    document.querySelectorAll("form").forEach(function (form) {
      syncFormFields(form);
    });
  }

  function tracking() {
    if (window.KolvikaUtm && typeof window.KolvikaUtm.getTracking === "function") return window.KolvikaUtm.getTracking();
    var params = new URLSearchParams(window.location.search), tags = {}, incoming = false;
    params.forEach(function (value, key) {
      if (/^utm_/i.test(key)) { incoming = true; tags[key.toLowerCase()] = value; }
      if (key === "yclid") incoming = true;
    });
    var ids = params.getAll("yclid"), yclid = ids.length === 1 && /^[A-Za-z0-9_-]{1,256}$/.test(ids[0]) ? ids[0] : "";
    if (!incoming && window.KolvikaUtm && typeof window.KolvikaUtm.get === "function") tags = window.KolvikaUtm.get();
    return { utm: tags, yclid: yclid };
  }

  function syncFormFields(form) {
    var values = { ym_client_id: clientId, yclid: tracking().yclid, ym_counter: String(COUNTER_ID) };
    Object.keys(values).forEach(function (name) {
      var field = form.querySelector('input[name="' + name + '"]');
      if (!field) {
        field = document.createElement("input"); field.type = "hidden"; field.name = name; form.appendChild(field);
      }
      field.value = values[name];
    });
  }

  function requestClientId(done) {
    if (clientId || typeof window.ym !== "function") {
      done(clientId);
      return;
    }
    var finished = false;
    var timeout = window.setTimeout(function () { finish(""); }, 400);
    function finish(value) {
      if (value && /^\d+$/.test(String(value))) {
        clientId = String(value);
        syncClientIdFields();
      }
      if (finished) return;
      finished = true;
      window.clearTimeout(timeout);
      done(clientId);
    }
    try {
      window.ym(COUNTER_ID, "getClientID", finish);
    } catch (error) {
      finish("");
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncClientIdFields);
  } else {
    syncClientIdFields();
  }
  requestClientId(function () {});

  function reachGoal(name) {
    if (typeof window.ym === "function") {
      try {
        window.ym(COUNTER_ID, "reachGoal", name);
      } catch (error) {
        // Сбой счётчика не меняет результат сохранения заявки.
      }
    }
  }

  function makeRequestId() {
    return window.crypto && typeof window.crypto.randomUUID === "function"
      ? window.crypto.randomUUID()
      : "";
  }

  function feedback(form, state, phase, message) {
    var button = form.querySelector('[type="submit"]');
    if (button) {
      button.disabled = phase !== "error";
      button.textContent = phase === "pending" ? "Отправляем…" :
        phase === "success" ? "Заявка отправлена" : state.buttonLabel;
    }
    var note = form.querySelector(".lead-send-status");
    if (!note) {
      note = document.createElement("p");
      note.className = "lead-send-status";
      note.setAttribute("role", "status");
      note.setAttribute("aria-live", "polite");
      note.style.gridColumn = "1 / -1";
      note.style.fontSize = "14px";
      note.style.lineHeight = "1.4";
      note.style.margin = "12px 0 0";
      form.appendChild(note);
    }
    note.textContent = message;
  }

  function sendAndConfirm(state) {
    var requestId = state.data.request_id;
    state.attempts++;
    return new Promise(function (resolve, reject) {
      var controller = typeof window.AbortController === "function" ? new window.AbortController() : null;
      var timeout = window.setTimeout(function () { if (controller) controller.abort(); reject(new Error("lead_timeout")); }, 30000);
      fetch(LEAD_ENDPOINT, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(state.data),
      credentials: "omit",
      signal: controller ? controller.signal : undefined,
      keepalive: true
    }).then(function (response) {
      if (response.type === "opaque") return false;
      return response.json().catch(function () { return {}; }).then(function (body) {
        return response.ok && body.ok === true &&
          body.saved === true && body.request_id === requestId;
      });
    }).then(function (saved) { window.clearTimeout(timeout); resolve(saved); }, function (error) { window.clearTimeout(timeout); reject(error); });
    });
  }

  window.KolvikaLead = {
    submit: function (payload, form) {
      if (!form) return Promise.resolve({ ok: false, reason: "missing_form" });
      if (!LEAD_ENDPOINT) return Promise.resolve({ ok: false, reason: "unsupported_origin" });
      var signature = JSON.stringify(payload || {});
      var state = formStates.get(form);
      if (state && state.promise) return state.promise;
      if (state && state.confirmed) return Promise.resolve({ ok: true });
      if (state && state.signature !== signature) {
        feedback(form, state, "error", "Не удалось подтвердить отправку. Свяжитесь с нами, чтобы проверить заявку.");
        return Promise.resolve({ ok: false, reason: "changed" });
      }
      var requestId = state ? state.data.request_id : makeRequestId();
      if (!requestId) {
        var fallback = state || { buttonLabel: form.querySelector('[type="submit"]')?.textContent || "Отправить" };
        feedback(form, fallback, "error", "Не получилось отправить заявку. Попробуйте ещё раз.");
        return Promise.resolve({ ok: false, reason: "no_request_id" });
      }
      var captured = tracking(), tags = captured.utm;
      var data = state ? state.data : Object.assign(
        {
          landing: document.body.dataset.landing || document.title,
          type: "Заявка",
          page: window.location.href,
          referrer: document.referrer || "",
          utm: tags,
          yclid: captured.yclid,
          ym_counter: String(COUNTER_ID),
          request_id: requestId
        },
        payload || {}
      );
      data.request_id = requestId;
      if (!state) {
        data.utm = tags; data.yclid = captured.yclid; data.ym_counter = String(COUNTER_ID);
        state = {
          data: data,
          signature: signature,
          attempts: 0,
          confirmed: false,
          buttonLabel: form.querySelector('[type="submit"]')?.textContent || "Отправить"
        };
        formStates.set(form, state);
      }
      feedback(form, state, "pending", "Отправляем заявку…");
      syncFormFields(form);
      // Freeze the complete payload before the first POST. Late analytics must
      // not change a retry's hash or create a second lead after an unknown result.
      var ready = state.attempts ? Promise.resolve() : new Promise(function (resolve) {
        requestClientId(function (id) { data.ym_client_id = id; resolve(); });
      });
      state.promise = ready.then(function () { return sendAndConfirm(state); }).then(function (saved) {
        if (saved) {
          state.confirmed = true;
          reachGoal("lead_submit");
          feedback(form, state, "success", "Спасибо! Заявка принята. Мы свяжемся с вами по указанному номеру.");
          state.promise = null;
          return { ok: true };
        }
        feedback(form, state, "error", "Не получилось отправить заявку. Попробуйте ещё раз.");
        state.promise = null;
        return { ok: false, reason: "unconfirmed" };
      }).catch(function () {
        feedback(form, state, "error", "Не получилось отправить заявку. Попробуйте ещё раз.");
        state.promise = null;
        return { ok: false, reason: "unconfirmed" };
      });
      return state.promise;
    },
    goal: reachGoal
  };

  document.addEventListener("click", function (event) {
    var link = event.target.closest("a[href]");
    if (!link) return;
    var href = link.getAttribute("href") || "";
    if (/^tel:/i.test(href)) reachGoal("phone_click");
    if (/(?:t\.me|telegram\.me|max\.ru)/i.test(href)) reachGoal("messenger_click");
  });
})();
