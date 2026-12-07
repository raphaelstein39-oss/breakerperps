import { readdirSync, readFileSync } from "node:fs";

// B9 (review/i3/REVIEW-GESAMT.md): tests that look for text in the page's code read every file of a folder, not a
// fixed list, so that code taken out of main.ts into a new module is still read. Each caller pairs its negative
// check with a positive one, so that an empty or wrong list fails instead of passing.

/** Every file directly in app/<folder> whose name ends in one of the extensions, with its text. */
export function sourceFiles(folder: "src" | "measure", exts: string[] = [".ts"]): { name: string; text: string }[] {
  const dir = new URL(`../${folder}/`, import.meta.url);
  return readdirSync(dir)
    .filter((f) => exts.some((e) => f.endsWith(e)))
    .sort()
    .map((name) => ({ name: `${folder}/${name}`, text: readFileSync(new URL(name, dir), "utf8") }));
}
