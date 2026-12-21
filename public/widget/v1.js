(function () {
  "use strict";

  var script =
    document.currentScript ||
    document.querySelector("script[data-widget-key]");
  if (!script) return;

  var widgetKey = (script.getAttribute("data-widget-key") || "").trim();
  if (!widgetKey) {
    console.warn("[PintaSendChat] data-widget-key tidak ditemukan.");
    return;
  }

  var apiBase = (script.getAttribute("data-api-base") || "").trim().replace(/\/+$/, "");
  if (!apiBase) {
    try {
      apiBase = new URL(script.src, window.location.href).origin;
    } catch {
      apiBase = window.location.origin;
    }
  }

  var customWsUrl = (script.getAttribute("data-ws-url") || "").trim().replace(/\/+$/, "");
  var storageKey = "pintasend_lc_" + widgetKey;

  var state = {
    initialized: false,
    initializing: false,
    open: false,
    visitorSessionId: "",
    visitorToken: "",
    tenantId: "",
    theme: {
      primaryColor: "#10b981",
      title: "Chat dengan Kami",
      greeting: "Halo! Ada yang bisa kami bantu?",
      position: "right",
    },
    preChatForm: { enabled: false, fields: ["name", "phone"] },
    offlineMessage: "",
    contact: {},
    context: {},
    preChatDone: false,
    messages: [],
    ws: null,
    wsConnected: false,
    pollTimer: null,
    sending: false,
    conversationStatus: "",
    resolvedAt: null,
    csatVisible: false,
    csatDone: false,
    csatRating: 0,
    csatSubmitting: false,
    csatError: "",
  };

  function loadStorage() {
    try {
      var raw = window.localStorage.getItem(storageKey);
      if (!raw) return;
      var parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") {
        if (typeof parsed.visitorSessionId === "string") state.visitorSessionId = parsed.visitorSessionId;
        if (typeof parsed.visitorToken === "string") state.visitorToken = parsed.visitorToken;
        if (parsed.contact && typeof parsed.contact === "object") state.contact = parsed.contact;
        if (parsed.preChatDone) state.preChatDone = true;
        if (
          typeof parsed.csatDoneFor === "string" &&
          parsed.csatDoneFor &&
          parsed.csatDoneFor === state.visitorSessionId
        ) {
          state.csatDone = true;
        }
      }
    } catch {}
  }

  function saveStorage() {
    try {
      window.localStorage.setItem(
        storageKey,
        JSON.stringify({
          visitorSessionId: state.visitorSessionId,
          visitorToken: state.visitorToken,
          contact: state.contact,
          preChatDone: state.preChatDone,
          csatDoneFor: state.csatDone ? state.visitorSessionId : "",
        })
      );
    } catch {}
  }

  function decodeTenantFromJwt(token) {
    try {
      var parts = token.split(".");
      if (parts.length < 2) return "";
      var b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      var payload = JSON.parse(window.atob(b64));
      return typeof payload.tenantId === "string" ? payload.tenantId : "";
    } catch {
      return "";
    }
  }

  loadStorage();

  // ── Shadow DOM Host ────────────────────────────────────────────────────────
  var host = document.createElement("div");
  host.id = "pintasend-livechat-host";
  var shadow = host.attachShadow({ mode: "open" });

  var style = document.createElement("style");
  style.textContent = [
    ":host{--ps-primary:#10b981;--ps-ink:#0b0f17;--ps-surface:#111827;--ps-card:#1f2937;--ps-text:#f9fafb;--ps-muted:#9ca3af;--ps-border:rgba(255,255,255,0.1);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;position:fixed;bottom:20px;right:20px;z-index:2147483000;}",
    ":host([data-pos='left']){right:auto;left:20px;}",
    "*{box-sizing:border-box;margin:0;padding:0;}",
    ".ps-launcher{width:56px;height:56px;border-radius:999px;border:none;background:var(--ps-primary);color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 28px rgba(0,0,0,0.32);transition:transform .15s ease,opacity .15s ease;}",
    ".ps-launcher:hover{transform:scale(1.06);}",
    ".ps-win{position:absolute;bottom:70px;right:0;width:360px;max-width:calc(100vw - 32px);height:500px;max-height:calc(100vh - 108px);background:var(--ps-surface);color:var(--ps-text);border:1px solid var(--ps-border);border-radius:18px;box-shadow:0 20px 50px rgba(0,0,0,0.45);display:none;flex-direction:column;overflow:hidden;}",
    ":host([data-pos='left']) .ps-win{right:auto;left:0;}",
    ".ps-win.open{display:flex;}",
    ".ps-hdr{background:var(--ps-primary);color:#fff;padding:14px 16px;display:flex;align-items:center;justify-content:space-between;gap:12px;}",
    ".ps-hdr-title{font-size:15px;font-weight:600;line-height:1.3;}",
    ".ps-hdr-sub{font-size:12px;opacity:.9;margin-top:2px;}",
    ".ps-close{background:rgba(255,255,255,0.18);border:none;color:#fff;width:28px;height:28px;border-radius:8px;cursor:pointer;font-size:16px;line-height:1;display:flex;align-items:center;justify-content:center;}",
    ".ps-body{flex:1;overflow-y:auto;padding:14px;display:flex;flex-direction:column;gap:10px;background:var(--ps-ink);}",
    ".ps-msg{max-width:82%;padding:9px 12px;border-radius:14px;font-size:13.5px;line-height:1.45;word-break:break-word;}",
    ".ps-msg p{margin:0;white-space:pre-wrap;}.ps-msg p+p,.ps-msg p+ol,.ps-msg p+ul,.ps-msg ol+p,.ps-msg ul+p{margin-top:6px;}",
    ".ps-msg ol,.ps-msg ul{margin:4px 0;padding-left:18px;}.ps-msg li+li{margin-top:3px;}",
    ".ps-msg code{background:rgba(0,0,0,0.08);padding:1px 4px;border-radius:4px;font-family:monospace;font-size:0.88em;}",
    ".ps-msg a{color:inherit;text-decoration:underline;}",
    ".ps-msg.contact{align-self:flex-end;background:var(--ps-primary);color:#fff;border-bottom-right-radius:4px;}",
    ".ps-msg.agent{align-self:flex-start;background:var(--ps-card);color:var(--ps-text);border:1px solid var(--ps-border);border-bottom-left-radius:4px;}",
    ".ps-msg-meta{margin-top:4px;font-size:10.5px;opacity:0.72;}",
    ".ps-empty{margin:auto;text-align:center;color:var(--ps-muted);font-size:13px;padding:16px;}",
    ".ps-prechat{display:flex;flex-direction:column;gap:10px;padding:8px 2px;}",
    ".ps-prechat p{font-size:13px;color:var(--ps-muted);margin-bottom:4px;}",
    ".ps-input{width:100%;padding:9px 12px;border-radius:10px;border:1px solid var(--ps-border);background:var(--ps-card);color:var(--ps-text);font-size:13.5px;outline:none;}",
    ".ps-input:focus{border-color:var(--ps-primary);}",
    ".ps-btn{padding:10px 14px;border-radius:10px;border:none;background:var(--ps-primary);color:#fff;font-weight:600;font-size:13.5px;cursor:pointer;}",
    ".ps-btn:disabled{opacity:.55;cursor:not-allowed;}",
    ".ps-ftr{padding:10px 12px;border-top:1px solid var(--ps-border);background:var(--ps-surface);display:flex;gap:8px;align-items:center;}",
    ".ps-ftr input{flex:1;}",
    ".ps-brand{text-align:center;font-size:10.5px;color:var(--ps-muted);padding:4px 0 6px;background:var(--ps-surface);}",
    ".ps-brand a{color:var(--ps-muted);text-decoration:none;}",
    ".ps-csat{display:flex;flex-direction:column;gap:8px;}",
    ".ps-csat-title{font-size:13px;font-weight:600;text-align:center;color:var(--ps-text);}",
    ".ps-csat-sub{font-size:11.5px;color:var(--ps-muted);text-align:center;}",
    ".ps-csat-stars{display:flex;justify-content:center;gap:6px;}",
    ".ps-star{background:none;border:none;cursor:pointer;font-size:24px;line-height:1;color:#fbbf24;opacity:.3;padding:0 2px;}",
    ".ps-star.on{opacity:1;}",
    ".ps-csat textarea{width:100%;resize:none;font-family:inherit;}",
    ".ps-csat-actions{display:flex;justify-content:center;gap:8px;}",
    ".ps-csat-skip{padding:10px 14px;border-radius:10px;border:1px solid var(--ps-border);background:transparent;color:var(--ps-muted);font-weight:600;font-size:13.5px;cursor:pointer;}",
    ".ps-csat-err{font-size:11.5px;color:#f87171;text-align:center;}",
    ".ps-csat-thanks{font-size:13px;text-align:center;color:var(--ps-text);padding:4px 0;}",
  ].join("");
  shadow.appendChild(style);

  function appendInlineNodes(parent, text) {
    var re = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\)|https?:\/\/[^\s<>()]+|\*[^*\n]+\*|_[^_\n]+_)/g;
    var last = 0;
    var m;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) parent.appendChild(document.createTextNode(text.slice(last, m.index)));
      var raw = m[0];
      if (raw.slice(0, 2) === "**" && raw.slice(-2) === "**" && raw.length > 4) {
        var b = document.createElement("strong");
        b.textContent = raw.slice(2, -2);
        parent.appendChild(b);
      } else if (raw.charAt(0) === "`" && raw.charAt(raw.length - 1) === "`" && raw.length > 2) {
        var c = document.createElement("code");
        c.textContent = raw.slice(1, -1);
        parent.appendChild(c);
      } else if (raw.charAt(0) === "[") {
        var lm = /^\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(raw);
        if (lm) {
          var a1 = document.createElement("a");
          a1.href = lm[2];
          a1.target = "_blank";
          a1.rel = "noopener noreferrer";
          a1.textContent = lm[1];
          parent.appendChild(a1);
        } else {
          parent.appendChild(document.createTextNode(raw));
        }
      } else if (/^https?:\/\//.test(raw)) {
        var cleaned = raw.replace(/[.,!?;:]+$/, "");
        var tail = raw.slice(cleaned.length);
        var a2 = document.createElement("a");
        a2.href = cleaned;
        a2.target = "_blank";
        a2.rel = "noopener noreferrer";
        a2.textContent = cleaned;
        parent.appendChild(a2);
        if (tail) parent.appendChild(document.createTextNode(tail));
      } else if (
        ((raw.charAt(0) === "*" && raw.charAt(raw.length - 1) === "*") ||
          (raw.charAt(0) === "_" && raw.charAt(raw.length - 1) === "_")) &&
        raw.length > 2
      ) {
        var em = document.createElement("em");
        em.textContent = raw.slice(1, -1);
        parent.appendChild(em);
      } else {
        parent.appendChild(document.createTextNode(raw));
      }
      last = m.index + raw.length;
    }
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  function renderFormattedBody(container, rawText) {
    var lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
    var i = 0;
    while (i < lines.length) {
      if (/^\s*\d+\.\s+/.test(lines[i])) {
        var ol = document.createElement("ol");
        while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i])) {
          var li1 = document.createElement("li");
          appendInlineNodes(li1, lines[i].replace(/^\s*\d+\.\s+/, ""));
          ol.appendChild(li1);
          i++;
        }
        container.appendChild(ol);
      } else if (/^\s*[-*•]\s+/.test(lines[i])) {
        var ul = document.createElement("ul");
        while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) {
          var li2 = document.createElement("li");
          appendInlineNodes(li2, lines[i].replace(/^\s*[-*•]\s+/, ""));
          ul.appendChild(li2);
          i++;
        }
        container.appendChild(ul);
      } else if (lines[i].trim() === "") {
        i++;
      } else {
        var pLines = [];
        while (
          i < lines.length &&
          lines[i].trim() !== "" &&
          !/^\s*\d+\.\s+/.test(lines[i]) &&
          !/^\s*[-*•]\s+/.test(lines[i])
        ) {
          pLines.push(lines[i]);
          i++;
        }
        var p = document.createElement("p");
        appendInlineNodes(p, pLines.join("\n"));
        container.appendChild(p);
      }
    }
  }

  var win = document.createElement("div");
  win.className = "ps-win";
  win.setAttribute("role", "dialog");
  win.setAttribute("aria-label", "Livechat");

  var hdr = document.createElement("div");
  hdr.className = "ps-hdr";
  var hdrText = document.createElement("div");
  var hdrTitle = document.createElement("div");
  hdrTitle.className = "ps-hdr-title";
  var hdrSub = document.createElement("div");
  hdrSub.className = "ps-hdr-sub";
  hdrText.appendChild(hdrTitle);
  hdrText.appendChild(hdrSub);
  var hdrActions = document.createElement("div");
  hdrActions.style.cssText = "display:flex;align-items:center;gap:6px;";
  var profileBtn = document.createElement("button");
  profileBtn.type = "button";
  profileBtn.textContent = "Profil";
  profileBtn.style.cssText = "background:rgba(255,255,255,0.18);border:none;color:#fff;font-size:11px;padding:4px 8px;border-radius:999px;cursor:pointer;";
  var endBtn = document.createElement("button");
  endBtn.type = "button";
  endBtn.textContent = "Akhiri";
  endBtn.style.cssText = "background:rgba(255,255,255,0.18);border:none;color:#fff;font-size:11px;padding:4px 8px;border-radius:999px;cursor:pointer;";
  var closeBtn = document.createElement("button");
  closeBtn.className = "ps-close";
  closeBtn.type = "button";
  closeBtn.setAttribute("aria-label", "Tutup chat");
  closeBtn.textContent = "×";
  hdrActions.appendChild(profileBtn);
  hdrActions.appendChild(endBtn);
  hdrActions.appendChild(closeBtn);
  hdr.appendChild(hdrText);
  hdr.appendChild(hdrActions);

  var panelBox = document.createElement("div");
  panelBox.style.cssText = "display:none;padding:10px 12px;border-bottom:1px solid var(--ps-border);background:var(--ps-card);font-size:12px;";

  var bodyEl = document.createElement("div");
  bodyEl.className = "ps-body";

  var ftr = document.createElement("form");
  ftr.className = "ps-ftr";
  var msgInput = document.createElement("input");
  msgInput.className = "ps-input";
  msgInput.type = "text";
  msgInput.placeholder = "Tulis pesan...";
  var sendBtn = document.createElement("button");
  sendBtn.className = "ps-btn";
  sendBtn.type = "submit";
  sendBtn.textContent = "Kirim";
  ftr.appendChild(msgInput);
  ftr.appendChild(sendBtn);

  var brand = document.createElement("div");
  brand.className = "ps-brand";
  var brandLink = document.createElement("a");
  brandLink.href = "https://pintasend.satupintudigital.co.id";
  brandLink.target = "_blank";
  brandLink.rel = "noopener noreferrer";
  brandLink.textContent = "via PintaSend";
  brand.appendChild(brandLink);

  win.appendChild(hdr);
  win.appendChild(panelBox);
  win.appendChild(bodyEl);
  win.appendChild(ftr);
  win.appendChild(brand);

  var launcher = document.createElement("button");
  launcher.className = "ps-launcher";
  launcher.type = "button";
  launcher.setAttribute("aria-label", "Buka Livechat");
  launcher.innerHTML =
    '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

  shadow.appendChild(win);
  shadow.appendChild(launcher);

  function mountHost() {
    if (document.body && !host.parentNode) {
      document.body.appendChild(host);
    }
  }
  if (document.body) {
    mountHost();
  } else {
    document.addEventListener("DOMContentLoaded", mountHost);
  }

  function applyTheme() {
    var t = state.theme || {};
    var color = typeof t.primaryColor === "string" && t.primaryColor ? t.primaryColor : "#10b981";
    host.style.setProperty("--ps-primary", color);
    if (t.position === "left") {
      host.setAttribute("data-pos", "left");
    } else {
      host.removeAttribute("data-pos");
    }
    hdrTitle.textContent = typeof t.title === "string" && t.title ? t.title : "Chat dengan Kami";
    hdrSub.textContent =
      typeof t.greeting === "string" && t.greeting
        ? t.greeting
        : state.offlineMessage || "Kami siap membantu Anda";
  }

  function shouldShowPreChat() {
    return Boolean(
      state.preChatForm &&
        state.preChatForm.enabled &&
        !state.preChatDone &&
        state.messages.length === 0
    );
  }

  function renderBody() {
    bodyEl.innerHTML = "";
    if (shouldShowPreChat()) {
      ftr.style.display = "none";
      var form = document.createElement("form");
      form.className = "ps-prechat";
      var intro = document.createElement("p");
      intro.textContent = "Silakan isi data singkat sebelum memulai chat:";
      form.appendChild(intro);

      var fields = Array.isArray(state.preChatForm.fields)
        ? state.preChatForm.fields
        : ["name", "phone"];
      var inputs = {};
      var labels = {
        name: "Nama Anda",
        phone: "Nomor WhatsApp / HP",
        email: "Alamat Email",
      };

      fields.forEach(function (f) {
        if (typeof f !== "string") return;
        var inp = document.createElement("input");
        inp.className = "ps-input";
        inp.type = f === "email" ? "email" : "text";
        inp.placeholder = labels[f] || f;
        inp.required = f === "name";
        if (state.contact && typeof state.contact[f] === "string") {
          inp.value = state.contact[f];
        }
        inputs[f] = inp;
        form.appendChild(inp);
      });

      var submit = document.createElement("button");
      submit.className = "ps-btn";
      submit.type = "submit";
      submit.textContent = "Mulai Chat";
      form.appendChild(submit);

      form.addEventListener("submit", function (e) {
        e.preventDefault();
        Object.keys(inputs).forEach(function (k) {
          state.contact[k] = inputs[k].value.trim();
        });
        state.preChatDone = true;
        saveStorage();
        renderBody();
        msgInput.focus();
      });

      bodyEl.appendChild(form);
      return;
    }

    ftr.style.display = "flex";
    if (state.messages.length === 0) {
      var empty = document.createElement("div");
      empty.className = "ps-empty";
      empty.textContent =
        (state.theme && state.theme.greeting) ||
        state.offlineMessage ||
        "Kirim pesan untuk memulai percakapan.";
      bodyEl.appendChild(empty);
      return;
    }

    state.messages.forEach(function (m) {
      var bubble = document.createElement("div");
      var isContact = m.senderType === "contact" || m.direction === "incoming";
      bubble.className = "ps-msg " + (isContact ? "contact" : "agent");
      if (m.mediaUrl) {
        if (m.type === "video") {
          var vid = document.createElement("video");
          vid.src = m.mediaUrl;
          vid.controls = true;
          vid.style.cssText = "max-width:100%;max-height:180px;border-radius:10px;margin-bottom:6px;display:block;";
          bubble.appendChild(vid);
        } else if (m.type === "document") {
          var docLink = document.createElement("a");
          docLink.href = m.mediaUrl;
          docLink.target = "_blank";
          docLink.rel = "noreferrer";
          docLink.textContent = "Unduh Lampiran";
          docLink.style.cssText = "display:inline-block;margin-bottom:6px;font-size:12px;text-decoration:underline;color:inherit;";
          bubble.appendChild(docLink);
        } else {
          var img = document.createElement("img");
          img.src = m.mediaUrl;
          img.alt = "Lampiran";
          img.style.cssText = "max-width:100%;max-height:180px;border-radius:10px;margin-bottom:6px;display:block;object-fit:contain;";
          bubble.appendChild(img);
        }
      }
      var textEl = document.createElement("div");
      renderFormattedBody(textEl, m.body || "");
      bubble.appendChild(textEl);
      if (!isContact && Array.isArray(m.buttons) && m.buttons.length > 0) {
        var btnWrap = document.createElement("div");
        btnWrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:8px;";
        m.buttons.forEach(function (b) {
          var btnEl = document.createElement("button");
          btnEl.type = "button";
          btnEl.textContent = b.label;
          btnEl.style.cssText =
            "border:1px solid rgba(16,185,129,0.45);background:#ecfdf5;color:#047857;border-radius:999px;padding:4px 10px;font-size:12px;font-weight:600;cursor:pointer;";
          btnEl.addEventListener("click", function () {
            sendMessage(b.label);
          });
          btnWrap.appendChild(btnEl);
        });
        bubble.appendChild(btnWrap);
      }
      if (!isContact) {
        var senderLabel = m.senderType === "bot" ? "Auto-Reply Bot" : m.senderName;
        if (senderLabel) {
          var metaEl = document.createElement("div");
          metaEl.className = "ps-msg-meta";
          metaEl.textContent = "— " + senderLabel;
          bubble.appendChild(metaEl);
        }
      }
      bodyEl.appendChild(bubble);
    });
    bodyEl.scrollTop = bodyEl.scrollHeight;
  }

  function addMessageUnique(msg) {
    if (!msg || !msg.body) return;
    var exists = state.messages.some(function (m) {
      if (msg.messageId && m.messageId && m.messageId === msg.messageId) return true;
      return m._optimistic && m.body === msg.body && m.senderType === msg.senderType;
    });
    if (exists) {
      state.messages = state.messages.map(function (m) {
        if (m._optimistic && m.body === msg.body && msg.messageId) {
          return msg;
        }
        return m;
      });
    } else {
      state.messages.push(msg);
    }
    renderBody();
  }

  function renderCsatCard() {
    panelBox.dataset.mode = "csat";
    panelBox.style.display = "block";
    panelBox.innerHTML = "";
    var rated = state.csatRating || 0;
    var form = document.createElement("form");
    form.className = "ps-csat";
    var title = document.createElement("div");
    title.className = "ps-csat-title";
    title.textContent = "Bagaimana layanan kami?";
    form.appendChild(title);
    var sub = document.createElement("div");
    sub.className = "ps-csat-sub";
    sub.textContent = "Beri penilaian 1–5 bintang untuk membantu kami meningkatkan layanan.";
    form.appendChild(sub);
    var stars = document.createElement("div");
    stars.className = "ps-csat-stars";
    var starBtns = [];
    for (var n = 1; n <= 5; n++) {
      (function (val) {
        var sb = document.createElement("button");
        sb.type = "button";
        sb.className = "ps-star";
        sb.textContent = "★";
        sb.setAttribute("aria-label", "Nilai " + val + " bintang");
        sb.setAttribute("title", val + " bintang");
        if (val <= rated) sb.className = "ps-star on";
        sb.addEventListener("click", function () {
          rated = val;
          state.csatRating = val;
          starBtns.forEach(function (b, idx) {
            b.className = idx + 1 <= rated ? "ps-star on" : "ps-star";
          });
          submitBtn.disabled = rated < 1 || state.csatSubmitting;
        });
        starBtns.push(sb);
        stars.appendChild(sb);
      })(n);
    }
    form.appendChild(stars);
    var comment = document.createElement("textarea");
    comment.className = "ps-input";
    comment.rows = 2;
    comment.maxLength = 1000;
    comment.placeholder = "Komentar opsional...";
    form.appendChild(comment);
    var errEl = document.createElement("div");
    errEl.className = "ps-csat-err";
    if (state.csatError) errEl.textContent = state.csatError;
    form.appendChild(errEl);
    var actions = document.createElement("div");
    actions.className = "ps-csat-actions";
    var submitBtn = document.createElement("button");
    submitBtn.className = "ps-btn";
    submitBtn.type = "submit";
    submitBtn.textContent = "Kirim Penilaian";
    submitBtn.disabled = rated < 1 || state.csatSubmitting;
    var skipBtn = document.createElement("button");
    skipBtn.className = "ps-csat-skip";
    skipBtn.type = "button";
    skipBtn.textContent = "Lewati";
    skipBtn.addEventListener("click", function () {
      state.csatDone = true;
      state.csatVisible = false;
      saveStorage();
      if (panelBox.dataset.mode === "csat") {
        panelBox.style.display = "none";
        panelBox.innerHTML = "";
      }
    });
    actions.appendChild(submitBtn);
    actions.appendChild(skipBtn);
    form.appendChild(actions);
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      if (rated < 1 || state.csatSubmitting || !state.visitorToken) return;
      state.csatSubmitting = true;
      state.csatError = "";
      submitBtn.disabled = true;
      var commentVal = comment.value.trim();
      fetch(apiBase + "/api/public/livechat/csat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + state.visitorToken,
        },
        body: JSON.stringify({
          rating: rated,
          comment: commentVal || undefined,
        }),
      })
        .then(function (r) {
          return r.json().catch(function () {
            return {};
          });
        })
        .then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "Gagal mengirim penilaian");
          state.csatDone = true;
          state.csatVisible = false;
          state.csatError = "";
          saveStorage();
          panelBox.innerHTML = "";
          var thanks = document.createElement("div");
          thanks.className = "ps-csat-thanks";
          thanks.textContent = "Terima kasih atas penilaian Anda!";
          panelBox.appendChild(thanks);
        })
        .catch(function (err) {
          state.csatError = err && err.message ? err.message : "Gagal mengirim penilaian";
          errEl.textContent = state.csatError;
          submitBtn.disabled = false;
        })
        .finally(function () {
          state.csatSubmitting = false;
        });
    });
    panelBox.appendChild(form);
  }

  function applyConversationState(conv) {
    if (!conv || typeof conv !== "object") return;
    if (typeof conv.status === "string") state.conversationStatus = conv.status;
    if (conv.resolvedAt !== undefined) state.resolvedAt = conv.resolvedAt || null;
    if (state.csatDone) return;
    if (state.conversationStatus === "resolved" || state.resolvedAt) {
      state.csatVisible = true;
      var mode = panelBox.dataset.mode;
      if (mode !== "profile" && mode !== "end") renderCsatCard();
    } else if (state.conversationStatus === "open") {
      state.csatVisible = false;
      if (panelBox.dataset.mode === "csat" && panelBox.style.display === "block") {
        panelBox.style.display = "none";
        panelBox.innerHTML = "";
      }
    }
  }

  function fetchMessages() {
    if (!state.visitorToken) return Promise.resolve();
    return fetch(apiBase + "/api/public/livechat/messages", {
      method: "GET",
      headers: {
        Authorization: "Bearer " + state.visitorToken,
      },
    })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (res) {
        if (res && res.ok && Array.isArray(res.data)) {
          state.messages = res.data;
          if (state.messages.length > 0) state.preChatDone = true;
          if (res.conversation) applyConversationState(res.conversation);
          renderBody();
        }
      })
      .catch(function () {});
  }

  function startPolling() {
    if (state.pollTimer || !state.open || state.wsConnected) return;
    state.pollTimer = window.setInterval(function () {
      if (state.open && !state.wsConnected) {
        fetchMessages();
      }
    }, 5000);
  }

  function stopPolling() {
    if (state.pollTimer) {
      window.clearInterval(state.pollTimer);
      state.pollTimer = null;
    }
  }

  function connectWebSocket() {
    if (state.ws || !state.visitorSessionId || !state.visitorToken) return;
    var tenantId = state.tenantId || decodeTenantFromJwt(state.visitorToken);
    if (!tenantId) {
      startPolling();
      return;
    }
    var wsBase = customWsUrl;
    if (!wsBase) {
      wsBase = apiBase.replace(/^http/i, "ws") + "/ws/livechat";
    }
    var sessionKey = tenantId + ":" + state.visitorSessionId;
    var url =
      wsBase +
      (wsBase.indexOf("?") >= 0 ? "&" : "?") +
      "sessionKey=" +
      encodeURIComponent(sessionKey) +
      "&token=" +
      encodeURIComponent(state.visitorToken);
    try {
      var ws = new WebSocket(url);
      state.ws = ws;
      ws.onopen = function () {
        state.wsConnected = true;
        stopPolling();
      };
      ws.onmessage = function (ev) {
        try {
          var evt = JSON.parse(ev.data);
          if (evt && evt.type === "message.created" && evt.payload) {
            addMessageUnique(evt.payload);
          }
          if (evt && evt.payload) {
            var wsConv = evt.payload.conversation || evt.payload;
            if (
              wsConv &&
              typeof wsConv === "object" &&
              (typeof wsConv.status === "string" || wsConv.resolvedAt !== undefined || wsConv.status === "resolved")
            ) {
              applyConversationState(wsConv);
            }
          }
        } catch {}
      };
      ws.onerror = function () {
        state.wsConnected = false;
        startPolling();
      };
      ws.onclose = function () {
        state.ws = null;
        state.wsConnected = false;
        if (state.open) startPolling();
      };
    } catch {
      state.wsConnected = false;
      startPolling();
    }
  }

  function initWidget() {
    if (state.initialized || state.initializing) return Promise.resolve();
    state.initializing = true;
    var headers = { "Content-Type": "application/json" };
    if (state.visitorToken) {
      headers["X-Visitor-Token"] = state.visitorToken;
    }
    return fetch(apiBase + "/api/public/livechat/init", {
      method: "POST",
      headers: headers,
      body: JSON.stringify({
        widgetKey: widgetKey,
        visitorSessionId: state.visitorSessionId || undefined,
        visitorToken: state.visitorToken || undefined,
      }),
    })
      .then(function (r) {
        if (!r.ok) throw new Error("Init gagal: " + r.status);
        return r.json();
      })
      .then(function (res) {
        if (!res || !res.ok) return;
        state.initialized = true;
        var prevSessionId = state.visitorSessionId;
        state.visitorSessionId = res.visitorSessionId || state.visitorSessionId;
        if (state.visitorSessionId && state.visitorSessionId !== prevSessionId) {
          state.csatDone = false;
          state.csatVisible = false;
          state.csatRating = 0;
          state.csatError = "";
          state.conversationStatus = "";
          state.resolvedAt = null;
        }
        state.visitorToken = res.visitorToken || state.visitorToken;
        state.tenantId = decodeTenantFromJwt(state.visitorToken);
        if (res.conversation) applyConversationState(res.conversation);
        if (res.theme && typeof res.theme === "object") state.theme = res.theme;
        if (res.preChatForm && typeof res.preChatForm === "object") state.preChatForm = res.preChatForm;
        if (typeof res.offlineMessage === "string") state.offlineMessage = res.offlineMessage;
        saveStorage();
        applyTheme();
        return fetchMessages().then(function () {
          connectWebSocket();
          if (!state.wsConnected) startPolling();
        });
      })
      .catch(function (err) {
        console.warn("[PintaSendChat]", err && err.message ? err.message : err);
      })
      .finally(function () {
        state.initializing = false;
      });
  }

  function sendMessage(text) {
    var trimmed = (text || "").trim();
    if (!trimmed || state.sending) return;
    state.sending = true;
    sendBtn.disabled = true;

    addMessageUnique({
      body: trimmed,
      senderType: "contact",
      _optimistic: true,
    });
    msgInput.value = "";

    var ready = state.initialized ? Promise.resolve() : initWidget();
    ready
      .then(function () {
        return fetch(apiBase + "/api/public/livechat/messages", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.visitorToken,
          },
          body: JSON.stringify({
            body: trimmed,
            type: "text",
            name: state.contact && state.contact.name ? state.contact.name : undefined,
            email: state.contact && state.contact.email ? state.contact.email : undefined,
            phone: state.contact && state.contact.phone ? state.contact.phone : undefined,
          }),
        });
      })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (res) {
        if (res && res.ok && res.data) {
          addMessageUnique(res.data);
        }
      })
      .catch(function () {})
      .finally(function () {
        state.sending = false;
        sendBtn.disabled = false;
        msgInput.focus();
      });
  }

  function togglePanel(mode) {
    if (panelBox.dataset.mode === mode && panelBox.style.display === "block") {
      panelBox.style.display = "none";
      panelBox.innerHTML = "";
      if (state.csatVisible && !state.csatDone) renderCsatCard();
      return;
    }
    panelBox.dataset.mode = mode;
    panelBox.style.display = "block";
    panelBox.innerHTML = "";

    if (mode === "profile") {
      var f = document.createElement("form");
      f.style.cssText = "display:flex;flex-direction:column;gap:6px;";
      var nIn = document.createElement("input");
      nIn.className = "ps-input";
      nIn.placeholder = "Nama Lengkap";
      nIn.value = (state.contact && state.contact.name) || "";
      var eIn = document.createElement("input");
      eIn.className = "ps-input";
      eIn.type = "email";
      eIn.placeholder = "Email";
      eIn.value = (state.contact && state.contact.email) || "";
      var pIn = document.createElement("input");
      pIn.className = "ps-input";
      pIn.type = "tel";
      pIn.placeholder = "No. Telepon / WhatsApp";
      pIn.value = (state.contact && state.contact.phone) || "";
      var sBtn = document.createElement("button");
      sBtn.className = "ps-btn";
      sBtn.type = "submit";
      sBtn.textContent = "Simpan Identitas";
      f.appendChild(nIn);
      f.appendChild(eIn);
      f.appendChild(pIn);
      f.appendChild(sBtn);
      f.addEventListener("submit", function (ev) {
        ev.preventDefault();
        sBtn.disabled = true;
        state.contact = {
          name: nIn.value.trim(),
          email: eIn.value.trim(),
          phone: pIn.value.trim(),
        };
        fetch(apiBase + "/api/public/livechat/profile", {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.visitorToken,
          },
          body: JSON.stringify(state.contact),
        })
          .then(function () {
            saveStorage();
            panelBox.style.display = "none";
          })
          .finally(function () {
            sBtn.disabled = false;
          });
      });
      panelBox.appendChild(f);
      return;
    }

    if (mode === "end") {
      var ef = document.createElement("form");
      ef.style.cssText = "display:flex;flex-direction:column;gap:8px;";
      var lbl = document.createElement("label");
      lbl.style.cssText = "display:flex;align-items:center;gap:6px;font-size:12px;";
      var chk = document.createElement("input");
      chk.type = "checkbox";
      chk.checked = true;
      lbl.appendChild(chk);
      lbl.appendChild(document.createTextNode("Kirim transkrip ke WhatsApp"));
      var emIn = document.createElement("input");
      emIn.className = "ps-input";
      emIn.type = "tel";
      emIn.placeholder = "Nomor WhatsApp tujuan transkrip";
      emIn.value = (state.contact && state.contact.phone) || "";
      var cfBtn = document.createElement("button");
      cfBtn.className = "ps-btn";
      cfBtn.type = "submit";
      cfBtn.style.background = "#dc2626";
      cfBtn.textContent = "Akhiri Sesi Chat";
      ef.appendChild(lbl);
      ef.appendChild(emIn);
      ef.appendChild(cfBtn);
      ef.addEventListener("submit", function (ev) {
        ev.preventDefault();
        cfBtn.disabled = true;
        var targetPhone = emIn.value.trim();
        fetch(apiBase + "/api/public/livechat/end", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + state.visitorToken,
          },
          body: JSON.stringify({
            sendTranscript: chk.checked && Boolean(targetPhone),
            whatsapp: targetPhone || undefined,
          }),
        })
          .then(function (r) {
            return r.json();
          })
          .then(function (res) {
            ftr.style.display = "none";
            state.csatVisible = true;
            if (!state.csatDone) {
              renderCsatCard();
              return;
            }
            panelBox.innerHTML = "";
            var doneMsg = document.createElement("div");
            doneMsg.textContent =
              res && res.transcriptSent
                ? "Sesi berakhir. Transkrip dikirim ke WhatsApp " + targetPhone
                : res && res.transcriptError
                  ? "Sesi berakhir. Transkrip belum terkirim: " + res.transcriptError
                  : "Sesi livechat telah berakhir.";
            panelBox.appendChild(doneMsg);
          })
          .finally(function () {
            cfBtn.disabled = false;
          });
      });
      panelBox.appendChild(ef);
    }
  }

  profileBtn.addEventListener("click", function () {
    togglePanel("profile");
  });
  endBtn.addEventListener("click", function () {
    togglePanel("end");
  });

  function openChat() {
    state.open = true;
    win.classList.add("open");
    applyTheme();
    renderBody();
    initWidget().then(function () {
      if (!state.wsConnected) startPolling();
    });
  }

  function closeChat() {
    state.open = false;
    win.classList.remove("open");
    stopPolling();
  }

  function toggleChat() {
    if (state.open) closeChat();
    else openChat();
  }

  launcher.addEventListener("click", toggleChat);
  closeBtn.addEventListener("click", closeChat);
  ftr.addEventListener("submit", function (e) {
    e.preventDefault();
    sendMessage(msgInput.value);
  });

  window.PintaSendChat = {
    open: openChat,
    close: closeChat,
    toggle: toggleChat,
    identify: function (user) {
      if (user && typeof user === "object") {
        state.contact = Object.assign({}, state.contact, user);
        if (user.name) state.preChatDone = true;
        saveStorage();
        if (state.open) renderBody();
      }
    },
    setContext: function (ctx) {
      if (ctx && typeof ctx === "object") {
        state.context = Object.assign({}, state.context, ctx);
      }
    },
  };

  initWidget();
})();
