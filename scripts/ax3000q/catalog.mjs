// Offline release engineering. Keep signing keys outside the checkout.
import assert from 'node:assert/strict';
import {createPrivateKey, createPublicKey, sign} from 'node:crypto';
import {readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {approvedRows, verifyCandidate} from './register.mjs';

const header = 'SmartSafeHub/ax3000q_v1/catalog/1\n';
export function publicHex(key) {
  const publicKey = key.type === 'private' ? createPublicKey(key) : key;
  assert.equal(publicKey.asymmetricKeyType, 'ed25519');
  return Buffer.from(publicKey.export({format:'jwk'}).x, 'base64url').toString('hex');
}
export function signedCatalog(key, expected, rows) {
  assert.equal(publicHex(key), expected, 'Signing key differs from the compiled authority');
  assert(rows.length > 0);
  const body = rows.join('\n') + '\n';
  approvedRows(body);
  const msg = Buffer.from(header + body);
  assert(msg.length + 64 <= 256 * 1024);
  return Buffer.concat([sign(null, msg, key), msg]);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [command, file, output, ...dirs] = process.argv.slice(2);
  if (command === 'public' && file && !output) {
    console.log(publicHex(createPublicKey(readFileSync(file))));
  } else {
    assert(command === 'sign' && output && dirs.length, 'sign <private-key.pem> <new-output> <reviewed-dir> ...');
    const authority = readFileSync(new URL('../../engine/src/q-authority.hex', import.meta.url),'utf8').trim();
    const rows = dirs.map(verifyCandidate);
    const data = signedCatalog(createPrivateKey(readFileSync(file)), authority, rows);
    writeFileSync(output, data, {flag:'wx'});
    console.log('Signed AX3000Q entries', rows.length);
  }
}
