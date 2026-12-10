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
    info.append(el("b", c.name), el("span", (c.lastFrom === "a" ? "أنت: " : "") + (c.lastText || "")));
    var end = el("span", undefined, "mg-side-end");
    end.appendChild(el("span", K.clock(c.last)));
    if (c.unread) { var u = el("i", c.unread > 99 ? "99+" : String(c.unread), "a-badge"); end.appendChild(u); }
    b.append(av, info, end);
    b.addEventListener("click", function () { openChat(c); });
    return b;
  }
  function paintList(items, unread) {
    rowsCache = items;
    $("mgRows").replaceChildren.apply($("mgRows"), items.map(row));
    $("mgNone").hidden = items.length > 0;
    $("mgSub").textContent = fmt(items.length) + " محادثة" + (unread ? " · " + fmt(unread) + " رسالة جديدة" : "");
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

  /* ---------- دخول/خروج التبويب ---------- */
  window.loadChats = function () {
    onTab = true;
    clearTimeout(listTimer);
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
