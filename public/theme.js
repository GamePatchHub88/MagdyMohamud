"use strict";
// الثيم الفاتح هو الافتراضي. الزر بيبدّل للداكن، واختيار الزائر بيتحفظ. بيتحمّل في <head> قبل الرسم عشان ما يحصلش وميض.
(function () {
  var KEY = "mf-theme";
  var root = document.documentElement;
  function apply(t) {
    if (t === "dark") root.setAttribute("data-theme", "dark"); else root.removeAttribute("data-theme");
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", t === "dark" ? "#0e0809" : "#d91427");
  }
  try { if (localStorage.getItem(KEY) === "dark") apply("dark"); } catch (e) { /* التخزين غير متاح */ }

  document.addEventListener("DOMContentLoaded", function () {
    apply(root.getAttribute("data-theme") === "dark" ? "dark" : "light");
    var btn = document.getElementById("themeBtn");
    if (!btn) return;
    btn.addEventListener("click", function () {
      var next = root.getAttribute("data-theme") === "dark" ? "light" : "dark";
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) { /* تجاهل */ }
    });
  });
})();
