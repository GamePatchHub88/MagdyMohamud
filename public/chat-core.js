"use strict";
// أدوات واجهة الرسائل المشتركة بين الموقع ولوحة المدير:
// فقاعات الرسائل، مشغّل الصوت، التسجيل الصوتي، اختيار صورة وتصغيرها، وشريط الكتابة.
// الاستخدام:  ChatKit.appendMsg(list, msg, mine)   ChatKit.createComposer({ onSend })
(function () {
  var MAX_REC_SEC = 120;
  var MAX_FILE = 3 * 1024 * 1024;

  var P = {
    send: '<path d="M21 3L10.5 13.5"/><path d="M21 3l-6.5 18-4-8.5L2 8.5 21 3z"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
    clip: '<path d="M21 12.5l-8.6 8.6a5.5 5.5 0 01-7.8-7.8l9-9a3.7 3.7 0 015.2 5.2l-9 9a1.8 1.8 0 01-2.6-2.6l8.4-8.4"/>',
    play: '<path d="M7 4.5v15l12-7.5z" fill="currentColor"/>',
    pause: '<rect x="6" y="4.5" width="4" height="15" rx="1" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1" fill="currentColor"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/>',
    trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>'
  };
  function icon(name) {
    var s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("fill", "none");
    s.setAttribute("stroke", "currentColor");
    s.setAttribute("stroke-width", "2.2");
    s.setAttribute("stroke-linecap", "round");
    s.setAttribute("stroke-linejoin", "round");
    s.setAttribute("aria-hidden", "true");
    s.innerHTML = P[name]; // ثوابت داخلية بس، مفيش بيانات من المستخدم
    return s;
  }
  function mk(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function btn(cls, label, ic) {
    var b = mk("button", cls);
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    if (ic) b.appendChild(icon(ic));
    return b;
  }
  function mmss(sec) {
    var s = Math.max(0, Math.round(Number(sec) || 0));
    return Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
  }
  function clock(d) {
    d = new Date(d);
    return isNaN(d) ? "" : d.toLocaleTimeString("ar-EG", { hour: "numeric", minute: "2-digit" });
  }
  function dayKey(d) { d = new Date(d); return d.getFullYear() + "-" + d.getMonth() + "-" + d.getDate(); }
  function dayLabel(d) {
    d = new Date(d);
    var now = new Date(), y = new Date(Date.now() - 864e5);
    if (dayKey(d) === dayKey(now)) return "النهارده";
    if (dayKey(d) === dayKey(y)) return "امبارح";
    return d.toLocaleDateString("ar-EG", { day: "numeric", month: "long" });
  }

  /* ---------- مشغّل الصوت ---------- */
  var current = null; // مشغّل واحد بس في نفس الوقت
  function audioEl(url, dur) {
    var wrap = mk("div", "ca");
    var play = btn("ca-play", "تشغيل", "play");
    var bar = mk("div", "ca-bar");
    var fill = mk("i", "ca-fill");
    bar.appendChild(fill);
    var time = mk("span", "ca-time", mmss(dur));
    time.dir = "ltr";
    wrap.append(play, bar, time);
    var a = new Audio();
    a.preload = "none";
    a.src = url;
    function total() { return isFinite(a.duration) && a.duration > 0 ? a.duration : dur || 0; }
    function setIcon(name, label) { play.replaceChildren(icon(name)); play.setAttribute("aria-label", label); play.title = label; }
    function reset() { setIcon("play", "تشغيل"); fill.style.width = "0%"; time.textContent = mmss(dur || total()); wrap.classList.remove("on"); }
    play.addEventListener("click", function () {
      if (!a.paused) { a.pause(); return; }
      if (current && current !== a) current.pause();
      current = a;
      var p = a.play();
      if (p && p.catch) p.catch(function () { time.textContent = "تعذّر التشغيل"; });
    });
    a.addEventListener("play", function () { setIcon("pause", "إيقاف مؤقت"); wrap.classList.add("on"); });
    a.addEventListener("pause", function () { if (!a.ended) setIcon("play", "تشغيل"); });
    a.addEventListener("ended", reset);
    a.addEventListener("timeupdate", function () {
      var t = total();
      if (t) fill.style.width = Math.min(100, (a.currentTime / t) * 100) + "%";
      time.textContent = mmss(a.currentTime);
    });
    a.addEventListener("error", function () { time.textContent = "تعذّر التشغيل"; });
    bar.addEventListener("click", function (e) {
      if (!isFinite(a.duration) || !a.duration) return; // تسجيلات webm ساعات مدتها مش معروفة قبل ما تخلص
      var r = bar.getBoundingClientRect();
      var f = (e.clientX - r.left) / r.width;
      if (document.dir === "rtl" || getComputedStyle(bar).direction === "rtl") f = 1 - f;
      a.currentTime = Math.min(Math.max(f, 0), 1) * a.duration;
    });
    wrap.stop = function () { a.pause(); };
    return wrap;
  }

  /* ---------- فقاعة رسالة ---------- */
  function bubble(m, mine) {
    var b = mk("div", "cb " + (mine ? "mine" : "theirs"));
    b.dataset.n = String(m.n);
    if (m.type === "image") {
      var im = mk("img", "cb-img");
      im.loading = "lazy"; im.decoding = "async"; im.alt = "صورة مرسلة"; im.src = m.url;
      if (window.Lightbox) window.Lightbox.bind(im, function () { return { items: [{ src: m.url, alt: "صورة مرسلة" }], index: 0 }; }, "تكبير الصورة");
      b.appendChild(im);
    } else if (m.type === "audio") {
      b.appendChild(audioEl(m.url, m.dur));
    }
    if (m.text) b.appendChild(mk("p", "cb-t", m.text)); // textContent بس: مفيش HTML من الزائر
    var meta = mk("div", "cb-meta");
    var t = mk("span", "", clock(m.at));
    t.dir = "ltr";
    meta.appendChild(t);
    if (mine) meta.appendChild(mk("span", "cb-tick", "✓"));
    b.appendChild(meta);
    return b;
  }
  function nearBottom(list) { return list.scrollHeight - list.scrollTop - list.clientHeight < 90; }
  function toBottom(list) { list.scrollTop = list.scrollHeight; }
  // بيضيف رسالة (لو مش موجودة)، مع فاصل اليوم، وبينزّل لآخر القائمة لو الزائر كان تحت أو الرسالة بتاعته
  function appendMsg(list, m, mine, force) {
    if (list.querySelector('[data-n="' + m.n + '"]')) return null;
    var stick = force || mine || nearBottom(list);
    var k = dayKey(m.at);
    if (list.dataset.day !== k) { list.appendChild(mk("div", "cb-day", dayLabel(m.at))); list.dataset.day = k; }
    var b = bubble(m, mine);
    list.appendChild(b);
    if (stick) toBottom(list);
    return b;
  }
  // ✓ = اتبعتت، ✓✓ = اتقرت (الطرف التاني شافها)
  function paintTicks(list, seenUpTo) {
    list.querySelectorAll(".cb.mine").forEach(function (b) {
      var t = b.querySelector(".cb-tick");
      var seen = Number(b.dataset.n) <= (seenUpTo || 0);
      if (t) { t.textContent = seen ? "✓✓" : "✓"; t.classList.toggle("seen", seen); }
    });
  }

  /* ---------- تصغير الصورة قبل الرفع ---------- */
  function loadBitmap(file) {
    if (window.createImageBitmap) return createImageBitmap(file);
    return new Promise(function (ok, no) {
      var u = URL.createObjectURL(file), i = new Image();
      i.onload = function () { URL.revokeObjectURL(u); ok(i); };
      i.onerror = function () { URL.revokeObjectURL(u); no(new Error("img")); };
      i.src = u;
    });
  }
  function shrinkImage(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 450 * 1024) return Promise.resolve(file);
    return loadBitmap(file).then(function (bmp) {
      var w = bmp.width, h = bmp.height, max = 1600, k = Math.min(1, max / Math.max(w, h));
      var c = document.createElement("canvas");
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
      return new Promise(function (ok) {
        c.toBlob(function (blob) {
          if (!blob || blob.size >= file.size) return ok(file);
          ok(new File([blob], "photo.jpg", { type: "image/jpeg" }));
        }, "image/jpeg", 0.85);
      });
    }).catch(function () { return file; });
  }

  /* ---------- شريط الكتابة: نص + صورة + تسجيل صوتي ---------- */
  function pickMime() {
    if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return "";
    var c = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    for (var i = 0; i < c.length; i++) if (MediaRecorder.isTypeSupported(c[i])) return c[i];
    return "";
  }

  // opts.onSend({ text, file, dur }) لازم ترجّع Promise: لو اترفضت نعرض الخطأ ونسيب اللي كتبه المستخدم
  function createComposer(opts) {
    var root = mk("div", "cc");
    root.dataset.s = "idle";
    var err = mk("div", "cc-err"); err.hidden = true; err.setAttribute("role", "alert");

    var prev = mk("div", "cc-prev"); prev.hidden = true;
    var prevImg = mk("img", "cc-thumb"); prevImg.alt = "الصورة اللي هتتبعت";
    var prevX = btn("cc-x", "شيل الصورة", "x");
    prev.append(prevImg, prevX);

    var rec = mk("div", "cc-rec");
    var recCancel = btn("cc-ico", "إلغاء التسجيل", "trash");
    var recDot = mk("i", "cc-dot");
    var recTime = mk("span", "cc-rtime", "0:00"); recTime.dir = "ltr";
    var recHint = mk("span", "cc-rhint", "بيسجّل…");
    var recStop = btn("cc-ico cc-stop", "إنهاء التسجيل", "stop");
    rec.append(recCancel, recDot, recTime, recHint, recStop);

    var voice = mk("div", "cc-voice");
    var voiceDel = btn("cc-ico", "احذف التسجيل", "trash");
    var voiceBox = mk("div", "cc-vbox");
    var voiceSend = btn("cc-send", "إرسال الرسالة الصوتية", "send");
    voice.append(voiceDel, voiceBox, voiceSend);

    var row = mk("div", "cc-row");
    var attach = btn("cc-ico", "إرفاق صورة", "clip");
    var pick = mk("input"); pick.type = "file"; pick.accept = "image/jpeg,image/png,image/webp,image/gif"; pick.hidden = true;
    var ta = mk("textarea", "cc-ta"); ta.rows = 1; ta.maxLength = 1000; ta.placeholder = "اكتب رسالتك…"; ta.setAttribute("aria-label", "نص الرسالة");
    var mic = btn("cc-ico cc-mic", "تسجيل رسالة صوتية", "mic");
    var send = btn("cc-send", "إرسال", "send"); send.hidden = true;
    row.append(attach, pick, ta, mic, send);

    root.append(err, prev, rec, voice, row);

    var image = null;          // { file, url }
    var voiceRec = null;       // { file, dur, url }
    var busy = false;
    var R = null;              // التسجيل الجاري: { mr, stream, chunks, t0, timer, mime, action }

    function showErr(t) { err.hidden = !t; err.textContent = t || ""; }
    function state(s) { root.dataset.s = s; }
    function refresh() {
      var has = !!(ta.value.trim() || image);
      send.hidden = !has;
      mic.hidden = has;
      send.disabled = busy;
      ta.disabled = busy;
    }
    function grow() { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 120) + "px"; }
    function clearImage() {
      if (image) URL.revokeObjectURL(image.url);
      image = null; prev.hidden = true; prevImg.removeAttribute("src"); pick.value = ""; refresh();
    }
    function clearVoice() {
      if (voiceRec) { voiceBox.querySelectorAll(".ca").forEach(function (n) { if (n.stop) n.stop(); }); URL.revokeObjectURL(voiceRec.url); }
      voiceRec = null; voiceBox.replaceChildren(); state("idle"); refresh();
    }
    function setBusy(b) { busy = b; root.classList.toggle("busy", b); voiceSend.disabled = b; attach.disabled = b; mic.disabled = b; refresh(); }

    function submit(payload, done) {
      showErr("");
      setBusy(true);
      Promise.resolve(opts.onSend(payload)).then(function () { done(); }, function (e) { showErr((e && e.message) || "تعذّر الإرسال، جرّب تاني"); })
        .then(function () { setBusy(false); });
    }

    ta.addEventListener("input", function () { grow(); refresh(); showErr(""); });
    var fine = window.matchMedia && window.matchMedia("(pointer:fine)").matches;
    ta.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && !e.shiftKey && fine && !e.isComposing) { e.preventDefault(); if (!send.hidden && !busy) send.click(); }
    });
    send.addEventListener("click", function () {
      var text = ta.value.trim();
      if (!text && !image) return;
      submit({ text: text, file: image ? image.file : null }, function () { ta.value = ""; grow(); clearImage(); });
    });

    attach.addEventListener("click", function () { pick.click(); });
    pick.addEventListener("change", function () {
      var f = pick.files && pick.files[0];
      if (!f) return;
      if (!/^image\//.test(f.type)) { showErr("اختار صورة (JPG أو PNG أو WebP أو GIF)"); pick.value = ""; return; }
      showErr("");
      shrinkImage(f).then(function (g) {
        if (g.size > MAX_FILE) { showErr("الصورة كبيرة (الحد 3 ميجا). اختار صورة أصغر."); pick.value = ""; return; }
        if (image) URL.revokeObjectURL(image.url);
        image = { file: g, url: URL.createObjectURL(g) };
        prevImg.src = image.url; prev.hidden = false; refresh();
      });
    });
    prevX.addEventListener("click", clearImage);

    /* التسجيل */
    function endRec(action) { // action: "keep" | "cancel"
      var cur = R;
      if (!cur) return;
      cur.action = action;
      clearInterval(cur.timer);
      cur.stream.getTracks().forEach(function (t) { t.stop(); }); // الميكروفون يتقفل فورًا
      try { if (cur.mr.state !== "inactive") cur.mr.stop(); else cur.mr.onstop(); } catch (e) { cur.mr.onstop(); }
    }
    mic.addEventListener("click", function () {
      showErr("");
      if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
        showErr("المتصفح ده مش بيدعم التسجيل الصوتي. جرّب متصفح تاني أو اكتب رسالتك.");
        return;
      }
      navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
        var mime = pickMime(), mr;
        try { mr = new MediaRecorder(stream, mime ? { mimeType: mime, audioBitsPerSecond: 32000 } : undefined); }
        catch (e) { stream.getTracks().forEach(function (t) { t.stop(); }); showErr("تعذّر بدء التسجيل على الجهاز ده"); return; }
        R = { mr: mr, stream: stream, chunks: [], t0: Date.now(), timer: 0, mime: mr.mimeType || mime || "audio/webm", action: "keep" };
        var me = R;
        mr.ondataavailable = function (ev) { if (ev.data && ev.data.size) me.chunks.push(ev.data); };
        mr.onstop = function () {
          if (R !== me) return;
          R = null;
          var dur = (Date.now() - me.t0) / 1000;
          if (me.action === "cancel" || !me.chunks.length) { state("idle"); refresh(); return; }
          if (dur < 1) { state("idle"); showErr("التسجيل قصير جدًا"); return; }
          var type = me.mime.split(";")[0];
          var ext = /mp4/.test(type) ? "m4a" : /ogg/.test(type) ? "ogg" : "webm";
          var blob = new Blob(me.chunks, { type: type });
          if (blob.size > MAX_FILE) { state("idle"); showErr("التسجيل كبير، سجّل رسالة أقصر"); return; }
          var file = new File([blob], "voice." + ext, { type: type });
          voiceRec = { file: file, dur: dur, url: URL.createObjectURL(blob) };
          voiceBox.replaceChildren(audioEl(voiceRec.url, dur));
          state("voice");
        };
        mr.start();
        state("rec");
        recTime.textContent = "0:00";
        me.timer = setInterval(function () {
          var s = (Date.now() - me.t0) / 1000;
          recTime.textContent = mmss(s);
          if (s >= MAX_REC_SEC) endRec("keep");
        }, 250);
      }).catch(function (e) {
        showErr(e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? "لازم تسمح للموقع باستخدام الميكروفون من إعدادات المتصفح" : "تعذّر تشغيل الميكروفون");
      });
    });
    recStop.addEventListener("click", function () { endRec("keep"); });
    recCancel.addEventListener("click", function () { endRec("cancel"); });
    voiceDel.addEventListener("click", clearVoice);
    voiceSend.addEventListener("click", function () {
      if (!voiceRec) return;
      submit({ text: "", file: voiceRec.file, dur: voiceRec.dur }, clearVoice);
    });

    refresh();
    return {
      el: root,
      setText: function (t) { ta.value = String(t || "").slice(0, 1000); grow(); refresh(); showErr(""); },
      getText: function () { return ta.value; },
      focus: function () { try { ta.focus({ preventScroll: true }); } catch (e) { ta.focus(); } },
      // لما النافذة تتقفل: نوقف أي تسجيل شغّال عشان الميكروفون ما يفضلش مفتوح
      abort: function () { if (R) endRec("cancel"); },
      setDisabled: function (b) { root.classList.toggle("off", !!b); ta.disabled = !!b || busy; }
    };
  }

  window.ChatKit = {
    icon: icon, mk: mk, btn: btn, mmss: mmss, clock: clock, dayLabel: dayLabel,
    audioEl: audioEl, bubble: bubble, appendMsg: appendMsg, paintTicks: paintTicks,
    nearBottom: nearBottom, toBottom: toBottom, shrinkImage: shrinkImage, createComposer: createComposer,
    stopAudio: function () { if (current) current.pause(); }
  };
})();
