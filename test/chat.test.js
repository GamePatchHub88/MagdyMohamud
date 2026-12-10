"use strict";
const assert = require("assert");
const { cleanName, cleanText, sniffMedia, buildMessage, previewOf, parseRange, LIMITS } = require("../lib/chat");

// الاسم
assert.strictEqual(cleanName("  أحمد   علي "), "أحمد علي");
assert.strictEqual(cleanName("ا"), "");
assert.strictEqual(cleanName("x".repeat(41)), "");
assert.strictEqual(cleanName("a\u202eb"), "a b");
assert.strictEqual(cleanName(null), "");

// النص
assert.strictEqual(cleanText("  مرحبا \r\n\n\n\n\n\nعامل ايه  "), "مرحبا \n\n\nعامل ايه");
assert.strictEqual(cleanText("a\u0000b"), "ab");

// تحديد نوع الملف
const buf = (...bytes) => Buffer.from([...bytes, ...new Array(Math.max(0, 16 - bytes.length)).fill(0)]);
assert.deepStrictEqual(sniffMedia(buf(0xff, 0xd8, 0xff, 0xe0)), { kind: "image", mime: "image/jpeg" });
assert.deepStrictEqual(sniffMedia(Buffer.from("\x89PNG\r\n\x1a\n" + "\0".repeat(10), "latin1")), { kind: "image", mime: "image/png" });
assert.deepStrictEqual(sniffMedia(Buffer.from("RIFF\0\0\0\0WEBPVP8 ", "latin1")), { kind: "image", mime: "image/webp" });
assert.deepStrictEqual(sniffMedia(Buffer.from("GIF89a" + "\0".repeat(10), "latin1")), { kind: "image", mime: "image/gif" });
assert.deepStrictEqual(sniffMedia(buf(0x1a, 0x45, 0xdf, 0xa3)), { kind: "audio", mime: "audio/webm" });
assert.deepStrictEqual(sniffMedia(Buffer.from("OggS" + "\0".repeat(12), "latin1")), { kind: "audio", mime: "audio/ogg" });
assert.deepStrictEqual(sniffMedia(Buffer.from("\0\0\0\x20ftypM4A \0\0\0\0", "latin1")), { kind: "audio", mime: "audio/mp4" });
assert.deepStrictEqual(sniffMedia(Buffer.from("RIFF\0\0\0\0WAVEfmt ", "latin1")), { kind: "audio", mime: "audio/wav" });
assert.deepStrictEqual(sniffMedia(Buffer.from("ID3\x03" + "\0".repeat(12), "latin1")), { kind: "audio", mime: "audio/mpeg" });
assert.strictEqual(sniffMedia(Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'></svg>")), null); // SVG مرفوض
assert.strictEqual(sniffMedia(Buffer.from("<html><script>alert(1)</script></html>")), null);
assert.strictEqual(sniffMedia(Buffer.alloc(4)), null);

// بناء الرسالة
assert.ok(buildMessage({ text: "" }).error);
assert.ok(buildMessage({ text: "x".repeat(LIMITS.textMax + 1) }).error);
assert.deepStrictEqual(buildMessage({ text: " أهلا " }).doc, { type: "text", text: "أهلا" });
const img = buildMessage({ text: "دي الصورة", file: { buffer: buf(0xff, 0xd8, 0xff, 0xe0) } });
assert.strictEqual(img.doc.type, "image");
assert.strictEqual(img.doc.text, "دي الصورة");
assert.ok(img.bin);
const aud = buildMessage({ text: "ignored", file: { buffer: buf(0x1a, 0x45, 0xdf, 0xa3) }, dur: "12.4" });
assert.strictEqual(aud.doc.type, "audio");
assert.strictEqual(aud.doc.text, "");
assert.strictEqual(aud.doc.dur, 12);
assert.strictEqual(buildMessage({ file: { buffer: buf(0x1a, 0x45, 0xdf, 0xa3) }, dur: 9999 }).doc.dur, LIMITS.audioMaxSec);
assert.strictEqual(buildMessage({ file: { buffer: buf(0x1a, 0x45, 0xdf, 0xa3) }, dur: "abc" }).doc.dur, 0);
assert.ok(buildMessage({ file: { buffer: Buffer.from("not media at all!!") } }).error);
assert.ok(buildMessage({ file: { buffer: Buffer.alloc(LIMITS.fileMax + 1, 0xff) } }).error);

// المعاينة
assert.strictEqual(previewOf({ type: "audio", text: "" }), "🎤 رسالة صوتية");
assert.strictEqual(previewOf({ type: "image", text: "" }), "📷 صورة");
assert.strictEqual(previewOf({ type: "text", text: "a\nb" }), "a b");

// Range
assert.strictEqual(parseRange(undefined, 100), null);
assert.deepStrictEqual(parseRange("bytes=0-", 100), { start: 0, end: 99 });
assert.deepStrictEqual(parseRange("bytes=10-19", 100), { start: 10, end: 19 });
assert.deepStrictEqual(parseRange("bytes=90-500", 100), { start: 90, end: 99 });
assert.deepStrictEqual(parseRange("bytes=-10", 100), { start: 90, end: 99 });
assert.deepStrictEqual(parseRange("bytes=100-", 100), { bad: true });
assert.deepStrictEqual(parseRange("bytes=20-10", 100), { bad: true });
assert.strictEqual(parseRange("bytes=0-1,5-6", 100), null);

console.log("chat.test.js: كل الاختبارات نجحت");
