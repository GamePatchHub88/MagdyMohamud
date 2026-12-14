"use strict";
// تنبيهات فورية للمدير: رسائل جديدة وبلاغات جديدة. بتشتغل طول ما لوحة المدير مفتوحة في أي تبويب بالمتصفح
// (صوت قصير + إشعار المتصفح لو سمحت + رقم في عنوان التبويب). مش إشعارات خلفية لما الصفحة تتقفل.
(function () {
  var KEY = "adm-notify", POLL_MS = 20000;
  var btn = document.getElementById("ntBtn");
  if (!btn) return;
  var baseTitle = document.title, base = null, timer = 0, on = false, ctx = null;

  function load() { try { return localStorage.getItem(KEY) === "1"; } catch (e) { return false; } }
  function save(v) { try { localStorage.setItem(KEY, v ? "1" : "0"); } catch (e) { /* التخزين مش متاح */ } }
  function paintBtn() {
    btn.setAttribute("aria-pressed", String(on));
    btn.classList.toggle("on", on);
    btn.title = on ? "التنبيهات شغّالة (اضغط لإيقافها)" : "شغّل تنبيهات الرسائل والبلاغات الجديدة";
  }
  function beep() {
    try {
      ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
      var o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
      o.type = "sine"; o.frequency.setValueAtTime(880, t); o.frequency.setValueAtTime(1175, t + 0.12);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.18, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.36);
    } catch (e) { /* الصوت مش متاح */ }
  }
  function sysNotify(title, body, tab) {
    if (!("Notification" in window) || Notification.permission !== "granted") return;
    try {
      var n = new Notification(title, { body: body, tag: "adm-" + tab, lang: "ar", dir: "rtl" });
      n.onclick = function () { window.focus(); try { showTab(tab); } catch (e) { /* ignore */ } n.close(); };
    } catch (e) { /* بعض المتصفحات بتمنع الـ constructor */ }
  }
  function setTitle(total) { document.title = (total > 0 ? "(" + (total > 99 ? "99+" : total) + ") " : "") + baseTitle; }

  function check() {
    clearTimeout(timer);
    timer = setTimeout(check, POLL_MS);
    var app = document.getElementById("app");
    if (!app || app.hidden) { btn.hidden = true; base = null; setTitle(0); return; }
    btn.hidden = false;
    api("/api/admin/notify").then(function (r) {
      setTitle((r.unread || 0) + (r.reports || 0) + (r.community || 0));
      var cb = document.getElementById("cmBadge"); if (cb) { cb.textContent = r.community > 99 ? "99+" : String(r.community || 0); cb.hidden = !r.community; }
      if (base && on) {
        var m = r.unread - base.unread, p = r.reports - base.reports, c = (r.community || 0) - base.community;
        if (m > 0 || p > 0 || c > 0) {
          beep();
          // تنبيه الرسائل جوه الصفحة موجود أصلًا في تبويب الرسائل، فهنا بنضيف إشعار المتصفح بس لما الصفحة تكون في الخلفية
          if (m > 0 && document.hidden) sysNotify("رسالة جديدة", "وصلتك " + m + " رسالة جديدة من الزوار", "messages");
          if (c > 0) { if (!document.hidden) toast("فيه محتوى جديد في المجتمع محتاج مراجعة"); else sysNotify("مجتمع التجارب", c + " عنصر جديد محتاج مراجعة", "community"); }
          if (p > 0) { if (!document.hidden) toast("بلاغ جديد على موبايل"); else sysNotify("بلاغ جديد", p + " بلاغ جديد محتاج مراجعة", "reports"); }
        }
      }
      base = { unread: r.unread || 0, reports: r.reports || 0, community: r.community || 0 };
    }).catch(function () { /* api() بيعرض شاشة الدخول لو الجلسة انتهت */ });
  }

  btn.addEventListener("click", function () {
    on = !on;
    save(on);
    paintBtn();
    if (on) {
      beep(); // أول صوت من ضغطة المستخدم عشان المتصفح يسمح بالصوت بعد كده
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().then(function (p) {
          toast(p === "granted" ? "اتفعّلت التنبيهات" : "التنبيهات شغّالة جوه الصفحة بس (المتصفح منع إشعارات النظام)");
        });
      } else if ("Notification" in window && Notification.permission === "denied") toast("التنبيهات شغّالة جوه الصفحة بس (إشعارات المتصفح متمنوعة)");
      else toast("اتفعّلت التنبيهات");
    } else toast("اتوقفت التنبيهات");
  });
  document.addEventListener("visibilitychange", function () { if (!document.hidden) check(); });

  on = load();
  paintBtn();
  setTimeout(check, 1500);
})();
