"use strict";
// تبديل الثيم: بيتحمّل في <head> قبل الرسم عشان ما يحصلش وميض، وبيفتكر اختيار الزائر.
(function () {
  var KEY = "mf-theme";
  try {
    var saved = localStorage.getItem(KEY);
    if (saved === "light" || saved === "dark") document.documentElement.setAttribute("data-theme", saved);
  } catch (e) { /* التخزين غير متاح */ }

  document.addEventListener("DOMContentLoaded", function () {
    var btn = document.getElementById("themeBtn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var cur = document.documentElement.getAttribute("data-theme");
      var systemLight = window.matchMedia("(prefers-color-scheme: light)").matches;
      var isLight = cur ? cur === "light" : systemLight;
      var next = isLight ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* تجاهل */ }
    });
  });
})();
