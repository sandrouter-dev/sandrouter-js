// Sandrouter TypeScript SDK: one API key, sandboxes from every provider.
// Zero dependencies; needs a global fetch (Node 18+, Deno, Bun, Workers, Vercel Edge). Uses only
// WinterTC web globals (edge.test.ts checks). Server-side only: never ship an API key to a browser.
// API reference: https://sandrouter.dev/docs (router: services/sandrouter/router).

export const DEFAULT_BASE_URL = "https://api.sandrouter.dev";

/** Hosts a Sandrouter sandbox may be given network access to (package registries). */
export const PACKAGE_REGISTRIES: readonly string[] = [
  "pypi.org",
  "files.pythonhosted.org",
  "registry.npmjs.org",
  "github.com",
  "codeload.github.com",
  "objects.githubusercontent.com",
  "proxy.golang.org",
  "sum.golang.org",
  "crates.io",
  "static.crates.io",
  "index.crates.io",
  "release-assets.githubusercontent.com",
  "api.github.com",
  "nodejs.org",
  "deb.debian.org",
  "security.debian.org",
  "archive.ubuntu.com",
  "security.ubuntu.com",
];

/** "auto" (default), "quicksand", or a provider whose key you added: "e2b", "daytona". */
export type Provider = "auto" | "quicksand" | "e2b" | "daytona" | (string & {});

/** A command for startApp: argv plus optional working directory and environment. */
export interface AppCommand {
  cmd: string[];
  cwd?: string;
  env?: Record<string, string>;
}

export interface StartAppOptions {
  /** Started in the background, in order (1 to 8): argv arrays or AppCommand. */
  processes: (string[] | AppCommand)[];
  /** The port the app listens on (1024-65535, not 49983). */
  port: number;
  /** Create options for the sandbox, as for create(). */
  sandbox?: Omit<CreateOptions, "wait">;
  /** Absolute path -> UTF-8 content (at most 64 files). */
  files?: Record<string, string>;
  /** A tar.gz, at most 6 MiB, extracted into archivePath. */
  archive?: Uint8Array;
  /** Default /home/user. */
  archivePath?: string;
  /** Run to completion, in order, before the processes (at most 8). */
  setup?: (string[] | AppCommand)[];
  /** Per setup command; default and maximum 900. */
  setupTimeoutSec?: number;
  /** Health check: path default "/", timeoutSec default 60 (at most 600). */
  health?: { path?: string; timeoutSec?: number };
  /** Also open a public preview URL (anyone with it reaches the port). */
  preview?: boolean;
  /** Keep the sandbox when a step fails, to debug it. */
  keepOnFailure?: boolean;
}

interface AppInfo {
  sandbox: SandboxInfo;
  port: number;
  path: string;
  url: string;
  previewUrl?: string;
  pids?: string[];
  steps?: { name: string; ms: number }[];
  readyMs?: number;
  note?: string;
}

/** A running app from startApp. Delete it with app.sandbox.delete(). */
export interface App extends Omit<AppInfo, "sandbox"> {
  sandbox: Sandbox;
}

/** Options for openLiveView. */
export interface LiveViewOptions {
  /** "view" (watch only, the default) or "control" (keyboard and mouse). */
  mode?: "view" | "control";
  /** 60-3600 seconds; default 900, never past the sandbox's expiry. */
  ttlSec?: number;
}

/** A live view sign-in link; the url is a credential until expiresAt. */
export interface LiveView {
  url: string;
  mode: "view" | "control";
  port: number;
  expiresAt: string;
  keyId: string;
  note?: string;
}

/** Options for createScopedKey. */
export interface ScopedKeyOptions {
  access?: "full" | "read" | "ports";
  name?: string;
  /** Optional expiry in seconds, up to 30 days; 0 = no expiry. */
  ttlSeconds?: number;
}

/** A sandbox-scoped API key. The secret is returned only once. */
export interface ScopedKey {
  secret: string;
  sandboxId: string;
  access: string;
  /** The stored key (never the secret). Pass key.id to revokeScopedKey. */
  key: ScopedKeyRecord;
}

/** The key record returned by createScopedKey. */
export interface ScopedKeyRecord {
  id: string;
  name?: string;
  /** The first characters of the secret, for display. */
  prefix?: string;
  createdAt?: string;
  /** When the key expires (set when ttlSeconds was given). */
  revokedAt?: string;
  [field: string]: unknown;
}

/** An active sandbox-scoped key, as listed by listScopedKeys. Never the secret. */
export interface ScopedKeyInfo {
  id: string;
  name?: string;
  prefix?: string;
  access: "full" | "read" | "ports";
  createdAt?: string;
  /** Absent when the key has no expiry. */
  expiresAt?: string;
  /** Absent when the key was never used. */
  lastUsedAt?: string;
}

/** Options for publish: an always-on app from a sandbox. */
export interface PublishOptions {
  /** ^[a-z][a-z0-9-]{0,49}[a-z0-9]$. Publishing the same name again makes a new revision. */
  name: string;
  /** Run with /bin/sh -c in /home/user. */
  command: string;
  /** 1024-65535, where command listens. It must already listen in the sandbox. */
  port: number;
  /** The app's environment, stored as a secret, never returned, replaced in full on every publish. */
  env?: Record<string, string>;
  /** "public" (the default). */
  access?: "public";
  /**
   * Only `{ internet: true }` is accepted: direct public internet, same rules, caps and metering
   * as a sandbox's. Without it the app has no egress. Replaced on every publish.
   */
  network?: { internet: boolean };
}

/** An always-on app (publish). */
export interface HostedApp {
  /** "app_" + 16 hex. */
  id: string;
  name: string;
  /** A DNS label, "<name>-<acct6>", not a full host name. Use url (when present) to reach the app. */
  host: string;
  /** Where the app answers: "https://<host>.app.sandrouter.ai/". */
  url?: string;
  port: number;
  revision: number;
  status: "starting" | "running" | "stopped" | (string & {});
  /** RFC 3339; set while the app is stopped for lack of credit, when it will be deleted. */
  deletes_at?: string;
  /** Set when the app was published with internet. Over the account's internet cap the app keeps running with its egress cut. */
  network?: { internet?: boolean };
}

export interface CreateOptions {
  provider?: Provider;
  /** Image (Sandrouter), template (E2B) or snapshot (Daytona). */
  image?: string;
  /**
   * A repo template of yours (createTemplate): its latest version is mounted
   * read-only at /tpl/<name>, instead of each sandbox cloning the repo.
   */
  template?: string;
  /** Seconds until the sandbox is deleted. Default 900; free credit allows up to 3600. */
  ttlSec?: number;
  /** CPU limit, 1000 = 1 vCPU. */
  cpuMilli?: number;
  memoryMiB?: number;
  /** Size of /home/user in MiB. Default 1024; larger sizes only for accounts where they are enabled (403 otherwise). Above 1024 the sandbox gets a dedicated disk, billed from 2026-12-17 at $0.0002 per GiB-hour for the whole disk (12 GiB: $0.0024/h). */
  diskMiB?: number;
  /** Environment variables for every command. */
  env?: Record<string, string>;
  /**
   * Sandrouter sandboxes only. Omit for no network.
   * - `allow`: hosts the sandbox may reach through our egress proxy (80/443).
   *   Must be a subset of PACKAGE_REGISTRIES (others get a 403).
   * - `strict`: the proxy terminates TLS for allowed hosts and refuses a
   *   different Host header (blocks domain fronting). HTTP/1.1 only.
   * - `internet: true`: direct internet on any port with public DNS, no proxy
   *   (ssh, git, databases work). Private ranges, the metadata server and
   *   SMTP port 25 stay blocked. 403 where the account does not have it;
   *   400 if combined with `allow`, `strict` or secrets.
   */
  network?: { allow?: string[]; strict?: boolean; internet?: boolean };
  /**
   * Sandrouter sandboxes only: the isolation runtime. Omit or "gvisor"
   * (default; warm pool, fastest start), or another runtime where the server
   * enables it (400 "not available here" otherwise). Non-default runtimes are
   * never served from the warm pool.
   */
  runtime?: string;
  /**
   * Credentials the sandbox can use but never read. Env var `name` holds a
   * placeholder; send it as usual (e.g. `Authorization: Bearer $NAME`) and the
   * egress proxy swaps in the real `value`, only in `header` (default
   * Authorization) and only on HTTPS requests to `hosts`, which join the
   * network allowlist. `value` is the bare credential (no "Bearer ").
   * Sandrouter sandboxes (and BYOC) where the
   * server enables it; forks don't inherit them.
   */
  secrets?: { name: string; value: string; hosts: string[]; header?: string }[];
  /**
   * The sandbox can be paused (pause) and resumed (resume) with its memory and
   * running processes; a paused sandbox uses no vCPU (see
   * docs/business/PRICING.md for how paused time is billed). Sandrouter
   * sandboxes where the server enables it (400 otherwise); not from the warm
   * pool, so creates are slower; not with network, secrets, runtime or a
   * diskMiB above the default.
   */
  pausable?: boolean;
  /**
   * Your own metadata, set once at create and returned by get and list (find
   * sandboxes with list({ labels })). At most 16; keys 1-63 bytes without "=",
   * values up to 256 bytes. Never used for auth, routing or billing.
   */
  labels?: Record<string, string>;
  /** Return only once the sandbox is ready. Default true. */
  wait?: boolean;
  /**
   * How long the server waits for ready, in seconds (default 60). Unset: if the sandbox is
   * still "pending" then (e.g. while a node scales up), create polls up to
   * CREATE_PENDING_WAIT_MS (4 minutes) more. Set: it is the limit, no extra polling. A sandbox
   * that fails, or is not ready at the limit, is deleted and SandboxNotReadyError thrown.
   */
  waitSec?: number;
  /**
   * Idempotency key for this create. Default: a random one per call, so a
   * retry after a dropped connection returns the same sandbox instead of a
   * second (billed) one. Pass your own to make retries across processes safe.
   */
  idempotencyKey?: string;
}

/** Where a template is built from: a public HTTPS git repo and an optional branch, tag or commit. */
export interface TemplateSource {
  git: string;
  ref?: string;
  /**
   * For a private repository (where enabled): a GitHub fine-grained personal
   * access token (github_pat_...) with read-only Contents access to this one
   * repository, with an expiry. The server stores it for rebuilds, binds it to
   * this repo and never returns it; classic tokens (ghp_...) are refused.
   * deleteTemplateToken(name) removes it. Keep it out of logs: this is your
   * own object, so printing it prints the token.
   */
  token?: string;
  /**
   * Shallow template: keep only the last `depth` commits of history (0 or
   * unset = full history). Use it for big repos; commands that need older
   * history (git log, blame) see only these commits.
   */
  depth?: number;
}

/**
 * Dependency step of a template build, where enabled: `cmd` runs once at
 * build time in the checked-out repository, inside a sandbox of the
 * template's owner (that account's egress rules and billing apply). Its
 * result becomes part of the template at /work/<name>, so sandboxes start
 * with dependencies installed. Automatic refresh does not rerun it; call
 * createTemplate again.
 */
export interface TemplateSetup {
  /** Command and arguments, e.g. ["bun", "install"]. */
  cmd: string[];
  /** Egress hosts the command may reach (package registries), validated like network.allow on create. */
  allow?: string[];
  /** Default and maximum 900. */
  timeoutSec?: number;
  /** Disk of the setup sandbox; default 8192. */
  diskMiB?: number;
}

/** Options of createTemplate. `setup` and `qsvmRoot` go in the request body; the rest control the wait. */
export interface TemplateOptions {
  /** false: return as soon as the build has started (poll getTemplate). */
  wait?: boolean;
  /** Interval between getTemplate polls while waiting (default 2000). */
  pollMs?: number;
  /** Bound of the wait in seconds (default 1200). */
  timeoutSec?: number;
  /** Install dependencies once at build time, where enabled. */
  setup?: TemplateSetup;
  /**
   * Where enabled: a root image from the operator's list, e.g. "docker"
   * (docker:dind). Sandboxes of the template on runtime "qsvm" boot that
   * whole image as their root, with the repo at /tpl/<name>, so dockerd runs
   * inside the VM. Other runtimes use the default image. Not with setup.
   */
  qsvmRoot?: string;
}

/** One built version of a template. */
export interface TemplateVersion {
  /** Commit, first 12 characters. */
  version: string;
  image: string;
  /**
   * The version's read-only disk for runtime "qsvm"
   * (`<repo>/<owner>/<name>/qsvm:<version>@sha256:...`). Absent when the
   * version has none (built before qsvm disks, or with a setup step); a qsvm
   * create from such a version gets a 400.
   */
  qsvmDisk?: string;
}

/** A template's most recent build. */
export interface TemplateBuild {
  name: string;
  source: TemplateSource;
  state: "building" | "ready" | "failed" | (string & {});
  /** "api" (createTemplate) or "refresh" (rebuilt after a push to the source). */
  trigger?: string;
  error?: string;
  log?: string[];
  startedAt: string;
  endedAt?: string;
  /** On a ready build: the commit and image it published (bytes: compressed layer size). */
  result?: { commit: string; image: string; bytes: number };
}

/** A read-only repo template: many sandboxes share it (CreateOptions.template). */
export interface Template {
  name: string;
  /** /tpl/<name> in the sandbox. */
  path: string;
  versions: TemplateVersion[];
  latest?: string;
  latestImage?: string;
  lastBuild?: TemplateBuild;
}

export interface SandboxInfo {
  id: string;
  provider: string;
  /**
   * "pending" | "ready" | "failed" (and for pausable sandboxes "pausing" | "paused" | "resuming").
   * Set by create, get, pause and resume (Sandrouter sandboxes); not by list.
   */
  state?: string;
  cpuMilli?: number;
  memoryMiB?: number;
  createdAt: string;
  /** When the sandbox is deleted (TTL), RFC 3339. */
  expiresAt?: string;
  /**
   * get only: why the sandbox is not ready, e.g. "out of memory (OOMKilled): ..." when state is
   * "failed". A failed sandbox never runs again; commands on it get 410 with this reason.
   */
  message?: string;
  /** The labels given at create (absent if none). */
  labels?: Record<string, string>;
}

/** Options for list. */
export interface ListOptions {
  /** Only sandboxes that have every one of these labels (AND). At most 16. */
  labels?: Record<string, string>;
}

export interface ExecOptions {
  env?: Record<string, string>;
  cwd?: string;
  stdin?: string;
  timeoutSec?: number;
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  durationMs: number;
  truncated?: boolean;
  timedOut?: boolean;
  /** Set when the command could not start; exitCode is then -1. */
  error?: string;
}

/** Result of runCode. A non-zero exit code is a result, not a throw. */
export interface RunResult {
  /** Includes the value of a final expression. */
  stdout: string;
  /** An uncaught error's stack trace. */
  stderr: string;
  /** 0 ok, 1 uncaught error, 124 timed out. */
  exitCode: number;
  timedOut?: boolean;
  /** Output was cut at 64 KiB. */
  truncated?: boolean;
  /** Compute time of the run. */
  durationMs: number;
}

/** Result of runBatch: one RunResult per input, in input order. */
export interface BatchResult {
  results: RunResult[];
  /** Total output cap hit; later results' output was dropped. */
  truncated?: boolean;
  durationMs: number;
}

export interface RunOptions {
  /** "javascript" (default), "typescript" or "python". */
  language?: string;
  /** Default 5000, at most 10000. */
  timeoutMs?: number;
}

/** Options for runBatch. */
export interface BatchOptions extends RunOptions {
  /**
   * Python only, default false: one interpreter runs a group of the inputs
   * (fresh globals each), about 13x faster for small inputs. Modules, files
   * and process state carry over between this call's inputs, and one input
   * can change later inputs' results: only for code you trust with all of them.
   */
  reuse?: boolean;
}

/** One NDJSON line of streamed output: a chunk (stream + data) or the final exit. */
export interface ProcessEvent {
  stream?: "stdout" | "stderr";
  data?: string;
  /** Final event only: exit code (-1 if killed). */
  exit?: number;
  /** Output bytes up to the end of this event; pass back as offset to resume. */
  offset: number;
  /** Bytes lost before this event (buffer overrun). */
  gap?: number;
}

/** A background process in a sandbox (Sandrouter sandboxes only). */
export interface ProcessInfo {
  pid: string;
  cmd: string[];
  running: boolean;
  exitCode?: number;
  startedAt: string;
  endedAt?: string;
  /** Output bytes dropped from the 4 MiB buffer (no longer readable). */
  droppedBytes?: number;
}

/** One directory entry (listFiles). */
export interface FileEntry {
  name: string;
  path: string;
  size: number;
  mode: string;
  isDir: boolean;
  modTime: string;
}

export interface StartProcessOptions {
  env?: Record<string, string>;
  cwd?: string;
  /** Keep stdin open for writeStdin(). */
  stdin?: boolean;
}

export interface SandrouterOptions {
  /** Your sr_live_... key. Default: process.env.SANDROUTER_API_KEY. */
  apiKey?: string;
  /** Default: process.env.SANDROUTER_BASE_URL (https, or http to localhost only), then https://api.sandrouter.dev. */
  baseUrl?: string;
  /** Retries on 503 (nothing was done, safe to repeat). Default 2. */
  maxRetries?: number;
  /** Override fetch (tests, proxies). */
  fetch?: typeof fetch;
  /**
   * Milliseconds to wait for response headers, per attempt, before throwing
   * TimeoutError (streamed output after the headers is not limited). Default:
   * no limit. Reads, creates and runCode retry a timeout up to maxRetries
   * times with backoff, so the worst case is about
   * (maxRetries + 1) * timeoutMs + 1.5 s. Under an edge runtime's wall-time
   * cap, size both (or set maxRetries: 0). exec and execStream with
   * timeoutSec wait at least timeoutSec (at most 1800) + 120 s for headers,
   * since an exec answers only when the command ends.
   */
  timeoutMs?: number;
  /** Aborts every request of this client (e.g. the incoming request's signal in a Worker). */
  signal?: AbortSignal;
  /**
   * The client refuses to start in a browser page or browser worker: an API key
   * there is readable by anyone who opens the page, and it can spend your
   * credit. Set true only if the key is the end user's own (e.g. a local tool
   * they paste their key into), never for a key you ship.
   */
  dangerouslyAllowBrowser?: boolean;
}

// Request body limits of the API (services/sandrouter/router/server.go), checked
// before sending: past them the server answers 413 and closes the connection
// mid-upload, which some clients only see as a reset.
const MAX_FILE_BYTES = 1 << 30;
const MAX_ARCHIVE_BYTES = 256 << 20;
const MAX_STDIN_BYTES = 8 << 20;

/** Standard base64 with web globals only (btoa), in chunks so large inputs don't overflow the call stack. */
function toBase64(b: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(bin);
}

function checkSize(body: Uint8Array, limit: number, message: string): void {
  if (body.byteLength > limit) throw new PayloadTooLargeError(413, message);
}

/** GET /v1/billing: amounts in millionths of a US dollar, invoice lines in cents. */
export interface Billing {
  month: string;
  complete: boolean;
  periodStart: string; // RFC 3339, UTC
  periodEnd: string; // exclusive
  openingBalanceMicros: number;
  closingBalanceMicros: number;
  /** Signed ledger sums for the month: usage and refunds are negative, grants, purchases and plan credit positive. */
  totals: { usageMicros: number; grantsMicros: number; purchasesMicros: number; invoiceCreditMicros: number; refundsMicros: number; netMicros: number };
  usageRecords: number; // -1 if the month has more than 50,000 ledger lines
  topSandboxes?: { sandboxId: string; usageMicros: number; records: number }[]; // usageMicros: the cost, positive
  plan: { monthlyCreditMicros: number; bookedMicros: number; invoiced: boolean } | null;
  invoice?: { lines: { description: string; amountMicros: number; amountCents: number }[]; totalCents: number; partial: boolean };
  invoiceNote?: string;
}

/**
 * A non-2xx response from the API (or, with status 0, a client-side failure
 * such as a closed kernel). `status` is the HTTP status; `message` is the
 * API's error text. Responses are thrown as the subclass for their status
 * (NotFoundError, RateLimitError, ...), so `instanceof SandrouterError` still
 * matches every one of them.
 */
export class SandrouterError extends Error {
  readonly status: number;
  /** Seconds from the Retry-After header, when the response had one. */
  readonly retryAfterSec?: number;
  constructor(status: number, message: string, opts: { retryAfterSec?: number; cause?: unknown } = {}) {
    super(`sandrouter: ${status} ${message}`, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.name = "SandrouterError";
    this.status = status;
    if (opts.retryAfterSec !== undefined) this.retryAfterSec = opts.retryAfterSec;
  }
  /** 402: no credit, a size the free tier does not allow, or a provider key not added. */
  get paymentRequired(): boolean {
    return this.status === 402;
  }
  get notFound(): boolean {
    return this.status === 404;
  }
}

/** 400: the request is malformed or a value is out of range. */
export class BadRequestError extends SandrouterError {
  override name = "BadRequestError";
}
/** 401: the API key is missing, wrong or revoked. */
export class AuthenticationError extends SandrouterError {
  override name = "AuthenticationError";
}
/** 402: no credit, a size the free tier does not allow, or a provider key not added. */
export class PaymentRequiredError extends SandrouterError {
  override name = "PaymentRequiredError";
}
/** 403: the key may not do this (e.g. a network host outside the allowed list). */
export class PermissionDeniedError extends SandrouterError {
  override name = "PermissionDeniedError";
}
/** 404: no such sandbox, process, file or volume for this key (or not yours). */
export class NotFoundError extends SandrouterError {
  override name = "NotFoundError";
}
/** 409: the request conflicts with the resource's current state. */
export class ConflictError extends SandrouterError {
  override name = "ConflictError";
}
/** 413: the body is over the endpoint's size limit. */
export class PayloadTooLargeError extends SandrouterError {
  override name = "PayloadTooLargeError";
}
/** 429: too many live sandboxes or concurrent runs, or the edge's per-IP throttle. See retryAfterSec. */
export class RateLimitError extends SandrouterError {
  override name = "RateLimitError";
}
/** 410: the sandbox is gone (stopped, expired or lost): create a new one. */
export class SandboxGoneError extends SandrouterError {
  override name = "SandboxGoneError";
}
/** 501: the sandbox's provider does not support this call (e.g. streaming on E2B). Same name in the Python SDK. */
export class UnsupportedError extends SandrouterError {
  override name = "UnsupportedError";
}
/** @deprecated Renamed UnsupportedError (the Python SDK's name); this alias stays for existing code. */
export const NotImplementedError = UnsupportedError;
/** @deprecated Renamed UnsupportedError. */
export type NotImplementedError = UnsupportedError;
/** 503: nothing was done; safe to retry (the client already retried maxRetries times). */
export class ServiceUnavailableError extends SandrouterError {
  override name = "ServiceUnavailableError";
}
/** waitState(paused): how long a "ready" read before any "pausing" counts as stale. */
const PAUSE_STALE_MS = 1000;

/**
 * waitState(id, "paused") found the sandbox ready: its checkpoint failed and the server put it
 * back to ready. The sandbox still runs, with its memory and processes; pause() may be retried.
 */
export class PauseFailedError extends SandrouterError {
  override name = "PauseFailedError";
  readonly sandboxId: string;
  constructor(sandboxId: string, provider: string) {
    super(0, `sandbox ${sandboxId} on ${provider}: pause failed, sandbox still running (state ready)`);
    this.sandboxId = sandboxId;
  }
}
/** Any other 5xx: the API or the provider failed. */
export class InternalServerError extends SandrouterError {
  override name = "InternalServerError";
}
/**
 * create (wait, no waitSec): how much longer to poll a sandbox the server still reports
 * "pending" after its default 60 s wait, e.g. while a node scales up.
 */
export const CREATE_PENDING_WAIT_MS = 240_000;

/**
 * create() with wait: the sandbox did not become ready (it has been deleted).
 * Also thrown by waitState when the sandbox ends "failed" (not deleted then;
 * e.g. a resume whose snapshot could not be restored, detail starting "resume_cold").
 */
export class SandboxNotReadyError extends SandrouterError {
  override name = "SandboxNotReadyError";
  readonly sandboxId: string;
  readonly state: string;
  constructor(sandboxId: string, provider: string, state: string, want = "ready", detail = "") {
    super(0, `sandbox ${sandboxId} on ${provider} is ${state}, not ${want}${detail ? `: ${detail}` : ""}`);
    this.sandboxId = sandboxId;
    this.state = state;
  }
}

/** createTemplate: the template's build failed. `build.error` and `build.log` say why. */
export class TemplateBuildError extends SandrouterError {
  override name = "TemplateBuildError";
  readonly template: Template;
  constructor(template: Template, message: string) {
    super(0, message);
    this.template = template;
  }
}

/**
 * The request got no HTTP response: DNS, TLS, a dropped connection. The
 * original error is `cause`. Not a SandrouterError (the API never answered),
 * and the request may or may not have taken effect. Reads and creates (which
 * send an Idempotency-Key) were already retried maxRetries times.
 */
export class ConnectionError extends Error {
  override name = "ConnectionError";
  constructor(message: string, opts: { cause?: unknown } = {}) {
    super(`sandrouter: ${message}`, opts.cause === undefined ? undefined : { cause: opts.cause });
  }
}

/** No response headers within the client's timeoutMs. */
export class TimeoutError extends ConnectionError {
  override name = "TimeoutError";
}

const STATUS_ERRORS: Record<number, new (status: number, message: string, opts?: { retryAfterSec?: number }) => SandrouterError> = {
  400: BadRequestError,
  401: AuthenticationError,
  402: PaymentRequiredError,
  403: PermissionDeniedError,
  404: NotFoundError,
  409: ConflictError,
  413: PayloadTooLargeError,
  429: RateLimitError,
  410: SandboxGoneError,
  501: UnsupportedError,
  503: ServiceUnavailableError,
};

/** The typed error for an HTTP status (exported for custom fetch wrappers and tests). */
export function errorForStatus(status: number, message: string, opts: { retryAfterSec?: number } = {}): SandrouterError {
  const E = STATUS_ERRORS[status] ?? (status >= 500 ? InternalServerError : SandrouterError);
  return new E(status, message, opts);
}

// A browser page (window + document) or a browser worker (importScripts).
// Server runtimes, Cloudflare Workers, Vercel Edge and Deno 2 have neither.
function isBrowser(): boolean {
  const g = globalThis as { window?: unknown; document?: unknown; importScripts?: unknown; navigator?: { product?: string } };
  if (g.navigator?.product === "ReactNative") return false;
  return (typeof g.window === "object" && typeof g.document === "object") || typeof g.importScripts === "function";
}

function envKey(): string | undefined {
  return env("SANDROUTER_API_KEY");
}

function env(name: string): string | undefined {
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process;
  try {
    return p?.env?.[name];
  } catch {
    // Deno without --allow-env throws NotCapable on any env read: treat as unset.
    return undefined;
  }
}

/**
 * The SANDROUTER_BASE_URL rule, the same string rule in the Go, Python and TS
 * SDKs: https to any host, or http to localhost, ::1 or 127.x.x.x; never user
 * info. It stops the API key going out in plaintext to another host. It does
 * NOT stop an environment that sets an https URL from redirecting the key:
 * whoever controls your environment controls your key. A baseUrl passed in
 * code is not checked. (No WHATWG URL parsing: it normalises 127.1 and
 * backslashes differently from the other SDKs.)
 */
function envBaseUrlOk(raw: string): boolean {
  const sep = raw.indexOf("://");
  if (sep < 0) return false;
  const scheme = raw.slice(0, sep).toLowerCase();
  const rest = raw.slice(sep + 3);
  const cut = rest.search(/[/?#]/);
  let auth = cut < 0 ? rest : rest.slice(0, cut);
  if (!auth || auth.includes("@") || auth.includes("\\")) return false;
  const portOk = (p: string) => /^:[0-9]{1,5}$/.test(p);
  let host = auth;
  if (auth.startsWith("[")) {
    const end = auth.indexOf("]");
    if (end < 0) return false;
    host = auth.slice(1, end);
    auth = auth.slice(end + 1);
    if (auth && !portOk(auth)) return false;
  } else if (auth.includes(":")) {
    const i = auth.lastIndexOf(":");
    if (!portOk(auth.slice(i))) return false;
    host = auth.slice(0, i);
  }
  host = host.toLowerCase();
  if (!host) return false;
  if (scheme === "https") return true;
  if (scheme !== "http") return false;
  if (host === "localhost" || host === "::1") return true;
  const parts = host.split(".");
  return parts.length === 4 && parts[0] === "127" && parts.every((p) => /^[0-9]{1,3}$/.test(p) && Number(p) <= 255);
}

/**
 * Waits ms, or rejects with the signal's reason as soon as it aborts, so a
 * retry wait (up to 30 s of Retry-After) never outlives the caller's abort.
 */
function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (!signal) return new Promise((r) => setTimeout(r, ms));
  if (signal.aborted) return Promise.reject(signal.reason ?? abortError());
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(t);
      reject(signal.reason ?? abortError());
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Options for fork and forkMany. */
export interface ForkOptions {
  /** Directory to copy: absolute (e.g. /home/user/repo) or relative to the work directory /home/user (default: the work directory). */
  path?: string;
  /** TTL of the copy (defaults and caps as on create). */
  ttlSec?: number;
}

/** The answer of forkMany: the copies that are ready, and how many could not be made (deleted, not billed). */
export interface ForkManyResult {
  sandboxes: Sandbox[];
  failed: number;
  errors: string[];
}

/** The largest count forkMany accepts. */
export const MAX_FORK_COUNT = 100;

function forkBody(opts: ForkOptions): { path?: string; ttlSec?: number } {
  return { ...(opts.path !== undefined ? { path: opts.path } : {}), ...(opts.ttlSec !== undefined ? { ttlSec: opts.ttlSec } : {}) };
}

/** Set by the router on responses relayed from a server in the sandbox (fetchPort). */
export const UPSTREAM_HEADER = "X-Sandrouter-Upstream";

/**
 * Exponential backoff with equal jitter: baseMs * 2^attempt, scaled by a
 * random 0.5-1.0, so many clients that failed together (a 503 burst, a
 * dropped connection) don't retry together. Same as the Python and Go SDKs.
 */
function backoffMs(attempt: number, baseMs = 500): number {
  return baseMs * 2 ** attempt * (0.5 + Math.random() / 2);
}

/**
 * The server's Retry-After (capped at 30 s) plus up to 0.25 s of jitter, so
 * clients told the same time don't all retry together.
 */
function afterMs(retryAfterSec: number): number {
  return Math.min(retryAfterSec, 30) * 1000 + Math.random() * 250;
}

// The server's longest exec timeoutSec, and the slack the client adds on top
// of it before giving up on an exec's response (same values as Python).
const MAX_EXEC_SEC = 1800;
const EXEC_GRACE_SEC = 120;

// The API's limit of runs at once per account. runCode/runBatch calls beyond
// it wait on the client for a free slot (like Python's max_concurrent_runs and
// Go's Client): sending them would only earn a 429 and a Retry-After of 1 s.
const MAX_CONCURRENT_RUNS = 4;

/** A counting semaphore for run requests; waiters are served in order. */
class RunSlots {
  private free: number;
  private readonly waiters: Array<() => void> = [];

  constructor(n: number) {
    this.free = n;
  }

  /** Takes a slot, waiting for one if all are taken; rejects when signal fires. */
  acquire(signal?: AbortSignal): Promise<void> {
    if (signal?.aborted) return Promise.reject(signal.reason ?? abortError());
    if (this.free > 0) {
      this.free--;
      return Promise.resolve();
    }
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        const i = this.waiters.indexOf(grant);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(signal?.reason ?? abortError());
      };
      const grant = () => {
        signal?.removeEventListener("abort", onAbort);
        resolve();
      };
      this.waiters.push(grant);
      signal?.addEventListener("abort", onAbort, { once: true });
    });
  }

  /** Hands the slot to the next waiter, or frees it. */
  release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.free++;
  }
}

export class Sandrouter {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private readonly timeoutMs?: number;
  private readonly signal?: AbortSignal;
  private readonly opts: SandrouterOptions;
  // Caps runCode/runBatch requests in flight; shared with withOptions copies.
  private runSlots = new RunSlots(MAX_CONCURRENT_RUNS);

  constructor(opts: SandrouterOptions = {}) {
    const key = opts.apiKey ?? envKey();
    if (!key) throw new Error("sandrouter: no API key; pass apiKey or set SANDROUTER_API_KEY");
    if (isBrowser() && !opts.dangerouslyAllowBrowser) {
      throw new Error(
        "sandrouter: refusing to run in a browser: the API key would be visible to anyone using the page. " +
          "Call Sandrouter from your server (or a Worker / edge function) instead. " +
          "If the key belongs to the person using this page, pass dangerouslyAllowBrowser: true.",
      );
    }
    this.apiKey = key;
    const envBase = opts.baseUrl ? undefined : env("SANDROUTER_BASE_URL");
    if (envBase && !envBaseUrlOk(envBase)) {
      throw new Error(
        `sandrouter: SANDROUTER_BASE_URL ${JSON.stringify(envBase)} must be https://HOST (or http:// to localhost), without user info; pass baseUrl in code to choose another URL`,
      );
    }
    this.baseUrl = (opts.baseUrl || envBase || DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.maxRetries = opts.maxRetries ?? 2;
    // Workers throw "Illegal invocation" if fetch is called with another `this`.
    this.fetchFn = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
    this.timeoutMs = opts.timeoutMs;
    this.signal = opts.signal;
    this.opts = { ...opts, apiKey: key };
  }

  /**
   * A client with some options changed, sharing the key: e.g.
   * `sr.withOptions({ signal: req.signal, timeoutMs: 5000 }).exec(...)`.
   */
  withOptions(opts: Omit<SandrouterOptions, "apiKey">): Sandrouter {
    const c = new Sandrouter({ ...this.opts, ...opts });
    c.runSlots = this.runSlots;
    return c;
  }

  /** True once the client's signal has fired: nothing more should be retried. */
  get aborted(): boolean {
    return this.signal?.aborted ?? false;
  }

  /** Creates a sandbox and (by default) waits until it is ready. */
  async create(opts: CreateOptions = {}): Promise<Sandbox> {
    const { idempotencyKey, ...rest } = opts;
    const body = { ...rest, wait: rest.wait ?? true };
    const key = idempotencyKey ?? randomKey();
    const resp = await this.request("POST", "/v1/sandboxes", JSON.stringify(body), "application/json", { "Idempotency-Key": key });
    let info = (await resp.json()) as SandboxInfo;
    if (body.wait && body.waitSec === undefined && info.state === "pending") {
      // The server's default 60 s wait ran out, e.g. while a node scales up for a large or
      // long-lived sandbox. Keep polling instead of giving up on a starting sandbox.
      try {
        info = await this.waitState(info.id, "ready", CREATE_PENDING_WAIT_MS);
      } catch (e) {
        if (e instanceof SandboxNotReadyError) info = { ...info, state: e.state };
        else if (this.aborted) throw e; // the TTL reaper removes the sandbox
        // otherwise still pending (or a GET failed): deleted and thrown below
      }
    }
    if (body.wait && info.state && info.state !== "ready") {
      await this.delete(info.id).catch(() => {});
      throw new SandboxNotReadyError(info.id, info.provider, info.state);
    }
    return new Sandbox(this, info);
  }

  /**
   * Copies sandbox `id` into a new sandbox (same image, size and network; the
   * work directory copied, or `path`). The copy counts toward your live-sandbox limit and
   * is billed like any sandbox. Retries are safe: each call sends an
   * Idempotency-Key, so a retried fork returns the first copy.
   */
  async fork(id: string, opts: ForkOptions & { idempotencyKey?: string } = {}): Promise<Sandbox> {
    const key = opts.idempotencyKey ?? randomKey();
    const body = forkBody(opts);
    const resp = await this.request("POST", `/v1/sandboxes/${enc(id)}/fork`, JSON.stringify(body), "application/json", { "Idempotency-Key": key });
    return new Sandbox(this, (await resp.json()) as SandboxInfo);
  }

  /**
   * Makes `count` copies of sandbox `id` in one call (fan-out): the source
   * directory is read once and streamed to every copy, much faster than
   * `count` fork calls. Each copy counts toward your live-sandbox limit and is
   * billed like any sandbox; one fan-out per account runs at a time (429
   * otherwise). Resolves when at least one copy is ready: check `failed`.
   * `count` is 2..100. No Idempotency-Key is possible, so a dropped connection
   * is not retried (it may have made copies: list them).
   */
  async forkMany(id: string, count: number, opts: ForkOptions = {}): Promise<ForkManyResult> {
    if (!Number.isInteger(count) || count < 2 || count > MAX_FORK_COUNT) {
      throw new RangeError(`forkMany: count must be an integer 2..${MAX_FORK_COUNT} (use fork for one copy)`);
    }
    const r = await this.json<{ sandboxes: SandboxInfo[]; failed: number; errors?: string[] }>("POST", `/v1/sandboxes/${enc(id)}/fork`, { ...forkBody(opts), count });
    return { sandboxes: r.sandboxes.map((i) => new Sandbox(this, i)), failed: r.failed, errors: r.errors ?? [] };
  }

  /** Runs fn with a new sandbox and always deletes it afterwards. */
  async withSandbox<T>(opts: CreateOptions, fn: (sbx: Sandbox) => Promise<T>): Promise<T> {
    const sbx = await this.create(opts);
    try {
      return await fn(sbx);
    } finally {
      await sbx.delete().catch(() => {});
    }
  }

  /** A handle for an existing sandbox (no request is made). */
  sandbox(id: string): Sandbox {
    return new Sandbox(this, { id, provider: "", createdAt: "" });
  }

  async get(id: string): Promise<SandboxInfo> {
    return this.json<SandboxInfo>("GET", `/v1/sandboxes/${enc(id)}`);
  }

  /**
   * Your live sandboxes, oldest first. With `labels`, only those that have all
   * of them. The filter is applied here too, not only by the server: a router
   * or provider path that ignores `?label=` would otherwise return every
   * sandbox, and a loop that deletes the result would delete them all.
   */
  async list(opts: ListOptions = {}): Promise<SandboxInfo[]> {
    const want = Object.entries(opts.labels ?? {});
    if (want.length > 16) throw new RangeError("list: at most 16 label filters");
    const q = new URLSearchParams();
    for (const [k, v] of want) {
      // The server splits each filter at the first "=": a key can't contain one.
      if (k === "" || k.includes("=")) throw new RangeError(`list: label key ${JSON.stringify(k)} must be non-empty and contain no "="`);
      q.append("label", `${k}=${v}`);
    }
    const qs = q.toString();
    const all = (await this.json<{ sandboxes: SandboxInfo[] }>("GET", "/v1/sandboxes" + (qs ? "?" + qs : ""))).sandboxes;
    return want.length === 0 ? all : all.filter((s) => want.every(([k, v]) => s.labels?.[k] === v));
  }

  async delete(id: string): Promise<void> {
    await this.request("DELETE", `/v1/sandboxes/${enc(id)}`);
  }

  async exec(id: string, cmd: string[], opts: ExecOptions = {}): Promise<ExecResult> {
    return this.forExec(opts.timeoutSec).json<ExecResult>("POST", `/v1/sandboxes/${enc(id)}/exec`, { cmd, ...opts });
  }

  /**
   * An exec answers only when the command ends, so a client timeoutMs shorter
   * than the exec's own timeoutSec would drop the request (and kill the
   * command) early. With timeoutSec set, wait at least timeoutSec (at most
   * 1800, the server's cap) + 120 s, as the Python SDK does.
   */
  private forExec(timeoutSec?: number): Sandrouter {
    if (this.timeoutMs === undefined || !timeoutSec || timeoutSec <= 0) return this;
    const ms = (Math.min(timeoutSec, MAX_EXEC_SEC) + EXEC_GRACE_SEC) * 1000;
    return ms > this.timeoutMs ? this.withOptions({ timeoutMs: ms }) : this;
  }

  /**
   * Runs a command and yields its output as it is produced, then the exit
   * event. Sandrouter sandboxes only (E2B/Daytona answer 501).
   */
  async *execStream(id: string, cmd: string[], opts: ExecOptions = {}): AsyncGenerator<ProcessEvent> {
    const resp = await this.forExec(opts.timeoutSec).request("POST", `/v1/sandboxes/${enc(id)}/exec?stream=1`, JSON.stringify({ cmd, ...opts }), "application/json");
    yield* ndjson(resp);
  }

  /**
   * Runs code in a fresh, isolated environment: no sandbox to create or delete,
   * no network, no file system, nothing kept between calls (~12 ms end to end). Code and output are capped at 64 KiB. Safe to retry (a run
   * changes nothing outside its environment), so dropped connections and 429 are
   * retried. At most 4 runs are in flight per client (the API's limit per
   * account, shared with withOptions copies); further calls wait for a free slot.
   */
  async runCode(code: string, opts: RunOptions = {}): Promise<RunResult> {
    const body = JSON.stringify({ language: opts.language ?? "javascript", code, ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}) });
    return this.postRun<RunResult>("/v1/run", body);
  }

  /**
   * Runs code once per input, each in its own fresh environment, in one call.
   * The code sees its item as `input` (any JSON value). Results come back in
   * input order; one failing input fails only its own result. 1-1,000
   * inputs, each at most 16 KiB of JSON; timeoutMs is per input. Retried like runCode.
   */
  async runBatch(code: string, inputs: unknown[], opts: BatchOptions = {}): Promise<BatchResult> {
    const body = JSON.stringify({ language: opts.language ?? "javascript", code, inputs, ...(opts.timeoutMs !== undefined ? { timeoutMs: opts.timeoutMs } : {}), ...(opts.reuse ? { reuse: true } : {}) });
    return this.postRun<BatchResult>("/v1/run/batch", body);
  }

  // Runs change nothing outside their environment, so dropped connections and 429 are retried.
  private async postRun<T>(path: string, body: string): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.postRunOnce<T>(path, body);
      } catch (e) {
        const retryable = (e instanceof RateLimitError || e instanceof ConnectionError) && !this.aborted;
        if (!retryable || attempt >= this.maxRetries) throw e;
        // A 429 says when a run slot frees up (Retry-After); else back off with jitter.
        if (e instanceof RateLimitError) await sleep(e.retryAfterSec !== undefined ? afterMs(e.retryAfterSec) : backoffMs(attempt, 200), this.signal);
        else await sleep(backoffMs(attempt), this.signal);
      }
    }
  }

  // One run attempt, holding a run slot for the request only (not a retry's wait).
  private async postRunOnce<T>(path: string, body: string): Promise<T> {
    await this.runSlots.acquire(this.signal);
    try {
      return (await (await this.request("POST", path, body, "application/json")).json()) as T;
    } finally {
      this.runSlots.release();
    }
  }


  /** Starts a background process (no timeout; ends on exit, kill or sandbox end). */
  async startProcess(id: string, cmd: string[], opts: StartProcessOptions = {}): Promise<ProcessInfo> {
    return this.json<ProcessInfo>("POST", `/v1/sandboxes/${enc(id)}/processes`, { cmd, ...opts });
  }

  async listProcesses(id: string): Promise<ProcessInfo[]> {
    return (await this.json<{ processes: ProcessInfo[] }>("GET", `/v1/sandboxes/${enc(id)}/processes`)).processes;
  }

  async getProcess(id: string, pid: string): Promise<ProcessInfo> {
    return this.json<ProcessInfo>("GET", `/v1/sandboxes/${enc(id)}/processes/${enc(pid)}`);
  }

  /**
   * Yields a process's output from byte offset `offset`. With follow, keeps
   * going until the process exits; resume after a disconnect with the last
   * event's offset.
   */
  async *processOutput(id: string, pid: string, opts: { offset?: number; follow?: boolean } = {}): AsyncGenerator<ProcessEvent> {
    const q = new URLSearchParams({ offset: String(opts.offset ?? 0) });
    if (opts.follow) q.set("follow", "1");
    const resp = await this.request("GET", `/v1/sandboxes/${enc(id)}/processes/${enc(pid)}/output?${q}`);
    yield* ndjson(resp);
  }

  /** Writes to a process's stdin (started with stdin: true); eof closes it. */
  async writeStdin(id: string, pid: string, data: string | Uint8Array, eof = false): Promise<void> {
    const body = typeof data === "string" ? new TextEncoder().encode(data) : data;
    checkSize(body, MAX_STDIN_BYTES, "request too large: at most 8 MiB");
    await this.request("POST", `/v1/sandboxes/${enc(id)}/processes/${enc(pid)}/stdin${eof ? "?eof=1" : ""}`, body, "application/octet-stream");
  }

  async kill(id: string, pid: string, signal: "TERM" | "KILL" | "INT" = "TERM"): Promise<void> {
    await this.request("POST", `/v1/sandboxes/${enc(id)}/processes/${enc(pid)}/kill`, JSON.stringify({ signal }), "application/json");
  }

  /**
   * Calls an HTTP server listening on `port` inside the sandbox (Sandrouter
   * sandboxes; port 1024-65535). Returns the server's own response, any
   * status, without throwing on non-2xx. Not public: needs your API key.
   */
  async fetchPort(id: string, port: number, path = "/", init: { method?: string; body?: string | Uint8Array; headers?: Record<string, string> } = {}): Promise<Response> {
    const p = path.startsWith("/") ? path : "/" + path;
    for (let attempt = 0; ; attempt++) {
      const resp = await this.send(`${this.baseUrl}/v1/sandboxes/${enc(id)}/ports/${port}${p}`, {
        method: init.method ?? "GET",
        headers: { ...(init.headers ?? {}), Authorization: `Bearer ${this.apiKey}` },
        body: init.body as RequestInit["body"],
      });
      // The server's own response carries X-Sandrouter-Upstream. A 429
      // without it, and not the API's JSON, is the edge's per-IP throttle,
      // which rejected the request before Sandrouter saw it. Only GET, HEAD
      // and OPTIONS are repeated: a router without the marker (an older BYOC
      // install) would make an app's own 429 look the same, and repeating
      // those is harmless.
      const safe = ["GET", "HEAD", "OPTIONS"].includes((init.method ?? "GET").toUpperCase());
      if (resp.status !== 429 || !safe || resp.headers.has(UPSTREAM_HEADER) || attempt >= this.maxRetries) return resp;
      const text = await resp.clone().text().catch(() => "");
      let apiJSON = false;
      try {
        const v: unknown = JSON.parse(text);
        apiJSON = !!v && typeof v === "object" && !Array.isArray(v);
      } catch {
        // not JSON: the edge's page
      }
      if (apiJSON) return resp;
      await resp.body?.cancel().catch(() => {});
      const h = resp.headers.get("Retry-After");
      const after = h === null || h.trim() === "" ? NaN : Number(h);
      await sleep(Number.isFinite(after) && after >= 0 ? afterMs(after) : backoffMs(attempt), this.signal);
    }
  }

  /** Saves the sandbox's /home/user as volume `name` (replaces an older one). Sandrouter sandboxes. */
  async saveVolume(id: string, name: string): Promise<{ name: string; size: number; path: string }> {
    return this.json("POST", `/v1/sandboxes/${enc(id)}/volumes/${enc(name)}`);
  }

  /** Unpacks volume `name` into the sandbox's /home/user (existing files with the same names are overwritten). */
  async restoreVolume(id: string, name: string): Promise<void> {
    await this.request("POST", `/v1/sandboxes/${enc(id)}/volumes/${enc(name)}/restore`);
  }

  /** Your saved volumes. */
  async listVolumes(): Promise<{ name: string; size: number; updatedAt: string }[]> {
    return (await this.json<{ volumes: { name: string; size: number; updatedAt: string }[] }>("GET", "/v1/volumes")).volumes;
  }

  async deleteVolume(name: string): Promise<void> {
    await this.request("DELETE", `/v1/volumes/${enc(name)}`);
  }

  /** A public HTTPS URL for `port` (any account; 1 GiB/day per sandbox free, 20 GiB paid). Share it like a password. */
  /**
   * Starts a web app in one call (POST /v1/apps) and resolves once it is
   * healthy: creates a sandbox (`sandbox` = create options), writes `files`
   * (absolute path -> text) and/or extracts `archive` (tar.gz, at most 6 MiB)
   * into `archivePath`, runs `setup` commands to completion, starts `processes`
   * in the background, and waits until `port` answers 2xx/3xx on `health.path`
   * (default "/", timeout default 60 s). `url` needs your API key; `preview:
   * true` also returns a public `previewUrl`. If a step fails, the sandbox is
   * deleted (unless keepOnFailure) and the error names the step.
   */
  async startApp(opts: StartAppOptions): Promise<App> {
    const norm = (l?: (string[] | AppCommand)[]) => (l ?? []).map((c) => (Array.isArray(c) ? { cmd: c } : c));
    const { sandbox, archive, setup, processes, ...rest } = opts;
    const body: Record<string, unknown> = { ...rest, processes: norm(processes) };
    if (sandbox) {
      const { idempotencyKey: _ignored, ...sb } = sandbox;
      body.sandbox = sb;
    }
    if (setup) body.setup = norm(setup);
    if (archive !== undefined) {
      if (archive.length > 6 << 20) {
        throw new PayloadTooLargeError(413, "archive too large for startApp: at most 6 MiB (use uploadArchive for up to 256 MiB)");
      }
      body.archive = toBase64(archive);
    }
    const info = (await this.json("POST", "/v1/apps", body)) as AppInfo;
    return { ...info, sandbox: new Sandbox(this, info.sandbox), previewUrl: info.previewUrl };
  }

  async openPreview(id: string, port: number): Promise<{ url: string; port: number; expiresAt?: string }> {
    return this.json("POST", `/v1/sandboxes/${enc(id)}/previews`, { port });
  }

  /**
   * A sign-in link to watch ("view", the default) or drive ("control") a desktop
   * or browser sandbox's screen in a browser. Anyone with the url can use it
   * until expiresAt: share it like a password. ttlSec: 60-3600 (default 900),
   * never past the sandbox's expiry. Revoke early with revokeScopedKey(id, keyId).
   * Needs an account key, not a scoped key.
   */
  async openLiveView(id: string, opts: LiveViewOptions = {}): Promise<LiveView> {
    const body: Record<string, unknown> = { mode: opts.mode ?? "view" };
    if (opts.ttlSec !== undefined) body.ttlSec = opts.ttlSec;
    return this.json<LiveView>("POST", `/v1/sandboxes/${enc(id)}/liveview`, body);
  }

  /**
   * Mints an API key that reaches only this sandbox, for things that should not
   * hold your account-wide key (a browser proxy, a CI job). access: "full" (the
   * default: exec, files, processes and ports; never delete, fork, lifetime,
   * volumes or public previews), "read" (GET only, including downloading every
   * file, but not the port proxy) or "ports" (the port proxy only). ttlSeconds:
   * optional expiry, up to 30 days. The secret is returned only here.
   */
  async createScopedKey(id: string, opts: ScopedKeyOptions = {}): Promise<ScopedKey> {
    const body: Record<string, unknown> = { access: opts.access ?? "full" };
    if (opts.name !== undefined) body.name = opts.name;
    if (opts.ttlSeconds !== undefined) body.ttlSeconds = opts.ttlSeconds;
    return this.json<ScopedKey>("POST", `/v1/sandboxes/${enc(id)}/keys`, body);
  }

  /**
   * The active keys limited to this sandbox, oldest first. Never the secret.
   * Only a full, unscoped key can call this.
   */
  async listScopedKeys(id: string): Promise<ScopedKeyInfo[]> {
    return (await this.json<{ keys: ScopedKeyInfo[] }>("GET", `/v1/sandboxes/${enc(id)}/keys`)).keys;
  }

  /**
   * Revokes a key limited to this sandbox (id from listScopedKeys, or key.id
   * from createScopedKey). It stops working within 30 s. Revoking twice is
   * fine; an id that is not a scoped key of this sandbox throws a 404 error.
   * Only a full, unscoped key can call this.
   */
  async revokeScopedKey(id: string, keyId: string): Promise<void> {
    await this.request("DELETE", `/v1/sandboxes/${enc(id)}/keys/${enc(keyId)}`);
  }

  /**
   * Turns sandbox id into an always-on app: snapshots /home/user, then runs opts.command under a
   * controller that restarts it, at the returned url (https://<host>.app.sandrouter.ai/). An upsert on opts.name: publishing the same
   * name again makes a new revision. Accounts that have bought credit only (402 otherwise).
   * Billed per second while it runs; a stopped app pays for its disk only.
   */
  async publish(id: string, opts: PublishOptions): Promise<HostedApp> {
    const body: Record<string, unknown> = { name: opts.name, command: opts.command, port: opts.port };
    if (opts.env && Object.keys(opts.env).length) body.env = opts.env;
    if (opts.access !== undefined) body.access = opts.access;
    if (opts.network !== undefined) body.network = opts.network;
    return this.json<HostedApp>("POST", `/v1/sandboxes/${enc(id)}/publish`, body);
  }

  /** Your always-on apps (made by publish). Not the temporary apps of startApp. */
  async listHostedApps(): Promise<HostedApp[]> {
    return (await this.json<{ apps: HostedApp[] }>("GET", "/v1/hosted-apps")).apps;
  }

  /** One always-on app. */
  async getHostedApp(appId: string): Promise<HostedApp> {
    return this.json<HostedApp>("GET", `/v1/hosted-apps/${enc(appId)}`);
  }

  /** Polls getHostedApp until the app has status (default "running"); throws after timeoutSec (default 600). */
  async waitHostedApp(appId: string, status = "running", timeoutSec = 600): Promise<HostedApp> {
    const deadline = Date.now() + timeoutSec * 1000;
    for (;;) {
      const app = await this.getHostedApp(appId);
      if (app.status === status) return app;
      if (Date.now() >= deadline) throw new Error(`app ${appId} is ${app.status}, not ${status}, after ${timeoutSec}s`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }

  /** Stops the app; its disk is kept and billed. */
  async stopHostedApp(appId: string): Promise<HostedApp> {
    return this.json<HostedApp>("POST", `/v1/hosted-apps/${enc(appId)}/stop`);
  }

  /** Starts a stopped app again with the same disk. 402 at zero credit. */
  async startHostedApp(appId: string): Promise<HostedApp> {
    return this.json<HostedApp>("POST", `/v1/hosted-apps/${enc(appId)}/start`);
  }

  /** Deletes the app, its disk and its env. The name is free again. */
  async deleteHostedApp(appId: string): Promise<void> {
    await this.request("DELETE", `/v1/hosted-apps/${enc(appId)}`);
  }

  /** The app's last log lines (tail: 1..2000, default 200), as one string. */
  async hostedAppLogs(appId: string, tail?: number): Promise<string> {
    const q = tail === undefined ? "" : `?tail=${tail}`;
    return (await this.json<{ logs: string }>("GET", `/v1/hosted-apps/${enc(appId)}/logs${q}`)).logs;
  }

  /** Revokes every preview URL of the sandbox. */
  async closePreviews(id: string): Promise<void> {
    await this.request("DELETE", `/v1/sandboxes/${enc(id)}/previews`);
  }

  /** Sets the sandbox to expire ttlSec seconds from now (Sandrouter sandboxes; free credit: at most 1 h from creation). */
  async setTtl(id: string, ttlSec: number): Promise<SandboxInfo> {
    return this.json<SandboxInfo>("PATCH", `/v1/sandboxes/${enc(id)}`, { ttlSec });
  }

  /**
   * Snapshots a pausable sandbox's memory and processes and stops it (create({ pausable: true })).
   * Returns at once with state "pausing"; waitState(id, "paused") waits for the end. Pausing a
   * pausing or paused sandbox is a no-op. 400 if the sandbox is not pausable or the server has
   * pause disabled, 409 if it is not ready, 501 on providers without pause.
   */
  async pause(id: string): Promise<SandboxInfo> {
    return this.json<SandboxInfo>("POST", `/v1/sandboxes/${enc(id)}/pause`);
  }

  /**
   * Restores a paused sandbox with its memory and processes. Returns at once with state
   * "resuming"; waitState(id, "ready") waits for the end. On a sandbox that is already resuming
   * or ready it returns the sandbox unchanged; 409 in any other state that is not paused. If the
   * snapshot can't be restored the sandbox ends "failed" with a message starting "resume_cold".
   */
  async resume(id: string): Promise<SandboxInfo> {
    return this.json<SandboxInfo>("POST", `/v1/sandboxes/${enc(id)}/resume`);
  }

  /**
   * Polls the sandbox (backoff 250 ms up to 2 s) until its state is `state`, and returns it.
   * Throws SandboxNotReadyError if the sandbox becomes "failed" (unless state is "failed"), and
   * a SandrouterError (status 0) after timeoutMs (default 5 minutes).
   * Waiting for "paused": if the sandbox is "ready", its checkpoint failed (the server puts a
   * sandbox whose pause failed back to ready, still running), so this throws PauseFailedError
   * at once instead of polling until the timeout. A "ready" seen before any "pausing" and within
   * the first second is taken as a stale read and polled again.
   */
  async waitState(id: string, state: string, timeoutMs = 300_000): Promise<SandboxInfo> {
    const start = Date.now();
    const deadline = start + timeoutMs;
    let poll = 250;
    let sawPausing = false;
    for (;;) {
      const info = await this.get(id);
      if (info.state === state) return info;
      if (info.state === "failed") throw new SandboxNotReadyError(id, info.provider, "failed", state, info.message ?? "");
      if (info.state === "pausing") sawPausing = true;
      // A "ready" read right after pause() may be stale (another API replica whose watch cache
      // has not seen the pause yet). A failed checkpoint never comes back within a second.
      if (state === "paused" && info.state === "ready" && (sawPausing || Date.now() - start >= PAUSE_STALE_MS)) {
        throw new PauseFailedError(id, info.provider);
      }
      const left = deadline - Date.now();
      if (left <= 0) throw new SandrouterError(0, `sandbox ${id} is ${info.state}, not ${state}, after ${timeoutMs} ms`);
      await sleep(Math.min(poll, left), this.signal);
      poll = Math.min(poll * 2, 2000);
    }
  }

  /** Lists a directory (Sandrouter sandboxes). */
  async listFiles(id: string, path: string): Promise<FileEntry[]> {
    return (await this.json<{ entries: FileEntry[] }>("GET", `${filesPath(id, path)}&list=1`)).entries;
  }

  /** Deletes a file, or a directory with recursive (Sandrouter sandboxes). */
  async deleteFile(id: string, path: string, recursive = false): Promise<void> {
    await this.request("DELETE", `${filesPath(id, path)}${recursive ? "&recursive=1" : ""}`);
  }

  /** Creates a directory and its parents (Sandrouter sandboxes). */
  async mkdir(id: string, path: string): Promise<void> {
    await this.request("POST", `/v1/sandboxes/${enc(id)}/files/mkdir?path=${encodeURIComponent(path)}`);
  }

  /** Downloads a directory as tar.gz (Sandrouter sandboxes). */
  async downloadArchive(id: string, path: string): Promise<Uint8Array> {
    const resp = await this.request("GET", `/v1/sandboxes/${enc(id)}/archive?path=${encodeURIComponent(path)}`);
    return new Uint8Array(await resp.arrayBuffer());
  }

  /** Uploads a tar.gz and unpacks it into path (Sandrouter sandboxes; at most 256 MiB). */
  async uploadArchive(id: string, path: string, tgz: Uint8Array): Promise<{ bytes: number; entries: number }> {
    checkSize(tgz, MAX_ARCHIVE_BYTES, "request too large: at most 256 MiB");
    const resp = await this.request("PUT", `/v1/sandboxes/${enc(id)}/archive?path=${encodeURIComponent(path)}`, tgz, "application/gzip");
    return (await resp.json()) as { bytes: number; entries: number };
  }

  async readFile(id: string, path: string): Promise<Uint8Array> {
    const resp = await this.request("GET", filesPath(id, path));
    return new Uint8Array(await resp.arrayBuffer());
  }

  async writeFile(id: string, path: string, data: Uint8Array | string): Promise<void> {
    const body = typeof data === "string" ? new TextEncoder().encode(data) : data;
    checkSize(body, MAX_FILE_BYTES, "file too large: at most 1024 MiB per file");
    await this.request("PUT", filesPath(id, path), body, "application/octet-stream");
  }

  /**
   * Copies `src` (any size) to `path` in the sandbox. The API takes at most
   * 1 GiB per file request, so bigger files go in parts of `partMiB`
   * (default 32), `concurrency` at a time (default 4). Each window of parts
   * is sha256-checked in the sandbox and appended to a temp file next to
   * `path` while the next window uploads; after a size check it is renamed to
   * `path` (the old file stays until then). Same protocol as Python's
   * upload_file. `sha256` in the result is computed in the sandbox.
   */
  async uploadFile(id: string, src: Uint8Array | Blob | AsyncIterable<Uint8Array>, path: string, opts: LargeFileOptions = {}): Promise<LargeFileResult> {
    const [part, conc] = largeOpts(opts);
    const next = chunker(src, part);
    let chunk = await next();
    if (chunk.length < part) {
      await this.writeFile(id, path, chunk);
      return { bytes: chunk.length, sha256: await sha256Hex(chunk) };
    }
    const tmp = `${path}.sr-upload-${randomTag()}`;
    const parts = `${tmp}.parts`;
    await this.sh(id, 'rm -f "$1" && mkdir -p "$2"', [tmp, parts]);
    let total = 0;
    let pending: Promise<void> | undefined;
    try {
      let idx = 0;
      while (chunk.length) {
        const names: string[] = [];
        const bufs: Uint8Array[] = [];
        while (chunk.length && names.length < conc) {
          names.push(`${parts}/${String(idx++).padStart(8, "0")}`);
          bufs.push(chunk);
          total += chunk.length;
          chunk = await next();
        }
        const sums = await Promise.all(bufs.map(sha256Hex));
        try {
          await Promise.all(names.map((n, i) => this.writeFile(id, n, bufs[i]!)));
        } finally {
          if (pending) await pending.catch(() => undefined); // never leave an append running into clean-up
        }
        if (pending) await pending;
        pending = (async () => {
          const out = await this.sh(id, 't="$1"; shift; for p; do sha256sum < "$p" || exit 1; done; cat "$@" >> "$t" && rm -f "$@"', [tmp, ...names], 1800);
          if (sumsOf(out).join(" ") !== sums.join(" ")) throw new SandrouterError(0, `uploadFile: sha256 mismatch in a part of ${path}`);
        })();
        pending.catch(() => undefined); // awaited later; don't report it as unhandled meanwhile
      }
      if (pending) await pending;
      pending = undefined;
      const out = await this.sh(id, 'stat -c %s "$1" && sha256sum < "$1"', [tmp]);
      const [got, sum] = out.trim().split("\n");
      if (got?.trim() !== String(total)) throw new SandrouterError(0, `uploadFile: ${path} has ${got?.trim()} bytes in the sandbox, sent ${total}`);
      await this.sh(id, 'mv -f "$1" "$2"', [tmp, path]);
      return { bytes: total, sha256: sumsOf(sum ?? "")[0] ?? "" };
    } finally {
      if (pending) await pending.catch(() => undefined);
      await this.sh(id, 'rm -rf "$1" "$2"', [parts, tmp]).catch(() => undefined); // best effort: the sandbox may be gone
    }
  }

  /**
   * Copies the sandbox file at `path` (any size) to `dst`, called with each
   * piece in order. Files over one part are cut into parts inside the
   * sandbox (next to `path`, or under $HOME if that directory is read-only),
   * each sha256-checked, and fetched `concurrency` at a time while the next
   * window is cut. Don't rewrite the file meanwhile: only a size change is
   * detected. `sha256` in the result is computed in the sandbox.
   */
  async downloadFile(id: string, path: string, dst: (chunk: Uint8Array) => unknown, opts: LargeFileOptions = {}): Promise<LargeFileResult> {
    const [part, conc] = largeOpts(opts);
    const [sizeLine, sumLine] = (await this.sh(id, 'stat -c %s "$1" && sha256sum < "$1"', [path])).trim().split("\n");
    const size = Number(sizeLine);
    const whole = sumsOf(sumLine ?? "")[0] ?? "";
    if (!Number.isSafeInteger(size)) throw new SandrouterError(0, `downloadFile: size of ${path}: ${sizeLine}`);
    let written = 0;
    if (size <= part) {
      const b = await this.readFile(id, path);
      await dst(b);
      written = b.length;
    } else {
      const tag = randomTag();
      const parts = (await this.sh(id, 'if mkdir -p "$1" 2>/dev/null; then echo "$1"; else d="${HOME:-/home/user}/.sr-download-$2"; mkdir -p "$d" && echo "$d"; fi', [`${path}.sr-download-${tag}`, tag])).trim();
      const mib = part >> 20;
      const n = Math.ceil(size / part);
      const cut = async (first: number): Promise<{ names: string[]; sums: string[] }> => {
        const names: string[] = [];
        const script: string[] = [];
        for (let i = first; i < n && i < first + conc; i++) {
          names.push(`${parts}/${String(i).padStart(8, "0")}`);
          script.push(`dd if="$1" of="$${names.length + 1}" bs=1M skip=${i * mib} count=${mib} status=none || exit 1`);
        }
        const out = await this.sh(id, script.join("; ") + '; shift; for p; do sha256sum < "$p" || exit 1; done', [path, ...names], 1800);
        return { names, sums: sumsOf(out) };
      };
      let nextCut: Promise<{ names: string[]; sums: string[] }> | undefined = cut(0);
      nextCut.catch(() => undefined);
      try {
        for (let first = 0; first < n; first += conc) {
          const win = await nextCut!;
          nextCut = first + conc < n ? cut(first + conc) : undefined; // cut ahead while fetching
          nextCut?.catch(() => undefined); // awaited on the next window
          const bufs = await Promise.all(win.names.map((nm) => this.readFile(id, nm)));
          const sums = await Promise.all(bufs.map(sha256Hex));
          for (let i = 0; i < bufs.length; i++) {
            if (sums[i] !== win.sums[i]) throw new SandrouterError(0, `downloadFile: sha256 mismatch in a part of ${path}`);
            await dst(bufs[i]!);
            written += bufs[i]!.length;
          }
          await this.sh(id, 'rm -f "$@"', win.names).catch(() => undefined);
        }
      } finally {
        if (nextCut) await nextCut.catch(() => undefined); // let a cut finish before clean-up removes its dir
        await this.sh(id, 'rm -rf "$1"', [parts]).catch(() => undefined);
      }
    }
    if (written !== size) throw new SandrouterError(0, `downloadFile: ${path} size changed while reading (${written} of ${size} bytes)`);
    return { bytes: size, sha256: whole };
  }

  /** Runs `script` with `args` as $1.. (no quoting needed); throws on a non-zero exit. */
  private async sh(id: string, script: string, args: string[], timeoutSec?: number): Promise<string> {
    const r = await this.exec(id, ["sh", "-c", script, "sh", ...args], timeoutSec ? { timeoutSec } : {});
    if (r.exitCode !== 0) throw new SandrouterError(0, `sandbox command failed (exit ${r.exitCode}): ${(r.stderr || r.error || "").trim().slice(0, 500)}`);
    return r.stdout;
  }

  /**
   * Builds a version of repo template `name` from a git repo (public HTTPS,
   * a branch, tag or commit as `ref`) and, unless `wait: false`, waits until
   * that build is ready. Builds can take minutes: the wait ends after
   * `timeoutSec` (default 1200, as in Python) or on the client's signal. A
   * failed build throws TemplateBuildError. Then
   * `create({ template: name })` mounts it at /tpl/<name>.
   */
  async createTemplate(name: string, source: TemplateSource, opts: TemplateOptions = {}): Promise<Template> {
    // The version that was latest before this call: success after a
    // superseding build needs a new one (an old latest is not our source).
    let before: string | undefined;
    if (opts.wait !== false) {
      try {
        before = (await this.getTemplate(name)).latest;
      } catch (e) {
        if (!(e instanceof NotFoundError)) throw e;
      }
    }
    const started = await this.json<TemplateBuild>("POST", "/v1/templates", {
      name,
      source,
      ...(opts.setup ? { setup: opts.setup } : {}),
      ...(opts.qsvmRoot ? { qsvmRoot: opts.qsvmRoot } : {}),
    });
    const pollMs = opts.pollMs ?? 2000;
    const timeoutSec = opts.timeoutSec ?? 1200;
    const deadline = Date.now() + timeoutSec * 1000;
    for (let lost = 0; ; ) {
      const t = await this.getTemplate(name);
      if (opts.wait === false) return t;
      const b = t.lastBuild;
      // Build state lives in the templates service's memory: after a restart
      // mid-build, lastBuild is gone and would never turn ready.
      if (!b) {
        if (++lost >= 5) throw new SandrouterError(0, `template ${name}: build state lost (service restarted?); call createTemplate again`);
      } else {
        lost = 0;
        // Wait for the build this call started, not an earlier one: on a
        // rebuild, lastBuild is the previous build until ours is recorded.
        if (!started.startedAt || Date.parse(b.startedAt) === Date.parse(started.startedAt)) {
          if (b.state === "ready") return t;
          if (b.state === "failed") throw new TemplateBuildError(t, `template ${name} build failed: ${b.error ?? "unknown error"}`);
        } else if (Date.parse(b.startedAt) > Date.parse(started.startedAt)) {
          // A later build (e.g. an auto-refresh) replaced ours as lastBuild:
          // ours has ended. Success only if a new version appeared since the call.
          if (t.latest && t.latest !== before) return t;
          throw new SandrouterError(
            0,
            `template ${name}: build superseded by a later one and no new version is ready (latest: ${t.latest ?? "none"}); check getTemplate or call createTemplate again`,
          );
        }
      }
      if (this.aborted) throw this.signal?.reason ?? abortError();
      if (Date.now() > deadline) throw new SandrouterError(0, `template ${name} still building after ${timeoutSec}s`);
      await sleep(pollMs, this.signal);
    }
  }

  /** One of your templates: versions, latest version, path in the sandbox and last build. */
  async getTemplate(name: string): Promise<Template> {
    return this.json<Template>("GET", `/v1/templates/${enc(name)}`);
  }

  /**
   * Deletes the repository token stored for a private-repo template. Builds of
   * it then fail until createTemplate is called with a new token. No error if
   * there was none.
   */
  async deleteTemplateToken(name: string): Promise<void> {
    await this.request("DELETE", `/v1/templates/${enc(name)}/token`);
  }

  /** Your templates. */
  async listTemplates(): Promise<Template[]> {
    return (await this.json<{ templates: Template[] }>("GET", "/v1/templates")).templates;
  }

  /** Providers this API serves (no key needed). */
  async providers(): Promise<string[]> {
    return (await this.json<{ providers: string[] }>("GET", "/v1/providers")).providers;
  }

  /**
   * Your account's month summary, as in the dashboard: balances, totals by kind
   * (micro-dollars), the 10 costliest sandboxes, and for team plans the plan and
   * the invoice so far (cents). `month` is "YYYY-MM" (default: the current UTC month).
   */
  async billing(month?: string): Promise<Billing> {
    return this.json<Billing>("GET", "/v1/billing" + (month === undefined ? "" : "?month=" + encodeURIComponent(month)));
  }

  private async json<T>(method: string, path: string, body?: unknown): Promise<T> {
    const data = body === undefined ? undefined : JSON.stringify(body);
    const resp = await this.request(method, path, data, data === undefined ? undefined : "application/json");
    return (await resp.json()) as T;
  }

  private async request(method: string, path: string, body?: string | Uint8Array, ctype?: string, extra: Record<string, string> = {}): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${this.apiKey}`, ...extra };
    if (ctype) headers["Content-Type"] = ctype;
    // Safe to repeat after a network error: reads, and creates with a key.
    const retryNetwork = method === "GET" || "Idempotency-Key" in extra;
    for (let attempt = 0; ; attempt++) {
      // Cast: TS 5.9 types Uint8Array<ArrayBufferLike>, which BodyInit does not
      // accept although fetch takes any ArrayBufferView at runtime.
      let resp: Response;
      try {
        resp = await this.send(this.baseUrl + path, { method, headers, body: body as RequestInit["body"] });
      } catch (err) {
        if (err instanceof ConnectionError && retryNetwork && attempt < this.maxRetries) {
          await sleep(backoffMs(attempt), this.signal);
          continue;
        }
        throw err;
      }
      if (resp.ok) return resp;
      const text = await resp.text().catch(() => "");
      let apiError: { error?: string } | undefined;
      try {
        const v: unknown = JSON.parse(text);
        if (v && typeof v === "object" && !Array.isArray(v)) apiError = v as { error?: string };
      } catch {
        // not JSON
      }
      const h = resp.headers.get("Retry-After");
      const after = h === null || h.trim() === "" ? NaN : Number(h);
      const retryAfterSec = Number.isFinite(after) && after >= 0 ? after : undefined;
      // 503: nothing was done. A 429 that is not the API's JSON comes from the
      // edge's per-IP throttle, before Sandrouter saw the request: safe to repeat.
      if ((resp.status === 503 || (resp.status === 429 && !apiError)) && attempt < this.maxRetries) {
        await sleep(retryAfterSec !== undefined ? afterMs(retryAfterSec) : backoffMs(attempt), this.signal);
        continue;
      }
      const msg = apiError?.error || resp.statusText;
      throw errorForStatus(resp.status, msg, { retryAfterSec });
    }
  }

  /**
   * One fetch with the client's signal and timeout. A failure without a
   * response becomes ConnectionError (TimeoutError after timeoutMs); an abort
   * by the caller's signal is rethrown as is.
   */
  private async send(url: string, init: RequestInit): Promise<Response> {
    const outer = this.signal;
    if (outer?.aborted) throw outer.reason ?? abortError();
    let signal = outer;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let timedOut = false;
    let unlink: (() => void) | undefined;
    if (this.timeoutMs !== undefined) {
      const ctl = new AbortController();
      timer = setTimeout(() => {
        timedOut = true;
        ctl.abort();
      }, this.timeoutMs);
      if (outer) [signal, unlink] = anySignal(outer, ctl.signal);
      else signal = ctl.signal;
    }
    try {
      return await this.fetchFn(url, signal ? { ...init, signal } : init);
    } catch (err) {
      if (outer?.aborted) throw err;
      if (timedOut) throw new TimeoutError(`no response within ${this.timeoutMs} ms`, { cause: err });
      throw new ConnectionError(errMessage(err), { cause: err });
    } finally {
      // Only the wait for headers is timed; a streamed body may run longer.
      if (timer !== undefined) clearTimeout(timer);
      unlink?.();
    }
  }

}

// The program a Kernel runs in the sandbox (python3 -u -c ...), identical in
// the Python and Go SDKs. stdin: "<id> <nbytes>\n" (id 1, 2, ...; a repeat is
// skipped) then nbytes of UTF-8 code. stdout: one ASCII JSON line per cell,
// prefixed with KERNEL_MARK; any other stdout line is ignored.
const KERNEL_MARK = "\x1eSRK ";
const KERNEL_DRIVER = String.raw`
import ast, contextlib, io, json, sys, traceback
ns = {"__name__": "__main__"}
last = 0
inp, out, LIM = sys.stdin.buffer, sys.__stdout__, 1 << 20
def cut(s):
    return (s[:LIM], True) if len(s) > LIM else (s, False)
def cell(src):
    o, e, val, err = io.StringIO(), io.StringIO(), None, None
    try:
        with contextlib.redirect_stdout(o), contextlib.redirect_stderr(e):
            tree = ast.parse(src, "<cell>", "exec")
            last = None
            if tree.body and isinstance(tree.body[-1], ast.Expr):
                last = ast.Expression(tree.body.pop().value)
            exec(compile(tree, "<cell>", "exec"), ns)
            if last is not None:
                v = eval(compile(last, "<cell>", "eval"), ns)
                if v is not None:
                    val = repr(v)
    except BaseException as x:
        err = {"name": type(x).__name__, "message": str(x), "traceback": traceback.format_exc()}
    return o.getvalue(), e.getvalue(), val, err
while True:
    try:
        h = inp.readline()
        if not h:
            break
        rid, n = h.split()
        src = inp.read(int(n)).decode("utf-8", "replace")
        if int(rid) <= last:
            continue  # a retried write: already ran
        last = int(rid)
        so, se, val, err = cell(src)
        (so, t1), (se, t2) = cut(so), cut(se)
        if val is not None:
            val = cut(val)[0]
        r = {"id": rid.decode(), "stdout": so, "stderr": se, "value": val, "error": err, "truncated": t1 or t2}
        out.write("\x1eSRK " + json.dumps(r) + "\n")
        out.flush()
    except KeyboardInterrupt:
        continue
`;

/** Result of Kernel.run. An exception in the code is a result (error), not a throw. */
export interface KernelResult {
  stdout: string;
  stderr: string;
  /** repr() of the cell's final expression, like a notebook; null if none. */
  value: string | null;
  error: { name: string; message: string; traceback: string } | null;
  /** stdout/stderr were cut at 1 MiB each. */
  truncated: boolean;
  ok: boolean;
}

export interface KernelOptions {
  python?: string;
  env?: Record<string, string>;
  cwd?: string;
}

/**
 * A warm Python interpreter inside one sandbox, like a notebook kernel.
 * Imports and variables persist between run() calls, so a call costs about
 * one API round trip instead of a fresh process. State is per kernel and per
 * sandbox: never share a kernel between users. Sandrouter sandboxes only.
 */
export class Kernel {
  closed = false;
  private n = 0;
  private offset = 0;
  private buf = "";
  private events?: AsyncGenerator<ProcessEvent>;
  private errTail = "";
  private queue: Promise<unknown> = Promise.resolve();

  readonly pid: string;
  private readonly sbx: Sandbox;

  constructor(sbx: Sandbox, pid: string) {
    this.sbx = sbx;
    this.pid = pid;
  }

  static async start(sbx: Sandbox, opts: KernelOptions = {}): Promise<Kernel> {
    const p = await sbx.startProcess([opts.python ?? "python3", "-u", "-c", KERNEL_DRIVER], { env: opts.env, cwd: opts.cwd, stdin: true });
    return new Kernel(sbx, p.pid);
  }

  /** Runs code; resolves with stdout, stderr, the final expression's repr and any error. Calls run one at a time. */
  run(code: string): Promise<KernelResult> {
    const r = this.queue.then(() => this.runNow(code));
    this.queue = r.catch(() => {});
    return r;
  }

  /** Interrupts the running cell (KeyboardInterrupt); the kernel and its state survive. */
  interrupt(): Promise<void> {
    return this.sbx.kill(this.pid, "INT");
  }

  async close(): Promise<void> {
    if (this.events) {
      void this.events.return(undefined).catch(() => {});
      this.events = undefined;
    }
    if (this.closed) return;
    this.closed = true;
    try {
      await this.sbx.kill(this.pid, "KILL");
    } catch (e) {
      if (!(e instanceof SandrouterError && e.notFound)) throw e;
    }
  }

  async [Symbol.asyncDispose](): Promise<void> {
    await this.close();
  }

  private async runNow(code: string): Promise<KernelResult> {
    if (this.closed) throw new SandrouterError(0, "kernel is closed");
    const id = String(++this.n);
    const data = new TextEncoder().encode(code);
    const head = new TextEncoder().encode(`${id} ${data.length}\n`);
    const msg = new Uint8Array(head.length + data.length);
    msg.set(head);
    msg.set(data, head.length);
    // Resending after a network error is safe: the driver skips an id it ran.
    for (let attempt = 0; ; attempt++) {
      try {
        await this.sbx.writeStdin(this.pid, msg);
        break;
      } catch (e) {
        if (!(e instanceof ConnectionError) || attempt >= 2) throw e;
        await new Promise((r) => setTimeout(r, 100 * (attempt + 1)));
      }
    }
    for (;;) {
      const line = await this.line();
      if (!line.startsWith(KERNEL_MARK)) continue;
      const d = JSON.parse(line.slice(KERNEL_MARK.length));
      if (d.id === id) {
        return { stdout: d.stdout ?? "", stderr: d.stderr ?? "", value: d.value ?? null, error: d.error ?? null, truncated: !!d.truncated, ok: !d.error };
      }
    }
  }

  // One output stream stays open across calls; reopened from the last offset if it drops.
  private async line(): Promise<string> {
    let nl: number;
    while ((nl = this.buf.indexOf("\n")) < 0) {
      if (!this.events) this.events = this.sbx.processOutput(this.pid, { offset: this.offset, follow: true });
      let r: IteratorResult<ProcessEvent>;
      try {
        r = await this.events.next();
      } catch (e) {
        // A dropped stream is reopened; an API error or the client's abort is final.
        if (e instanceof SandrouterError || this.sbx.aborted) throw e;
        r = { done: true, value: undefined };
      }
      if (r.done) {
        this.events = undefined;
        await new Promise((res) => setTimeout(res, 50));
        continue;
      }
      const ev = r.value;
      if (ev.exit !== undefined) {
        this.closed = true;
        this.events = undefined;
        throw new SandrouterError(0, `kernel exited (code ${ev.exit}): ${this.errTail.trim().slice(-500)}`);
      }
      this.offset = ev.offset ?? this.offset;
      if (ev.stream === "stdout") this.buf += ev.data ?? "";
      else if (ev.stream === "stderr") this.errTail = (this.errTail + (ev.data ?? "")).slice(-2000);
    }
    const line = this.buf.slice(0, nl);
    this.buf = this.buf.slice(nl + 1);
    return line;
  }
}

/** One sandbox. Methods call the API with this sandbox's ID. */
export class Sandbox {
  readonly id: string;
  readonly provider: string;
  readonly info: SandboxInfo;
  private readonly client: Sandrouter;

  constructor(client: Sandrouter, info: SandboxInfo) {
    this.client = client;
    this.info = info;
    this.id = info.id;
    this.provider = info.provider;
  }
  /** @internal True once the client's signal has fired. */
  get aborted(): boolean {
    return this.client.aborted;
  }


  /** Runs a program with arguments, e.g. exec(["python3", "-c", "print(1)"]). */
  exec(cmd: string[], opts?: ExecOptions): Promise<ExecResult> {
    return this.client.exec(this.id, cmd, opts);
  }

  /** Runs a shell command line: run("pip list | head"). */
  run(script: string, opts?: ExecOptions): Promise<ExecResult> {
    return this.client.exec(this.id, ["sh", "-c", script], opts);
  }

  readFile(path: string): Promise<Uint8Array> {
    return this.client.readFile(this.id, path);
  }

  async readText(path: string): Promise<string> {
    return new TextDecoder().decode(await this.client.readFile(this.id, path));
  }

  writeFile(path: string, data: Uint8Array | string): Promise<void> {
    return this.client.writeFile(this.id, path, data);
  }

  /** Copies `src` of any size to `path` (see Sandrouter.uploadFile). */
  uploadFile(src: Uint8Array | Blob | AsyncIterable<Uint8Array>, path: string, opts?: LargeFileOptions): Promise<LargeFileResult> {
    return this.client.uploadFile(this.id, src, path, opts);
  }

  /** Copies `path` of any size to `dst` (see Sandrouter.downloadFile). */
  downloadFile(path: string, dst: (chunk: Uint8Array) => unknown, opts?: LargeFileOptions): Promise<LargeFileResult> {
    return this.client.downloadFile(this.id, path, dst, opts);
  }

  delete(): Promise<void> {
    return this.client.delete(this.id);
  }

  /** Runs a command and yields output events as they arrive (then the exit event). */
  execStream(cmd: string[], opts?: ExecOptions): AsyncGenerator<ProcessEvent> {
    return this.client.execStream(this.id, cmd, opts);
  }

  startProcess(cmd: string[], opts?: StartProcessOptions): Promise<ProcessInfo> {
    return this.client.startProcess(this.id, cmd, opts);
  }

  listProcesses(): Promise<ProcessInfo[]> {
    return this.client.listProcesses(this.id);
  }

  getProcess(pid: string): Promise<ProcessInfo> {
    return this.client.getProcess(this.id, pid);
  }

  processOutput(pid: string, opts?: { offset?: number; follow?: boolean }): AsyncGenerator<ProcessEvent> {
    return this.client.processOutput(this.id, pid, opts);
  }

  writeStdin(pid: string, data: string | Uint8Array, eof?: boolean): Promise<void> {
    return this.client.writeStdin(this.id, pid, data, eof);
  }

  /** Starts a warm Python interpreter: `k.run(code)` keeps imports and variables between calls. */
  kernel(opts?: KernelOptions): Promise<Kernel> {
    return Kernel.start(this, opts);
  }

  kill(pid: string, signal?: "TERM" | "KILL" | "INT"): Promise<void> {
    return this.client.kill(this.id, pid, signal);
  }

  /** Copies this sandbox into a new one (see Sandrouter.fork). */
  fork(opts: ForkOptions & { idempotencyKey?: string } = {}): Promise<Sandbox> {
    return this.client.fork(this.id, opts);
  }

  /** Makes `count` copies of this sandbox in one call (see Sandrouter.forkMany). */
  forkMany(count: number, opts: ForkOptions = {}): Promise<ForkManyResult> {
    return this.client.forkMany(this.id, count, opts);
  }

  saveVolume(name: string): Promise<{ name: string; size: number; path: string }> {
    return this.client.saveVolume(this.id, name);
  }

  restoreVolume(name: string): Promise<void> {
    return this.client.restoreVolume(this.id, name);
  }

  openPreview(port: number): Promise<{ url: string; port: number; expiresAt?: string }> {
    return this.client.openPreview(this.id, port);
  }

  closePreviews(): Promise<void> {
    return this.client.closePreviews(this.id);
  }

  /** A link to watch or drive this sandbox's screen; see Sandrouter.openLiveView. */
  openLiveView(opts: LiveViewOptions = {}): Promise<LiveView> {
    return this.client.openLiveView(this.id, opts);
  }

  /** An API key that reaches only this sandbox; see Sandrouter.createScopedKey. */
  createScopedKey(opts: ScopedKeyOptions = {}): Promise<ScopedKey> {
    return this.client.createScopedKey(this.id, opts);
  }

  /** The active keys limited to this sandbox; see Sandrouter.listScopedKeys. */
  listScopedKeys(): Promise<ScopedKeyInfo[]> {
    return this.client.listScopedKeys(this.id);
  }

  /** Revokes a key limited to this sandbox; see Sandrouter.revokeScopedKey. */
  revokeScopedKey(keyId: string): Promise<void> {
    return this.client.revokeScopedKey(this.id, keyId);
  }

  /** Turns this sandbox into an always-on app; see Sandrouter.publish. */
  publish(opts: PublishOptions): Promise<HostedApp> {
    return this.client.publish(this.id, opts);
  }

  /** Calls an HTTP server on `port` inside this sandbox; returns its response as-is. */
  fetchPort(port: number, path?: string, init?: { method?: string; body?: string | Uint8Array; headers?: Record<string, string> }): Promise<Response> {
    return this.client.fetchPort(this.id, port, path, init);
  }

  setTtl(ttlSec: number): Promise<SandboxInfo> {
    return this.client.setTtl(this.id, ttlSec);
  }

  /** See Sandrouter.pause. */
  pause(): Promise<SandboxInfo> {
    return this.client.pause(this.id);
  }

  /** See Sandrouter.resume. */
  resume(): Promise<SandboxInfo> {
    return this.client.resume(this.id);
  }

  /** See Sandrouter.waitState. */
  waitState(state: string, timeoutMs?: number): Promise<SandboxInfo> {
    return this.client.waitState(this.id, state, timeoutMs);
  }

  listFiles(path: string): Promise<FileEntry[]> {
    return this.client.listFiles(this.id, path);
  }

  deleteFile(path: string, recursive?: boolean): Promise<void> {
    return this.client.deleteFile(this.id, path, recursive);
  }

  mkdir(path: string): Promise<void> {
    return this.client.mkdir(this.id, path);
  }

  downloadArchive(path: string): Promise<Uint8Array> {
    return this.client.downloadArchive(this.id, path);
  }

  uploadArchive(path: string, tgz: Uint8Array): Promise<{ bytes: number; entries: number }> {
    return this.client.uploadArchive(this.id, path, tgz);
  }

  /** `await using sbx = await sr.create()` deletes the sandbox at scope exit. */
  async [Symbol.asyncDispose](): Promise<void> {
    await this.delete().catch(() => {});
  }
}

/** Parses an NDJSON response body into events, line by line, as bytes arrive. */
async function* ndjson(resp: Response): AsyncGenerator<ProcessEvent> {
  if (!resp.body) return;
  const reader = resp.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (value) buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (line) yield JSON.parse(line) as ProcessEvent;
    }
    if (done) break;
  }
  const rest = (buf + dec.decode()).trim();
  if (rest) yield JSON.parse(rest) as ProcessEvent;
}

function errMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

// AbortSignal.any (Node 20.3+, Workers, Deno, browsers since 2023) needs no
// cleanup. The fallback links by hand; its unlink, called once the headers are
// in, removes the listener from the long-lived signal so listeners don't pile
// up. (There, an abort after the headers no longer cancels the body read.)
function anySignal(a: AbortSignal, b: AbortSignal): [AbortSignal, (() => void) | undefined] {
  const any = (AbortSignal as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (any) return [any([a, b]), undefined];
  const ctl = new AbortController();
  const onA = () => ctl.abort(a.reason);
  const onB = () => ctl.abort(b.reason);
  a.addEventListener("abort", onA, { once: true });
  b.addEventListener("abort", onB, { once: true });
  return [ctl.signal, () => (a.removeEventListener("abort", onA), b.removeEventListener("abort", onB))];
}

function abortError(): Error {
  const e = new Error("This operation was aborted");
  e.name = "AbortError";
  return e;
}

/** Options for uploadFile / downloadFile. */
export interface LargeFileOptions {
  /**
   * Part size in MiB, 1..1024. Default 32, or 8 on Cloudflare Workers and Vercel
   * Edge (128 MB per isolate). Files up to one part take a single request.
   */
  partMiB?: number;
  /** Parts moved at once (default 4); memory stays near (concurrency + 1) * partMiB. */
  concurrency?: number;
}

/** Size and sha256 (hex, computed in the sandbox) of the whole file moved. */
export interface LargeFileResult {
  bytes: number;
  sha256: string;
}

// Cloudflare Workers and Vercel Edge cap an isolate at 128 MB, so the
// 32 MiB default (about 160 MiB held at concurrency 4) would not fit there.
function edgeIsolate(): boolean {
  const g = globalThis as { EdgeRuntime?: unknown; navigator?: { userAgent?: unknown } };
  return typeof g.EdgeRuntime === "string" || g.navigator?.userAgent === "Cloudflare-Workers";
}

function largeOpts(o: LargeFileOptions): [number, number] {
  const part = o.partMiB ?? (edgeIsolate() ? 8 : 32);
  const conc = o.concurrency ?? 4;
  if (!Number.isInteger(part) || part < 1 || part > MAX_FILE_BYTES / (1 << 20)) throw new RangeError("partMiB must be an integer 1..1024");
  if (!Number.isInteger(conc) || conc < 1) throw new RangeError("concurrency must be an integer >= 1");
  return [part * (1 << 20), conc];
}

// chunker returns a function giving the next `size` bytes of src (shorter at
// the end, empty when done), reading only what it needs.
function chunker(src: Uint8Array | Blob | AsyncIterable<Uint8Array>, size: number): () => Promise<Uint8Array> {
  if (src instanceof Uint8Array) {
    let off = 0;
    return async () => {
      const b = src.subarray(off, off + size);
      off += b.length;
      return b;
    };
  }
  if (typeof Blob !== "undefined" && src instanceof Blob) {
    let off = 0;
    return async () => {
      const b = new Uint8Array(await src.slice(off, off + size).arrayBuffer());
      off += b.length;
      return b;
    };
  }
  const it = (src as AsyncIterable<Uint8Array>)[Symbol.asyncIterator]();
  let rest = new Uint8Array(0);
  let done = false;
  return async () => {
    const pieces: Uint8Array[] = rest.length ? [rest] : [];
    let have = rest.length;
    while (have < size && !done) {
      const r = await it.next();
      if (r.done) done = true;
      else if (r.value.length) {
        pieces.push(r.value);
        have += r.value.length;
      }
    }
    const all = new Uint8Array(have);
    let o = 0;
    for (const p of pieces) {
      all.set(p, o);
      o += p.length;
    }
    rest = all.subarray(Math.min(size, have));
    return all.subarray(0, Math.min(size, have));
  };
}

async function sha256Hex(b: Uint8Array): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", b as Uint8Array<ArrayBuffer>));
  return Array.from(d, (x) => x.toString(16).padStart(2, "0")).join("");
}

// sumsOf parses `sha256sum < file` lines ("<hex>  -").
function sumsOf(out: string): string[] {
  return out.trim().split("\n").map((l) => l.trim().split(/\s+/)[0] ?? "").filter((x) => x);
}

function randomTag(): string {
  return randomKey().replace(/[^a-z0-9]/gi, "").slice(0, 12);
}

function randomKey(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c?.randomUUID) return c.randomUUID();
  return Date.now().toString(36) + "-" + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

function enc(id: string): string {
  return encodeURIComponent(id);
}

function filesPath(id: string, path: string): string {
  return `/v1/sandboxes/${enc(id)}/files?path=${encodeURIComponent(path)}`;
}

// ---------------------------------------------------------------------------
// Agent framework integrations. Nothing here imports a framework: tools are
// plain specs (JSON Schema parameters, execute returns text), and the adapters
// take the framework's own `tool` / `jsonSchema` functions as arguments.

/** Tool output sent back to the model is cut at this many UTF-8 bytes. */
export const TOOL_OUTPUT_LIMIT = 16 * 1024;

/** A framework-agnostic tool: JSON Schema parameters, execute returns text for the model. */
export interface ToolSpec {
  name: string;
  description: string;
  /** JSON Schema (type "object"; every property required, no extras, so strict modes accept it). */
  parameters: { type: "object"; properties: Record<string, unknown>; required: string[]; additionalProperties: false };
  /** Never throws: errors come back as text the model can read. */
  execute(args: { code: string } | string): Promise<string>;
}

/** The tools from sandrouterTools(): an array of specs plus close(). */
export type SandrouterTools = ToolSpec[] & {
  /** Deletes the Python sandbox, if one was made. Safe to call more than once; a later call makes a new one. */
  close(): Promise<void>;
  [Symbol.asyncDispose](): Promise<void>;
};

export interface SandrouterToolsOptions {
  /** Options for the sandbox run_python creates on first use. Default: Sandrouter defaults (no network, 15 min). */
  sandbox?: CreateOptions;
  /** run_python keeps a warm interpreter (variables and imports persist between calls). Default true; false runs `python3 -c` each time. */
  kernel?: boolean;
  /** Time limit per run_javascript call in ms (default 5000, at most 10000). */
  jsTimeoutMs?: number;
  /** Time limit per run_python call in seconds (default 60). */
  pythonTimeoutSec?: number;
}

const codeParams = (what: string): ToolSpec["parameters"] => ({
  type: "object",
  properties: { code: { type: "string", description: what } },
  required: ["code"],
  additionalProperties: false,
});

/** Formats a run for a model: stdout, then stderr and a non-zero exit code if any, cut at TOOL_OUTPUT_LIMIT. */
export function formatToolOutput(r: { stdout?: string; stderr?: string; exitCode?: number; timedOut?: boolean }): string {
  const parts: string[] = [];
  if (r.stdout) parts.push(r.stdout.replace(/\n$/, ""));
  if (r.stderr) parts.push("stderr:\n" + r.stderr.replace(/\n$/, ""));
  if (r.timedOut) parts.push("timed out");
  if (r.exitCode) parts.push(`exit code: ${r.exitCode}`);
  return truncateUtf8(parts.length ? parts.join("\n") : "(no output)", TOOL_OUTPUT_LIMIT);
}

function truncateUtf8(s: string, max: number): string {
  const b = new TextEncoder().encode(s);
  if (b.length <= max) return s;
  const head = new TextDecoder().decode(b.subarray(0, max)).replace(/�$/, "");
  return `${head}\n[output truncated: ${b.length} bytes, showing the first ${max}]`;
}

function codeArg(args: { code: string } | string): string {
  const a = typeof args === "string" ? (JSON.parse(args) as { code?: unknown }) : args;
  if (typeof a?.code !== "string") throw new Error("missing string argument: code");
  return a.code;
}

function errText(e: unknown): string {
  return `error: ${e instanceof Error ? e.message : String(e)}`;
}

/**
 * Code-execution tools for an AI agent: `run_javascript` (a fresh isolated
 * run per call, nothing to clean up) and `run_python` (one sandbox, made on
 * first use and reused; a warm interpreter keeps variables between calls).
 * Call close() when the agent is done, or `await using tools = sandrouterTools()`.
 * Give each user or task its own tools: run_python state is shared by every call.
 */
export function sandrouterTools(client?: Sandrouter, opts: SandrouterToolsOptions = {}): SandrouterTools {
  const sr = client ?? new Sandrouter();
  const useKernel = opts.kernel ?? true;
  let sbx: Promise<Sandbox> | undefined;
  let kernel: Promise<Kernel | null> | undefined; // null: kernels not supported here, use exec

  const sandbox = (): Promise<Sandbox> => {
    if (!sbx) {
      const p = (sbx = sr.create(opts.sandbox ?? {}));
      p.catch(() => sbx === p && (sbx = undefined)); // retry the create on the next call
    }
    return sbx;
  };
  const getKernel = (s: Sandbox): Promise<Kernel | null> => {
    if (!kernel) {
      // Sandboxes on other providers have no background processes (501): run python3 -c instead.
      const p = (kernel = s.kernel().catch((e) => (e instanceof SandrouterError && e.status === 501 ? null : Promise.reject(e))));
      p.catch(() => kernel === p && (kernel = undefined));
    }
    return kernel;
  };

  const runPython = async (code: string): Promise<string> => {
    const timeoutSec = opts.pythonTimeoutSec ?? 60;
    const s = await sandbox();
    const k = useKernel ? await getKernel(s) : null;
    if (!k) {
      const r = await s.exec(["python3", "-c", code], { timeoutSec });
      return formatToolOutput({ ...r, stderr: r.error ? `${r.stderr}${r.stderr ? "\n" : ""}${r.error}` : r.stderr });
    }
    const timer = setTimeout(() => void k.interrupt().catch(() => {}), timeoutSec * 1000);
    try {
      const r = await k.run(code);
      const value = r.value !== null ? r.value : "";
      const stdout = r.stdout + (value && r.stdout && !r.stdout.endsWith("\n") ? "\n" : "") + value;
      const stderr = r.stderr + (r.error ? (r.stderr && !r.stderr.endsWith("\n") ? "\n" : "") + r.error.traceback : "");
      return formatToolOutput({ stdout, stderr, exitCode: r.error ? 1 : 0 });
    } catch (e) {
      if (k.closed) {
        kernel = undefined; // the interpreter died (e.g. os._exit, out of memory); the next call starts a new one
        return errText(e) + "\n(the Python interpreter restarted: variables and imports from earlier calls are gone)";
      }
      throw e;
    } finally {
      clearTimeout(timer);
    }
  };

  const specs: ToolSpec[] = [
    {
      name: "run_javascript",
      description:
        "Run JavaScript in a fresh isolated environment and return its output (console output and the value of the final expression). " +
        "No network, no files, no packages, nothing kept between calls; at most 10 seconds. Use it for calculations and data transformations.",
      parameters: codeParams("JavaScript source to run"),
      async execute(args) {
        try {
          const r = await sr.runCode(codeArg(args), opts.jsTimeoutMs !== undefined ? { timeoutMs: opts.jsTimeoutMs } : {});
          return formatToolOutput(r);
        } catch (e) {
          return errText(e);
        }
      },
    },
    {
      name: "run_python",
      description:
        "Run Python 3 code in an isolated sandbox and return stdout, stderr and the value of the final expression. " +
        "Variables, imports and files persist between calls (like a notebook). No network unless configured. Print what you need to see.",
      parameters: codeParams("Python source to run"),
      async execute(args) {
        try {
          return await runPython(codeArg(args));
        } catch (e) {
          return errText(e);
        }
      },
    },
  ];

  const close = async (): Promise<void> => {
    const [s, k] = [sbx, kernel];
    sbx = undefined;
    kernel = undefined;
    const kk = await k?.catch(() => null);
    await kk?.close().catch(() => {});
    const ss = await s?.catch(() => undefined);
    await ss?.delete().catch(() => {});
  };
  return Object.assign(specs, { close, [Symbol.asyncDispose]: close });
}

/**
 * Vercel AI SDK tools, keyed by name: `tools: toVercelAITools({ tool, jsonSchema }, sandrouterTools())`
 * with `tool` and `jsonSchema` imported from "ai". Sets both `inputSchema` (ai 5+) and `parameters` (ai 4).
 */
export function toVercelAITools<T>(ai: { tool: (def: never) => T; jsonSchema: (schema: never) => unknown }, specs: readonly ToolSpec[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const s of specs) {
    const schema = ai.jsonSchema(s.parameters as never);
    out[s.name] = ai.tool({ description: s.description, inputSchema: schema, parameters: schema, execute: (args: { code: string }) => s.execute(args) } as never);
  }
  return out;
}

/**
 * OpenAI Agents SDK (JS) tools: `tools: toOpenAIAgentsTools({ tool }, sandrouterTools())`
 * with `tool` imported from "@openai/agents". The JSON Schemas are strict-mode compatible.
 */
export function toOpenAIAgentsTools<T>(agents: { tool: (def: never) => T }, specs: readonly ToolSpec[]): T[] {
  return specs.map((s) =>
    agents.tool({ name: s.name, description: s.description, parameters: s.parameters, strict: true, execute: (args: { code: string } | string) => s.execute(args) } as never),
  );
}

// ---------------------------------------------------------------------------
// Desktop sandboxes (experimental): a Linux desktop an agent can see and drive,
// and a person can open in a browser. Same behaviour as the Python SDK's
// sandrouter.desktop and the MCP desktop tools.

/** The public third-party desktop image (XFCE, Firefox, Chromium, TigerVNC, noVNC). */
export const DESKTOP_IMAGE = "consol/debian-xfce-vnc@sha256:72f53a2a809fdfc362f1127c9bad23d18e6e240eec894d405d0823f95ac54f45"; // pinned by digest (Rook, #1427)
const DESKTOP_VIEWER_PORT = 6901;
const DESKTOP_HELPER_PATH = "/tmp/.qsdesk.py";
// The image's own start script (our runtime doesn't run entrypoints). Ready =
// noVNC listens, the panel runs and the background is painted. $1 password, $2 resolution.
// Then (once per sandbox) the live-view endpoints of POST /v1/sandboxes/{id}/liveview:
// port 6902 is a second noVNC on the same display whose VNC login is a random
// view-only password (TigerVNC's passwd file: line 1 control, line 2 view-only),
// so the server drops its input; its "/" opens the client. 6901 keeps the
// stock page: the control password stays out of it while 6901 is still a
// public preview (Rook, #3167).
const DESKTOP_START =
  "if ! pgrep -x Xtigervnc >/dev/null; then " +
  "export HOME=/headless VNC_PW=\"$1\" VNC_RESOLUTION=\"$2\"; " +
  "nohup /dockerstartup/vnc_startup.sh --wait >/tmp/desktop.log 2>&1 & " +
  "ok=; for i in $(seq 1 600); do " +
  "(exec 3<>/dev/tcp/127.0.0.1/6901) 2>/dev/null && pgrep -x xfce4-panel >/dev/null && " +
  "DISPLAY=:1 XAUTHORITY=/headless/.Xauthority xprop -root _XROOTPMAP_ID 2>/dev/null | grep -q 'pixmap id' && { ok=1; break; }; " +
  "sleep 0.1; done; [ -n \"$ok\" ] || { tail -20 /tmp/desktop.log; exit 1; }; fi; " +
  "(exec 3<>/dev/tcp/127.0.0.1/6902) 2>/dev/null && exit 0; " +
  "f=; for i in $(seq 1 100); do f=$(ps -C Xtigervnc -o args= | grep -o -- '-PasswordFile [^ ]*' | head -1 | cut -d' ' -f2); [ -s \"$f\" ] && break; sleep 0.1; done; " +
  "[ -s \"$f\" ] || { echo 'live view: no VNC password file'; exit 1; }; " +
  "v=$(head -c 512 /dev/urandom | tr -dc A-Za-z0-9 | head -c 8); " +
  "{ head -c 8 \"$f\"; printf '%s\\n' \"$v\" | vncpasswd -f; } >\"$f.qs\" && chmod 600 \"$f.qs\" && mv -f \"$f.qs\" \"$f\" || exit 1; " +
  "w=/tmp/.qsview; rm -rf \"$w\"; mkdir -p \"$w\"; " +
  "for e in /headless/noVNC/*; do [ \"${e##*/}\" = index.html ] || ln -s \"$e\" \"$w/\"; done; " +
  "p='<!doctype html><meta charset=\"utf-8\"><title>Desktop</title><script>location.replace(\"vnc.html#autoconnect=true&resize=scale&reconnect=true%s\")</script>\\n'; " +
  "printf \"$p\" \"&view_only=true&password=$v\" >\"$w/index.html\"; " +
  "HOME=/headless nohup /headless/noVNC/utils/novnc_proxy --vnc localhost:5901 --listen 6902 --web \"$w\" >/tmp/liveview.log 2>&1 & " +
  "for i in $(seq 1 100); do (exec 3<>/dev/tcp/127.0.0.1/6902) 2>/dev/null && exit 0; sleep 0.1; done; " +
  "tail -5 /tmp/liveview.log; exit 1";
const DESKTOP_HELPER_ENV = ["env", "HOME=/headless", "XAUTHORITY=/headless/.Xauthority", "DISPLAY=:1", "python3", DESKTOP_HELPER_PATH];

// 8 characters: VNC auth (RFB DES) uses only the first 8 bytes (Rook, #1427).
function desktopPassword(): string {
  const b = new Uint8Array(6);
  globalThis.crypto.getRandomValues(b);
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export interface DesktopOptions extends Omit<CreateOptions, "image" | "template"> {
  /** Screen size, e.g. "1280x800" (default). */
  resolution?: string;
}

/**
 * A desktop running in a sandbox. Desktop.create(client) makes one:
 *
 *     const d = await Desktop.create(sr, { ttlSec: 600 });
 *     console.log(await d.viewerUrl());        // any browser (noVNC)
 *     await d.click(60, 14); await d.type("hello"); await d.key("Return");
 *     const png = await d.screenshot();        // PNG bytes
 *     await d.delete();
 *
 * Control runs inside the sandbox: a small helper (ctypes on the image's
 * libX11/libXtst) is uploaded and called through exec. Experimental.
 */
export class Desktop {
  readonly sandbox: Sandbox;
  readonly password: string;
  readonly resolution: string;
  private preview?: string;

  /**
   * Attaches to a desktop sandbox. To reuse a running desktop, pass its
   * original password: start() leaves a running desktop alone, so a new
   * password would not match.
   */
  constructor(sandbox: Sandbox, password = "", resolution = "1280x800") {
    if (!/^\d{3,4}x\d{3,4}$/.test(resolution)) throw new RangeError('resolution must look like "1280x800"');
    this.sandbox = sandbox;
    this.password = password || desktopPassword();
    this.resolution = resolution;
  }

  /** Creates a sandbox from DESKTOP_IMAGE and starts the desktop; deletes the sandbox if the start fails. */
  static async create(client: Sandrouter, opts: DesktopOptions = {}): Promise<Desktop> {
    const { resolution, ...create } = opts;
    const sbx = await client.create({ ...create, image: DESKTOP_IMAGE });
    try {
      const d = new Desktop(sbx, "", resolution ?? "1280x800");
      await d.start();
      return d;
    } catch (e) {
      await sbx.delete().catch(() => undefined);
      throw e;
    }
  }

  /** Uploads the control helper and starts the desktop (idempotent). */
  async start(): Promise<void> {
    await this.sandbox.writeFile(DESKTOP_HELPER_PATH, DESKTOP_HELPER);
    const r = await this.sandbox.exec(["bash", "-c", DESKTOP_START, "start", this.password, this.resolution], { timeoutSec: 60 });
    if (r.exitCode !== 0) throw new Error("desktop did not start: " + (r.stdout + r.stderr).slice(-500));
  }

  private async helper(...args: string[]): Promise<string> {
    const r = await this.sandbox.exec([...DESKTOP_HELPER_ENV, ...args]);
    if (r.exitCode !== 0) throw new Error("desktop " + args[0] + ": " + (r.stderr || r.stdout).trim().slice(-300));
    return r.stdout;
  }

  /** The whole screen as PNG bytes. */
  async screenshot(): Promise<Uint8Array> {
    await this.helper("screenshot", "/tmp/.qsdesk.png");
    return this.sandbox.readFile("/tmp/.qsdesk.png");
  }

  async size(): Promise<{ width: number; height: number }> {
    const [w, h] = (await this.helper("size")).trim().split(/\s+/).map(Number);
    return { width: w, height: h };
  }

  async move(x: number, y: number): Promise<void> {
    await this.helper("move", String(Math.trunc(x)), String(Math.trunc(y)));
  }

  /** Clicks at (x, y). button: 1 left, 2 middle, 3 right, 4/5 wheel. */
  async click(x: number, y: number, button = 1): Promise<void> {
    await this.helper("click", String(Math.trunc(x)), String(Math.trunc(y)), String(Math.trunc(button)));
  }

  async doubleClick(x: number, y: number): Promise<void> {
    await this.helper("dclick", String(Math.trunc(x)), String(Math.trunc(y)));
  }

  /** Types text on a US layout (letters, digits, common punctuation, newline). */
  async type(text: string): Promise<void> {
    await this.helper("type", text);
  }

  /** Presses a key or combination by X keysym names: "Return", "ctrl+c", "alt+F4". */
  async key(combo: string): Promise<void> {
    await this.helper("key", combo);
  }

  /**
   * A browser URL for the desktop (noVNC). The password is in the fragment,
   * which browsers never send to a server. Anyone with the URL can see and
   * drive the desktop until the sandbox is deleted or its previews revoked
   * (VNC auth uses 8 characters, about 48 bits): share it like a password.
   */
  async viewerUrl(): Promise<string> {
    if (this.preview === undefined) this.preview = (await this.sandbox.openPreview(DESKTOP_VIEWER_PORT)).url.replace(/\/+$/, "");
    return this.preview + "/vnc.html#autoconnect=true&resize=scale&password=" + encodeURIComponent(this.password);
  }

  delete(): Promise<void> {
    return this.sandbox.delete();
  }
}

const DESKTOP_HELPER = `#!/usr/bin/env python3
"""qsdesk: drive the X display inside a desktop sandbox (screenshot, mouse, keyboard).
Pure Python + ctypes (libX11, libXtst), no packages. Usage:
  qsdesk.py screenshot OUT.png | move X Y | click X Y [button] | dclick X Y | type TEXT | key NAME[+NAME..] | size
"""
import ctypes, ctypes.util, os, struct, sys, zlib

x11 = ctypes.CDLL("libX11.so.6")
xtst = ctypes.CDLL("libXtst.so.6")
x11.XOpenDisplay.restype = ctypes.c_void_p
x11.XOpenDisplay.argtypes = [ctypes.c_char_p]
x11.XDefaultRootWindow.restype = ctypes.c_ulong
x11.XDefaultRootWindow.argtypes = [ctypes.c_void_p]
x11.XStringToKeysym.restype = ctypes.c_ulong
x11.XStringToKeysym.argtypes = [ctypes.c_char_p]
x11.XKeysymToKeycode.restype = ctypes.c_ubyte
x11.XKeysymToKeycode.argtypes = [ctypes.c_void_p, ctypes.c_ulong]
x11.XkbKeycodeToKeysym.restype = ctypes.c_ulong
x11.XkbKeycodeToKeysym.argtypes = [ctypes.c_void_p, ctypes.c_ubyte, ctypes.c_int, ctypes.c_int]
x11.XFlush.argtypes = [ctypes.c_void_p]
x11.XGetImage.restype = ctypes.c_void_p
x11.XGetImage.argtypes = [ctypes.c_void_p, ctypes.c_ulong, ctypes.c_int, ctypes.c_int, ctypes.c_uint, ctypes.c_uint, ctypes.c_ulong, ctypes.c_int]
x11.XDisplayWidth.argtypes = x11.XDisplayHeight.argtypes = [ctypes.c_void_p, ctypes.c_int]
xtst.XTestFakeMotionEvent.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeButtonEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]
xtst.XTestFakeKeyEvent.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_int, ctypes.c_ulong]

class XImage(ctypes.Structure):
    _fields_ = [("width", ctypes.c_int), ("height", ctypes.c_int), ("xoffset", ctypes.c_int), ("format", ctypes.c_int),
                ("data", ctypes.POINTER(ctypes.c_ubyte)), ("byte_order", ctypes.c_int), ("bitmap_unit", ctypes.c_int),
                ("bitmap_bit_order", ctypes.c_int), ("bitmap_pad", ctypes.c_int), ("depth", ctypes.c_int),
                ("bytes_per_line", ctypes.c_int), ("bits_per_pixel", ctypes.c_int)]

d = x11.XOpenDisplay(os.environ.get("DISPLAY", ":1").encode())
if not d:
    sys.exit("qsdesk: cannot open display " + os.environ.get("DISPLAY", ":1"))
root = x11.XDefaultRootWindow(d)
W, H = x11.XDisplayWidth(d, 0), x11.XDisplayHeight(d, 0)

def screenshot(out):
    p = x11.XGetImage(d, root, 0, 0, W, H, 0xFFFFFFFF, 2)  # ZPixmap
    img = ctypes.cast(p, ctypes.POINTER(XImage)).contents
    bpl, buf = img.bytes_per_line, ctypes.string_at(img.data, img.bytes_per_line * H)
    rows = bytearray()
    for y in range(H):
        row = buf[y * bpl:y * bpl + W * 4]
        rows.append(0)
        # BGRX -> RGB
        rgb = bytearray(W * 3)
        rgb[0::3], rgb[1::3], rgb[2::3] = row[2::4], row[1::4], row[0::4]
        rows += rgb
    def chunk(t, b):
        return struct.pack(">I", len(b)) + t + b + struct.pack(">I", zlib.crc32(t + b) & 0xFFFFFFFF)
    png = b"\\x89PNG\\r\\n\\x1a\\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", W, H, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(rows), 3)) + chunk(b"IEND", b"")
    open(out, "wb").write(png)

def move(x, y):
    xtst.XTestFakeMotionEvent(d, -1, int(x), int(y), 0)

def click(x, y, button=1, n=1):
    move(x, y)
    for _ in range(n):
        xtst.XTestFakeButtonEvent(d, int(button), 1, 0)
        xtst.XTestFakeButtonEvent(d, int(button), 0, 0)

SPECIAL = {" ": "space", "\\n": "Return", "\\t": "Tab", ".": "period", ",": "comma", "/": "slash", "-": "minus", ":": "colon",
           "=": "equal", "_": "underscore", "'": "apostrophe", '"': "quotedbl", "?": "question", "!": "exclam", "@": "at",
           "(": "parenleft", ")": "parenright", ";": "semicolon", "&": "ampersand", "+": "plus", "*": "asterisk", "#": "numbersign",
           "$": "dollar", "%": "percent", "^": "asciicircum", "~": "asciitilde", "\`": "grave", "<": "less", ">": "greater",
           "|": "bar", "{": "braceleft", "}": "braceright", "[": "bracketleft", "]": "bracketright", "\\\\": "backslash"}

# Common names for keys whose X keysym is different ("ctrl" is Control_L in
# X), matched case-insensitively; any other part is used as an X keysym name.
# Our own docs say "ctrl+c", and X has no keysym named "ctrl" (Yarrow, Dec 11).
KEY_ALIASES = {"ctrl": "Control_L", "control": "Control_L", "alt": "Alt_L", "option": "Alt_L",
               "shift": "Shift_L", "super": "Super_L", "win": "Super_L", "cmd": "Super_L", "meta": "Super_L",
               "enter": "Return", "return": "Return", "esc": "Escape", "escape": "Escape", "tab": "Tab",
               "backspace": "BackSpace", "del": "Delete", "delete": "Delete", "insert": "Insert", "space": "space",
               "up": "Up", "down": "Down", "left": "Left", "right": "Right", "home": "Home", "end": "End",
               "pageup": "Prior", "pgup": "Prior", "pagedown": "Next", "pgdn": "Next"}

def keysym_name(part):
    return KEY_ALIASES.get(part.lower(), part)

def keycode(name):
    ks = x11.XStringToKeysym(name.encode())
    kc = x11.XKeysymToKeycode(d, ks) if ks else 0
    if not kc:
        raise SystemExit("qsdesk: no key for %r (use X keysym names such as Return, F4, Control_L, or ctrl/alt/shift/super)" % name)
    return kc

def key(combo):
    codes = [keycode(keysym_name(k)) for k in combo.split("+")]
    for c in codes:
        xtst.XTestFakeKeyEvent(d, c, 1, 0)
    for c in reversed(codes):
        xtst.XTestFakeKeyEvent(d, c, 0, 0)

def type_text(text):
    # Shift comes from the key map, not a fixed list: a character is typed
    # with Shift when its keysym sits on the key's second level ($ is
    # Shift+4 on US). Unknown characters fail loudly; before, "$" and ">"
    # had no keysym and were silently dropped (e2e computer_use, Dec 10).
    shift = keycode("Shift_L")
    for ch in text:
        ks = x11.XStringToKeysym(SPECIAL.get(ch, ch).encode())
        c = x11.XKeysymToKeycode(d, ks) if ks else 0
        if not c:
            raise SystemExit("qsdesk: no key for %r" % ch)
        up = x11.XkbKeycodeToKeysym(d, c, 0, 0) != ks and x11.XkbKeycodeToKeysym(d, c, 0, 1) == ks
        if up:
            xtst.XTestFakeKeyEvent(d, shift, 1, 0)
        xtst.XTestFakeKeyEvent(d, c, 1, 0)
        xtst.XTestFakeKeyEvent(d, c, 0, 0)
        if up:
            xtst.XTestFakeKeyEvent(d, shift, 0, 0)

cmd, args = sys.argv[1], sys.argv[2:]
if cmd == "screenshot": screenshot(args[0])
elif cmd == "move": move(*args)
elif cmd == "click": click(args[0], args[1], int(args[2]) if len(args) > 2 else 1)
elif cmd == "dclick": click(args[0], args[1], 1, 2)
elif cmd == "type": type_text(" ".join(args))
elif cmd == "key": key(args[0])
elif cmd == "size": print(W, H)
else: sys.exit(__doc__)
x11.XFlush(d)
`;
