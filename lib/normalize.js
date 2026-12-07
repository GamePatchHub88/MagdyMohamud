"use strict";
// تصحيح تلقائي لشكل اسم الموبايل: iPhone بدل Iphone، و5G بدل 5g، وأكواد الموديلات بحروف مظبوطة.

const WORDS = {
  iphone: "iPhone", ipad: "iPad", oneplus: "OnePlus", poco: "POCO", gt: "GT", fe: "FE",
  nfc: "NFC", lte: "LTE", se: "SE", plus: "Plus", pro: "Pro", max: "Max", ultra: "Ultra",
  lite: "Lite", fold: "Fold", flip: "Flip", duo: "Duo", air: "Air", mini: "Mini",
};

function fixToken(tok) {
  const low = tok.toLowerCase();
  if (WORDS[low]) return WORDS[low];
  if (/^[45]g$/.test(low)) return low.toUpperCase();                    // 5g -> 5G
  if (/^[a-z]+\d+g$/.test(low)) return low.slice(0, -1).toUpperCase() + "G"; // f5g -> F5G
  if (/^\d+[a-z]$/.test(low)) {                                          // 15c -> 15C، 17t -> 17T، لكن 60i و60x تفضل زي ما هي
    return /[ct]$/.test(low) ? low.slice(0, -1) + low.slice(-1).toUpperCase() : low;
  }
  if (/^[a-z]+\d+[a-z]?$/.test(low)) {                                   // a07s -> A07s، x300 -> X300
    const m = low.match(/^([a-z]+)(\d+)([a-z]?)$/);
    // حروف قليلة (A07، X300) كلها كبيرة، وكلمة أطول (Reno15، Magic8) أول حرف بس
    const p = m[1].length <= 2 ? m[1].toUpperCase() : m[1][0].toUpperCase() + m[1].slice(1);
    return p + m[2] + m[3];
  }
  if (/^[a-z]+$/.test(low)) return low[0].toUpperCase() + low.slice(1);  // galaxy -> Galaxy
  return tok;                                                            // أي حاجة تانية زي ما هي
}

function prettyName(name) {
  return String(name).replace(/\s+/g, " ").trim().split(" ").map(fixToken).join(" ");
}

module.exports = { prettyName };
