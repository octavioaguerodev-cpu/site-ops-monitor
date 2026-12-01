import assert from 'node:assert/strict';
import test from 'node:test';

process.env.PANEL_SECRET_KEY = 'unit-test-key';
const { decryptSecret, encryptSecret, isEncrypted } = await import('./crypto.mjs');

test('round-trip and prefix', () => {
  const value = encryptSecret('labtoken');
  assert.ok(isEncrypted(value));
  assert.equal(decryptSecret(value), 'labtoken');
});

test('legacy plaintext passes through', () => {
  assert.equal(decryptSecret('plain-old-token'), 'plain-old-token');
});

test('each encryption uses a fresh IV', () => {
  assert.notEqual(encryptSecret('same'), encryptSecret('same'));
});

test('tampering fails closed', () => {
  const value = encryptSecret('secret');
  const raw = Buffer.from(value.slice('enc:v1:'.length), 'base64url');
  raw[raw.length - 1] ^= 1;
  assert.throws(() => decryptSecret(`enc:v1:${raw.toString('base64url')}`));
});

test('empty values stay empty', () => {
  assert.equal(encryptSecret(''), '');
  assert.equal(decryptSecret(null), null);
});
