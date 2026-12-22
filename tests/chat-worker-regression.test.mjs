import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

// This adapter supplies only the FixedLengthStream global missing from Node's Web Streams API.
// It runs the actual Worker fetch handler, but it is not Cloudflare workerd and is not evidence
// of the platform's native FixedLengthStream/R2 implementation.
const testRuntime = {
  nextFixedLengthOptions: {},
  fixedInstances: [],
  diagnostics: [],
};

class FixedLengthStreamTestAdapter {
  constructor(expectedLength) {
    this.records = {
      expectedLength,
      writtenBytes: 0,
      writeCalls: 0,
      closeCalls: 0,
      abortCalls: 0,
      releaseCalls: 0,
      readableCancelCalls: 0,
      readableError: null,
      readableDone: false,
    };
    const options = { ...testRuntime.nextFixedLengthOptions };
    testRuntime.nextFixedLengthOptions = {};
    const records = this.records;
    const native = new TransformStream({
      transform(chunk, controller) {
        records.writeCalls += 1;
        if (options.failWrite) throw new Error('injected FixedLengthStream writer failure');
        records.writtenBytes += chunk.byteLength;
        if (records.writtenBytes > expectedLength) throw new RangeError('adapter length exceeded');
        controller.enqueue(chunk);
      },
      flush() {
        if (records.writtenBytes !== expectedLength) throw new RangeError('adapter length underflow');
      },
    });
    this.readable = {
      get locked() { return native.readable.locked; },
      getReader(...args) { return native.readable.getReader(...args); },
      cancel(reason) {
        records.readableCancelCalls += 1;
        return native.readable.cancel(reason);
      },
    };
    this.writable = {
      getWriter() {
        if (options.failGetWriter) throw new Error('injected FixedLengthStream getWriter failure');
        const writer = native.writable.getWriter();
        return {
          write(chunk) { return writer.write(chunk); },
          close() {
            records.closeCalls += 1;
            return writer.close();
          },
          abort(reason) {
            records.abortCalls += 1;
            return writer.abort(reason);
          },
          releaseLock() {
            records.releaseCalls += 1;
            return writer.releaseLock();
          },
        };
      },
    };
    testRuntime.fixedInstances.push(this);
  }
}

globalThis.FixedLengthStream = FixedLengthStreamTestAdapter;
const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;
console.error = (...args) => {
  try { testRuntime.diagnostics.push(JSON.parse(String(args[0]))); } catch { /* ignore non-diagnostic output */ }
};
console.warn = (...args) => {
  try { testRuntime.diagnostics.push(JSON.parse(String(args[0]))); } catch { /* ignore non-diagnostic output */ }
};

const workerPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../cloudflare/chat-worker/worker.js');
const workerSource = (await readFile(workerPath, 'utf8')).replace('import { DurableObject } from "cloudflare:workers";','class DurableObject {}');
const workerModule = await import(`data:text/javascript;base64,${Buffer.from(workerSource).toString('base64')}`);
const worker = workerModule.default;

const encoder = new TextEncoder();
const tokenFor = (n) => n.toString(16).padStart(64, '0');
async function sha256(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(bytes)].map((item) => item.toString(16).padStart(2, '0')).join('');
}
function makeBody(chunks, options = {}) {
  const state = { cancelled: false, closed: false, errored: false, cancelReason: null, pulls: 0 };
  let index = 0;
  const stream = new ReadableStream({
    pull(controller) {
      state.pulls += 1;
      if (options.readError && index === 0) {
        state.errored = true;
        controller.error(options.readError);
        return;
      }
      if (index < chunks.length) {
        controller.enqueue(chunks[index++]);
        return;
      }
      state.closed = true;
      controller.close();
    },
    cancel(reason) {
      state.cancelled = true;
      state.cancelReason = reason;
    },
  });
  return { stream, state };
}

class MemoryR2 {
  constructor(options = {}) {
    this.options = options;
    this.objects = new Map();
    this.putCalls = 0;
    this.readerDone = false;
    this.readerError = null;
    this.deleted = [];
  }
  async put(key, readable, options) {
    this.putCalls += 1;
    if (this.options.failBeforeRead) throw new Error('injected R2.put permission failure');
    const reader = readable.getReader();
    const chunks = [];
    let size = 0;
    try {
      while (true) {
        const item = await reader.read();
        if (item.done) {
          this.readerDone = true;
          break;
        }
        chunks.push(item.value);
        size += item.value.byteLength;
      }
    } catch (error) {
      this.readerError = error;
      throw new Error(`secondary R2 reader failure: ${error?.message || error}`, { cause: error });
    } finally {
      try { reader.releaseLock(); } catch { /* reader may already be released */ }
    }
    if (this.options.failAfterRead) throw new Error('injected R2.put finalize failure');
    const storedMetadata = { ...(options.customMetadata || {}) };
    if (this.options.overrideTicketHash) storedMetadata.uploadTicketHash = this.options.overrideTicketHash;
    this.objects.set(key, {
      bytes: Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))),
      size,
      customMetadata: storedMetadata,
      httpMetadata: options.httpMetadata,
    });
    return { size, etag: 'mock-etag' };
  }
  async head(key) {
    const object = this.objects.get(key);
    if (!object) return null;
    return { size: object.size, customMetadata: object.customMetadata, httpMetadata: object.httpMetadata };
  }
  async delete(key) {
    this.deleted.push(key);
    this.objects.delete(key);
  }
}

class UploadD1 {
  constructor(ticket, options = {}) {
    this.ticket = { ...ticket };
    this.options = options;
    this.runStatements = [];
  }
  prepare(sql) {
    const db = this;
    db.lastSql = sql;
    return {
      bind(...values) {
        db.lastValues = values;
        return {
          async first() {
            if (sql.includes('SELECT * FROM chat_upload_tickets')) {
              if (values[0] !== db.ticket.ticket_hash || db.ticket.consumed_at || db.ticket.uploaded_at) return null;
              return { ...db.ticket };
            }
            if (sql.includes('SELECT consumed_at,uploaded_at,failed_at')) {
              if (values[0] !== db.ticket.ticket_hash) return null;
              return {
                consumed_at: db.ticket.consumed_at,
                uploaded_at: db.ticket.uploaded_at,
                failed_at: db.ticket.failed_at,
              };
            }
            return null;
          },
          async run() {
            db.runStatements.push({ sql, values });
            if (sql.includes('UPDATE chat_upload_tickets SET consumed_at=')) {
              if (db.ticket.consumed_at || db.ticket.uploaded_at) return { meta: { changes: 0 } };
              db.ticket.consumed_at = values[0];
              return { meta: { changes: 1 } };
            }
            if (sql.includes('UPDATE chat_upload_tickets SET uploaded_at=')) {
              if (db.options.finalizeMode === 'throw_before_commit') throw new Error('injected D1 finalize failure');
              if (db.ticket.uploaded_at || db.ticket.failed_at) return { meta: { changes: 0 } };
              db.ticket.uploaded_at = values[0];
              if (db.options.finalizeMode === 'commit_then_throw') throw new Error('injected ambiguous D1 response after commit');
              return { meta: { changes: 1 } };
            }
            if (sql.includes('UPDATE chat_upload_tickets SET failed_at=')) {
              if (db.ticket.consumed_at && !db.ticket.uploaded_at && !db.ticket.failed_at) {
                db.ticket.failed_at = values[0];
                return { meta: { changes: 1 } };
              }
              return { meta: { changes: 0 } };
            }
            return { meta: { changes: 1 } };
          },
        };
      },
    };
  }
}

function makeUploadTicket(tokenHash, mimeType, size, key = 'chat/conversation-test/object-test') {
  return {
    ticket_hash: tokenHash,
    user_id: 'unit-user-1',
    conversation_id: 'conversation-test',
    object_key: key,
    mime_type: mimeType,
    filename: 'test-file',
    size_bytes: size,
    upload_expires_at: '2999-01-01T00:00:00.000Z',
    expires_at: '2999-01-01T00:00:00.000Z',
    consumed_at: null,
    uploaded_at: null,
    failed_at: null,
  };
}
async function runUpload({ token = tokenFor(1), chunks, mimeType = 'image/jpeg', expectedSize, bodyOptions = {}, r2Options = {}, d1Options = {}, seedObjects = [] }) {
  const tokenHash = await sha256(token);
  const ticket = makeUploadTicket(tokenHash, mimeType, expectedSize);
  const db = new UploadD1(ticket, d1Options);
  const r2 = new MemoryR2(r2Options);
  for (const [key, value] of seedObjects) r2.objects.set(key, value);
  const body = makeBody(chunks, bodyOptions);
  testRuntime.fixedInstances = [];
  testRuntime.diagnostics = [];
  const request = new Request(`https://chat.example/api/chat/upload/${token}`, {
    method: 'PUT',
    headers: {
      origin: 'https://paineltermocompromisso.vercel.app',
      'content-type': mimeType,
    },
    body: body.stream,
    duplex: 'half',
  });
  const response = await worker.fetch(request, { DB: db, CHAT_MEDIA: r2 });
  const payload = await response.json();
  return { response, payload, db, r2, body, fixed: testRuntime.fixedInstances[0], diagnostics: testRuntime.diagnostics };
}

// O domínio oficial precisa passar pelo preflight antes de qualquer PUT.
{
  const origin = "https://paineltermocompromisso.vercel.app";
  const request = new Request(`https://chat.example/api/chat/upload/${tokenFor(90)}`, {
    method: "OPTIONS",
    headers: {
      origin,
      "access-control-request-method": "PUT",
      "access-control-request-headers": "content-type",
    },
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
  assert.match(response.headers.get("access-control-allow-methods") || "", /PUT/);
  assert.match(response.headers.get("access-control-allow-headers") || "", /content-type/i);
}
console.log("PASS: domínio oficial recebe os cabeçalhos CORS necessários para o upload");

// O domínio anterior permanece autorizado durante a transição.
{
  const origin = "https://painel-termo-compromisso.vercel.app";
  const request = new Request(`https://chat.example/api/chat/upload/${tokenFor(91)}`, {
    method: "OPTIONS",
    headers: { origin, "access-control-request-method": "PUT" },
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 204);
  assert.equal(response.headers.get("access-control-allow-origin"), origin);
}

// Uma origem não cadastrada continua bloqueada.
{
  const request = new Request(`https://chat.example/api/chat/upload/${tokenFor(92)}`, {
    method: "OPTIONS",
    headers: { origin: "https://nao-autorizado.example", "access-control-request-method": "PUT" },
  });
  const response = await worker.fetch(request, {});
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("access-control-allow-origin"), null);
}
console.log("PASS: preflight continua bloqueando origens que não estão na allowlist");

function assertSourceSettled(state) {
  assert.ok(state.closed || state.cancelled || state.errored, 'request source must close, cancel, or error');
}

function chunksFrom(buffer, size = buffer.length) {
  const bytes = new Uint8Array(buffer);
  const chunks = [];
  for (let i = 0; i < bytes.length; i += size) chunks.push(bytes.slice(i, i + size));
  return chunks;
}

// 1. Happy path for both media types, exact byte count, D1 finalization and one-shot ticket.
for (const [mimeType, data] of [
  ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x11, 0x22, 0x33])],
  ['audio/webm', Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x11, 0x22, 0x33, 0x44])],
]) {
  const result = await runUpload({ chunks: chunksFrom(data, 2), mimeType, expectedSize: data.length });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.uploaded, true);
  assert.equal(result.payload.size, data.length);
  assert.equal(result.r2.objects.get('chat/conversation-test/object-test').bytes.equals(data), true);
  assert.ok(result.db.ticket.consumed_at);
  assert.ok(result.db.ticket.uploaded_at);
  assert.equal(result.db.ticket.failed_at, null);
  assert.equal(result.fixed.records.closeCalls, 1);
  assert.equal(result.fixed.records.abortCalls, 0);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assert.equal(result.r2.readerDone, true);
  assert.equal(result.body.state.closed, true);
  assert.equal(result.body.state.cancelled, false);
  assert.equal(result.fixed.records.readableCancelCalls, 0);
}
console.log('PASS: Worker fetch path uploads exact-size image/jpeg and audio/webm streams and finalizes D1');

// 2. Smaller and larger bodies are rejected by the Worker's own streaming byte counter.
{
  const result = await runUpload({ chunks: chunksFrom(Buffer.alloc(8), 2), expectedSize: 9 });
  assert.equal(result.response.status, 400);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_SIZE_MISMATCH');
  assert.equal(result.payload.phase, 'stream_validation');
  assert.equal(result.r2.objects.size, 0);
  assert.ok(result.db.ticket.failed_at);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assertSourceSettled(result.body.state);
}
{
  const result = await runUpload({ chunks: chunksFrom(Buffer.alloc(10), 2), expectedSize: 9 });
  assert.equal(result.response.status, 413);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_SIZE_LIMIT');
  assert.equal(result.payload.phase, 'stream_validation');
  assert.equal(result.r2.objects.size, 0);
  assert.ok(result.db.ticket.failed_at);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assertSourceSettled(result.body.state);
}
console.log('PASS: underlength and overlength request bodies are rejected without retaining partial R2 objects');

// 3. Preparation failure cancels the source and FixedLengthStream before any R2.put starts.
{
  testRuntime.nextFixedLengthOptions = { failGetWriter: true };
  const result = await runUpload({ chunks: chunksFrom(Buffer.alloc(12), 3), expectedSize: 12 });
  assert.equal(result.response.status, 502);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_STREAM_FAILED');
  assert.equal(result.payload.phase, 'stream_setup');
  assert.equal(result.r2.putCalls, 0);
  assertSourceSettled(result.body.state);
  assert.equal(result.fixed.records.readableCancelCalls, 1);
  assert.equal(result.fixed.records.releaseCalls, 0); // writer acquisition failed before a lock existed.
}
console.log('PASS: stream setup failure cancels prepared streams and never starts R2.put');

// 3. Failure to read request.body is registered before the dependent R2 read error.
{
  const sourceError = new TypeError('original request body read failure');
  const result = await runUpload({
    chunks: [], expectedSize: 16, bodyOptions: { readError: sourceError },
  });
  assert.equal(result.response.status, 502);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_STREAM_FAILED');
  assert.equal(result.payload.phase, 'upload_stream');
  const diagnostic = result.diagnostics.find((entry) => entry.step === 'upload_stream');
  assert.equal(diagnostic.errorName, 'TypeError');
  assert.match(diagnostic.errorMessage, /original request body read failure/);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assert.equal(result.r2.objects.size, 0);
}
console.log('PASS: request-body read failure remains the primary cause when R2 also rejects the errored stream');

// 5. A write error on FixedLengthStream is captured at the write boundary, before abort propagation.
{
  testRuntime.nextFixedLengthOptions = { failWrite: true };
  const result = await runUpload({ chunks: chunksFrom(Buffer.alloc(16), 4), expectedSize: 16 });
  assert.equal(result.response.status, 502);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_STREAM_FAILED');
  const diagnostic = result.diagnostics.find((entry) => entry.step === 'upload_stream');
  assert.match(diagnostic.errorMessage, /injected FixedLengthStream writer failure/);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assertSourceSettled(result.body.state);
  assert.equal(result.fixed.records.readableCancelCalls, 1);
  assert.equal(result.r2.objects.size, 0);
}
console.log('PASS: FixedLengthStream writer failure is retained as the original stream failure');

// 6. An independent R2.put rejection is classified as R2 and cancels the input and writer.
{
  const result = await runUpload({
    chunks: chunksFrom(Buffer.alloc(32), 4), expectedSize: 32, r2Options: { failBeforeRead: true },
  });
  assert.equal(result.response.status, 502);
  assert.equal(result.payload.code, 'CHAT_R2_PUT_FAILED');
  assert.equal(result.payload.phase, 'r2_put');
  const diagnostic = result.diagnostics.find((entry) => entry.step === 'r2_put');
  assert.match(diagnostic.errorMessage, /injected R2.put permission failure/);
  assertSourceSettled(result.body.state);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.fixed.records.readableCancelCalls, 1);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assert.equal(result.r2.objects.size, 0);
}
console.log('PASS: independent R2.put failure is diagnosed as R2 and cancels pending input/output streams');

// 7. Pipe + R2 failure together: the pipe's original failure cannot be replaced by R2's secondary error.
{
  const sourceError = new TypeError('primary stream fault wins');
  const result = await runUpload({ chunks: [], expectedSize: 4, bodyOptions: { readError: sourceError } });
  const diagnostic = result.diagnostics.find((entry) => entry.step === 'upload_stream');
  assert.equal(diagnostic.errorName, 'TypeError');
  assert.match(diagnostic.errorMessage, /primary stream fault wins/);
  assert.doesNotMatch(diagnostic.errorMessage, /secondary R2 reader failure/);
  assert.equal(result.fixed.records.releaseCalls, 1);
  assert.equal(result.fixed.records.abortCalls >= 1, true);
  assert.equal(result.r2.readerError instanceof Error, true);
  assertSourceSettled(result.body.state);
  assert.equal(result.r2.objects.size, 0);
}
console.log('PASS: simultaneous pipe/R2 rejection preserves the original pipe error and settles locks');

// 8. A D1 finalize failure removes only an object whose metadata proves ownership by this ticket.
{
  const token = tokenFor(7);
  const otherKey = 'chat/conversation-test/other-ticket';
  const legacyKey = 'chat/conversation-test/legacy-object';
  const seedObjects = [
    [otherKey, { size: 3, bytes: Buffer.from('old'), customMetadata: { uploadTicketHash: 'b'.repeat(64), conversationId: 'conversation-test', uploaderId: 'other-user' } }],
    [legacyKey, { size: 3, bytes: Buffer.from('old'), customMetadata: { conversationId: 'conversation-test', uploaderId: 'legacy-user' } }],
  ];
  const result = await runUpload({
    token, chunks: chunksFrom(Buffer.alloc(20, 7), 5), expectedSize: 20,
    d1Options: { finalizeMode: 'throw_before_commit' }, seedObjects,
  });
  assert.equal(result.response.status, 502);
  assert.equal(result.payload.code, 'CHAT_UPLOAD_TICKET_FINALIZE_FAILED');
  assert.equal(result.r2.objects.has('chat/conversation-test/object-test'), false);
  assert.equal(result.r2.objects.has(otherKey), true);
  assert.equal(result.r2.objects.has(legacyKey), true);
  assert.deepEqual(result.r2.deleted, ['chat/conversation-test/object-test']);
  assert.ok(result.db.ticket.failed_at);
}
console.log('PASS: D1 finalize failure cleans only the R2 object owned by the consumed ticket; legacy/other-ticket objects survive');

// 9. Ambiguous D1 finalization reconciles uploaded_at and preserves the confirmed R2 object.
{
  const result = await runUpload({
    token: tokenFor(8), chunks: chunksFrom(Buffer.alloc(24, 8), 6), expectedSize: 24,
    mimeType: 'audio/webm', d1Options: { finalizeMode: 'commit_then_throw' },
  });
  assert.equal(result.response.status, 200);
  assert.equal(result.payload.uploaded, true);
  assert.ok(result.db.ticket.uploaded_at);
  assert.equal(result.db.ticket.failed_at, null);
  assert.equal(result.r2.objects.has('chat/conversation-test/object-test'), true);
  assert.deepEqual(result.r2.deleted, []);
}
console.log('PASS: ambiguous D1 finalize response is reconciled without deleting an already-confirmed object');

// 10. Cleanup refuses to delete an object at the ticket key when ownership metadata does not match.
{
  const token = tokenFor(9);
  const tokenHash = await sha256(token);
  const ticket = makeUploadTicket(tokenHash, 'image/jpeg', 4);
  const d1 = new UploadD1(ticket, { finalizeMode: 'throw_before_commit' });
  const r2 = new MemoryR2({ overrideTicketHash: 'c'.repeat(64) });
  const body = makeBody(chunksFrom(Buffer.alloc(4), 4));
  const request = new Request(`https://chat.example/api/chat/upload/${token}`, {
    method: 'PUT', headers: { origin: 'https://paineltermocompromisso.vercel.app', 'content-type': 'image/jpeg' },
    body: body.stream, duplex: 'half',
  });
  testRuntime.fixedInstances = [];
  testRuntime.diagnostics = [];
  const response = await worker.fetch(request, { DB: d1, CHAT_MEDIA: r2 });
  assert.equal(response.status, 502);
  assert.equal(r2.objects.has(ticket.object_key), true);
  assert.deepEqual(r2.deleted, []);
}
console.log('PASS: cleanup preserves an object whose metadata does not prove ownership by the failed ticket');

// 11. A consumed ticket cannot be replayed, even after the first upload succeeds.
{
  const token = tokenFor(10);
  const first = await runUpload({ token, chunks: chunksFrom(Buffer.alloc(5), 5), expectedSize: 5 });
  assert.equal(first.response.status, 200);
  const secondRequest = new Request(`https://chat.example/api/chat/upload/${token}`, {
    method: 'PUT',
    headers: { origin: 'https://paineltermocompromisso.vercel.app', 'content-type': 'image/jpeg' },
    body: new Blob([Buffer.alloc(5)]).stream(),
    duplex: 'half',
  });
  const second = await worker.fetch(secondRequest, { DB: first.db, CHAT_MEDIA: first.r2 });
  assert.equal(second.status, 410);
  assert.equal(first.r2.putCalls, 1);
}
console.log('PASS: upload ticket remains single-use after success');

// 12. Admin DB harness: the real route must finish the list SELECT before issuing delivery UPDATE.
class AdminD1 {
  constructor({ failList = false, failDeliveryUpdate = false, role = 'super_admin', conversationCount = 2 } = {}) {
    this.failList = failList;
    this.failDeliveryUpdate = failDeliveryUpdate;
    this.role = role;
    this.conversationInsertCount = 0;
    this.conversationDeleteCount = 0;
    this.lastListSql = "";
    this.attachments = [];
    this.attachmentQueries = [];
    this.deliveryUpdates = [];
    this.readUpdates = [];
    this.conversation = { id: 'conversation-A', user_role: 'unit', unit_code: 'A', user_id: 'unit-user-1' };
    if (conversationCount === 2) {
      this.list = [{ id: 'conversation-A' }, { id: 'conversation-B' }];
      this.messages = [
        { id: 'm-unit', conversation_id: 'conversation-A', sender_role: 'unit', created_at: '2026-12-18T00:00:00.000Z', delivered_at: null, read_at: null },
        { id: 'm-operator', conversation_id: 'conversation-B', sender_role: 'operator', created_at: '2026-12-18T00:00:00.000Z', delivered_at: null, read_at: null },
        { id: 'm-admin', conversation_id: 'conversation-A', sender_role: 'super_admin', created_at: '2026-12-18T00:00:00.000Z', delivered_at: null, read_at: null },
        { id: 'm-not-listed', conversation_id: 'conversation-NOT-LISTED', sender_role: 'unit', created_at: '2026-12-18T00:00:00.000Z', delivered_at: null, read_at: null },
        { id: 'm-old', conversation_id: 'conversation-A', sender_role: 'unit', created_at: '2026-12-18T00:00:00.000Z', delivered_at: '2026-01-01T00:00:00.000Z', read_at: '2026-01-02T00:00:00.000Z' },
      ];
    } else {
      this.list = Array.from({ length: conversationCount }, (_, index) => ({ id: `conversation-${index + 1}` }));
      this.messages = this.list.map((conversation, index) => ({
        id: `message-${index + 1}`,
        conversation_id: conversation.id,
        sender_role: index % 2 === 0 ? 'unit' : 'operator',
        delivered_at: null,
        read_at: null,
      }));
      this.messages.push(
        { id: 'm-admin', conversation_id: this.list[0]?.id || 'conversation-1', sender_role: 'super_admin', delivered_at: null, read_at: null },
        { id: 'm-not-listed', conversation_id: 'conversation-NOT-LISTED', sender_role: 'unit', delivered_at: null, read_at: null },
      );
    }
  }
  prepare(sql) {
    const db = this;
    let values = [];
    const statement = {
      bind(...args) { values = args; db.lastValues = values; return statement; },
      async first() {
        db.lastSql = sql;
        if (sql.includes('FROM chat_sessions cs')) {
          const isAdmin = db.role === 'super_admin';
          return {
            chat_session_id: 'session-test',
            front: isAdmin ? 'chat_admin' : 'units',
            session_role: db.role,
            session_unit: isAdmin ? null : 'A',
            expires_at: '2999-01-01T00:00:00.000Z',
            last_seen_at: new Date().toISOString(),
            id: isAdmin ? 'admin-user' : 'unit-user-1',
            username: isAdmin ? 'admin' : 'unit-user',
            display_name: isAdmin ? 'Admin' : 'Unidade A',
            role: db.role,
            unit_code: isAdmin ? null : 'A',
            active: 1,
            must_change_password: 0,
            unit_name: isAdmin ? null : 'Unidade A',
          };
        }
        if (sql.includes('SELECT * FROM chat_conversations') && sql.includes('WHERE user_id=?')) {
          return db.conversation ? { ...db.conversation } : null;
        }
        if (sql.includes('SELECT * FROM chat_conversations') && sql.includes('WHERE id=?')) {
          return db.conversation ? { ...db.conversation } : null;
        }
        if (sql.includes('SELECT COUNT(*) AS total')) return { total: 1 };
        if (sql.includes('SELECT created_at FROM chat_messages')) return null;
        return null;
      },
      async all() {
        db.lastSql = sql;
        if (sql.includes('SELECT c.*')) {
          db.lastListSql = sql;
          if (db.failList) throw new Error('simulated admin list SELECT failure');
          let rows = db.list.map((item) => ({ ...item }));
          if (sql.includes('AND EXISTS (SELECT 1 FROM chat_messages')) {
            rows = rows.filter(item => db.messages.some(message => message.conversation_id === item.id));
          }
          return { results: rows };
        }
        if (sql.includes('SELECT id,message_id,conversation_id')) {
          db.attachmentQueries.push({ sql, values: [...values] });
          assert.equal(values.length, 1, 'attachment lookup must bind a single JSON array');
          assert.equal(typeof values[0], 'string');
          assert.match(sql, /message_id IN \(SELECT value FROM json_each\(\?1\)\)/);
          const messageIds = JSON.parse(values[0]);
          return { results: db.attachments.filter(attachment => messageIds.includes(attachment.message_id)) };
        }
        if (sql.includes('SELECT id,delivered_at,read_at')) {
          const [conversationId, senderRole, afterDelivered, throughDelivered, afterRead, throughRead] = values;
          const results = db.messages.filter(message =>
            message.conversation_id === conversationId && message.sender_role === senderRole &&
            ((message.delivered_at && message.delivered_at >= afterDelivered && message.delivered_at <= throughDelivered) ||
             (message.read_at && message.read_at >= afterRead && message.read_at <= throughRead))
          ).map(({id,delivered_at,read_at})=>({id,delivered_at,read_at}));
          return { results };
        }
        if (sql.includes('SELECT * FROM chat_messages')) {
          const conversationId = values[0];
          let results = db.messages.filter(message => message.conversation_id === conversationId);
          if (sql.includes('created_at>?')) {
            const [, afterAt, sameAt, afterId] = values;
            results = results.filter(message => message.created_at > afterAt ||
              (message.created_at === sameAt && message.id > afterId));
            results.sort((a,b)=>a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id));
          } else {
            results.sort((a,b)=>b.created_at.localeCompare(a.created_at)||b.id.localeCompare(a.id));
          }
          return { results: results.slice(0,200).map(message=>({...message,attachments:[]})) };
        }
        return { results: [] };
      },
      async run() {
        db.lastSql = sql;
        db.lastValues = values;
        if (sql.includes('INSERT OR IGNORE INTO chat_conversations')) {
          const [id,userId,userRole,userName,unitCode,createdAt,updatedAt] = values;
          if (!db.conversation) {
            db.conversation = { id,user_id:userId,user_role:userRole,user_name:userName,unit_code:unitCode,created_at:createdAt,updated_at:updatedAt };
            db.conversationInsertCount += 1;
          }
          return { meta: { changes: 1 } };
        }
        if (sql.includes('DELETE FROM chat_conversations')) {
          const [conversationId,userId,guardConversationId] = values;
          const canDelete = db.conversation && db.conversation.id === conversationId &&
            db.conversation.user_id === userId &&
            !db.messages.some(message => message.conversation_id === guardConversationId);
          if (canDelete) {
            db.conversation = null;
            db.conversationDeleteCount += 1;
            return { meta: { changes: 1 } };
          }
          return { meta: { changes: 0 } };
        }
        if (sql.includes('UPDATE chat_messages') && sql.includes('read_at=CASE WHEN ?2=1')) {
          db.deliveryUpdates.push({ sql, values: [...values] });
          const [timestamp, markRead, conversationId, idsJson] = values;
          const ids = JSON.parse(idsJson);
          const incomingRole = db.role === 'super_admin'
            ? (senderRole) => senderRole === 'unit' || senderRole === 'operator'
            : (senderRole) => senderRole === 'super_admin';
          for (const message of db.messages) {
            if (message.conversation_id === conversationId && ids.includes(message.id) && incomingRole(message.sender_role)) {
              if (message.delivered_at === null) message.delivered_at = timestamp;
              if (Number(markRead) === 1 && message.read_at === null) message.read_at = timestamp;
            }
          }
          return { meta: { changes: 1 } };
        }
        if (sql.includes('UPDATE chat_messages SET delivered_at=COALESCE')) {
          db.deliveryUpdates.push({ sql, values: [...values] });
          if (db.failDeliveryUpdate && sql.includes("sender_role IN ('unit','operator')")) {
            throw new Error('simulated transient admin delivery UPDATE failure');
          }
          const deliveryAt = values[0];
          const unitUnreadQuery = sql.includes('conversation_id IN (SELECT id FROM chat_conversations');
          const ids = sql.includes('json_each')
            ? JSON.parse(values[1])
            : sql.includes(' IN (?,') ? values.slice(1) : [values[1]];
          if (sql.includes('json_each')) {
            assert.equal(values.length, 2, 'delivery UPDATE must bind only timestamp + one JSON array');
            assert.equal(typeof values[1], 'string');
          }
          const incomingRole = sql.includes("sender_role='super_admin'")
            ? (senderRole) => senderRole === 'super_admin'
            : sql.includes("sender_role IN ('unit','operator')")
              ? (senderRole) => senderRole === 'unit' || senderRole === 'operator'
              : (senderRole) => senderRole !== 'super_admin';
          for (const message of db.messages) {
            const matchesConversation = unitUnreadQuery
              ? message.conversation_id === db.conversation.id
              : ids.includes(message.conversation_id);
            if (matchesConversation && incomingRole(message.sender_role) && message.delivered_at === null) {
              message.delivered_at = deliveryAt;
            }
          }
          return { meta: { changes: 1 } };
        }
        if (sql.includes('UPDATE chat_messages SET read_at=COALESCE')) {
          db.readUpdates.push({ sql, values: [...values] });
          const [readAt, conversationId] = values;
          const incomingRole = sql.includes("sender_role='super_admin'")
            ? (senderRole) => senderRole === 'super_admin'
            : (senderRole) => senderRole !== 'super_admin';
          for (const message of db.messages) {
            if (message.conversation_id === conversationId && incomingRole(message.sender_role) && message.read_at === null) {
              message.read_at = readAt;
            }
          }
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 1 } };
      },
    };
    return statement;
  }
}
async function adminRequest(db, route, role = 'super_admin') {
  const isAdmin = role === 'super_admin';
  const cookieName = isAdmin ? '__Host-termo_chat_service_admin' : '__Host-termo_chat_service_unit';
  const request = new Request(`https://chat.example${route}`, {
    method: 'GET',
    headers: {
      'x-chat-proxy-secret': 'test-proxy-secret',
      'x-chat-front': isAdmin ? 'chat_admin' : 'units',
      cookie: `${cookieName}=test-service-session`,
    },
  });
  return worker.fetch(request, { DB: db, CHAT_MEDIA: {}, CHAT_WORKER_PROXY_SECRET: 'test-proxy-secret' });
}

async function unitChatRequest(db, route, method = 'GET', body = undefined) {
  const headers = {
    'x-chat-proxy-secret': 'test-proxy-secret',
    'x-chat-front': 'units',
    cookie: '__Host-termo_chat_service_unit=test-service-session',
  };
  const init = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const request = new Request('https://chat.example' + route, init);
  return worker.fetch(request, { DB: db, CHAT_MEDIA: {}, CHAT_WORKER_PROXY_SECRET: 'test-proxy-secret' });
}

// Conversations can exceed D1's 100-bind ceiling; attachment lookup must use one JSON parameter.
{
  const db = new AdminD1({ role: 'unit' });
  db.messages = Array.from({ length: 125 }, (_, index) => ({
    id: 'message-' + (index + 1),
    conversation_id: 'conversation-A',
    sender_role: 'super_admin',
    created_at: new Date(Date.UTC(2026, 11, 22, 0, 0, index)).toISOString(),
    delivered_at: null,
    read_at: null,
  }));
  db.attachments = [
    { id: 'attachment-image', message_id: 'message-125', conversation_id: 'conversation-A', mime_type: 'image/jpeg', filename: 'image.jpg', size_bytes: 1024 },
    { id: 'attachment-audio', message_id: 'message-124', conversation_id: 'conversation-A', mime_type: 'audio/webm', filename: 'audio.webm', size_bytes: 2048 },
  ];
  const response = await adminRequest(db, '/api/chat/messages?conversationId=conversation-A&read=0', 'unit');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.equal(payload.messages.length, 125);
  assert.equal(db.attachmentQueries.length, 1);
  assert.equal(db.attachmentQueries[0].values.length, 1);
  assert.equal(JSON.parse(db.attachmentQueries[0].values[0]).length, 125);
  assert.match(db.attachmentQueries[0].sql, /json_each\(\?1\)/);
  assert.equal(payload.messages.find(message => message.id === 'message-125').attachments[0].id, 'attachment-image');
  assert.equal(payload.messages.find(message => message.id === 'message-124').attachments[0].id, 'attachment-audio');
}
console.log('PASS: message history with 125 messages loads attachments through one JSON bind parameter');

{
  const db = new AdminD1({ failList: true });
  const response = await adminRequest(db, '/api/chat/admin/conversations');
  assert.equal(response.status, 500);
  assert.equal(db.deliveryUpdates.length, 0);
  assert.equal(db.messages.find((message) => message.id === 'm-unit').delivered_at, null);
}
console.log('PASS: failed admin conversation-list SELECT does not mark messages as delivered');

// A transient delivery UPDATE failure must not hide a list whose SELECT already succeeded.
{
  const db = new AdminD1({ failDeliveryUpdate: true });
  const response = await adminRequest(db, '/api/chat/admin/conversations');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.equal(payload.conversations.length, 2);
  assert.deepEqual(payload.conversations.map((conversation) => conversation.id), ['conversation-A', 'conversation-B']);
  assert.equal(db.deliveryUpdates.length, 1, 'the delivery UPDATE is attempted once after the successful SELECT');
  assert.equal(db.readUpdates.length, 0, 'a delivery failure must never mark messages as read');
  assert.equal(db.messages.find((message) => message.id === 'm-unit').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-unit').read_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-operator').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-operator').read_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-admin').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-not-listed').delivered_at, null);
  const existing = db.messages.find((message) => message.id === 'm-old');
  assert.equal(existing.delivered_at, '2026-01-01T00:00:00.000Z');
  assert.equal(existing.read_at, '2026-01-02T00:00:00.000Z');
  const diagnosticRecord = testRuntime.diagnostics.find((record) => record.code === 'CHAT_ADMIN_DELIVERY_UPDATE_FAILED');
  assert.ok(diagnosticRecord, 'the transient D1 failure must be written to Worker diagnostics');
  assert.equal(diagnosticRecord.step, 'admin_delivery_update');
  assert.equal(diagnosticRecord.d1Outcome, 'delivery_update_failed');
  assert.equal(diagnosticRecord.d1ErrorName, 'Error');
  assert.match(diagnosticRecord.d1ErrorMessage, /simulated transient admin delivery UPDATE failure/);

  // The next successful list poll retries the idempotent UPDATE and records delivery.
  db.failDeliveryUpdate = false;
  const retryResponse = await adminRequest(db, '/api/chat/admin/conversations');
  assert.equal(retryResponse.status, 200);
  assert.equal(db.deliveryUpdates.length, 2);
  assert.ok(db.messages.find((message) => message.id === 'm-unit').delivered_at);
  assert.ok(db.messages.find((message) => message.id === 'm-operator').delivered_at);
  assert.equal(db.messages.find((message) => message.id === 'm-unit').read_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-operator').read_at, null);
}
console.log('PASS: admin inbox remains available after transient delivery UPDATE failure; diagnostics are recorded and next poll retries delivery');

{
  const db = new AdminD1();
  const response = await adminRequest(db, '/api/chat/admin/conversations');
  assert.equal(response.status, 200);
  assert.equal(db.deliveryUpdates.length, 1);
  const update = db.deliveryUpdates[0];
  assert.match(update.sql, /delivered_at IS NULL/);
  assert.match(update.sql, /sender_role IN \('unit','operator'\)/);
  assert.doesNotMatch(update.sql, /read_at/);
  assert.equal(update.values.length, 2);
  assert.deepEqual(JSON.parse(update.values[1]), ['conversation-A', 'conversation-B']);
  assert.match(update.sql, /conversation_id IN \(SELECT value FROM json_each\(\?2\)\)/);
  assert.ok(db.messages.find((message) => message.id === 'm-unit').delivered_at);
  assert.ok(db.messages.find((message) => message.id === 'm-operator').delivered_at);
  assert.equal(db.messages.find((message) => message.id === 'm-unit').read_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-admin').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-not-listed').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-old').delivered_at, '2026-01-01T00:00:00.000Z');
  assert.equal(db.messages.find((message) => message.id === 'm-old').read_at, '2026-01-02T00:00:00.000Z');

  const deliveredAtBeforeRead = db.messages.find((message) => message.id === 'm-unit').delivered_at;
  const readResponse = await adminRequest(db, '/api/chat/messages?conversationId=conversation-A');
  assert.equal(readResponse.status, 200);
  const readMessage = db.messages.find((message) => message.id === 'm-unit');
  assert.equal(readMessage.delivered_at, deliveredAtBeforeRead);
  assert.ok(readMessage.read_at);
  const existing = db.messages.find((message) => message.id === 'm-old');
  assert.equal(existing.delivered_at, '2026-01-01T00:00:00.000Z');
  assert.equal(existing.read_at, '2026-01-02T00:00:00.000Z');
  assert.equal(db.messages.find((message) => message.id === 'm-admin').delivered_at, null);
}
console.log('PASS: admin list records delivery only for returned inbound conversations; later open records read without replacing timestamps');

// D1's 100-bind ceiling is avoided: the route binds a timestamp plus one JSON array for 100/500 IDs.
for (const count of [100, 500]) {
  const db = new AdminD1({ conversationCount: count });
  const response = await adminRequest(db, '/api/chat/admin/conversations');
  assert.equal(response.status, 200);
  const update = db.deliveryUpdates[0];
  assert.ok(update, `expected delivery UPDATE for ${count} conversations`);
  assert.equal(update.values.length, 2);
  const boundIds = JSON.parse(update.values[1]);
  assert.equal(boundIds.length, count);
  assert.equal(new Set(boundIds).size, count);
  assert.match(update.sql, /json_each\(\?2\)/);
  assert.doesNotMatch(update.sql, /\?\s*,\s*\?/);
  assert.equal(db.messages.filter((message) => message.sender_role !== 'super_admin' && boundIds.includes(message.conversation_id) && message.delivered_at !== null).length, count);
  assert.equal(db.messages.filter((message) => message.sender_role !== 'super_admin' && boundIds.includes(message.conversation_id) && message.read_at !== null).length, 0);
  assert.equal(db.messages.find((message) => message.id === 'm-admin').delivered_at, null);
  assert.equal(db.messages.find((message) => message.id === 'm-not-listed').delivered_at, null);
  console.log(`PASS: admin delivery UPDATE supports ${count} IDs using exactly 2 bind parameters`);
}

// Validate json_each + UPDATE semantics with Node's SQLite JSON1 implementation (not D1 runtime).
for (const count of [100, 500]) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`CREATE TABLE chat_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    delivered_at TEXT,
    read_at TEXT
  )`);
  const ids = Array.from({ length: count }, (_, index) => `sqlite-conversation-${index + 1}`);
  const insert = sqlite.prepare('INSERT INTO chat_messages (id, conversation_id, sender_role) VALUES (?, ?, ?)');
  ids.forEach((id, index) => insert.run(`m-${index}`, id, index % 2 === 0 ? 'unit' : 'operator'));
  insert.run('m-admin', ids[0], 'super_admin');
  insert.run('m-outside', 'not-in-list', 'unit');
  const update = sqlite.prepare(`
    UPDATE chat_messages SET delivered_at=COALESCE(delivered_at, ?)
    WHERE delivered_at IS NULL AND sender_role IN ('unit','operator')
      AND conversation_id IN (SELECT value FROM json_each(?))
  `);
  update.run('2026-12-18T00:00:00.000Z', JSON.stringify(ids));
  assert.equal(sqlite.prepare('SELECT count(*) AS total FROM chat_messages WHERE delivered_at IS NOT NULL').get().total, count);
  assert.equal(sqlite.prepare('SELECT count(*) AS total FROM chat_messages WHERE read_at IS NOT NULL').get().total, 0);
  assert.equal(sqlite.prepare("SELECT delivered_at FROM chat_messages WHERE id='m-admin'").get().delivered_at, null);
  assert.equal(sqlite.prepare("SELECT delivered_at FROM chat_messages WHERE id='m-outside'").get().delivered_at, null);
  sqlite.close();
  console.log(`PASS: SQLite json_each UPDATE changes exactly ${count} eligible rows without altering read_at`);
}

// The unread badge endpoint is read-only; delivery is recorded only when messages load.
{
  const db = new AdminD1({ role: 'unit' });
  const unreadResponse = await adminRequest(db, '/api/chat/unread', 'unit');
  assert.equal(unreadResponse.status, 200);
  const adminMessage = db.messages.find((message) => message.id === 'm-admin');
  assert.equal(db.deliveryUpdates.length, 0, 'unread polling must not write delivery timestamps');
  assert.equal(adminMessage.delivered_at, null);
  assert.equal(adminMessage.read_at, null);

  const secondUnreadResponse = await adminRequest(db, '/api/chat/unread', 'unit');
  assert.equal(secondUnreadResponse.status, 200);
  assert.equal(db.deliveryUpdates.length, 0, 'repeated unread polling must remain read-only');

  const deliveryResponse = await adminRequest(db, '/api/chat/messages?conversationId=conversation-A&read=0', 'unit');
  assert.equal(deliveryResponse.status, 200);
  assert.ok(adminMessage.delivered_at, 'loading the conversation records message delivery');
  assert.equal(adminMessage.read_at, null, 'delivery alone does not mark messages as read');
  const deliveredAtBeforeRead = adminMessage.delivered_at;

  const readResponse = await adminRequest(db, '/api/chat/messages?conversationId=conversation-A&read=1', 'unit');
  assert.equal(readResponse.status, 200);
  assert.equal(adminMessage.delivered_at, deliveredAtBeforeRead, 'subsequent reads must not rewrite delivery time');
  assert.ok(adminMessage.read_at, 'opening the conversation as read records the read timestamp');
}
console.log('PASS: unread badge polling is read-only; opening the chat records delivery/read at the appropriate time');


// Incremental chat polling returns only new messages and receipt changes; an empty
// poll performs no delivery/read UPDATE.
{
  const db = new AdminD1({ role: 'super_admin' });
  const initialResponse = await adminRequest(db, '/api/chat/messages?conversationId=conversation-A&read=1');
  assert.equal(initialResponse.status, 200);
  const initial = await initialResponse.json();
  assert.ok(initial.messageCursor?.createdAt);
  assert.ok(initial.statusCursor);
  assert.ok(initial.messages.length >= 1);
  assert.equal(db.deliveryUpdates.length, 1, 'initial load marks only incoming messages in one UPDATE');

  const outgoing = db.messages.find(message => message.id === 'm-admin');
  outgoing.delivered_at = new Date().toISOString();
  outgoing.read_at = outgoing.delivered_at;
  const newMessageAt = new Date(Date.parse(initial.messageCursor.createdAt) + 2).toISOString();
  db.messages.push({
    id: 'm-new-unit', conversation_id: 'conversation-A', sender_role: 'unit',
    created_at: newMessageAt, delivered_at: null, read_at: null, attachments: [],
  });
  await new Promise(resolve => setTimeout(resolve, 5));

  const incrementalUrl = '/api/chat/messages?conversationId=conversation-A&read=1' +
    '&afterAt=' + encodeURIComponent(initial.messageCursor.createdAt) +
    '&afterId=' + encodeURIComponent(initial.messageCursor.id || '') +
    '&statusAfter=' + encodeURIComponent(initial.statusCursor);
  const incrementalResponse = await adminRequest(db, incrementalUrl);
  assert.equal(incrementalResponse.status, 200);
  const incremental = await incrementalResponse.json();
  assert.deepEqual(incremental.messages.map(message => message.id), ['m-new-unit']);
  assert.ok(incremental.messages[0].delivered_at);
  assert.ok(incremental.messages[0].read_at);
  assert.ok(incremental.statusUpdates.some(status => status.id === 'm-admin' && status.read_at));
  assert.equal(db.deliveryUpdates.length, 2, 'only the newly received message is marked delivered/read');

  const nextUrl = '/api/chat/messages?conversationId=conversation-A&read=1' +
    '&afterAt=' + encodeURIComponent(incremental.messageCursor.createdAt) +
    '&afterId=' + encodeURIComponent(incremental.messageCursor.id || '') +
    '&statusAfter=' + encodeURIComponent(incremental.statusCursor);
  const emptyResponse = await adminRequest(db, nextUrl);
  assert.equal(emptyResponse.status, 200);
  const empty = await emptyResponse.json();
  assert.equal(empty.messages.length, 0);
  assert.equal(empty.statusUpdates.length, 0);
  assert.equal(db.deliveryUpdates.length, 2, 'empty polling must not issue any delivery/read UPDATE');
}
console.log('PASS: incremental chat polling fetches only new messages and changed receipts; empty polls are read-only');

// Opening a unit chat is read-only when the unit has no prior conversation.
{
  const db = new AdminD1({ role: 'unit' });
  db.conversation = null;
  const response = await unitChatRequest(db, '/api/chat/conversation');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.equal(payload.conversation, null);
  assert.equal(db.conversationInsertCount, 0);
}
console.log('PASS: opening a unit chat with no history does not create an empty conversation');

// Creation happens only after an explicit action to start a conversation.
{
  const db = new AdminD1({ role: 'unit' });
  db.conversation = null;
  const response = await unitChatRequest(db, '/api/chat/conversation', 'POST', {});
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.ok(payload.conversation && payload.conversation.id);
  assert.equal(payload.conversation.unit_code, 'A');
  assert.equal(db.conversationInsertCount, 1);
}
console.log('PASS: explicit conversation creation remains unit-scoped');

// Old empty rows are kept in D1 but excluded from the admin pending inbox.
{
  const db = new AdminD1();
  db.list.push({ id: 'conversation-empty-codo' });
  const response = await adminRequest(db, '/api/chat/admin/conversations');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(payload.conversations.map(item => item.id), ['conversation-A', 'conversation-B']);
  assert.match(db.lastListSql, /EXISTS \(SELECT 1 FROM chat_messages/);
}
console.log('PASS: empty conversation shells do not appear in the admin inbox');

// A failed first upload can safely discard the conversation it just opened.
{
  const db = new AdminD1({ role: 'unit' });
  db.messages = [];
  const response = await unitChatRequest(db, '/api/chat/conversation', 'DELETE');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.equal(payload.discarded, true);
  assert.equal(db.conversation, null);
  assert.equal(db.conversationDeleteCount, 1);
}
console.log('PASS: an unsent empty unit conversation can be discarded after a failed attachment upload');

// A conversation with real messages can never be discarded by the cleanup route.
{
  const db = new AdminD1({ role: 'unit' });
  const response = await unitChatRequest(db, '/api/chat/conversation', 'DELETE');
  const payload = await response.json();
  assert.equal(response.status, 200);
  assert.equal(payload.success, true);
  assert.equal(payload.discarded, false);
  assert.ok(db.conversation && db.conversation.id === 'conversation-A');
  assert.equal(db.conversationDeleteCount, 0);
}
console.log('PASS: cleanup refuses to delete a conversation that already contains messages');


// Signed identity bootstrap mirrors only the minimum identity fields into the destination D1.
{
  class IdentityD1 {
    constructor(){this.statements=[];}
    prepare(sql){const db=this;return{bind(...values){return{
      async run(){db.statements.push({sql,values});return{meta:{changes:1}};},
      async first(){db.statements.push({sql,values});return null;}
    };}};}
  }
  const secret="identity-secret-test",proxy="destination-proxy-test",now=Math.floor(Date.now()/1000);
  const claims={purpose:"chat-identity",front:"units",userId:"unit-identity-1",username:"SME",displayName:"SME",role:"operator",unitCode:"SME",unitName:"SME",mustChangePassword:false,issuedAt:now,expiresAt:now+300};
  const encoded=Buffer.from(JSON.stringify(claims)).toString("base64url");
  const key=await crypto.subtle.importKey("raw",new TextEncoder().encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  const signature=Buffer.from(await crypto.subtle.sign("HMAC",key,new TextEncoder().encode(encoded))).toString("base64url");
  const db=new IdentityD1(),env={DB:db,CHAT_IDENTITY_TOKEN_SECRET:secret,CHAT_WORKER_PROXY_SECRET:proxy};
  const response=await worker.fetch(new Request("https://worker.test/api/chat/session",{method:"POST",headers:{"x-chat-proxy-secret":proxy,"x-app-front":"units","x-chat-identity-token":encoded+"."+signature,"content-type":"application/json"},body:"{}"}),env,{});
  const payload=await response.json();
  assert.equal(response.status,200);assert.equal(payload.success,true);assert.equal(payload.user.id,"unit-identity-1");
  assert.ok(response.headers.get("set-cookie").includes("__Host-termo_chat_service_unit="));
  assert.equal(db.statements.length,3);
  assert.match(db.statements[0].sql,/INSERT INTO units/);
  assert.match(db.statements[1].sql,/INSERT INTO users/);
  assert.match(db.statements[2].sql,/identity_expires_at/);
}
console.log("PASS: destination Worker verifies signed identity, mirrors minimal user/unit and issues its own session");

// An expired or tampered identity token is rejected before touching destination D1.
{
  class IdentityD1 { constructor(){this.count=0;} prepare(){const db=this;return{bind(){return{async run(){db.count++;return{meta:{changes:1}};},async first(){return null;}};}};} }
  const db=new IdentityD1(),proxy="destination-proxy-test";
  const response=await worker.fetch(new Request("https://worker.test/api/chat/session",{method:"POST",headers:{"x-chat-proxy-secret":proxy,"x-app-front":"units","x-chat-identity-token":"e30.invalid","content-type":"application/json"},body:"{}"}),{DB:db,CHAT_IDENTITY_TOKEN_SECRET:"identity-secret-test",CHAT_WORKER_PROXY_SECRET:proxy},{});
  const payload=await response.json();assert.equal(response.status,401);assert.equal(payload.code,"CHAT_IDENTITY_TOKEN_INVALID");assert.equal(db.count,0);
}
console.log("PASS: invalid signed identity is rejected without writing destination data");

// Destination chat sessions require a live signed-identity lease on every request.
{
  class LeaseD1 {
    constructor(){this.sql="";}
    prepare(sql){this.sql=sql;return{bind(){return{async first(){return null;}};}};}
  }
  const db=new LeaseD1(),proxy="destination-proxy-test";
  const response=await worker.fetch(new Request("https://worker.test/api/chat/admin/conversations",{headers:{"x-chat-proxy-secret":proxy,"x-chat-front":"chat_admin","cookie":"__Host-termo_chat_service_admin=old-session"}}),{DB:db,CHAT_IDENTITY_TOKEN_SECRET:"identity-secret-test",CHAT_WORKER_PROXY_SECRET:proxy},{});
  const payload=await response.json();
  assert.equal(response.status,401);assert.equal(payload.code,"CHAT_SESSION_EXPIRED");
  assert.match(db.sql,/cs\.identity_expires_at>\?/);
}
console.log("PASS: destination Worker rejects chat sessions after the signed-identity lease expires");

// The source identity endpoint validates the main session without creating an origin chat session.
{
  class SourceD1 {
    constructor(){this.sql="";this.writes=0;}
    prepare(sql){const db=this;db.sql=sql;return{bind(){return{async first(){return{id:"user-source-1",username:"SME",display_name:"SME",role:"operator",unit_code:"SME",active:1,must_change_password:0,unit_name:"SME"};},async run(){db.writes++;return{meta:{changes:1}};}};}};}
  }
  const db=new SourceD1(),proxy="source-proxy-test";
  const response=await worker.fetch(new Request("https://worker.test/api/chat/identity",{method:"POST",headers:{"x-chat-proxy-secret":proxy,"x-app-front":"units","cookie":"__Host-termo_session=main-session"},body:"{}"}),{DB:db,CHAT_WORKER_PROXY_SECRET:proxy},{});
  const payload=await response.json();
  assert.equal(response.status,200);assert.equal(payload.user.id,"user-source-1");assert.match(db.sql,/FROM web_sessions/);assert.equal(db.writes,0);
}
console.log("PASS: source identity endpoint validates primary login without inserting origin chat sessions");

console.error = originalConsoleError;
console.warn = originalConsoleWarn;
console.log('ALL WORKER REGRESSION TESTS PASSED (Node Web Streams adapter; not Cloudflare workerd).');
