import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildLocalCliCommands,
  buildLocalInstallScript,
  parseApexForgeCliArgs,
  sanitizeLocalPort,
} from './localInstallGuide';

test('parseApexForgeCliArgs handles port, host, open, and dev flags', () => {
  const parsed = parseApexForgeCliArgs([
    '--port',
    '4100',
    '--host=0.0.0.0',
    '--open',
    '--build',
  ]);

  assert.equal(parsed.port, 4100);
  assert.equal(parsed.host, '0.0.0.0');
  assert.equal(parsed.open, true);
  assert.equal(parsed.build, true);
  assert.equal(parsed.dev, false);
});

test('sanitizeLocalPort falls back cleanly to 3000 for out-of-range values', () => {
  assert.equal(sanitizeLocalPort(3000), 3000);
  assert.equal(sanitizeLocalPort(8080), 8080);
  assert.equal(sanitizeLocalPort(80), 3000);
  assert.equal(sanitizeLocalPort(99999), 3000);
  assert.equal(sanitizeLocalPort(Number.NaN), 3000);
});

test('buildLocalCliCommands and buildLocalInstallScript include port and launch steps', () => {
  const cmds = buildLocalCliCommands(4321);
  assert.match(cmds.installAndBuild, /npm install/);
  assert.match(cmds.installAndBuild, /npm run build/);
  assert.match(cmds.globalCliLaunch, /apexforge --port 4321 --open/);
  assert.match(cmds.directServerLaunch, /PORT=4321 npm start/);

  const script = buildLocalInstallScript(4321);
  assert.match(script, /^#!\/usr\/bin\/env bash/);
  assert.match(script, /npm link/);
  assert.match(script, /apexforge --port 4321 --open/);
});

test('PWA public icon binaries exist with valid PNG dimensions', () => {
  const expected: Array<[string, number, number]> = [
    ['public/pwa-192x192.png', 192, 192],
    ['public/pwa-512x512.png', 512, 512],
    ['public/pwa-maskable-512x512.png', 512, 512],
    ['public/apple-touch-icon.png', 180, 180],
  ];

  for (const [relPath, w, h] of expected) {
    const absPath = path.resolve(process.cwd(), relPath);
    assert.ok(fs.existsSync(absPath), `Missing icon file: ${relPath}`);
    const bytes = fs.readFileSync(absPath);
    // Verify PNG signature
    assert.deepEqual(
      Array.from(bytes.subarray(0, 8)),
      [137, 80, 78, 71, 13, 10, 26, 10],
      `Invalid PNG signature for ${relPath}`
    );
    assert.equal(bytes.readUInt32BE(16), w, `Unexpected width for ${relPath}`);
    assert.equal(bytes.readUInt32BE(20), h, `Unexpected height for ${relPath}`);
  }
});
