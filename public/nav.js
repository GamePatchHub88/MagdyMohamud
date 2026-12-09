"use strict";
// الهيدر الحديث: قائمة الموبايل المنسدلة + ظل عند التمرير + تمييز القسم الحالي.
(function () {
  var hdr = document.getElementById("hdr");
  if (!hdr) return;
  var btn = document.getElementById("menuBtn");
  var panel = document.getElementById("menuPanel");
  var root = document.documentElement;
  var open = false;

  function setOpen(v) {
    open = v;
    hdr.classList.toggle("open", v);
    root.classList.toggle("menu-lock", v);
    if (btn) { btn.setAttribute("aria-expanded", String(v)); btn.setAttribute("aria-label", v ? "إغلاق القائمة" : "فتح القائمة"); }
    if (panel) panel.setAttribute("aria-hidden", String(!v));
  }
  if (btn && panel) {
    panel.setAttribute("aria-hidden", "true");
    btn.addEventListener("click", function () { setOpen(!open); });
    hdr.addEventListener("click", function (e) { if (e.target === hdr) setOpen(false); });
    panel.addEventListener("click", function (e) { if (e.target.closest("a") || e.target === panel) setOpen(false); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && open) { setOpen(false); btn.focus(); } });
    var mq = window.matchMedia("(min-width: 861px)");
    var onMq = function () { if (mq.matches && open) setOpen(false); };
    if (mq.addEventListener) mq.addEventListener("change", onMq); else if (mq.addListener) mq.addListener(onMq);
  }

  // ظل/تصغير بسيط بعد ما الصفحة تنزل شوية (بدون مستمع تمرير: عنصر صغير بنراقبه)
  if ("IntersectionObserver" in window) {
    var s = document.createElement("i");
    s.setAttribute("aria-hidden", "true");
    s.className = "hdr-sentinel";
    document.body.prepend(s);
    new IntersectionObserver(function (en) { hdr.classList.toggle("scrolled", !en[0].isIntersecting); }).observe(s);
  }

  // تمييز رابط القسم الظاهر الآن
  var links = [].slice.call(hdr.querySelectorAll("a[href^='#']"));
  if (links.length && "IntersectionObserver" in window) {
    var map = {};
    links.forEach(function (a) { var id = a.getAttribute("href").slice(1); if (id) (map[id] = map[id] || []).push(a); });
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (!en.isIntersecting) return;
        links.forEach(function (a) { a.classList.remove("on"); a.removeAttribute("aria-current"); });
        (map[en.target.id] || []).forEach(function (a) { a.classList.add("on"); a.setAttribute("aria-current", "true"); });
      });
    }, { rootMargin: "-35% 0px -55% 0px" });
    Object.keys(map).forEach(function (id) { var t = document.getElementById(id); if (t) io.observe(t); });
  }
})();
