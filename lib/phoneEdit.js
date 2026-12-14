"use strict";
// التحقق من تعديل بيانات موبايل واحد من لوحة المدير. بنفس حدود قراءة الملفات في lib/parse.js.
// بترجّع { set, unset } للتحديث في MongoDB، أو { error } برسالة عربي.

const { prettyName } = require("./normalize");

const HTTPS = /^https:\/\/\S+$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
const latin = (s) => String(s ?? "").replace(/[٠-٩]/g, (d) => AR_DIGITS.indexOf(d)).replace(/٫/g, ".").replace(/[٬,\s]/g, "");
const num = (v) => (v === "" || v === null || v === undefined ? NaN : Number(latin(v)));
const text = (v) => String(v ?? "").replace(/\s+/g, " ").trim();

function validatePhoneEdit(body, cur, today, brandAr = (b) => b) {
  const brand = brandAr(text(body.brand));
  const name = prettyName(text(body.name));
  if (!brand || brand.length > 40) return { error: "الشركة مطلوبة (حتى 40 حرف)" };
  if (!name || name.length > 120) return { error: "اسم الموبايل مطلوب (حتى 120 حرف)" };

  const price = Math.round(num(body.price));
  if (!Number.isFinite(price) || price < 500 || price > 1000000) return { error: "السعر غير صالح (بين 500 و1,000,000)" };
  const ram = num(body.ram);
  if (!Number.isFinite(ram) || ram <= 0 || ram > 64) return { error: "الرام غير صالح (بين 1 و64 جيجا)" };
  const storage = num(body.storage);
  if (!Number.isFinite(storage) || storage <= 0 || storage > 4096) return { error: "التخزين غير صالح (بين 1 و4096 جيجا)" };

  const cpu = text(body.cpu);
  if (cpu.length > 60) return { error: "اسم المعالج أطول من 60 حرف" };

  const camRaw = text(body.camera);
  let camera = null;
  if (camRaw !== "") {
    camera = num(camRaw);
    if (!Number.isFinite(camera) || camera < 2 || camera > 300) return { error: "الكاميرا لازم تكون بين 2 و300 ميجابكسل (أو سيبها فاضية)" };
  }

  const batRaw = text(body.battery);
  let battery = null;
  if (batRaw !== "") {
    battery = num(batRaw);
    if (!Number.isFinite(battery) || battery < 1000 || battery > 20000) return { error: "البطارية لازم تكون بين 1000 و20000 مللي أمبير (أو سيبها فاضية)" };
  }

  // الشاشة (اختيارية): الحجم بالبوصة ومعدل التحديث بالهرتز ونوع اللوحة. بتغذّي المستشار الذكي.
  const szRaw = text(body.screenSize);
  let screenSize = null;
  if (szRaw !== "") {
    screenSize = num(szRaw);
    if (!Number.isFinite(screenSize) || screenSize < 3 || screenSize > 10) return { error: "حجم الشاشة لازم يكون بين 3 و10 بوصة (أو سيبه فاضي)" };
  }
  const hzRaw = text(body.refreshRate);
  let refreshRate = null;
  if (hzRaw !== "") {
    refreshRate = num(hzRaw);
    if (!Number.isFinite(refreshRate) || refreshRate < 30 || refreshRate > 240) return { error: "معدل التحديث لازم يكون بين 30 و240 هرتز (أو سيبه فاضي)" };
  }
  const panel = text(body.panel);
  if (panel.length > 30) return { error: "نوع الشاشة أطول من 30 حرف" };

  const url = text(body.url);
  if (url && (!HTTPS.test(url) || url.length > 500)) return { error: "الرابط لازم يبدأ بـ https:// ولا يزيد عن 500 حرف" };
  const image = text(body.image);
  if (image && (!HTTPS.test(image) || image.length > 500)) return { error: "رابط الصورة لازم يبدأ بـ https:// ولا يزيد عن 500 حرف" };

  let priceDate = text(body.priceDate);
  if (priceDate && (!DATE.test(priceDate) || isNaN(new Date(priceDate)))) return { error: "تاريخ السعر غير صالح (الشكل: 2026-12-07)" };
  // لو السعر اتغيّر والتاريخ ما اتغيّرش، التاريخ يبقى النهارده
  if (price !== cur.price && (!priceDate || priceDate === cur.priceDate)) priceDate = today;
  if (!priceDate) priceDate = cur.priceDate || today;

  const key = `${brand}|${name}|${ram}|${storage}`.toLowerCase();
  const set = { brand, name, price, ram, storage, g5: !!body.g5, cn: !!body.cn, url: url || null, priceDate, key };
  const unset = {};
  if (cpu) set.cpu = cpu; else unset.cpu = "";
  if (camera !== null) set.camera = camera; else unset.camera = "";
  if (battery !== null) set.battery = Math.round(battery); else unset.battery = "";
  if (image) set.image = image; else unset.image = "";
  if (screenSize !== null) set.screenSize = Math.round(screenSize * 100) / 100; else unset.screenSize = "";
  if (refreshRate !== null) set.refreshRate = Math.round(refreshRate); else unset.refreshRate = "";
  if (panel) set.panel = panel; else unset.panel = "";
  return { set, unset };
}

module.exports = { validatePhoneEdit };
