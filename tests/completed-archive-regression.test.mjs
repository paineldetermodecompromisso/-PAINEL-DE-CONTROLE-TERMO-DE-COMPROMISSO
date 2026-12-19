import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import { DatabaseSync } from "node:sqlite";

const workerPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../cloudflare/worker/worker.js");
const workerSource = await readFile(workerPath, "utf8");
const workerModule = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const worker = workerModule.default;

class D1Statement {
  constructor(db, sql) { this.db = db; this.sql = sql; this.values = []; }
  bind(...values) { this.values = values; return this; }
  all() { return { results: this.db.sqlite.prepare(this.sql).all(...this.values) }; }
  first() { return this.db.sqlite.prepare(this.sql).get(...this.values) || null; }
  run() {
    const result = this.db.sqlite.prepare(this.sql).run(...this.values);
    return { success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid || 0) } };
  }
}

class TestD1 {
  constructor() {
    this.sqlite = new DatabaseSync(":memory:");
    this.sqlite.exec("PRAGMA foreign_keys=ON");
    this.sqlite.exec([
      "CREATE TABLE terms (row_id INTEGER PRIMARY KEY, record_uuid TEXT NOT NULL UNIQUE, matricula TEXT NOT NULL, person_name TEXT NOT NULL, situation TEXT NOT NULL DEFAULT '', initial_date TEXT NOT NULL DEFAULT '2026-01-01', initial_time TEXT, final_date TEXT, status TEXT NOT NULL, finalization_status TEXT NOT NULL DEFAULT 'PENDENTE', unit_code TEXT NOT NULL, server_name TEXT, observations TEXT, first_term_date TEXT, term_type TEXT, monitored_type TEXT, transfer_history TEXT, office_issued TEXT, active INTEGER NOT NULL DEFAULT 1, version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, archived_for_unit INTEGER NOT NULL DEFAULT 0, deleted_at TEXT, deleted_by TEXT, archive_bucket TEXT NOT NULL DEFAULT 'GERAL', legacy_status_locked INTEGER NOT NULL DEFAULT 1)",
      "CREATE TABLE term_transfers (id TEXT PRIMARY KEY, record_uuid TEXT NOT NULL REFERENCES terms(record_uuid), from_unit_code TEXT, to_unit_code TEXT, transfer_server TEXT, history_text TEXT, transferred_by TEXT, created_at TEXT NOT NULL)",
      "CREATE TABLE cadastro_sensitive (unit_code TEXT NOT NULL, matricula TEXT NOT NULL, payload_ciphertext TEXT NOT NULL, payload_nonce TEXT NOT NULL, key_version TEXT NOT NULL, updated_by TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(unit_code, matricula))",
      "CREATE TABLE app_settings (setting_key TEXT PRIMARY KEY, setting_value TEXT NOT NULL, updated_at TEXT NOT NULL)",
      "CREATE TABLE audit_logs (id TEXT PRIMARY KEY, actor_user_id TEXT, action TEXT NOT NULL, entity_type TEXT NOT NULL, entity_id TEXT, unit_code TEXT, metadata_json TEXT)"
    ].join(";"));
  }
  prepare(sql) { return new D1Statement(this, sql); }
  batch(statements) {
    this.sqlite.exec("BEGIN");
    try {
      const results = statements.map(statement => statement.run());
      this.sqlite.exec("COMMIT");
      return results;
    } catch (error) {
      this.sqlite.exec("ROLLBACK");
      throw error;
    }
  }
}

class TestR2 {
  constructor({ failPut = false } = {}) { this.objects = new Map(); this.failPut = failPut; }
  async put(key, value, options) {
    if (this.failPut) throw new Error("injected R2 put failure");
    this.objects.set(key, { value: String(value), options });
  }
}

function freezeClock(iso) {
  const NativeDate = globalThis.Date;
  class FixedDate extends NativeDate {
    constructor(...args) { super(...(args.length ? args : [iso])); }
    static now() { return new NativeDate(iso).getTime(); }
  }
  globalThis.Date = FixedDate;
  return () => { globalThis.Date = NativeDate; };
}

async function runScheduled(env, iso) {
  const restore = freezeClock(iso);
  try {
    const jobs = [];
    await worker.scheduled({}, env, { waitUntil(promise) { jobs.push(promise); } });
    await Promise.all(jobs);
  } finally { restore(); }
}

function seedTerm(db, row) {
  db.prepare("INSERT INTO terms(row_id,record_uuid,matricula,person_name,status,finalization_status,unit_code,active,version,created_at,updated_at,archived_for_unit,archive_bucket,legacy_status_locked) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
    .bind(row.rowId, row.uuid, row.matricula, row.name || "Servidor teste", row.status,
      row.finalizationStatus || "FINALIZADO", row.unit || "UNIT-A", row.active ?? 1,
      row.version ?? 1, row.createdAt, row.updatedAt, row.archivedForUnit ?? 1,
      row.archiveBucket || (row.status === "CONCLUÍDO" ? "CONCLUIDOS" : "GERAL"), row.legacyLocked ?? 1).run();
}
function seedSetting(db, key, value) {
  db.prepare("INSERT INTO app_settings(setting_key,setting_value,updated_at) VALUES(?,?,?)")
    .bind(key, String(value), "2026-12-18T00:00:00.000Z").run();
}
function makeEnv({ failPut = false } = {}) {
  return { DB: new TestD1(), ARCHIVE_VAULT: new TestR2({ failPut }) };
}

test("scheduler before 01/01/2027 leaves historical D1 records untouched", async () => {
  const env = makeEnv();
  seedTerm(env.DB, { rowId: 1, uuid: "old-term", matricula: "100", status: "CONCLUÍDO", createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z" });
  await runScheduled(env, "2026-12-31T23:59:00.000Z");
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM terms").first().total, 1);
  assert.equal(env.ARCHIVE_VAULT.objects.size, 0);
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM app_settings WHERE setting_key='completed_archive_lock'").first().total, 0);
});

test("initial archive copies term, transfer history and encrypted sensitive data before deleting D1", async () => {
  const env = makeEnv();
  const activatedAt = "2027-01-01T12:00:00.000Z";
  seedTerm(env.DB, { rowId: 1, uuid: "historic-done", matricula: "101", status: "CONCLUÍDO", createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2026-12-30T10:00:00.000Z" });
  seedTerm(env.DB, { rowId: 2, uuid: "historic-pending", matricula: "102", status: "AGUARDANDO", createdAt: "2025-01-02T00:00:00.000Z", updatedAt: "2026-12-30T10:00:00.000Z" });
  seedTerm(env.DB, { rowId: 3, uuid: "new-after-activation", matricula: "103", status: "CONCLUÍDO", createdAt: "2027-01-01T12:01:00.000Z", updatedAt: "2027-01-01T12:01:00.000Z" });
  env.DB.prepare("INSERT INTO term_transfers(id,record_uuid,from_unit_code,to_unit_code,created_at) VALUES(?,?,?,?,?)")
    .bind("transfer-1", "historic-done", "UNIT-A", "UNIT-B", "2026-12-20T00:00:00.000Z").run();
  env.DB.prepare("INSERT INTO cadastro_sensitive(unit_code,matricula,payload_ciphertext,payload_nonce,key_version,updated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)")
    .bind("UNIT-A", "101", "ciphertext-value", "nonce-value", "v1", "user-1", "2026-12-20T00:00:00.000Z", "2026-12-20T00:00:00.000Z").run();
  seedSetting(env.DB, "completed_archive_retention_days", "90");
  seedSetting(env.DB, "completed_archive_activated_at", activatedAt);
  seedSetting(env.DB, "completed_archive_initial_started_at", activatedAt);
  seedSetting(env.DB, "completed_archive_initial_cutoff_row_id", "2");
  seedSetting(env.DB, "completed_archive_initial_cursor", "0");

  await runScheduled(env, "2027-01-01T12:05:00.000Z");

  const remaining = env.DB.prepare("SELECT row_id FROM terms ORDER BY row_id").all().results.map(row => row.row_id);
  assert.deepEqual(remaining, [2, 3], "pending and post-cutoff records must remain in D1");
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM term_transfers").first().total, 0);
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM cadastro_sensitive").first().total, 0);
  assert.equal(env.ARCHIVE_VAULT.objects.size, 1);
  const archive = JSON.parse([...env.ARCHIVE_VAULT.objects.values()][0].value);
  assert.equal(archive.terms[0].record_uuid, "historic-done");
  assert.equal(archive.termTransfers[0].id, "transfer-1");
  assert.equal(archive.cadastroSensitiveEncrypted[0].payload_ciphertext, "ciphertext-value");
  assert.ok(env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='completed_archive_initial_done_at'").first());
});

test("R2 failure never deletes D1 record and keeps initial archive pending", async () => {
  const env = makeEnv({ failPut: true });
  const activatedAt = "2027-01-01T12:00:00.000Z";
  seedTerm(env.DB, { rowId: 1, uuid: "retry-term", matricula: "201", status: "CONCLUÍDO", createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2026-12-30T10:00:00.000Z" });
  seedSetting(env.DB, "completed_archive_retention_days", "90");
  seedSetting(env.DB, "completed_archive_activated_at", activatedAt);
  seedSetting(env.DB, "completed_archive_initial_started_at", activatedAt);
  seedSetting(env.DB, "completed_archive_initial_cutoff_row_id", "1");
  seedSetting(env.DB, "completed_archive_initial_cursor", "0");
  await runScheduled(env, "2027-01-01T12:05:00.000Z");
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM terms WHERE row_id=1").first().total, 1);
  assert.equal(env.DB.prepare("SELECT COUNT(*) AS total FROM app_settings WHERE setting_key='completed_archive_initial_done_at'").first().total, 0);
  assert.match(env.DB.prepare("SELECT setting_value FROM app_settings WHERE setting_key='completed_archive_last_error'").first().setting_value, /injected R2 put failure/);
});

test("automatic retention uses created_at and only affects completed terms created after activation", async () => {
  const env = makeEnv();
  const activation = "2027-01-01T00:00:00.000Z";
  seedSetting(env.DB, "completed_archive_retention_days", "90");
  seedSetting(env.DB, "completed_archive_activated_at", activation);
  seedSetting(env.DB, "completed_archive_initial_started_at", activation);
  seedSetting(env.DB, "completed_archive_initial_done_at", "2027-01-01T01:00:00.000Z");
  seedTerm(env.DB, { rowId: 1, uuid: "old-created-before-activation", matricula: "301", status: "CONCLUÍDO", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z" });
  seedTerm(env.DB, { rowId: 2, uuid: "new-aged-completed", matricula: "302", status: "CONCLUÍDO", createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z" });
  seedTerm(env.DB, { rowId: 3, uuid: "new-aged-pending", matricula: "303", status: "AGUARDANDO", createdAt: "2027-01-02T00:00:00.000Z", updatedAt: "2027-01-02T00:00:00.000Z" });

  await runScheduled(env, "2027-04-05T00:00:00.000Z");

  const remaining = env.DB.prepare("SELECT record_uuid FROM terms ORDER BY row_id").all().results.map(row => row.record_uuid);
  assert.deepEqual(remaining, ["old-created-before-activation", "new-aged-pending"]);
  const archives = [...env.ARCHIVE_VAULT.objects.values()].map(item => JSON.parse(item.value));
  assert.equal(archives.length, 1);
  assert.deepEqual(archives[0].terms.map(row => row.record_uuid), ["new-aged-completed"]);
});