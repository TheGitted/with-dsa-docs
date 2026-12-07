import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, listEvents } from '../public/js/api.js';
import { formatPrice } from '../public/js/ui.js';

test('browser API sends bearer auth and search options to the real API', async () => {
  assert.equal(formatPrice(250000), '₦2,500');

  const originalFetch = globalThis.fetch;
  const originalStorageDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const calls = [];
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => 'test-bearer-token' }
  });
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response(JSON.stringify([{ id: 'event-1' }]), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };

  try {
    const events = await listEvents({
      q: 'jazz',
      city: 'Lagos',
      maxPriceCents: 250000,
      sortBy: 'price'
    });

    assert.deepEqual(events, [{ id: 'event-1' }]);
    assert.match(calls[0].url, /^\/api\/events\?/);
    assert.equal(calls[0].options.headers.Authorization, 'Bearer test-bearer-token');
    const query = new URL(calls[0].url, 'http://localhost').searchParams;
    assert.equal(query.get('q'), 'jazz');
    assert.equal(query.get('maxPriceCents'), '250000');
    assert.equal(query.get('sortBy'), 'price');

    globalThis.fetch = async () => new Response(JSON.stringify({
      error: { code: 'UNAUTHENTICATED', message: 'A valid token is required' }
    }), {
      status: 401,
      headers: { 'content-type': 'application/json' }
    });

    await assert.rejects(
      listEvents(),
      (error) => error instanceof ApiError && error.code === 'UNAUTHENTICATED'
    );
  } finally {
    globalThis.fetch = originalFetch;

    if (originalStorageDescriptor === undefined) {
      delete globalThis.localStorage;
    } else {
      Object.defineProperty(globalThis, 'localStorage', originalStorageDescriptor);
    }
  }
});
