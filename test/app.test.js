'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { IncomingMessage, ServerResponse } = require('node:http');
const { Socket } = require('node:net');
const { createApp } = require('../src/app');

// Sends one request straight into the Express app, with no socket or port.
function request(app, method, path, body) {
  return new Promise((resolve, reject) => {
    const req = new IncomingMessage(new Socket());
    req.method = method;
    req.url = path;
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    req.headers = payload
      ? { 'content-type': 'application/json', 'content-length': String(payload.length) }
      : {};
    if (payload) req.push(payload);
    req.push(null);

    const res = new ServerResponse(req);
    res.end = (chunk) => {
      const text = chunk ? chunk.toString() : '';
      resolve({ status: res.statusCode, body: text ? JSON.parse(text) : undefined });
      return res;
    };
    app(req, res, reject);
  });
}

function newApp() {
  return createApp({ itemsUrl: 'http://127.0.0.1:9/unused' });
}

async function listTags(app) {
  const res = await request(app, 'GET', '/api/tags');
  assert.equal(res.status, 200);
  return res.body;
}

test('POST /api/tags rejects a 51-character name and stores nothing', async () => {
  const app = newApp();
  await request(app, 'POST', '/api/tags', { name: 'seed' });
  const before = await listTags(app);
  const res = await request(app, 'POST', '/api/tags', { name: 'a'.repeat(51) });
  assert.equal(res.status, 400);
  assert.equal(typeof res.body.error, 'string');
  assert.match(res.body.error, /too long/i);
  assert.deepEqual(await listTags(app), before);
});

test('POST /api/tags accepts and stores a name of exactly 50 characters', async () => {
  const app = newApp();
  const res = await request(app, 'POST', '/api/tags', { name: 'b'.repeat(50) });
  assert.equal(res.status, 201);
  assert.equal(res.body.name, 'b'.repeat(50));
  assert.equal(typeof res.body.id, 'number');
  assert.deepEqual(await listTags(app), [{ id: res.body.id, name: 'b'.repeat(50) }]);
});

test('POST /api/tags measures the limit on the trimmed name', async () => {
  const app = newApp();
  const ok = await request(app, 'POST', '/api/tags', { name: '   ' + 'c'.repeat(50) + '   ' });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.name, 'c'.repeat(50));

  const tooLong = await request(app, 'POST', '/api/tags', { name: '  ' + 'd'.repeat(51) + '  ' });
  assert.equal(tooLong.status, 400);
  assert.match(tooLong.body.error, /too long/i);

  assert.deepEqual(await listTags(app), [{ id: ok.body.id, name: 'c'.repeat(50) }]);
});

test('POST /api/tags creates a short name with the trimmed value', async () => {
  const app = newApp();
  const res = await request(app, 'POST', '/api/tags', { name: '  urgent ' });
  assert.equal(res.status, 201);
  assert.equal(res.body.name, 'urgent');
  assert.equal(typeof res.body.id, 'number');
  assert.deepEqual(await listTags(app), [{ id: res.body.id, name: 'urgent' }]);
});
