// E2B-compatible interface on Sandrouter: change one import, keep your code.
//
//   import { Sandbox } from "e2b"                       ->  import { Sandbox } from "sandrouter/e2b"
//   import { Sandbox } from "@e2b/code-interpreter"     ->  import { CodeInterpreter as Sandbox } from "sandrouter/e2b"
//
// Modelled on the public API of the E2B JS SDK (e2b 2.x and
// @e2b/code-interpreter 2.x). This is our own implementation of that
// interface on top of the Sandrouter client; it does not use E2B code. Same
// mapping and differences as the Python one (libs/python/sandrouter/sandrouter/e2b.py).
//
// API key: E2B_API_KEY is NOT read. Your E2B key is not a Sandrouter key.
// Pass { apiKey: "sr_live_..." } or set SANDROUTER_API_KEY.
//
// What maps to what (E2B call -> Sandrouter call):
//   Sandbox.create(template, { timeoutMs, envs, metadata }) -> Sandrouter.create({ image, ttlSec, env, labels })
//   Sandbox.connect(id)               -> Sandrouter.sandbox(id) after a get (+ resume and waitState if it is paused)
//   sandbox.pause() / Sandbox.pause(id) / betaPause -> Sandrouter.pause(id) + waitState(id, "paused")
//   sandbox.kill() / Sandbox.kill(id) -> Sandrouter.delete(id)
//   sandbox.setTimeout(ms)            -> Sandbox.setTtl(sec)
//   sandbox.getInfo() / isRunning()   -> Sandrouter.get(id)
//   sandbox.getHostAsync(port)        -> host of Sandbox.openPreview(port).url (E2B's getHost is synchronous; ours cannot be)
//   sandbox.commands.run(cmd)         -> Sandbox.exec(["bash", "-l", "-c", cmd]) (execStream with onStdout/onStderr)
//   commands.run(cmd, { background }) -> Sandbox.startProcess + processOutput
//   sandbox.files.*                   -> readFile / writeFile / uploadFile / listFiles / mkdir / deleteFile / exec
//   CodeInterpreter.runCode(code)     -> Sandbox.kernel().run(code) (one warm Python process per context)
//
// Differences you should know about:
//   - Network: no internet by default (E2B defaults to on). allowInternetAccess:
//     true gives full internet (network.internet); network: { allowOut: [...] }
//     with hosts from PACKAGE_REGISTRIES gives an allowlist instead.
//   - template: undefined, "base", "code-interpreter-v1" use our default image;
//     any other value is sent as a Sandrouter image name.
//   - runCode: Python only; results carry .text (repr of the last expression),
//     no rich formats. onStdout/onStderr/onResult/onError fire after the cell ends.
//   - Process ids are numbers here as in E2B (Sandrouter's "p7" is 7). `user` is ignored.
//   - Streaming, background commands and runCode need a Sandrouter-hosted
//     sandbox (provider "auto" with credit, or "quicksand").
//   - Pause: only sandboxes created with Sandbox.create({ pausable: true }) can
//     be paused (E2B sandboxes all can). pausable sandboxes start slower (no
//     warm pool) and can't have network. lifecycle (pause at timeout) and
//     auto-resume on traffic are not supported: pause and connect explicitly.
// Unsupported calls throw UnsupportedError naming the Sandrouter alternative;
// sandbox.sandrouter is the underlying Sandrouter Sandbox for anything else.

import * as sr from "./index.js";

const DEFAULT_TIMEOUT_MS = 300_000; // E2B's default sandbox lifetime
const CMD_TIMEOUT_MS = 60_000; // E2B's default command timeout
const MAX_EXEC_SEC = 1800; // Sandrouter's longest exec; E2B timeoutMs 0 ("no limit") maps here
const DEFAULT_TEMPLATES = new Set(["", "base", "code-interpreter-v1", "code-interpreter"]);
const BIG_FILE = 32 << 20; // above this, files.write uses uploadFile (parts)

// errors (E2B names and hierarchy)

/** Base error. `status` is the HTTP status of the API response, if any. */
export class SandboxError extends Error {
  override name = "SandboxError";
  readonly status?: number;
  constructor(message: string, opts: { status?: number; cause?: unknown } = {}) {
    super(message, opts.cause === undefined ? undefined : { cause: opts.cause });
    this.status = opts.status;
  }
}
export class TimeoutError extends SandboxError {
  override name = "TimeoutError";
}
export class InvalidArgumentError extends SandboxError {
  override name = "InvalidArgumentError";
}
export class NotEnoughSpaceError extends SandboxError {
  override name = "NotEnoughSpaceError";
}
export class NotFoundError extends SandboxError {
  override name = "NotFoundError";
}
export class FileNotFoundError extends NotFoundError {
  override name = "FileNotFoundError";
}
export class SandboxNotFoundError extends NotFoundError {
  override name = "SandboxNotFoundError";
}
export class AuthenticationError extends SandboxError {
  override name = "AuthenticationError";
}
export class RateLimitError extends SandboxError {
  override name = "RateLimitError";
}
export class TemplateError extends SandboxError {
  override name = "TemplateError";
}
/** The call exists in E2B but not here; the message names the Sandrouter alternative. */
export class UnsupportedError extends SandboxError {
  override name = "UnsupportedError";
}

/** Result of a finished command. */
export interface CommandResult {
  exitCode: number;
  error?: string;
  stdout: string;
  stderr: string;
}

/** A command exited non-zero (or could not start). Carries the result fields. */
export class CommandExitError extends SandboxError implements CommandResult {
  override name = "CommandExitError";
  readonly result: CommandResult;
  constructor(result: CommandResult) {
    super(`Command exited with code ${result.exitCode} and error:\n${result.stderr || result.error || ""}`);
    this.result = result;
  }
  get exitCode(): number {
    return this.result.exitCode;
  }
  get error(): string | undefined {
    return this.result.error;
  }
  get stdout(): string {
    return this.result.stdout;
  }
  get stderr(): string {
    return this.result.stderr;
  }
}

type ErrClass = new (message: string, opts?: { status?: number; cause?: unknown }) => SandboxError;

function convert(e: unknown, notFound: ErrClass = SandboxNotFoundError): unknown {
  if (e instanceof sr.TimeoutError) return new TimeoutError(e.message, { cause: e });
  if (!(e instanceof sr.SandrouterError)) return e;
  const o = { status: e.status || undefined, cause: e };
  if (e.status === 401) return new AuthenticationError(e.message, o);
  if (e.status === 404) return new notFound(e.message, o);
  if (e.status === 429) return new RateLimitError(e.message, o);
  if (e.status === 400 || e.status === 413) return new InvalidArgumentError(e.message, o);
  if (e.status === 507) return new NotEnoughSpaceError(e.message, o);
  return new SandboxError(e.message, o);
}

async function call<T>(p: Promise<T>, notFound?: ErrClass): Promise<T> {
  try {
    return await p;
  } catch (e) {
    throw convert(e, notFound);
  }
}

function unsupported(what: string, alternative: string): UnsupportedError {
  return new UnsupportedError(`sandrouter/e2b: ${what} is not supported; ${alternative}`);
}

/** Connection options common to every call (E2B's ConnectionOpts, plus Sandrouter's baseUrl and provider). */
export interface ConnectionOpts {
  /** Your sr_live_... key. Default: SANDROUTER_API_KEY (E2B_API_KEY is not used). */
  apiKey?: string;
  /** Default: SANDROUTER_BASE_URL, then https://api.sandrouter.dev. */
  baseUrl?: string;
  requestTimeoutMs?: number;
  /** Ignored (E2B's API domain). */
  domain?: string;
  debug?: boolean;
  accessToken?: string;
  logger?: unknown;
  headers?: Record<string, string>;
}

export interface SandboxOpts extends ConnectionOpts {
  /** Sandbox lifetime in ms. Default 300000 (5 min). */
  timeoutMs?: number;
  /** Stored as Sandrouter labels. */
  metadata?: Record<string, string>;
  envs?: Record<string, string>;
  /** true: full internet (Sandrouter network.internet). Unlike E2B, the default is no network. allowOut, if given, wins. */
  allowInternetAccess?: boolean;
  network?: { allowOut?: string[]; denyOut?: string[]; allowPublicTraffic?: boolean };
  secure?: boolean;
  cpuCount?: number;
  memoryMB?: number;
  mcp?: unknown;
  lifecycle?: unknown;
  volumeMounts?: unknown;
  /** Sandrouter: "auto" (default), "quicksand", or a provider whose key you added. */
  provider?: sr.Provider;
  idempotencyKey?: string;
  /** Sandrouter: the sandbox can be paused with pause() and resumed with connect(). See the notes at the top. */
  pausable?: boolean;
}

function client(o: ConnectionOpts = {}): sr.Sandrouter {
  try {
    return new sr.Sandrouter({ apiKey: o.apiKey, baseUrl: o.baseUrl, timeoutMs: o.requestTimeoutMs });
  } catch (e) {
    if (e instanceof Error && /no API key/.test(e.message)) {
      throw new AuthenticationError(
        "sandrouter/e2b: no API key. Pass { apiKey: 'sr_live_...' } or set SANDROUTER_API_KEY (E2B_API_KEY is an E2B key and is not used)",
      );
    }
    throw e;
  }
}

// commands

/** Sandrouter process ids look like "p7"; E2B's are numbers. */
class Pids {
  private readonly toSr = new Map<number, string>();
  private readonly toNum = new Map<string, number>();
  private next = 1_000_000;
  num(pid: string): number {
    const m = /^p(\d+)$/.exec(pid);
    if (m) return Number(m[1]);
    let n = this.toNum.get(pid);
    if (n === undefined) {
      n = this.next++;
      this.toNum.set(pid, n);
      this.toSr.set(n, pid);
    }
    return n;
  }
  str(pid: number): string {
    return this.toSr.get(pid) ?? `p${pid}`;
  }
}

export interface ProcessInfo {
  pid: number;
  tag?: string;
  cmd: string;
  args: string[];
  envs: Record<string, string>;
  cwd?: string;
}

export interface CommandRequestOpts {
  requestTimeoutMs?: number;
}

export interface CommandStartOpts extends CommandRequestOpts {
  background?: boolean;
  cwd?: string;
  envs?: Record<string, string>;
  onStdout?: (data: string) => void | Promise<void>;
  onStderr?: (data: string) => void | Promise<void>;
  stdin?: boolean;
  /** Default 60000; 0 means no limit (here: 30 min, the longest exec). */
  timeoutMs?: number;
  /** Ignored: commands run as the sandbox's user. */
  user?: string;
}

export type CommandConnectOpts = Pick<CommandStartOpts, "onStdout" | "onStderr" | "timeoutMs"> & CommandRequestOpts;

/** A background command (commands.run(cmd, { background: true })). */
export class CommandHandle {
  readonly pid: number;
  private out = "";
  private err = "";
  private code?: number;
  private following?: Promise<void>;
  private readonly ctl = new AbortController();

  constructor(
    private readonly c: sr.Sandrouter,
    private readonly sandboxId: string,
    private readonly srPid: string,
    pid: number,
    private readonly cbs: Pick<CommandStartOpts, "onStdout" | "onStderr"> = {},
  ) {
    this.pid = pid;
    // Output is followed at once when callbacks want it; a failure surfaces in wait(), never as an unhandled rejection.
    if (cbs.onStdout || cbs.onStderr) this.follow().catch(() => undefined);
  }

  get stdout(): string {
    return this.out;
  }
  get stderr(): string {
    return this.err;
  }
  /** undefined while running. */
  get exitCode(): number | undefined {
    return this.code;
  }
  get error(): string | undefined {
    return undefined;
  }

  private follow(): Promise<void> {
    this.following ??= (async () => {
      const events = this.c.withOptions({ signal: this.ctl.signal }).sandbox(this.sandboxId).processOutput(this.srPid, { follow: true });
      for await (const ev of events) {
        if (ev.exit !== undefined) {
          this.code = ev.exit;
          return;
        }
        await dispatch(ev, this, this.cbs);
      }
    })();
    return this.following;
  }

  /** @internal */
  append(stream: "stdout" | "stderr", data: string): void {
    if (stream === "stdout") this.out += data;
    else this.err += data;
  }

  /** Waits for the command to exit; throws CommandExitError on a non-zero exit. */
  async wait(): Promise<CommandResult> {
    try {
      await this.follow();
    } catch (e) {
      throw convert(e, NotFoundError);
    }
    const r: CommandResult = { exitCode: this.code ?? -1, stdout: this.out, stderr: this.err };
    if (r.exitCode !== 0) throw new CommandExitError(r);
    return r;
  }

  /** SIGKILLs the command. false if it was not found. */
  kill(): Promise<boolean> {
    return killPid(this.c, this.sandboxId, this.srPid);
  }

  /** Sandrouter extra (as in the Python SDK): writes to the command's stdin (started with stdin: true). */
  async sendStdin(data: string): Promise<void> {
    await call(this.c.writeStdin(this.sandboxId, this.srPid, data), NotFoundError);
  }

  /** Sandrouter extra: closes the command's stdin, so a reader sees end of input. */
  async closeStdin(): Promise<void> {
    await call(this.c.writeStdin(this.sandboxId, this.srPid, "", true), NotFoundError);
  }

  /** Stops receiving output; the command keeps running. */
  async disconnect(): Promise<void> {
    this.ctl.abort(new Error("disconnected"));
    await this.following?.catch(() => undefined);
  }
}

async function dispatch(ev: sr.ProcessEvent, sink: { append(s: "stdout" | "stderr", d: string): void }, cbs: Pick<CommandStartOpts, "onStdout" | "onStderr">): Promise<void> {
  const data = ev.data ?? "";
  if (ev.stream === "stdout") {
    sink.append("stdout", data);
    await cbs.onStdout?.(data);
  } else if (ev.stream === "stderr") {
    sink.append("stderr", data);
    await cbs.onStderr?.(data);
  }
}

async function killPid(c: sr.Sandrouter, id: string, pid: string): Promise<boolean> {
  try {
    await c.kill(id, pid, "KILL");
    return true;
  } catch (e) {
    if (e instanceof sr.SandrouterError && e.notFound) return false;
    throw convert(e);
  }
}

function execSec(timeoutMs: number | undefined): number {
  if (!timeoutMs) return MAX_EXEC_SEC; // 0: E2B "no limit"
  return Math.max(1, Math.min(MAX_EXEC_SEC, Math.ceil(timeoutMs / 1000)));
}

function timedOut(secs: number): TimeoutError {
  return new TimeoutError(`Command timed out after ${secs}s: the 'timeoutMs' option can be used to increase this timeout`);
}

/** sandbox.commands */
export class Commands {
  private readonly pids = new Pids();
  constructor(
    private readonly c: sr.Sandrouter,
    private readonly id: string,
  ) {}

  /** Runs cmd with bash -l -c. Resolves with a CommandResult (a CommandHandle with background: true).
   * A non-zero exit throws CommandExitError; exceeding timeoutMs throws TimeoutError. */
  run(cmd: string, opts: CommandStartOpts & { background: true }): Promise<CommandHandle>;
  run(cmd: string, opts?: CommandStartOpts & { background?: false }): Promise<CommandResult>;
  run(cmd: string, opts?: CommandStartOpts): Promise<CommandResult | CommandHandle>;
  async run(cmd: string, opts: CommandStartOpts = {}): Promise<CommandResult | CommandHandle> {
    const argv = ["bash", "-l", "-c", cmd];
    if (opts.background) {
      const p = await call(this.c.startProcess(this.id, argv, { env: opts.envs, cwd: opts.cwd, stdin: !!opts.stdin }));
      return new CommandHandle(this.c, this.id, p.pid, this.pids.num(p.pid), opts);
    }
    const secs = execSec(opts.timeoutMs ?? CMD_TIMEOUT_MS);
    let res: CommandResult;
    if (opts.onStdout || opts.onStderr) {
      const acc = { stdout: "", stderr: "", append(s: "stdout" | "stderr", d: string) { this[s] += d; } };
      let code: number | undefined;
      const t0 = Date.now();
      try {
        for await (const ev of this.c.sandbox(this.id).execStream(argv, { env: opts.envs, cwd: opts.cwd, timeoutSec: secs })) {
          if (ev.exit !== undefined) {
            code = ev.exit;
            break;
          }
          await dispatch(ev, acc, opts);
        }
      } catch (e) {
        throw convert(e);
      }
      // On timeout the agent SIGKILLs the process and still sends {exit: -1}.
      if ((code === undefined || code === -1) && Date.now() - t0 >= secs * 1000) throw timedOut(secs);
      res = { exitCode: code ?? -1, stdout: acc.stdout, stderr: acc.stderr };
    } else {
      const r = await call(this.c.exec(this.id, argv, { env: opts.envs, cwd: opts.cwd, timeoutSec: secs }));
      if (r.timedOut) throw timedOut(secs);
      res = { exitCode: r.error && r.exitCode === 0 ? -1 : r.exitCode, stdout: r.stdout, stderr: r.stderr, error: r.error };
    }
    if (res.exitCode !== 0) throw new CommandExitError(res);
    return res;
  }

  /** Running background commands. */
  async list(_opts?: CommandRequestOpts): Promise<ProcessInfo[]> {
    const procs = await call(this.c.listProcesses(this.id));
    return procs.filter((p) => p.running).map((p) => ({ pid: this.pids.num(p.pid), cmd: p.cmd[0] ?? "", args: p.cmd.slice(1), envs: {} }));
  }

  /** SIGKILLs the command. false if it was not found. */
  kill(pid: number, _opts?: CommandRequestOpts): Promise<boolean> {
    return killPid(this.c, this.id, this.pids.str(pid));
  }

  async sendStdin(pid: number, data: string, _opts?: CommandRequestOpts): Promise<void> {
    await call(this.c.writeStdin(this.id, this.pids.str(pid), data), NotFoundError);
  }

  /** Sandrouter extra (E2B has it on the PTY only): closes the command's stdin. */
  async closeStdin(pid: number): Promise<void> {
    await call(this.c.writeStdin(this.id, this.pids.str(pid), "", true), NotFoundError);
  }

  /** A handle for a running background command. */
  async connect(pid: number, opts: CommandConnectOpts = {}): Promise<CommandHandle> {
    const p = this.pids.str(pid);
    await call(this.c.getProcess(this.id, p), NotFoundError);
    return new CommandHandle(this.c, this.id, p, pid, opts);
  }
}

// files

export enum FileType {
  DIR = "dir",
  FILE = "file",
}

export interface WriteInfo {
  name: string;
  path: string;
  type?: FileType;
}

export interface EntryInfo extends WriteInfo {
  size: number;
  mode: number;
  permissions: string;
  owner: string;
  group: string;
  modifiedTime?: Date;
  symlinkTarget?: string;
}

export interface FilesystemRequestOpts {
  requestTimeoutMs?: number;
  /** Ignored. */
  user?: string;
}

export interface FilesystemListOpts extends FilesystemRequestOpts {
  /** Levels to list (default 1). */
  depth?: number;
}

export type WriteData = string | ArrayBuffer | ArrayBufferView | Blob | ReadableStream<Uint8Array>;

function permBits(perms: string): number {
  let bits = 0;
  const p = perms.slice(-9);
  for (let i = 0; i < p.length; i++) if (p[i] !== "-") bits |= 1 << (8 - i);
  return bits;
}

function entry(d: sr.FileEntry): EntryInfo {
  const perms = typeof d.mode === "string" && d.mode.length >= 9 ? d.mode.slice(-9) : "";
  const t = d.modTime ? new Date(d.modTime) : undefined;
  return {
    name: d.name,
    path: d.path,
    type: d.isDir ? FileType.DIR : FileType.FILE,
    size: d.size ?? 0,
    mode: permBits(perms),
    permissions: perms,
    owner: "",
    group: "",
    modifiedTime: t && !Number.isNaN(t.getTime()) ? t : undefined,
  };
}

function basename(p: string): string {
  const s = p.replace(/\/+$/, "");
  return s.slice(s.lastIndexOf("/") + 1);
}

async function toBytes(data: WriteData): Promise<Uint8Array> {
  if (typeof data === "string") return new TextEncoder().encode(data);
  if (data instanceof ArrayBuffer) return new Uint8Array(data);
  if (ArrayBuffer.isView(data)) return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (typeof Blob !== "undefined" && data instanceof Blob) return new Uint8Array(await data.arrayBuffer());
  return new Uint8Array(await new Response(data as ReadableStream<Uint8Array>).arrayBuffer());
}

/** sandbox.files */
export class Filesystem {
  constructor(
    private readonly c: sr.Sandrouter,
    private readonly id: string,
  ) {}

  /** format "text" (default) -> string, "bytes" -> Uint8Array, "blob" -> Blob, "stream" -> ReadableStream. */
  read(path: string, opts?: FilesystemRequestOpts & { format?: "text" }): Promise<string>;
  read(path: string, opts: FilesystemRequestOpts & { format: "bytes" }): Promise<Uint8Array>;
  read(path: string, opts: FilesystemRequestOpts & { format: "blob" }): Promise<Blob>;
  read(path: string, opts: FilesystemRequestOpts & { format: "stream" }): Promise<ReadableStream<Uint8Array>>;
  async read(path: string, opts: FilesystemRequestOpts & { format?: "text" | "bytes" | "blob" | "stream" } = {}): Promise<string | Uint8Array | Blob | ReadableStream<Uint8Array>> {
    const data = await call(this.c.readFile(this.id, path), FileNotFoundError);
    switch (opts.format ?? "text") {
      case "text":
        return new TextDecoder().decode(data);
      case "bytes":
        return data;
      case "blob":
        return new Blob([data as Uint8Array<ArrayBuffer>]);
      case "stream":
        return new ReadableStream<Uint8Array>({
          start(ctl) {
            ctl.enqueue(data);
            ctl.close();
          },
        });
      default:
        throw new InvalidArgumentError("format must be 'text', 'bytes', 'blob' or 'stream'");
    }
  }

  /** Writes a file (parent directories are created), or several: write([{ path, data }, ...]). */
  write(path: string, data: WriteData, opts?: FilesystemRequestOpts): Promise<WriteInfo>;
  write(files: { path: string; data: WriteData }[], opts?: FilesystemRequestOpts): Promise<WriteInfo[]>;
  async write(a: string | { path: string; data: WriteData }[], b?: WriteData | FilesystemRequestOpts): Promise<WriteInfo | WriteInfo[]> {
    if (Array.isArray(a)) {
      const out: WriteInfo[] = [];
      for (const f of a) out.push(await this.writeOne(f.path, f.data));
      return out;
    }
    return this.writeOne(a, b as WriteData);
  }

  private async writeOne(path: string, data: WriteData): Promise<WriteInfo> {
    const bytes = await toBytes(data);
    if (bytes.length > BIG_FILE) await call(this.c.uploadFile(this.id, bytes, path));
    else await call(this.c.writeFile(this.id, path, bytes));
    return { name: basename(path), path, type: FileType.FILE };
  }

  /** Entries of a directory, down to `depth` levels (default 1). */
  async list(path: string, opts: FilesystemListOpts = {}): Promise<EntryInfo[]> {
    const depth = opts.depth ?? 1;
    if (depth < 1) throw new InvalidArgumentError("depth should be at least 1");
    const entries = (await call(this.c.listFiles(this.id, path), FileNotFoundError)).map(entry);
    const out: EntryInfo[] = [];
    for (const e of entries) {
      out.push(e);
      if (e.type === FileType.DIR && depth > 1) out.push(...(await this.list(e.path || `${path.replace(/\/+$/, "")}/${e.name}`, { depth: depth - 1 })));
    }
    return out;
  }

  async exists(path: string, _opts?: FilesystemRequestOpts): Promise<boolean> {
    return (await call(this.c.exec(this.id, ["test", "-e", path]))).exitCode === 0;
  }

  async getInfo(path: string, _opts?: FilesystemRequestOpts): Promise<EntryInfo> {
    const p = path.replace(/\/+$/, "") || "/";
    const name = basename(p);
    if (!name) throw unsupported("getInfo('/')", "use files.list('/')");
    const parent = p.slice(0, p.length - name.length).replace(/\/+$/, "") || (p.startsWith("/") ? "/" : ".");
    const entries = await call(this.c.listFiles(this.id, parent), FileNotFoundError);
    const d = entries.find((x) => x.name === name);
    if (!d) throw new FileNotFoundError(`path '${path}' does not exist`, { status: 404 });
    return entry(d);
  }

  /** Creates path and its parents. false if it already existed. */
  async makeDir(path: string, _opts?: FilesystemRequestOpts): Promise<boolean> {
    if (await this.exists(path)) return false;
    await call(this.c.mkdir(this.id, path));
    return true;
  }

  /** Removes a file, or a directory with its contents. */
  async remove(path: string, _opts?: FilesystemRequestOpts): Promise<void> {
    await call(this.c.deleteFile(this.id, path, true), FileNotFoundError);
  }

  async rename(oldPath: string, newPath: string, _opts?: FilesystemRequestOpts): Promise<EntryInfo> {
    const r = await call(this.c.exec(this.id, ["mv", "--", oldPath, newPath]));
    if (r.exitCode !== 0) {
      const msg = r.stderr.trim() || "rename failed";
      throw /No such file or directory/.test(msg) ? new FileNotFoundError(msg) : new SandboxError(msg);
    }
    return this.getInfo(newPath);
  }

  watchDir(..._a: unknown[]): Promise<never> {
    return Promise.reject(unsupported("files.watchDir", "poll files.list() or run inotifywait with commands.run(cmd, { background: true })"));
  }
}

// sandbox

/** E2B's SandboxInfo, from Sandrouter's get. */
export interface SandboxInfo {
  sandboxId: string;
  templateId: string;
  name?: string;
  metadata: Record<string, string>;
  startedAt: Date;
  endAt: Date;
  state: "running" | "paused";
  cpuCount: number;
  memoryMB: number;
  /** Sandrouter: the provider that runs it. */
  provider: string;
}

function info(i: sr.SandboxInfo): SandboxInfo {
  const created = new Date(i.createdAt);
  return {
    sandboxId: i.id,
    templateId: "",
    metadata: { ...((i as { labels?: Record<string, string> }).labels ?? {}) },
    startedAt: created,
    endAt: i.expiresAt ? new Date(i.expiresAt) : created,
    state: i.state === "paused" || i.state === "pausing" ? "paused" : "running",
    cpuCount: i.cpuMilli ? i.cpuMilli / 1000 : 0,
    memoryMB: i.memoryMiB ?? 0,
    provider: i.provider,
  };
}

/** Pauses and waits until the sandbox is paused. */
async function pauseSandbox(c: sr.Sandrouter, id: string): Promise<void> {
  try {
    await c.pause(id);
    await c.waitState(id, "paused");
  } catch (e) {
    if (e instanceof sr.SandrouterError && e.status === 400) {
      // Hint only on "sandbox is not pausable"; other 400s (e.g. "pause is
      // not enabled" while the server has it off) must not blame the caller.
      const hint = /pausable/.test(e.message)
        ? " (sandrouter/e2b: only sandboxes created with Sandbox.create({ pausable: true }) can be paused)"
        : "";
      throw new InvalidArgumentError(`${e.message}${hint}`, { status: 400, cause: e });
    }
    throw convert(e);
  }
}

/** The sandbox's info, resumed first (and waited for) if it is pausing, paused or resuming. */
async function resumeSandbox(c: sr.Sandrouter, id: string): Promise<sr.SandboxInfo> {
  try {
    let i = await c.get(id);
    let st = i.state;
    if (st === "pausing") {
      try {
        await c.waitState(id, "paused");
        st = "paused";
      } catch (e) {
        // The checkpoint failed and the sandbox is running again: connect to it as is.
        if (!(e instanceof sr.PauseFailedError)) throw e;
        return await c.get(id);
      }
    }
    if (st === "paused") {
      await c.resume(id);
      st = "resuming";
    }
    if (st === "resuming") i = await c.waitState(id, "ready");
    return i;
  } catch (e) {
    throw convert(e);
  }
}

async function deleteSandbox(c: sr.Sandrouter, id: string): Promise<boolean> {
  try {
    await c.delete(id);
    return true;
  } catch (e) {
    if (e instanceof sr.SandrouterError && e.notFound) return false;
    throw convert(e);
  }
}

export interface SandboxListOpts extends ConnectionOpts {
  /** metadata: only sandboxes with all these labels. state is ignored (list does not report it). */
  query?: { metadata?: Record<string, string>; state?: string[] };
  limit?: number;
}

/** Sandbox.list's result: one page with every live sandbox. */
export class SandboxPaginator {
  private done = false;
  constructor(
    private readonly c: sr.Sandrouter,
    private readonly opts: SandboxListOpts,
  ) {}
  get hasNext(): boolean {
    return !this.done;
  }
  async nextItems(): Promise<SandboxInfo[]> {
    if (this.done) throw new SandboxError("No more items to fetch");
    this.done = true;
    const want = Object.entries(this.opts.query?.metadata ?? {});
    const all = (await call(this.c.list())).map(info).filter((s) => want.every(([k, v]) => s.metadata[k] === v));
    return this.opts.limit ? all.slice(0, this.opts.limit) : all;
  }
}

/**
 * An E2B-style sandbox backed by a Sandrouter sandbox. Create with
 * Sandbox.create(...). Sandrouter extras: the provider and baseUrl options,
 * .sandrouter (the Sandrouter Sandbox) and .sandrouterClient.
 */
export class Sandbox {
  readonly sandboxId: string;
  readonly commands: Commands;
  readonly files: Filesystem;
  readonly sandrouter: sr.Sandbox;
  readonly sandrouterClient: sr.Sandrouter;
  private readonly hosts = new Map<number, string>();

  /** @internal Use Sandbox.create or Sandbox.connect. */
  constructor(c: sr.Sandrouter, sbx: sr.Sandbox) {
    this.sandrouterClient = c;
    this.sandrouter = sbx;
    this.sandboxId = sbx.id;
    this.commands = new Commands(c, sbx.id);
    this.files = new Filesystem(c, sbx.id);
  }

  /** Creates a sandbox (lifetime opts.timeoutMs, default 5 min) and waits until it is ready. */
  static async create<S extends typeof Sandbox>(this: S, template?: string | SandboxOpts, opts?: SandboxOpts): Promise<InstanceType<S>> {
    let tpl: string | undefined;
    if (typeof template === "string") tpl = template;
    else opts = template ?? opts;
    const o = opts ?? {};
    if (o.mcp !== undefined) throw unsupported("mcp", "Sandrouter's own MCP server is at https://api.sandrouter.dev/mcp");
    if (o.volumeMounts) throw unsupported("volumeMounts", "use sandbox.sandrouter.saveVolume(name) / restoreVolume(name)");
    if (o.lifecycle) throw unsupported("lifecycle (pause on timeout)", "sandboxes are deleted at their TTL; create with { pausable: true } and call sandbox.pause() before it");
    const allow = (o.network?.allowOut ?? []).filter((h) => typeof h === "string");
    const c = client(o);
    const sbx = await call(
      c.create({
        provider: o.provider ?? "auto",
        image: tpl === undefined || DEFAULT_TEMPLATES.has(tpl) ? undefined : tpl,
        ttlSec: Math.max(1, Math.ceil((o.timeoutMs || DEFAULT_TIMEOUT_MS) / 1000)),
        env: o.envs,
        labels: o.metadata,
        cpuMilli: o.cpuCount ? o.cpuCount * 1000 : undefined,
        memoryMiB: o.memoryMB,
        network: allow.length ? { allow } : o.allowInternetAccess === true ? { internet: true } : undefined,
        idempotencyKey: o.idempotencyKey,
        ...(o.pausable ? { pausable: true } : {}),
      }),
    );
    return new this(c, sbx) as InstanceType<S>;
  }

  /**
   * A handle for an existing sandbox, resumed first (waits until ready) if it is paused;
   * opts.timeoutMs resets its lifetime.
   */
  static async connect<S extends typeof Sandbox>(this: S, sandboxId: string, opts: ConnectionOpts & { timeoutMs?: number } = {}): Promise<InstanceType<S>> {
    const c = client(opts);
    await resumeSandbox(c, sandboxId);
    const s = new this(c, c.sandbox(sandboxId)) as InstanceType<S>;
    if (opts.timeoutMs) await s.setTimeout(opts.timeoutMs);
    return s;
  }

  /** Deletes a sandbox by id. false if it was already gone. */
  static kill(sandboxId: string, opts: ConnectionOpts = {}): Promise<boolean> {
    return deleteSandbox(client(opts), sandboxId);
  }

  /** The sandbox now expires timeoutMs from now. */
  static async setTimeout(sandboxId: string, timeoutMs: number, opts: ConnectionOpts = {}): Promise<void> {
    await call(client(opts).setTtl(sandboxId, Math.max(1, Math.ceil(timeoutMs / 1000))));
  }

  static async getInfo(sandboxId: string, opts: ConnectionOpts = {}): Promise<SandboxInfo> {
    return info(await call(client(opts).get(sandboxId)));
  }

  static list(opts: SandboxListOpts = {}): SandboxPaginator {
    return new SandboxPaginator(client(opts), opts);
  }

  /**
   * Pauses a sandbox (memory and processes kept) and waits until it is paused; resume it with
   * Sandbox.connect(id). Needs Sandbox.create({ pausable: true }). Returns the sandbox id.
   */
  static async pause(sandboxId: string, opts: ConnectionOpts = {}): Promise<string> {
    await pauseSandbox(client(opts), sandboxId);
    return sandboxId;
  }

  /** E2B 2.x name for Sandbox.pause. Returns true. */
  static async betaPause(sandboxId: string, opts: ConnectionOpts = {}): Promise<boolean> {
    await pauseSandbox(client(opts), sandboxId);
    return true;
  }

  /** Pauses this sandbox and waits until it is paused (see Sandbox.pause); returns its id. */
  async pause(_opts?: ConnectionOpts): Promise<string> {
    await pauseSandbox(this.sandrouterClient, this.sandboxId);
    return this.sandboxId;
  }

  /** E2B 2.x name for pause. Returns true. */
  async betaPause(_opts?: ConnectionOpts): Promise<boolean> {
    await pauseSandbox(this.sandrouterClient, this.sandboxId);
    return true;
  }

  /** Resumes this sandbox if it is paused (waits until ready); opts.timeoutMs resets its lifetime. */
  async connect(opts: { timeoutMs?: number } = {}): Promise<this> {
    await resumeSandbox(this.sandrouterClient, this.sandboxId);
    if (opts.timeoutMs) await this.setTimeout(opts.timeoutMs);
    return this;
  }

  /** Deletes the sandbox. */
  async kill(_opts?: CommandRequestOpts): Promise<void> {
    await this.close();
    await deleteSandbox(this.sandrouterClient, this.sandboxId);
  }

  /** The sandbox now expires timeoutMs from now (free credit: at most 1 h from creation). */
  async setTimeout(timeoutMs: number, _opts?: CommandRequestOpts): Promise<void> {
    await call(this.sandrouter.setTtl(Math.max(1, Math.ceil(timeoutMs / 1000))));
  }

  async isRunning(_opts?: CommandRequestOpts): Promise<boolean> {
    try {
      const s = (await this.sandrouterClient.get(this.sandboxId)).state;
      return s === undefined || s === "ready" || s === "pending";
    } catch (e) {
      if (e instanceof sr.SandrouterError && e.notFound) return false;
      throw convert(e);
    }
  }

  async getInfo(_opts?: CommandRequestOpts): Promise<SandboxInfo> {
    return info(await call(this.sandrouterClient.get(this.sandboxId)));
  }

  /**
   * E2B's getHost is synchronous; a Sandrouter preview URL is made by an API
   * call, so this throws unless getHostAsync(port) ran first. Use getHostAsync.
   */
  getHost(port: number): string {
    const h = this.hosts.get(port);
    if (h) return h;
    throw unsupported("synchronous getHost before the port's preview exists", `use await sandbox.getHostAsync(${port})`);
  }

  /** Host of a public preview URL for port (1024-65535): use https://<host>. Anyone with it can reach the port while the sandbox lives. */
  async getHostAsync(port: number): Promise<string> {
    let h = this.hosts.get(port);
    if (!h) {
      const url = (await call(this.sandrouter.openPreview(port))).url;
      h = new URL(url).host;
      this.hosts.set(port, h);
    }
    return h;
  }

  get pty(): never {
    throw unsupported("sandbox.pty", "use commands.run(cmd, { background: true, stdin: true }) with commands.sendStdin");
  }

  get git(): never {
    throw unsupported("sandbox.git", "run git with commands.run");
  }

  getMetrics(): Promise<never> {
    return Promise.reject(unsupported("getMetrics", "run `cat /proc/loadavg /proc/meminfo` with commands.run"));
  }

  createSnapshot(): Promise<never> {
    return Promise.reject(unsupported("createSnapshot", "use sandbox.sandrouter.fork() or saveVolume(name)"));
  }

  downloadUrl(): Promise<never> {
    return Promise.reject(unsupported("downloadUrl", "use files.read(path, { format: 'bytes' })"));
  }

  uploadUrl(): Promise<never> {
    return Promise.reject(unsupported("uploadUrl", "use files.write(path, data)"));
  }

  /** @internal Releases client-side resources before delete. */
  protected async close(): Promise<void> {}

  async [Symbol.asyncDispose](): Promise<void> {
    await this.kill();
  }
}

// code interpreter

export interface OutputMessage {
  line: string;
  timestamp: number;
  error: boolean;
}

export interface ExecutionError {
  name: string;
  value: string;
  traceback: string;
}

/** A cell's output. Only text (repr of the last expression) is produced. */
export class Result {
  readonly text?: string;
  readonly isMainResult: boolean;
  readonly html?: string;
  readonly markdown?: string;
  readonly svg?: string;
  readonly png?: string;
  readonly jpeg?: string;
  readonly pdf?: string;
  readonly latex?: string;
  readonly json?: string;
  readonly javascript?: string;
  readonly data?: Record<string, unknown>;
  readonly chart?: unknown;
  readonly extra?: unknown;
  constructor(text: string | undefined, isMainResult: boolean) {
    this.text = text;
    this.isMainResult = isMainResult;
  }
  formats(): string[] {
    return this.text === undefined ? [] : ["text"];
  }
  toJSON(): Record<string, unknown> {
    return { text: this.text, isMainResult: this.isMainResult };
  }
}

export interface Logs {
  stdout: string[];
  stderr: string[];
}

export class Execution {
  constructor(
    public results: Result[] = [],
    public logs: Logs = { stdout: [], stderr: [] },
    public error?: ExecutionError,
    public executionCount?: number,
  ) {}
  get text(): string | undefined {
    return this.results.find((r) => r.isMainResult)?.text;
  }
  toJSON(): Record<string, unknown> {
    return { results: this.results, logs: this.logs, error: this.error };
  }
}

export interface Context {
  id: string;
  language: string;
  cwd: string;
}

export interface RunCodeOpts {
  language?: string;
  context?: Context;
  onStdout?: (msg: OutputMessage) => unknown;
  onStderr?: (msg: OutputMessage) => unknown;
  onResult?: (data: Result) => unknown;
  onError?: (error: ExecutionError) => unknown;
  envs?: Record<string, string>;
  /** Default 300000; 0 means no limit. Exceeding it interrupts the code and throws TimeoutError. */
  timeoutMs?: number;
  requestTimeoutMs?: number;
}

const ENV_PUSH = (envs: Record<string, string>) =>
  `import os as _sr_os, json as _sr_json\n_sr_new = _sr_json.loads(${JSON.stringify(JSON.stringify(envs))})\n` +
  `_sr_env_saved = {_k: _sr_os.environ.get(_k) for _k in _sr_new}\n_sr_os.environ.update(_sr_new)\ndel _sr_new`;
const ENV_POP =
  "for _sr_k, _sr_v in _sr_env_saved.items():\n" +
  "    _sr_os.environ.pop(_sr_k, None) if _sr_v is None else _sr_os.environ.__setitem__(_sr_k, _sr_v)\n" +
  "del _sr_env_saved";

interface Ctx {
  ctx: Context;
  kernel: Promise<sr.Kernel>;
  count: number;
  queue: Promise<unknown>;
}

function checkLanguage(language?: string): void {
  if (language === undefined || ["python", "py", "python3"].includes(language)) return;
  if (language === "bash" || language === "sh") throw unsupported(`runCode language '${language}'`, "use commands.run(code)");
  if (["javascript", "js", "typescript", "ts"].includes(language)) {
    throw unsupported(`runCode language '${language}'`, "use sandbox.sandrouterClient.runCode(code, { language }) (fresh environment per call) or commands.run('node -e ...')");
  }
  throw unsupported(`runCode language '${language}'`, "only Python is supported; use commands.run");
}

function lines(s: string): string[] {
  return s.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

/**
 * Sandbox with runCode: a persistent Python interpreter, like E2B's code
 * interpreter. Use as `import { CodeInterpreter as Sandbox } from "sandrouter/e2b"`.
 */
export class CodeInterpreter extends Sandbox {
  static readonly DEFAULT_CONTEXT = "default";
  private readonly ctxs = new Map<string, Ctx>();

  /**
   * Runs Python code; imports and variables persist between calls (per
   * context). An exception in the code is returned as execution.error, not thrown.
   */
  async runCode(code: string, opts: RunCodeOpts = {}): Promise<Execution> {
    if (opts.language && opts.context) throw new InvalidArgumentError("You can provide context or language, but not both at the same time.");
    checkLanguage(opts.language);
    const c = this.ctx(opts.context?.id ?? CodeInterpreter.DEFAULT_CONTEXT);
    const timeoutMs = opts.timeoutMs === 0 ? undefined : (opts.timeoutMs ?? 300_000);
    const job = c.queue.then(async () => {
      const k = await call(c.kernel);
      if (opts.envs && Object.keys(opts.envs).length) await call(k.run(ENV_PUSH(opts.envs)));
      let fired = false;
      let r: sr.KernelResult;
      const timer = timeoutMs === undefined ? undefined : setTimeout(() => {
        fired = true;
        k.interrupt().catch(() => undefined);
      }, timeoutMs);
      try {
        r = await call(k.run(code));
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        if (opts.envs && Object.keys(opts.envs).length) await call(k.run(ENV_POP)).catch(() => undefined);
      }
      if (fired && r.error?.name === "KeyboardInterrupt") throw new TimeoutError("Execution timed out: the 'timeoutMs' option can be used to increase this timeout");
      return { r, count: ++c.count };
    });
    c.queue = job.catch(() => undefined);
    const { r, count } = await job;
    const now = Date.now() * 1e6;
    const out = lines(r.stdout);
    const err = lines(r.stderr);
    const results = r.value !== null ? [new Result(r.value, true)] : [];
    const error = r.error ? { name: r.error.name, value: r.error.message, traceback: r.error.traceback } : undefined;
    for (const line of out) await opts.onStdout?.({ line, timestamp: now, error: false });
    for (const line of err) await opts.onStderr?.({ line, timestamp: now, error: true });
    for (const res of results) await opts.onResult?.(res);
    if (error) await opts.onError?.(error);
    return new Execution(results, { stdout: out, stderr: err }, error, count);
  }

  /** A separate interpreter with its own state. */
  async createCodeContext(opts: { cwd?: string; language?: string; requestTimeoutMs?: number } = {}): Promise<Context> {
    checkLanguage(opts.language);
    const id = crypto.randomUUID().replace(/-/g, "");
    const c = this.ctx(id, opts.cwd);
    await call(c.kernel);
    return c.ctx;
  }

  async listCodeContexts(): Promise<Context[]> {
    return [...this.ctxs.values()].map((c) => c.ctx);
  }

  async removeCodeContext(context: Context | string): Promise<void> {
    const id = typeof context === "string" ? context : context.id;
    const c = this.ctxs.get(id);
    this.ctxs.delete(id);
    if (c) await call(c.kernel.then((k) => k.close()));
  }

  /** Starts a fresh interpreter for the context (its state is lost). */
  async restartCodeContext(context: Context | string): Promise<void> {
    const id = typeof context === "string" ? context : context.id;
    const c = this.ctxs.get(id);
    if (!c) throw new NotFoundError(`no context ${id}`);
    const job = c.queue.then(async () => {
      await (await c.kernel).close().catch(() => undefined);
      c.kernel = this.startKernel(id, c.ctx.cwd || undefined);
      await call(c.kernel);
      c.count = 0;
    });
    c.queue = job.catch(() => undefined);
    await job;
  }

  // A kernel that fails to start (e.g. 503 past the client's retries) drops
  // its context, so the next runCode starts a fresh one instead of failing forever.
  private startKernel(id: string, cwd?: string): Promise<sr.Kernel> {
    const kernel = this.sandrouter.kernel({ cwd });
    kernel.catch(() => {
      if (this.ctxs.get(id)?.kernel === kernel) this.ctxs.delete(id);
    });
    return kernel;
  }

  private ctx(id: string, cwd?: string): Ctx {
    let c = this.ctxs.get(id);
    if (!c) {
      c = { ctx: { id, language: "python", cwd: cwd ?? "" }, kernel: this.startKernel(id, cwd), count: 0, queue: Promise.resolve() };
      this.ctxs.set(id, c);
    }
    return c;
  }

  protected override async close(): Promise<void> {
    const ctxs = [...this.ctxs.values()];
    this.ctxs.clear();
    for (const c of ctxs) {
      // The sandbox is about to be deleted: just drop the connections.
      try {
        const k = await c.kernel;
        k.closed = true;
        await k.close();
      } catch {
        // already gone
      }
    }
  }
}
