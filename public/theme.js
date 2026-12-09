"use strict";
// الثيم الداكن هو الافتراضي. الزر بيبدّل للفاتح، واختيار الزائر بيتحفظ.
// بيتحمّل في <head> قبل الرسم عشان ما يحصلش وميض. لوحة المدير بتستخدم نفس الملف.
(function () {
  var KEY = "mf-theme";
  var root = document.documentElement;
  root.classList.add("js"); // بيفعّل حركات الظهور عند التمرير (من غير JS الصفحة تفضل ظاهرة)
  function apply(t) {
    root.setAttribute("data-theme", t);
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "dark" ? "#06070d" : "#f5f6fa");
    var b = document.getElementById("themeBtn");
    if (b) b.setAttribute("aria-pressed", t === "dark" ? "true" : "false");
  }
  // الخطوط: بتتحمّل بدون ما تعطّل ظهور الصفحة (الرابط في HTML بـ media=print وهنا بنفعّله بعد التحميل)
  var fl = document.querySelector("link[data-fonts]");
  if (fl) {
    var on = function () { fl.media = "all"; };
    if (fl.sheet) on(); else { fl.addEventListener("load", on); setTimeout(on, 4000); }
  }
  var saved = "";
  try { saved = localStorage.getItem(KEY) || ""; } catch (e) { /* التخزين غير متاح */ }
  apply(saved === "light" ? "light" : "dark");

  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("themeBtn");
    if (!btn) return;
    apply(root.getAttribute("data-theme") === "light" ? "light" : "dark");
    btn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* تجاهل */ }
    });
  });
})();
