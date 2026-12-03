import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

// REPORT-H6 H37, SPEC 8 (draft 17): the favicon is the Breaker mark from
// design/logo/breaker-mark.svg; the link preview has a title, the line
// "Stops watch one price. Breaker watches the whole account." as its
// description, and an image of 1200x630 on #17271D with the mark, "Breaker" and
// that line. app/scripts/make-icons.mjs makes the images. No web manifest.

const MOTTO = "Stops watch one price. Breaker watches the whole account.";
const at = (p: string) => new URL(`../${p}`, import.meta.url);
const html = readFileSync(at("index.html"), "utf8");
const meta = (attr: string, key: string) => html.match(new RegExp(`<meta ${attr}="${key}" content="([^"]*)"`))?.[1];
const markPath = (svg: string) => svg.match(/<path[^>]* d="([^"]+)"/)?.[1]?.replace(/\s+/g, " ").trim();

/** Width, height and the first pixel's colour of a PNG (8-bit RGB or RGBA). */
function png(path: string): { w: number; h: number; first: string } {
  const b = readFileSync(at(path));
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  const w = b.readUInt32BE(16), h = b.readUInt32BE(20);
  expect(b[24]).toBe(8);
  expect([2, 6]).toContain(b[25]!);
  const idat: Buffer[] = [];
  for (let o = 8; o < b.length; ) {
    const len = b.readUInt32BE(o);
    if (b.subarray(o + 4, o + 8).toString() === "IDAT") idat.push(b.subarray(o + 8, o + 8 + len));
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  // Row 0, pixel 0: every PNG filter leaves the first pixel of the first row as stored.
  const first = "#" + [raw[1], raw[2], raw[3]].map((v) => v!.toString(16).padStart(2, "0").toUpperCase()).join("");
  return { w, h, first };
}

test("H37: the favicon is the mark from design/logo/breaker-mark.svg", () => {
  const svg = readFileSync(at("public/favicon.svg"), "utf8");
  expect(markPath(svg)).toBe(markPath(readFileSync(at("../design/logo/breaker-mark.svg"), "utf8")));
  expect(svg).toContain('fill="#17271D"');
  expect(png("public/favicon-32.png")).toMatchObject({ w: 32, h: 32 });
  expect(png("public/apple-touch-icon.png")).toEqual({ w: 180, h: 180, first: "#17271D" });
});

test("H37: title, description and image for link previews", () => {
  expect(meta("property", "og:title")).toBe("Breaker");
  expect(meta("property", "og:description")).toBe(MOTTO);
  expect(meta("name", "description")).toBe(MOTTO);
  expect(meta("property", "og:image:width")).toBe("1200");
  expect(meta("property", "og:image:height")).toBe("630");
  expect(png("public/og.png")).toEqual({ w: 1200, h: 630, first: "#17271D" });
});

test("H37: the images come from a script in the repo, and there is no web manifest", () => {
  const script = readFileSync(at("scripts/make-icons.mjs"), "utf8");
  for (const out of ["favicon.svg", "favicon-32.png", "apple-touch-icon.png", "og.png"]) expect(script).toContain(out);
  expect(script).toContain("design/logo/breaker-mark.svg");
  expect(script).toContain(MOTTO);
  expect(html).not.toContain('rel="manifest"');
  expect(existsSync(at("public/manifest.webmanifest"))).toBe(false);
  expect(existsSync(at("public/site.webmanifest"))).toBe(false);
});
