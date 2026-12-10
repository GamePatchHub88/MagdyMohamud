"use strict";
// الرسائل (جهة الزائر): الضغط على «الرسائل» في الهيدر يفتح نافذة، الزائر يكتب اسمه ويبدأ مراسلة المدير بنص أو صورة أو رسالة صوتية.
// الجلسة (معرّف المحادثة + سرّها) محفوظة في متصفح الزائر بس. الرد بيوصل بالاستعلام الدوري.
(function () {
  var K = window.ChatKit;
  if (!K) return;
  var KEY = "mf_chat_v1";
  var POLL_OPEN = 3500, POLL_CLOSED = 25000;
  var mk = K.mk;

  var session = null; // { cid, secret, name }
  var mem = null;
  try { session = JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { session = mem; }
  if (!session || !session.cid || !session.secret) session = null;
  function save() {
    mem = session;
    try { if (session) localStorage.setItem(KEY, JSON.stringify(session)); else localStorage.removeItem(KEY); } catch (e) { /* التخزين مقفول: الجلسة في الذاكرة بس */ }
  }

  var dlg, body, list, composer, title, noteEl, resetBtn, resetTimer;
  var last = 0, adminSeen = 0, unread = 0, timer = 0, busy = false;

  function isOpen() { return !!(dlg && dlg.open); }
  function dots() {
    document.querySelectorAll("[data-chat-dot]").forEach(function (d) {
      d.hidden = !unread;
      d.textContent = unread > 9 ? "9+" : String(unread || "");
    });
  }

  function call(method, url, data) {
    var opt = { method: method, headers: {}, credentials: "same-origin" };
    if (session) opt.headers["X-Chat-Secret"] = session.secret;
    if (data instanceof FormData) opt.body = data;
    else if (data) { opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(data); }
    return fetch(url, opt).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) {
          var e = new Error(j.error || (r.status === 503 ? "الموقع تحت الصيانة حاليًا" : r.status === 429 ? "استنى شوية وجرّب تاني" : "حصل خطأ، جرّب تاني"));
          e.gone = !!j.gone; throw e;
        }
        return j;
      });
    }, function () { throw new Error("مفيش اتصال بالإنترنت"); });
  }

  /* ---------- الاستعلام الدوري ---------- */
  function schedule() {
    clearTimeout(timer);
    if (session) timer = setTimeout(poll, isOpen() ? POLL_OPEN : POLL_CLOSED);
  }
  function poll() {
    if (busy || !session) return;
    if (document.hidden) { schedule(); return; }
    busy = true;
    fetchNew(isOpen()).then(function () { busy = false; schedule(); }, function () { busy = false; schedule(); });
  }
  function fetchNew(open) {
    return call("GET", "/api/chat/" + encodeURIComponent(session.cid) + "/messages?after=" + last + (open ? "&open=1" : "")).then(function (r) {
      adminSeen = r.adminSeen || 0;
      r.messages.forEach(take);
      unread = r.unread || 0;
      dots();
      if (list) K.paintTicks(list, adminSeen);
      if (r.messages.length >= 100) return fetchNew(open);
    }).catch(function (e) { if (e.gone) endSession("المحادثة السابقة انتهت. اكتب اسمك وابدأ محادثة جديدة."); });
  }
  function take(m) {
    if (m.n > last) last = m.n;
    if (list) K.appendMsg(list, m, m.from === "v");
  }

  /* ---------- النافذة ---------- */
  function build() {
    if (dlg) return;
    dlg = mk("dialog", "chat-dlg");
    dlg.setAttribute("aria-label", "الرسائل");
    var head = mk("div", "chat-head");
    var av = mk("span", "chat-av"); av.appendChild(K.icon("send"));
    var ttl = mk("div", "chat-ttl");
    title = mk("b", "", "راسل المدير");
    var sub = mk("small", "", "بيرد عليك في أقرب وقت");
    ttl.append(title, sub);
    resetBtn = mk("button", "chat-reset", "محادثة جديدة");
    resetBtn.type = "button";
    var close = K.btn("chat-close", "إغلاق", "x");
    head.append(av, ttl, resetBtn, close);
    body = mk("div", "chat-body");
    dlg.append(head, body);
    document.body.appendChild(dlg);

    close.addEventListener("click", function () { dlg.close(); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg) dlg.close(); });
    dlg.addEventListener("close", function () {
      if (composer) composer.abort();
      K.stopAudio();
      schedule();
    });
    resetBtn.addEventListener("click", function () {
      if (!resetBtn.classList.contains("ask")) {
        resetBtn.classList.add("ask"); resetBtn.textContent = "تأكيد؟";
        clearTimeout(resetTimer);
        resetTimer = setTimeout(unask, 4000);
        return;
      }
      unask();
      endSession("");
    });
  }
  function unask() { resetBtn.classList.remove("ask"); resetBtn.textContent = "محادثة جديدة"; }

  function endSession(msg) {
    session = null; save();
    last = 0; adminSeen = 0; unread = 0; list = null; composer = null;
    clearTimeout(timer);
    dots();
    if (dlg) showStart(msg);
  }

  function showStart(msg) {
    body.replaceChildren();
    resetBtn.hidden = true;
    title.textContent = "راسل المدير";
    var f = mk("form", "chat-start");
    f.noValidate = true;
    f.appendChild(mk("h3", "", "أهلًا بيك 👋"));
    f.appendChild(mk("p", "", "اكتب اسمك وابدأ المراسلة. تقدر تبعت نص أو صورة أو رسالة صوتية."));
    if (msg) f.appendChild(mk("p", "chat-warn", msg));
    var lab = mk("label", "", "اسمك");
    lab.setAttribute("for", "chatName");
    var inp = mk("input");
    inp.id = "chatName"; inp.type = "text"; inp.maxLength = 40; inp.autocomplete = "name"; inp.placeholder = "مثال: أحمد";
    var hp = mk("input", "chat-hp"); // حقل مخفي ضد الروبوتات
    hp.type = "text"; hp.name = "website"; hp.tabIndex = -1; hp.autocomplete = "off"; hp.setAttribute("aria-hidden", "true");
    var er = mk("div", "cc-err"); er.hidden = true; er.setAttribute("role", "alert");
    var go = mk("button", "btn", "ابدأ المراسلة"); go.type = "submit";
    f.append(lab, inp, hp, er, go);
    body.appendChild(f);
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var name = inp.value.replace(/\s+/g, " ").trim();
      if (name.length < 2) { er.hidden = false; er.textContent = "اكتب اسمك (حرفين على الأقل)"; inp.focus(); return; }
      go.disabled = true; er.hidden = true;
      call("POST", "/api/chat/start", { name: name, website: hp.value }).then(function (r) {
        if (!r.cid) throw new Error("حصل خطأ، جرّب تاني");
        session = { cid: r.cid, secret: r.secret, name: r.name }; save();
        showChat(true);
      }).catch(function (x) { er.hidden = false; er.textContent = x.message; go.disabled = false; });
    });
    setTimeout(function () { inp.focus(); }, 60);
  }

  function showChat(fresh) {
    body.replaceChildren();
    resetBtn.hidden = false;
    title.textContent = "راسل المدير";
    list = mk("div", "chat-list");
    list.setAttribute("role", "log");
    list.setAttribute("aria-live", "polite");
    var hello = mk("div", "chat-hello");
    hello.append(
      mk("b", "", "أهلًا " + session.name + " 👋"),
      mk("span", "", "اكتب رسالتك أو سجّل رسالة صوتية أو ابعت صورة. الرد هيظهر هنا، ولو قفلت النافذة هتلاقي نقطة حمراء على «الرسائل» لما المدير يرد (من نفس المتصفح).")
    );
    list.appendChild(hello);
    composer = K.createComposer({
      onSend: function (p) {
        var fd = new FormData();
        if (p.text) fd.append("text", p.text);
        if (p.file) fd.append("file", p.file, p.file.name || "file");
        if (p.dur) fd.append("dur", String(p.dur));
        return call("POST", "/api/chat/" + encodeURIComponent(session.cid) + "/messages", fd).then(function (r) {
          take(r.message);
          K.paintTicks(list, adminSeen);
          K.toBottom(list);
        }).catch(function (e) {
          if (e.gone) { endSession("المحادثة السابقة انتهت. اكتب اسمك وابدأ محادثة جديدة."); }
          throw e;
        });
      }
    });
    body.append(list, composer.el);
    last = 0;
    fetchNew(true).then(function () {
      K.toBottom(list);
      if (fresh && composer) composer.focus();
      schedule();
    });
  }

  function open() {
    build();
    if (!dlg.open) dlg.showModal();
    unread = 0; dots();
    clearTimeout(timer);
    if (!session) { showStart(""); return; }
    if (!list) { showChat(false); return; } // بيجيب الرسائل ويجدول التحديث لوحده
    K.toBottom(list);
    busy = false;
    fetchNew(true).then(schedule, schedule);
  }

  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("[data-chat]");
    if (!a) return;
    e.preventDefault();
    open();
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden && session) { clearTimeout(timer); poll(); } });
  window.addEventListener("hashchange", function () { if (location.hash === "#messages") { history.replaceState(null, "", location.pathname + location.search); open(); } });

  if (session) setTimeout(poll, 1500); // نعرف لو فيه ردود جديدة ونظهر النقطة الحمراء
  if (location.hash === "#messages") { history.replaceState(null, "", location.pathname + location.search); setTimeout(open, 300); }
})();
