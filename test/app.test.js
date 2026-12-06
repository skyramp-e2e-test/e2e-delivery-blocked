'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const net = require('node:net');
const { createApp } = require('../src/app');

// Hands one request straight to the Express app, in this process: no socket
// is opened, and the response is read from what the app passes to res.end().
function dispatch(app, method, url, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? '' : JSON.stringify(body);
    const req = new http.IncomingMessage(new net.Socket());
    req.method = method;
    req.url = url;
    req.headers = payload
      ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) }
      : {};
    if (payload) req.push(payload);
    req.push(null);

    const res = new http.ServerResponse(req);
    res.end = function end(chunk) {
      const text = chunk === undefined ? '' : chunk.toString();
      resolve({ status: this.statusCode, json: async () => JSON.parse(text) });
      return this;
    };
    try {
      app(req, res);
    } catch (err) {
      reject(err);
    }
  });
}

async function withServer(fn) {
  // /api/overview is not used here, so the items address is never called.
  const app = createApp({ itemsUrl: 'http://items.invalid/api/items' });
  await fn(app);
}

function postTag(app, name) {
  return dispatch(app, 'POST', '/api/tags', { name });
}

async function listTags(app) {
  const res = await dispatch(app, 'GET', '/api/tags');
  assert.equal(res.status, 200);
  return res.json();
}

test('POST /api/tags rejects a 51-character name and stores nothing', async () => {
  await withServer(async (base) => {
    const res = await postTag(base, 'a'.repeat(51));
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /too long/i);
    assert.deepEqual(await listTags(base), []);
  });
});

test('POST /api/tags rejects a 200-character name and stores nothing', async () => {
  await withServer(async (base) => {
    const res = await postTag(base, 'a'.repeat(200));
    assert.equal(res.status, 400);
    assert.match((await res.json()).error, /too long/i);
    assert.deepEqual(await listTags(base), []);
  });
});

test('POST /api/tags accepts a name of exactly 50 characters', async () => {
  await withServer(async (base) => {
    const res = await postTag(base, 'b'.repeat(50));
    assert.equal(res.status, 201);
    const tag = await res.json();
    assert.equal(tag.name, 'b'.repeat(50));
    assert.equal(typeof tag.id, 'number');
    assert.deepEqual(await listTags(base), [{ id: tag.id, name: 'b'.repeat(50) }]);

    const short = await postTag(base, 'urgent');
    assert.equal(short.status, 201);
    assert.equal((await short.json()).name, 'urgent');
  });
});

test('POST /api/tags applies the limit to the trimmed name', async () => {
  await withServer(async (base) => {
    const padded50 = await postTag(base, '  ' + 'c'.repeat(50) + '  ');
    assert.equal(padded50.status, 201);
    const tag = await padded50.json();
    assert.equal(tag.name, 'c'.repeat(50));

    const padded51 = await postTag(base, ' ' + 'd'.repeat(51) + ' ');
    assert.equal(padded51.status, 400);
    assert.match((await padded51.json()).error, /too long/i);

    assert.deepEqual(await listTags(base), [{ id: tag.id, name: 'c'.repeat(50) }]);
  });
});
