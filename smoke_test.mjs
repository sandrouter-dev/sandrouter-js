// Release smoke test for the public sandrouter-js repo: the built package
// loads by its own name and exposes the main entry points. The full test
// suite runs in the monorepo (libs/ts/sandrouter) before export.
import assert from "node:assert/strict";
const sr = await import("sandrouter");
const e2b = await import("sandrouter/e2b");
assert.equal(typeof sr.Sandrouter, "function", "sandrouter exports Sandrouter");
assert.equal(typeof e2b.Sandbox, "function", "sandrouter/e2b exports Sandbox");
console.log("smoke ok:", Object.keys(sr).length, "exports");
