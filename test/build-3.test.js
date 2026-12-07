import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BOOKING_STATES,
  BOOKING_TRANSITIONS,
  assertTransition,
  canTransition
} from '../src/domain/bookingStateMachine.js';
import { DomainError } from '../src/domain/errors.js';
import { createApp } from '../src/http/app.js';
import { createRouter } from '../src/http/router.js';
import { loadConfig } from '../src/config.js';

test('booking state machine permits every documented transition', () => {
  const transitions = [
    ['pending', 'paid'],
    ['pending', 'cancelled'],
    ['paid', 'checked_in'],
    ['paid', 'refunded'],
    ['paid', 'cancelled']
  ];

  assert.deepEqual(Object.keys(BOOKING_TRANSITIONS), BOOKING_STATES);

  for (const [from, to] of transitions) {
    assert.equal(canTransition(from, to), true);
    assert.equal(assertTransition(from, to), true);
  }
});

test('booking state machine rejects every undocumented state transition', () => {
  const allowed = new Set([
    'pending->paid',
    'pending->cancelled',
    'paid->checked_in',
    'paid->refunded',
    'paid->cancelled'
  ]);

  for (const from of BOOKING_STATES) {
    for (const to of BOOKING_STATES) {
      if (allowed.has(`${from}->${to}`)) {
        continue;
      }

      assert.equal(canTransition(from, to), false);
      assert.throws(
        () => assertTransition(from, to),
        (error) => error instanceof DomainError && error.code === 'INVALID_TRANSITION'
      );
    }
  }

  assert.equal(canTransition('unknown', 'paid'), false);
  assert.throws(() => assertTransition('unknown', 'paid'), { code: 'INVALID_TRANSITION' });
  assert.equal(canTransition('toString', 'paid'), false);
  assert.throws(() => assertTransition('toString', 'paid'), { code: 'INVALID_TRANSITION' });
  assert.equal(canTransition(Symbol('state'), 'paid'), false);
  assert.throws(() => assertTransition(Symbol('state'), 'paid'), { code: 'INVALID_TRANSITION' });
});

test('router matches method and path parameters without matching unrelated routes', () => {
  const router = createRouter();
  const handler = ({ params }) => params;

  router.get('/api/events/:eventId/bookings/:reference', handler);

  const match = router.match('get', '/api/events/event%201/bookings/ABC-123');
  assert.deepEqual(match.params, { eventId: 'event 1', reference: 'ABC-123' });
  assert.equal(match.handler, handler);
  assert.equal(router.match('POST', '/api/events/event%201/bookings/ABC-123'), null);
  assert.equal(router.match('GET', '/api/events/event%201'), null);
});

test('router validates route registration and malformed encoded parameters', () => {
  const router = createRouter();

  assert.throws(
    () => router.get('/api/items/:id/:id', () => null),
    (error) => error instanceof DomainError && error.code === 'VALIDATION'
  );
  assert.throws(
    () => router.match('GET', '/api/items/%ZZ'),
    (error) => error instanceof DomainError && error.code === 'VALIDATION'
  );
});

async function startApp(t, options = {}) {
  const server = createApp(options);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
  }));
  return `http://127.0.0.1:${server.address().port}`;
}

test('HTTP server answers a real GET /health request', async (t) => {
  const baseUrl = await startApp(t);
  const response = await fetch(`${baseUrl}/health`);

  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { status: 'ok' });
});

test('HTTP errors use the same JSON shape for unknown API routes and bad JSON', async (t) => {
  const router = createRouter();
  router.post('/api/echo', ({ body }) => body);
  const baseUrl = await startApp(t, { router });

  const missing = await fetch(`${baseUrl}/api/missing`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), {
    error: { code: 'NOT_FOUND', message: 'API route not found' }
  });

  const badJson = await fetch(`${baseUrl}/api/echo`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: '{'
  });
  assert.equal(badJson.status, 400);
  assert.deepEqual(await badJson.json(), {
    error: { code: 'INVALID_JSON', message: 'Request body must contain valid JSON' }
  });
});

test('HTTP server serves public files and blocks paths outside public', async (t) => {
  const baseUrl = await startApp(t);

  const page = await fetch(`${baseUrl}/`);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Event Ticketing/);

  const traversal = await fetch(`${baseUrl}/..%2fREADME.md`);
  assert.equal(traversal.status, 404);
  assert.deepEqual(await traversal.json(), {
    error: { code: 'NOT_FOUND', message: 'Resource not found' }
  });
});

test('HTTP server does not expose stack traces from route failures', async (t) => {
  const router = createRouter();
  router.get('/api/failure', () => {
    throw new Error('private failure details');
  });
  const baseUrl = await startApp(t, { router });
  const response = await fetch(`${baseUrl}/api/failure`);
  const body = await response.json();

  assert.equal(response.status, 500);
  assert.deepEqual(body, { error: { code: 'INTERNAL_ERROR', message: 'Internal server error' } });
  assert.equal(JSON.stringify(body).includes('stack'), false);
  assert.equal(JSON.stringify(body).includes('private failure details'), false);
});

test('configuration defaults to port 3000 and validates supplied ports', () => {
  assert.deepEqual(loadConfig({}), { port: 3000 });
  assert.deepEqual(loadConfig({ PORT: '4200' }), { port: 4200 });
  assert.throws(() => loadConfig({ PORT: 'not-a-port' }), { code: 'VALIDATION' });
  assert.throws(() => loadConfig({ PORT: '65536' }), { code: 'VALIDATION' });
});
