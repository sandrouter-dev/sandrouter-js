# Sandrouter TypeScript SDK

Isolated cloud sandboxes for AI agents and code execution, one API key.
Zero dependencies; Node 18+, Bun, Deno, Cloudflare Workers, Vercel Edge
(server-side only: never ship an API key to a browser). API reference: https://sandrouter.dev/docs

```sh
npm install sandrouter
export SANDROUTER_API_KEY=sr_live_...
```

To pin, so that CI and lockfiles get the same bytes every time, install the content-versioned
tarball. https://sandrouter.dev/sdk/sdk.json gives its URL and sha256. Pinned files never change
(`Cache-Control: immutable`). After an SDK change the old name keeps serving the same bytes
(older versions are kept in an archive), so a committed pin keeps working; read sdk.json again
to upgrade. The first archived version is `0.1.0+d0e9a93d6a0b`; earlier pins return 404.

```sh
npm install "$(curl -fsS https://sandrouter.dev/sdk/sdk.json | node -pe 'JSON.parse(require("fs").readFileSync(0)).npm.url')"
# e.g. https://sandrouter.dev/sdk/sandrouter-0.1.0+<12 hex>.tgz; package-lock.json records its integrity
```

Run this once locally and commit `package-lock.json`. In CI use `npm ci`, which enforces the
recorded integrity, rather than re-running the install line. To upgrade, run it again yourself
and review the lockfile diff.

```ts
import { Sandrouter } from "sandrouter";

const sr = new Sandrouter(); // reads SANDROUTER_API_KEY
await sr.withSandbox({ network: { allow: ["registry.npmjs.org"] } }, async (sbx) => {
  for await (const ev of sbx.execStream(["sh", "-c", "npm view left-pad version"])) {
    if (ev.data) process.stdout.write(ev.data);
  }
}); // deleted afterwards, even on error
```

## What it can do

| Area | Methods |
|---|---|
| Sandboxes | `sr.create({provider, image, ttlSec, cpuMilli, memoryMiB, env, network, labels, idempotencyKey})`, `withSandbox`, `close()` (or `await using` where supported; not Node 22), `list` (or `list({ labels: { team: "ml" } })` for those with all the labels), `get`, `sbx.delete()` |
| Run code, no sandbox | `sr.runCode(code, {language, timeoutMs})` gives `{stdout, stderr, exitCode, timedOut, durationMs}`; a fresh, isolated environment per call, ~12 ms. `sr.runBatch(code, inputs)` runs it over up to 1,000 inputs in one call (`input` in the code), results in order |
| Commands | `sbx.exec([...])`, `sbx.run("shell line")`, `sbx.execStream([...])` (async iterator) |
| Background processes | `startProcess`, `listProcesses`, `getProcess`, `processOutput(pid, {follow})`, `writeStdin`, `kill` |
| Warm Python kernel | `const k = await sbx.kernel()`, `await k.run(code)` gives stdout, stderr, value, error (state persists; ~12-13 ms per call), `interrupt()`, `close()` |
| Files | `writeFile`, `readFile`, `readText`, `listFiles`, `mkdir`, `deleteFile`, `uploadArchive` / `downloadArchive` |
| Lifetime | `sbx.setTtl(seconds)` (free credit: at most 1 h from creation) |
| Servers inside | `sbx.fetchPort(port, path, init)` (returns the server's response as-is); `sbx.openPreview(port)` public URL (browsers see a one-time warning page; 1 GiB/day per sandbox free, 20 GiB paid), `closePreviews()` |
| Keep work | `saveVolume`, `restoreVolume`, `sr.listVolumes()`, `sr.deleteVolume()`; `sbx.fork({ path })`, `sbx.forkMany(n)` (n copies in one call) |
| Repo templates | `await sr.createTemplate("app", { git: "https://github.com/you/app", ref: "main" })` builds it and waits (TemplateBuildError if it fails); `sr.create({ template: "app" })` mounts it read-only at `/tpl/app`; `getTemplate`, `listTemplates`; for a private repo add `token: "github_pat_..."` (fine-grained, read-only Contents, this repo only) to the source, and `deleteTemplateToken` removes it |
| Network | `network: { allow: [...] }` on create (registries only, `PACKAGE_REGISTRIES`), or `network: { internet: true }` for full internet |

## Moving from E2B

`sandrouter/e2b` is an E2B-compatible interface (our own code, modelled on
the public API of `e2b` and `@e2b/code-interpreter` 2.x). Change the import
and the key; the rest stays:

```ts
// before: import { Sandbox } from "@e2b/code-interpreter";
import { CodeInterpreter as Sandbox } from "sandrouter/e2b"; // or { Sandbox } for plain "e2b"

const sbx = await Sandbox.create({ timeoutMs: 300_000 }); // SANDROUTER_API_KEY; E2B_API_KEY is not used
try {
  console.log((await sbx.commands.run("python3 --version")).stdout);
  await sbx.files.write("/home/user/data.csv", "name,score\nada,90\nbob,72\n");
  await sbx.runCode("import csv\nrows = list(csv.DictReader(open('/home/user/data.csv')))");
  console.log((await sbx.runCode("sum(int(r['score']) for r in rows) / len(rows)")).text); // 81.0
} finally {
  await sbx.kill();
}
```

In Deno, import it by URL: `import { Sandbox } from "https://sandrouter.dev/sdk/sandrouter-e2b.js"`.

Same mapping and differences as the Python one (https://sandrouter.dev/docs#from-e2b):
no internet by default (`allowInternetAccess: true` for full internet, or
`network: { allowOut: [...] }` with `PACKAGE_REGISTRIES` hosts), templates are image names, `runCode` is Python with text results.
Process ids are numbers as in E2B. `getHost(port)` is synchronous in E2B; here
use `await sbx.getHostAsync(port)`. Unsupported calls throw `UnsupportedError`
naming the alternative; `sbx.sandrouter` is the full Sandrouter sandbox.

## Use with the Vercel AI SDK / OpenAI Agents SDK

`sandrouterTools()` gives an agent code execution: `run_javascript` (a fresh
isolated run per call) and `run_python` (one sandbox made on first use and
reused; variables and imports persist). The model gets stdout, stderr and a
non-zero exit code as text, cut at 16 KiB; errors come back as text. This SDK
imports neither framework: you pass in the framework's `tool` function.

```ts
// Vercel AI SDK
import { generateText, jsonSchema, stepCountIs, tool } from "ai";
import { sandrouterTools, toVercelAITools } from "sandrouter";

const sandbox = sandrouterTools();
try {
  const { text } = await generateText({ model, prompt, tools: toVercelAITools({ tool, jsonSchema }, sandbox), stopWhen: stepCountIs(5) });
} finally {
  await sandbox.close(); // deletes the Python sandbox
}
```

```ts
// OpenAI Agents SDK
import { Agent, run, tool } from "@openai/agents";
import { sandrouterTools, toOpenAIAgentsTools } from "sandrouter";

const sandbox = sandrouterTools();
const agent = new Agent({ name: "analyst", instructions: "Run code to check your answers.", tools: toOpenAIAgentsTools({ tool }, sandbox) });
try { console.log((await run(agent, "Median of 3, 1, 4, 1, 5?")).finalOutput); } finally { await sandbox.close(); }
```

Other frameworks: each tool is `{ name, description, parameters (JSON Schema, strict-mode compatible), execute(args) => Promise<string> }`.
Options: `sandrouterTools(client, { sandbox: CreateOptions, kernel, pythonTimeoutSec, jsTimeoutMs })`.
One set of tools per user or task: `run_python` state is shared by every call.

## Behaviour to know

- Errors: every non-2xx response is a `SandrouterError` with `status`, thrown as its subclass: `BadRequestError` 400, `AuthenticationError` 401, `PaymentRequiredError` 402, `PermissionDeniedError` 403, `NotFoundError` 404, `ConflictError` 409, `PayloadTooLargeError` 413, `SandboxGoneError` 410 (stopped or expired: create a new sandbox), `RateLimitError` 429, `UnsupportedError` 501 (same names as the Python SDK), `ServiceUnavailableError` 503, `InternalServerError` other 5xx. `retryAfterSec` is set from Retry-After. No response at all is a `ConnectionError` (`TimeoutError` after `timeoutMs`), with the original error as `cause`; it is not a `SandrouterError`, because the API never answered. A non-zero exit code is a result, not an exception.
- Timeouts and cancelling: `new Sandrouter({ timeoutMs, signal })`, or per call `sr.withOptions({ signal: req.signal }).exec(...)`. `timeoutMs` limits the wait for response headers, per attempt (reads, creates and runCode retry a timeout up to `maxRetries` times); a stream that has started is not cut. An exec answers only when the command ends, so `exec` and `execStream` with `timeoutSec` wait at least `timeoutSec` (at most 1800) + 120 s. An abort by your signal is rethrown as is and never retried.
- Retries are safe: create and fork send an Idempotency-Key; dropped connections and 503s are retried without making a second sandbox or running a command twice.
- What is retried (up to `maxRetries`, default 2): 503s and the edge's HTML 429 on any call; dropped connections on reads, creates and forks; 429s and dropped connections on runCode/runBatch. Waits are the server's Retry-After (at most 30 s) when sent, else exponential backoff with jitter (up to 0.5 s, 1 s, ...; 0.2 s base for run 429s). The API's own 429 elsewhere (too many live sandboxes) is thrown at once as `RateLimitError` with `retryAfterSec`.
- Limits: free credit 3 sandboxes, each up to 2 vCPU, 4 GiB, 1 h (4 GiB reserved in total: one at 4 GiB or 3 at the default size); disk `/home/user` 1 GiB; files 1 GiB each.
- Examples (one per line, sorted; add yours on its own line):
  - `examples/agent_browser.ts` runs headless Chromium in a sandbox (a Docker Hub image with Puppeteer) as an agent's browser tool: read a page, fill a form and take a screenshot of an app served inside the sandbox (no open-web access today).
  - `examples/ai_sdk_agent.ts` runs a Vercel AI SDK agent (`generateText` with `@ai-sdk/anthropic`) whose tools come from `toVercelAITools(sandrouterTools())`: Claude works out a mortgage schedule in a sandboxed Python notebook and the script checks the answer against its own computation (production, 2026-12-14, 2 runs: PASS, 6.6 s each).
  - `examples/app_agent.ts [seconds]` lets Claude write and start a web app in a no-network sandbox (write, run, start-server and HTTP tools); the script checks the API and page itself with `fetchPort`, then opens a public preview URL, fetches it without a key and closes it (production, 2026-12-11: both checks PASS, preview served the app's page, 17 s total; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/audit_install.ts` installs an npm package in a registry-only sandbox with no secrets and reports what its install scripts changed outside node_modules.
  - `examples/best_of_n.ts` sets a repo up once, forks the warm sandbox per candidate fix, runs the tests in each and keeps the one that passes.
  - `examples/browser_agent.ts` gives Claude a headless Chromium (Puppeteer image) plus read/write file tools in a no-network sandbox: it reproduces a to-do app's counter bug in the browser, fixes index.html and checks; then the script checks the fix itself in a fresh page (production, 2026-12-11: sandbox ready in 1.4 s, PASS, 19 s; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/ci_review.ts [--repo DIR] [--base REF] [--head REF]` reviews a pull request in CI: only git runs on the runner; the PR's committed files go to a PyPI-only sandbox, the script runs the tests there, Claude reviews the diff with a shell in that sandbox and answers in a fixed schema, and the review (test result from the script, not the model) goes to review.md and, with GITHUB_TOKEN/GITHUB_REPOSITORY/PR_NUMBER, a PR comment; without --repo a demo PR with an off-by-one must get changes requested (production, 2026-12-12: tests FAIL, changes requested with the cart.py:9 finding, 7.9 s total; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/coding_agent.ts [dir] ["task"]` gives Claude shell, read and write tools that all act inside one sandbox, re-runs the tests itself, and writes the accepted change to `agent.patch`; your machine never runs a command the model chose (needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/computer_use_agent.ts` lets Claude fill a sign-up form in Firefox on a Linux desktop (`Desktop.create`, experimental) with only screenshot, click, type and key tools; the script checks what the form's server received, not what Claude says (production, 2026-12-11: desktop ready in 8.4 s, 8 turns, PASS, 35 s; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/data_agent.ts [sales.csv]` lets Claude answer a business question about a CSV with pandas in a warm kernel (`sbx.kernel()`: variables persist between cells) in a registry-only sandbox; your Anthropic key never enters it, and the strict-JSON answer is checked against the same computation in plain TS (synthetic data without a file; production, 2026-12-11: correct region, change and product, 5 cells, 32 s; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/data_analysis.ts [csv]` analyses a CSV step by step in the warm kernel (no network).
  - `examples/fast_scripts.ts` runs users' JavaScript formulas with `runCode` and `runBatch` (no sandbox to create): 300 rows in one call, a bad row fails alone, an endless loop stops at its timeout, and files and the network are out of reach (production, 2026-12-11: all 8 checks pass, median 17 ms a call end to end, 300 rows in 77 ms).
  - `examples/fastest_of_n.ts [N]` asks Claude for N faster versions of a slow function while a base sandbox installs the test dependencies, then `forkMany(N)` checks each version against a brute-force reference and times it in its own fork, and applies the fastest correct one (production, 2026-12-11, N=2, 2 runs: 26 and 33 s total, `forkMany` 0.5 and 0.7 s; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/flaky_test.ts` tells a flaky test from a broken one: it runs the suite 30 times across forks of one warm sandbox, prints per-test pass rates, and checks whether each flaky test depends on the hash seed.
  - `examples/git_bisect.ts [repo good bad cmd]` finds the commit that broke a test: `git bisect run` in a no-network sandbox (each step time-limited), printing every step, the bad commit's diff and the failing output; your checkout is never touched.
  - `examples/grade_batch.ts` grades 1,000 model-written Python functions in one `runBatch` call, each in its own fresh environment: wrong answers fail, crashes error, infinite loops stop at their 1 s timeout with exit 124, and the expected outputs never leave your machine (production, 2026-12-14, 2 runs: 4.5 and 4.8 s end to end, all 1,000 graded as they should be).
  - `examples/grade_submissions.ts` grades untrusted code, one no-network, CPU-, memory- and time-limited sandbox per submission, with the expected answers kept outside the sandbox.
  - `examples/investigate.ts [pattern] [--template NAME | --repo URL] [-n N]` is an on-call investigation per sandbox (get the repo, `git grep`, `git log -G`, a Python helper, delete) and prints the time and cost of each step; `-n` runs N at once.
  - `examples/large_file.ts [file] [--cmd "COMMAND"] [--disk-mib N]` processes a file bigger than the 1 GiB write limit: `uploadFile` sends it in sha256-checked parts to a no-network sandbox with a bigger disk, a job runs on it there, and the result is checked (1 GiB demo CSV on production, 2026-12-11: upload 23 s, job 57 s).
  - `examples/llamaindex_agent.ts` runs a LlamaIndex.TS `agent()` workflow on Claude (`@llamaindex/workflow`, `@llamaindex/anthropic`) whose tools are `sandrouterTools()` wrapped with `FunctionTool.from()`; same task and self-check as `openai_agents_agent.ts`. `@llamaindex/anthropic` 0.3 treats only model names containing `-3`/`-4` as tool-capable, so the example subclasses `Anthropic` to allow tool calls (production, 2026-12-15, 4 runs: PASS, 10.0 to 15.0 s).
  - `examples/log_agent.ts` writes a 502 MB day of access logs with one hidden 5xx spike, copies it in with `uploadFile`, and lets Claude find the spike with shell tools (grep, awk) in a no-network sandbox, seeing only what its commands print; the answer is checked against the script's own count (production, 2026-12-11: upload 10.9 s, 4 commands, correct path and count, 55 s total including writing the log; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/mcp_agent.ts` gives Claude sandbox tools straight from Sandrouter's MCP server (`tools/list`, then `tools/call` for each tool_use) with Node's built-in fetch, no SDK and nothing to install; the script scopes the agent: 6 of the server's tools, a 15-min TTL cap, only sandboxes it created, all deleted on exit (production, 2026-12-12: PASS, 27.3 s, 6 tool calls; needs `ANTHROPIC_API_KEY`).
  - `examples/langchain_agent.ts` runs a plain LangChain.js tool loop on Claude (`@langchain/core` and `@langchain/anthropic`): `sandrouterTools()` wrapped with LangChain's `tool()` and bound to `ChatAnthropic`, each tool call answered with a `ToolMessage`; Claude works out a mortgage schedule in a sandboxed Python notebook, and the script checks the answer against its own computation (same task as the Python `langchain_agent.py`; production, 2026-12-15, 3 runs: PASS, 5.9 to 7.1 s).
  - `examples/openai_agents_agent.ts` runs an OpenAI Agents SDK agent on Claude (the SDK's own `aisdk()` adapter with `@ai-sdk/anthropic`, no OpenAI key, tracing off) whose tools come from `toOpenAIAgentsTools(sandrouterTools())`: Claude counts and sums the primes below 5,000,000 and finds the longest Collatz chain below 1,000,000 in a sandboxed Python notebook, and the script checks the answer against its own computation (production, 2026-12-14, 3 runs: PASS, 11.6 to 15.7 s).
  - `examples/rl_rollouts.ts` collects RL rollouts: N multi-step Claude episodes on one task, each in its own fork of a warm base sandbox (CONCURRENCY at a time, each fork deleted after its episode); the policy gets one shell tool and 10 steps; the reward cannot be hacked from inside the episode: only the policy's `text.py` goes into a fresh fork, which prints what `slugify` returns on hidden inputs, and the script compares with expected answers that never enter a sandbox; trajectories and rewards go to `rollouts.jsonl`; Claude via Node's built-in fetch, no SDK (production, 2026-12-12: 4 episodes, 2 at a time, 6/6 each, 28.0 s; a scripted policy that plants a pass-everything conftest.py and a fake python3 scores 0/6, a half-fixed slugify 4/6; needs `ANTHROPIC_API_KEY`).
  - `examples/oncall.ts [evidence-folder]` lets Claude investigate an alert with shell tools in a no-network sandbox that holds a write-protected copy of the evidence (alert, logs, metrics, deploys), and returns a strict-JSON report (root cause, evidence, confidence, next step); with the synthetic incident it checks the report names the bad deploy (production, 2026-12-11: 4 commands, PASS, 20 s; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/parallel.ts` runs many jobs at once, one sandbox each.
  - `examples/persistent_shell.ts` keeps one bash running in a sandbox and sends each command to its stdin, so `cd`, exports, functions and `source .venv/bin/activate` carry over like in a terminal; output and exit code come back per command, and a hung command is stopped after a timeout without losing the shell (production, 2026-12-11: all 14 checks pass, about 18 ms a command).
  - `examples/remote_desktop.ts [--hold 300]` gives a person a Linux desktop (XFCE, Firefox, terminal) in any browser through a noVNC preview URL, saves their Documents folder as a volume at the end of the session, deletes the desktop, and restores the folder into a fresh desktop next session; it types a file through real X keyboard input in session 1 and exits 0 only if session 2 shows it (production, 2026-12-11: desktops ready in 9.9 s and 8.7 s, viewer HTTP 200, save 0.2 s, restore 0.1 s).
  - `examples/repo_template.ts [github-url] [ref] [shards]` builds a repo template of a GitHub repo (default pallets/click 8.1.7) once, then starts N sandboxes from it in parallel; each makes a `git clone --shared` worktree of `/tpl/<name>` (no clone over the network), installs from PyPI (the only network allowed) and runs every Nth test file; exits 0 only if every shard passed (production, 2026-12-11: template rebuild 5.1 s, sandboxes ready in about 2.3 s, 4 shards in 8.8 s wall, all passed).
  - `examples/resume_agent.ts` stops a coding agent and resumes it in a new sandbox: session 1 (PyPI-only) installs a virtualenv, Claude investigates without changing code and writes HANDOFF.md, and the script saves /home/user as a volume and deletes the sandbox; session 2 (no network) restores the volume, a fresh conversation reads HANDOFF.md and fixes the bug, and the script runs the tests with the restored virtualenv and checks the network is closed (production, 2026-12-12, 2 runs: both PASS, volume 61.9 MB saved in 2.7 s, restore 2.2 s, 43 and 47 s total; needs `@anthropic-ai/sdk` and `ANTHROPIC_API_KEY`).
  - `examples/resume_session.ts` saves an agent's workspace (virtualenv, SQLite state, notes) as a volume, deletes the sandbox, and restores it into a fresh no-network sandbox in the next session.
  - `examples/async_agent.ts` serves many agent sessions from one event loop: 12 `runCode` tool calls at once with `Promise.all` (the client retries the 429 past the 4-runs limit), two users' sandboxes with their own warm kernels, `execStream` output with `for await` while a timer keeps ticking, and an aborted request (`withOptions({ signal })`) whose `finally` deletes the sandbox (checked by label).
  - `examples/scoped_key.ts` gives a worker an API key limited to one sandbox (`createScopedKey`): a "full" key runs commands there but gets 403 on other sandboxes, delete and create; a "read" key reads files but cannot write or run; `listScopedKeys` never shows secrets; a revoked key is refused within 30 s (16.3 s measured on production, 2026-12-12).
  - `examples/e2b_migration.ts` is an `@e2b/code-interpreter` program that runs on Sandrouter with only the import changed (`import { CodeInterpreter as Sandbox } from "sandrouter/e2b"`) plus `getHostAsync` for `getHost`: `runCode` state and errors, `commands.run` with `CommandExitError`, `files.*`, a background server reached through the preview host, `kill` (production run 2026-12-13 [V]; TypeScript version of `e2b_migration.py`).
  - `examples/docker_build.ts` runs `docker build` and `docker run` in a `qsvm` microVM whose root is docker:dind (`createTemplate(..., { qsvmRoot: "docker" })`, `runtime: "qsvm"`, only Docker Hub on the allowlist, through Sandrouter's mirror): a two-stage Dockerfile runs the unit tests in the build, the container answers on its published port, a one-line change rebuilds from cache, and a failing test fails the build with no image (two runs, 2026-12-14 [V], bench account: 10.3-13.9 s total). `qsvm` is not open on every account yet (400 otherwise).
  - `examples/internet.ts` gives a sandbox the full internet (`network: { internet: true }`): a shallow `git clone` from gitlab.com (not on the registry list), `pip install git+https://github.com/...` and the SSH banner from github.com:22 work with no proxy, while the metadata server, a private address and SMTP port 25 stay closed; exits 0 only if every check holds (three runs on production, 2026-12-13 [V]: ready in 1.5-1.6 s, 24.2-25.4 s total; TypeScript version of the Go and Python `internet`).
  - `examples/test_repo.ts [dir]` runs a Node project's `npm test` in a fresh sandbox (npm-registry-only network) and exits with its code.
  - `examples/node_matrix.ts [dir]` runs a Node project's `npm ci` + `npm test` on node:20, 22 and 24 at once from a CI job, one sandbox per version (npm registry only), so the project's code and install scripts never run on the runner; prints a pass/fail table with the first failure per version, `SANDROUTER_CI_RUNS=N` marks flaky versions. On production (2026-12-12): jshttp/cookie (lockfile, vitest) passed on all three in 29.1 s; the demo project fails on Node 20 (`Set.prototype.union`).
  - `examples/version_matrix.ts` runs one project's tests on python:3.9 to 3.13 at once, one no-network sandbox per image, and prints a pass/fail table with the first error per version.
  - `examples/web_preview.ts` starts a server in a sandbox, checks it with `fetchPort` and opens a public preview URL.
  - `examples/start_app.ts` starts a to-do web app (page + JSON API) in one `startApp` call and checks it through the private URL and the public preview URL.

## Edge runtimes (Workers, Vercel Edge, Deno Deploy)

There is no `process.env` there: pass the key from the runtime's env.

```ts
import { Sandrouter } from "sandrouter";

export default {
  async fetch(req: Request, env: { SANDROUTER_API_KEY: string }): Promise<Response> {
    const sr = new Sandrouter({ apiKey: env.SANDROUTER_API_KEY, timeoutMs: 20_000, signal: req.signal });
    const r = await sr.runCode("[1, 2, 3].map((x) => x * 2)");
    return Response.json(r);
  },
};
```

In a browser page or browser worker the client refuses to start (the key would be
public); pass `dangerouslyAllowBrowser: true` only when the key is the page user's own.
Tests under jsdom (Jest or Vitest with `environment: "jsdom"`) look like a browser
too: pass the flag there, or run SDK tests in the node environment.

CI checks this: `edge_test` loads the built SDK into a V8 context with only the
WinterTC web globals (no `process`, `Buffer`, `require` or `node:` modules) and
runs create, exec, streaming, files, runCode, typed errors and a timeout.

Tests: `bazel test //libs/ts/sandrouter:all` (fake router and fake fetch, no network).
