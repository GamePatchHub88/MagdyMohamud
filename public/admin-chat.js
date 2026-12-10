"use strict";
// تبويب «الرسائل» في لوحة المدير: قائمة محادثات الزوار + الرد بنص أو صورة أو رسالة صوتية.
// بيعتمد على دوال admin.js (api, el, toast, ask, fmtWhen...) وعلى ChatKit من chat-core.js.
(function () {
  var K = window.ChatKit;
  if (!K) return;
  var LIST_MS = 6000, MSG_MS = 3000, BADGE_MS = 30000;

  var cur = null;            // المحادثة المفتوحة: { id, name }
  var last = 0;              // رقم آخر رسالة اتعرضت
  var composer = null;
  var listTimer = 0, msgTimer = 0, badgeTimer = 0;
  var onTab = false;
  var prevUnread = null;
  var rowsCache = [];
  var filter = "active", q = "", hits = new Map(), searchTimer = 0;   // تصفية القائمة: نشطة/مؤرشفة + بحث
  var qrItems = [], qrEditing = false;                                  // الردود السريعة

  function setBadge(n) {
    var b = $("mgBadge");
    b.hidden = !n;
    b.textContent = n > 99 ? "99+" : String(n || "");
  }

  /* ---------- شارة غير المقروء (شغّالة في الخلفية من أي تبويب) ---------- */
  function badgeCheck() {
    if ($("app").hidden || document.hidden || onTab) return Promise.resolve();
    return api("/api/admin/chats/unread").then(function (r) {
      setBadge(r.unread);
      if (prevUnread !== null && r.unread > prevUnread) toast("وصلتك رسالة جديدة من أحد الزوار");
      prevUnread = r.unread;
    }).catch(function () { /* api() بيعرض شاشة الدخول لو الجلسة انتهت */ });
  }
  window.chatBadge = function () {
    clearInterval(badgeTimer);
    badgeCheck();
    badgeTimer = setInterval(badgeCheck, BADGE_MS);
  };

  /* ---------- قائمة المحادثات ---------- */
  function initial(name) { return (String(name).trim()[0] || "؟").toUpperCase(); }
  function row(c) {
    var b = el("button", undefined, "mg-row");
    b.type = "button";
    b.setAttribute("aria-current", String(!!cur && cur.id === c.id));
    var av = el("span", initial(c.name), "mg-av");
    var info = el("span", undefined, "mg-info");
    var snip = hits.get(c.id);
    var nm = el("b", c.name);
    if (c.arch) nm.appendChild(el("em", "مؤرشفة", "mg-tag"));
    info.append(nm, el("span", snip ? "🔎 " + snip : (c.lastFrom === "a" ? "أنت: " : "") + (c.lastText || "")));
    var end = el("span", undefined, "mg-side-end");
    end.appendChild(el("span", K.clock(c.last)));
    if (c.unread) { var u = el("i", c.unread > 99 ? "99+" : String(c.unread), "a-badge"); end.appendChild(u); }
    b.append(av, info, end);
    b.addEventListener("click", function () { openChat(c); });
    return b;
  }
  function visibleRows() {
    var s = q.toLowerCase();
    return rowsCache.filter(function (c) {
      if (s) return c.name.toLowerCase().indexOf(s) > -1 || (c.lastText || "").toLowerCase().indexOf(s) > -1 || hits.has(c.id);
      return filter === "arch" ? !!c.arch : !c.arch;
    });
  }
  function paintList(items, unread) {
    rowsCache = items;
    var vis = visibleRows();
    var nArch = items.filter(function (c) { return c.arch; }).length;
    $("mgRows").replaceChildren.apply($("mgRows"), vis.map(row));
    $("mgNone").hidden = vis.length > 0;
    $("mgNone").textContent = q ? "مفيش نتائج للبحث ده." : filter === "arch" ? "مفيش محادثات مؤرشفة." : "مفيش رسائل لسه. أول ما زائر يراسلك هتظهر هنا.";
    $("mgArchN").textContent = nArch ? "(" + fmt(nArch) + ")" : "";
    $("mgSub").textContent = fmt(items.length - nArch) + " محادثة" + (nArch ? " · " + fmt(nArch) + " مؤرشفة" : "") + (unread ? " · " + fmt(unread) + " رسالة جديدة" : "");
    syncArch();
    setBadge(unread);
    prevUnread = unread;
  }
  function loadList() {
    return api("/api/admin/chats").then(function (r) {
      // لو المحادثة المفتوحة اتحذفت من مكان تاني
      if (cur && !r.items.some(function (c) { return c.id === cur.id; }) && last > 0) closeChat();
      // المحادثة المفتوحة مقروءة، فمنعرضش لها عدّاد
      var open = cur && r.items.find(function (c) { return c.id === cur.id; });
      var shown = r.unread;
      if (open && open.unread) { shown -= open.unread; open.unread = 0; }
      paintList(r.items, shown);
    }).catch(function () {});
  }
  function tickList() {
    clearTimeout(listTimer);
    if (!onTab) return;
    listTimer = setTimeout(function () {
      (document.hidden ? Promise.resolve() : loadList()).then(tickList);
    }, LIST_MS);
  }

  /* ---------- المحادثة المفتوحة ---------- */
  function take(m) {
    if (m.n > last) last = m.n;
    K.appendMsg($("mgList"), m, m.from === "a");
  }
  function fetchMsgs() {
    var my = cur;
    if (!my) return Promise.resolve();
    return api("/api/admin/chats/" + encodeURIComponent(my.id) + "/messages?after=" + last + "&open=1").then(function (r) {
      if (cur !== my) return;
      r.messages.forEach(take);
      K.paintTicks($("mgList"), r.visitorSeen || 0);
      if (r.messages.length >= 200) return fetchMsgs();
    }).catch(function (e) {
      if (e.data && e.data.gone && cur === my) { toast("المحادثة دي اتحذفت", "bad"); closeChat(); loadList(); }
    });
  }
  function tickMsgs() {
    clearTimeout(msgTimer);
    if (!onTab || !cur) return;
    msgTimer = setTimeout(function () {
      (document.hidden ? Promise.resolve() : fetchMsgs()).then(tickMsgs);
    }, MSG_MS);
  }

  function openChat(c) {
    if (composer) composer.abort();
    K.stopAudio();
    cur = { id: c.id, name: c.name };
    last = 0;
    var list = $("mgList");
    list.replaceChildren();
    delete list.dataset.day;
    $("mgName").textContent = c.name;
    syncArch();
    paintQr();
    $("mgPick").hidden = true;
    $("mgChat").hidden = false;
    $("mg").classList.add("in-chat");
    composer = K.createComposer({
      onSend: function (p) {
        var my = cur;
        var fd = new FormData();
        if (p.text) fd.append("text", p.text);
        if (p.file) fd.append("file", p.file, p.file.name || "file");
        if (p.dur) fd.append("dur", String(p.dur));
        return api("/api/admin/chats/" + encodeURIComponent(my.id) + "/messages", { method: "POST", body: fd }).then(function (r) {
          if (cur !== my) return;
          take(r.message);
          K.paintTicks(list, 0);
          K.toBottom(list);
        });
      }
    });
    $("mgComposer").replaceChildren(composer.el);
    rowsCache.forEach(function (x) { if (x.id === c.id) x.unread = 0; });
    paintList(rowsCache, rowsCache.reduce(function (a, x) { return a + (x.unread || 0); }, 0));
    fetchMsgs().then(function () { K.toBottom(list); composer.focus(); tickMsgs(); loadList(); });
  }
  function closeChat() {
    if (composer) composer.abort();
    K.stopAudio();
    cur = null; last = 0; composer = null;
    clearTimeout(msgTimer);
    $("mgChat").hidden = true;
    $("mgPick").hidden = false;
    $("mg").classList.remove("in-chat");
    $("mgComposer").replaceChildren();
  }


  /* ---------- أرشفة + بحث + ردود سريعة ---------- */
  function curRow() { return cur && rowsCache.find(function (c) { return c.id === cur.id; }); }
  function syncArch() {
    var r = curRow();
    $("mgArch").textContent = r && r.arch ? "إلغاء الأرشفة" : "أرشفة";
  }
  function repaint() { paintList(rowsCache, prevUnread || 0); }
  $("mgArch").addEventListener("click", function () {
    if (!cur) return;
    var my = cur, r = curRow(), to = !(r && r.arch);
    api("/api/admin/chats/" + encodeURIComponent(my.id) + "/archive", jsonOpts("PUT", { archived: to })).then(function () {
      toast(to ? "اتأرشفت المحادثة" : "رجعت المحادثة للنشطة");
      if (r) r.arch = to;
      if (to && cur === my) closeChat();
      repaint(); loadList();
    }).catch(function (e) { toast(e.message, "bad"); });
  });
  $("mgFilter").addEventListener("click", function (e) {
    var b = e.target.closest("[data-f]");
    if (!b) return;
    filter = b.dataset.f;
    $("mgFilter").querySelectorAll(".chip").forEach(function (c) { c.setAttribute("aria-pressed", String(c === b)); });
    repaint();
  });
  $("mgSearch").addEventListener("input", function () {
    var v = this.value.trim();
    q = v;
    clearTimeout(searchTimer);
    if (v.length < 2) { hits = new Map(); repaint(); return; }
    repaint();
    searchTimer = setTimeout(function () {
      api("/api/admin/chats-search?q=" + encodeURIComponent(v)).then(function (r) {
        if (q !== v) return;
        hits = new Map(r.items.map(function (i) { return [i.id, i.snippet]; }));
        repaint();
      }).catch(function () {});
    }, 280);
  });

  function loadQr() {
    return api("/api/admin/quick-replies").then(function (r) { qrItems = r.items || []; paintQr(); }).catch(function () {});
  }
  function paintQr() {
    var box = $("mgQr");
    box.replaceChildren();
    if (qrEditing) {
      var ta = el("textarea", undefined, "mg-qr-ta");
      ta.rows = 4; ta.maxLength = 6200; ta.value = qrItems.join("\n");
      ta.setAttribute("aria-label", "الردود السريعة، رد في كل سطر");
      var save = el("button", "حفظ", "btn small"), cancel = el("button", "إلغاء", "btn ghost small");
      save.type = cancel.type = "button";
      save.addEventListener("click", function () {
        var items = ta.value.split("\n").map(function (s) { return s.trim(); }).filter(Boolean).slice(0, 20);
        api("/api/admin/quick-replies", jsonOpts("PUT", { items: items })).then(function (r) { qrItems = r.items; qrEditing = false; paintQr(); toast("اتحفظت الردود السريعة"); })
          .catch(function (e) { toast(e.message, "bad"); });
      });
      cancel.addEventListener("click", function () { qrEditing = false; paintQr(); });
      var hint = el("small", "رد واحد في كل سطر (حتى 20 رد، 300 حرف للرد).", "summary");
      box.append(ta, hint, el("div", undefined, "mg-qr-act"));
      box.lastChild.append(save, cancel);
      return;
    }
    qrItems.forEach(function (t) {
      var b = el("button", t.length > 34 ? t.slice(0, 33) + "…" : t, "mg-qr-chip");
      b.type = "button"; b.title = t;
      b.addEventListener("click", function () {
        if (!composer) return;
        var cur0 = composer.getText ? composer.getText().trim() : "";
        composer.setText(cur0 ? cur0 + " " + t : t);
        composer.focus();
      });
      box.appendChild(b);
    });
    var ed = el("button", "✎ تعديل الردود", "mg-qr-edit");
    ed.type = "button";
    ed.addEventListener("click", function () { qrEditing = true; paintQr(); });
    box.appendChild(ed);
  }

  /* ---------- دخول/خروج التبويب ---------- */
  window.loadChats = function () {
    onTab = true;
    clearTimeout(listTimer);
    loadQr();
    loadList().then(function () { tickList(); if (cur) tickMsgs(); });
  };
  window.chatsLeave = function () {
    if (!onTab) return;
    onTab = false;
    clearTimeout(listTimer); clearTimeout(msgTimer);
    if (composer) composer.abort(); // نقفل الميكروفون لو التسجيل شغّال
    K.stopAudio();
    badgeCheck();
  };

  $("mgRefresh").addEventListener("click", function () { loadList(); if (cur) fetchMsgs(); });
  $("mgBack").addEventListener("click", function () { closeChat(); loadList(); });
  $("mgDel").addEventListener("click", function () {
    if (!cur) return;
    var my = cur;
    ask("حذف المحادثة؟", "هتتحذف المحادثة مع «" + my.name + "» وكل رسائلها وملفاتها نهائيًا.", "حذف").then(function (ok) {
      if (!ok) return;
      api("/api/admin/chats/" + encodeURIComponent(my.id), { method: "DELETE" }).then(function () {
        toast("تم حذف المحادثة");
        if (cur === my) closeChat();
        loadList();
      }).catch(function (e) { toast(e.message, "bad"); });
    });
  });
  document.addEventListener("visibilitychange", function () {
    if (document.hidden || $("app").hidden) return;
    if (onTab) { loadList(); if (cur) fetchMsgs(); } else badgeCheck();
  });
})();
