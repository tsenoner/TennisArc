// Vercel runs the api/ functions as unbundled ES modules, where a relative import without its .js
// extension crashes the function on load. tsc, Vite, tsx and vitest all resolve such an import happily,
// so nothing else notices before production.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const RUNTIME_IMPORT = /^(?:import|export)\s+(?!type\b)(?:[^"';]*?\sfrom\s+)?["'](\.[^"']+)["']/gm;

it("every relative import an api/ function loads names an existing .js module", () => {
  const queue = readdirSync(join(ROOT, "api")).filter((f) => f.endsWith(".ts")).map((f) => join(ROOT, "api", f));
  const seen = new Set(queue), wrong: string[] = [];
  for (const file of queue) {
    for (const [, spec] of readFileSync(file, "utf8").matchAll(RUNTIME_IMPORT)) {
      const target = join(dirname(file), spec.replace(/\.js$/, ".ts"));
      if (!spec.endsWith(".js") || !existsSync(target)) wrong.push(`${relative(ROOT, file)} -> ${spec}`);
      else if (!seen.has(target)) { seen.add(target); queue.push(target); }
    }
  }
  expect(wrong).toEqual([]);
  expect([...seen].map((f) => relative(ROOT, f))).toContain("src/names.ts");   // it did follow the chain
});
