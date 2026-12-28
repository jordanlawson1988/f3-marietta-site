import { test } from 'node:test';
import assert from 'node:assert';
import { createPool, describeDbError } from '../src/lib/dbPool';

const SECRET_URL = 'postgresql://app_owner:s3cret-pw@ep-test-host.example/neondb?sslmode=require';

test('describeDbError keeps the message and the code', () => {
  const err = Object.assign(new Error('Connection terminated unexpectedly'), { code: '57P01' });
  assert.equal(describeDbError(err), 'Connection terminated unexpectedly (code 57P01)');
});

test('describeDbError removes a connection URL from the message', () => {
  const described = describeDbError(new Error(`could not connect to ${SECRET_URL}`));
  assert.ok(!described.includes('s3cret-pw'));
  assert.ok(described.includes('[url removed]'));
});

test('describeDbError copes with values that are not errors', () => {
  assert.equal(describeDbError(undefined), 'no message');
  assert.equal(describeDbError({ type: 'close' }), 'no message');
});

test('createPool handles an idle-client error without logging the client', () => {
  const pool = createPool(SECRET_URL);
  assert.equal(pool.listenerCount('error'), 1);

  // pg-pool attaches the dead client to the error before it emits it.
  const err = Object.assign(new Error('Connection terminated unexpectedly'), {
    client: { config: { connectionString: SECRET_URL }, connectionParameters: { password: 's3cret-pw' } },
  });

  const logged: unknown[][] = [];
  const original = console.error;
  console.error = (...args: unknown[]) => {
    logged.push(args);
  };
  try {
    // With no listener this emit throws, which is what crashed the function and dumped the client.
    assert.doesNotThrow(() => pool.emit('error', err));
  } finally {
    console.error = original;
  }

  assert.equal(logged.length, 1);
  const output = logged[0].map((part) => (typeof part === 'string' ? part : JSON.stringify(part))).join(' ');
  assert.ok(output.includes('Connection terminated unexpectedly'));
  assert.ok(!output.includes('s3cret-pw'));
  assert.ok(!output.includes('ep-test-host'));
});
