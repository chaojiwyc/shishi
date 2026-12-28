import { env } from "cloudflare:workers";
import { getChatGPTUser } from "../../chatgpt-auth";
import "../../../lib/merge.js";

export const dynamic = "force-dynamic";
const engine = (globalThis as typeof globalThis & {
  StudyMerge: {
    empty(): unknown;
    validate(doc: unknown): boolean;
    merge(a: unknown, b: unknown): unknown;
  }
}).StudyMerge;

const appHeaders = {
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "Vary": "Cookie",
};
const reply = (value: unknown, status=200) => Response.json(value, {status, headers: appHeaders});
const error = (code: string, status: number) => reply({error: code}, status);
const MAX_BODY = 12 * 1024 * 1024;
const MAX_ARCHIVE = 1900000;
type Saved = {revision: number; updated: number; snapshot: ArrayBuffer | number[]};
async function readSaved(row: Saved) {
  const bytes = new Uint8Array(row.snapshot);
  const body = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const doc: unknown = await new Response(body).json();
  engine.validate(doc);
  return doc;
}

function sameApp(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  if (site && site !== "same-origin") return false;
  if (origin && origin !== new URL(request.url).origin) return false;
  return request.headers.get("x-shishi-client") === "1";
}

async function route(request: Request, write: boolean) {
  if (!sameApp(request)) return error("source", 403);
  const user = await getChatGPTUser();
  if (!user) return error("signin", 401);
  const db = env.DB;
  if (!db) return error("unavailable", 503);
  const owner = user.userId;
  if (!write) {
    const known = new URL(request.url).searchParams.get("revision");
    if (known !== null) {
      const head = await db.prepare("SELECT revision, updated FROM notebooks WHERE owner=?")
        .bind(owner).first<{revision: number; updated: number}>();
      if (String(head?.revision ?? 0) === known) {
        return reply({owner, revision: head?.revision ?? 0, updated: head?.updated ?? 0, unchanged: true});
      }
    }
    const row = await db.prepare("SELECT revision, updated, snapshot FROM notebooks WHERE owner=?")
      .bind(owner).first<Saved>();
    return reply({owner, revision: row?.revision ?? 0, updated: row?.updated ?? 0,
      document: row ? await readSaved(row) : engine.empty()});
  }
  if (request.headers.get("content-type")?.split(";")[0].trim() !== "application/json")
    return error("json", 415);
  if (Number(request.headers.get("content-length")) > MAX_BODY) return error("capacity", 413);
  const raw = await request.arrayBuffer();
  if (raw.byteLength > MAX_BODY) return error("capacity", 413);
  let revision: number;
  let canonical: unknown;
  try {
    const body = JSON.parse(new TextDecoder().decode(raw));
    // A local notebook that has already been paired never follows a changed login.
    if (body.owner !== owner) return error("owner", 403);
    if (!Number.isSafeInteger(body.revision) || body.revision < 0) return error("revision", 400);
    revision = body.revision;
    canonical = engine.merge(engine.empty(), body.document);
  } catch {
    return error("document", 422);
  }
  const previous = await db.prepare("SELECT revision, snapshot FROM notebooks WHERE owner=?")
    .bind(owner).first<Saved>();
  if (revision !== (previous?.revision ?? 0)) return error("conflict", 409);
  const json = JSON.stringify(canonical);
  // No client may replace a notebook with a partial set of keys or drop an unseen edit.
  if (previous && JSON.stringify(engine.merge(await readSaved(previous), canonical)) !== json)
    return error("merge_required", 409);
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  const archive = await new Response(stream).arrayBuffer();
  if (archive.byteLength > MAX_ARCHIVE) return error("capacity", 413);
  const updated = Date.now();
  // Compare-and-swap is part of the SQL statement, including the first concurrent insert.
  const saved = revision === 0
    ? await db.prepare("INSERT INTO notebooks (owner,revision,snapshot,updated) VALUES (?,1,?,?) ON CONFLICT(owner) DO NOTHING")
      .bind(owner, archive, updated).run()
    : await db.prepare("UPDATE notebooks SET revision=revision+1, snapshot=?, updated=? WHERE owner=? AND revision=?")
      .bind(archive, updated, owner, revision).run();
  if (saved.meta.changes !== 1) return error("conflict", 409);
  return reply({owner, revision: revision+1, updated});
}
export async function GET(request: Request) {
  try { return await route(request,false); } catch { return error("unavailable",503); }
}
export async function PUT(request: Request) {
  try { return await route(request,true); } catch { return error("unavailable",503); }
}
