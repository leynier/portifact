import { describe, expect, it } from "vitest";
import { hasContentHash } from "../src/asset-reuse.ts";

describe("hasContentHash", () => {
  it.each([
    "assets/index-B2t2AYyV.js",
    "assets/tsx-C9M-vMn5.js",
    "_astro/hoisted.D9ehKjSh.css",
    "chunk-2RP5QIEU.js",
    "main.a1b2c3d4.min.css",
    "static/js/main.8f3e2a1b.chunk.js",
    "_next/static/css/0bfe418540ab12cd.css",
    "entry-d41d8cd98f00b204e9800998ecf8427e.js",
    "images/cover-3a4b5c6d.webp",
  ])("takes %s for a hashed name", (path) => {
    expect(hasContentHash(path)).toBe(true);
  });

  // Names people write, most of them found in real packages, and hashes too plain to be sure of.
  it.each([
    "index.html",
    "app.js",
    "d3-shape.js",
    "d3-shape.min.js",
    "icons/grid-2x2.js",
    "icons/grid-2-x-2-plus.js",
    "json2xml.js",
    "lib/x-json2xml.js",
    "lib/a-Matrix2D.js",
    "photo-1024x768.jpg",
    "photo-iPhone13.png",
    "IMG_1234.JPG",
    "album/x-IMG_1234.JPG",
    "report-20261105.css",
    "report-2026nov5.css",
    "page-section2.js",
    "chart-overview.js",
    "chart-OverView.js",
    "a1b2c3d4.js",
    "deadbeefdeadbeef.js",
    "1234567890123456.png",
    "index-a1b2c3d4",
    "a1b2c3d4-e5f6.js",
    "part-ABCD1234.png",
    "chart-MyPdfDoc.js",
    // Years and sizes among other letters and digits.
    "revenue-fy2026q4.png",
    "lib-es2015v2.js",
    "scan-A1998B2C.png",
    "banner-1024X768.png",
    // A UUID names a thing, not its bytes.
    "avatar-1b4e28ba-2fa1-41d2-883f-0a16d3cca427.png",
    "1b4e28ba-2fa1-41d2-883f-0a16d3cca427.png",
    "avatars/1B4E28BA-2FA1-41D2-883F-0A16D3CCA427/photo-a1b2c3d4.png",
  ])("does not take %s for one", (path) => {
    expect(hasContentHash(path)).toBe(false);
  });
});
