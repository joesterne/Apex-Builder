import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  clearRuntimeSalesforceConfig,
  consumeOAuthState,
  createOAuthState,
  createPkcePair,
  deleteSalesforceSession,
  getEffectiveSalesforceCredentials,
  getRedirectUri,
  getSalesforceSession,
  isAllowedRequestOrigin,
  isAllowedSalesforceHost,
  maskClientId,
  normalizeAllowedSalesforceInstanceUrl,
  renderOAuthCallbackHtml,
  resolveLoginBaseUrl,
  saveSalesforceSession,
  setRuntimeSalesforceConfig,
} from './salesforceOAuth.ts';
import { validateOAuthConfigInput } from '../src/lib/salesforceOAuth.ts';

test('resolves sandbox, production, and validated custom Salesforce login domains', () => {
  assert.equal(resolveLoginBaseUrl('production'), 'https://login.salesforce.com');
  assert.equal(resolveLoginBaseUrl('sandbox'), 'https://test.salesforce.com');
  assert.equal(
    resolveLoginBaseUrl('custom', 'acme--qa.sandbox.my.salesforce.com'),
    'https://acme--qa.sandbox.my.salesforce.com'
  );
  assert.equal(resolveLoginBaseUrl('custom', 'http://localhost:8080'), null);
  assert.equal(resolveLoginBaseUrl('custom', 'https://evil.example.com'), null);
});

test('SSRF allowlist rejects non-Salesforce, private, and non-HTTPS URLs', () => {
  assert.equal(isAllowedSalesforceHost('na174.salesforce.com'), true);
  assert.equal(isAllowedSalesforceHost('dev-ed.develop.my.salesforce.com'), true);
  assert.equal(isAllowedSalesforceHost('169.254.169.254'), false);
  assert.equal(isAllowedSalesforceHost('10.0.0.5'), false);
  assert.equal(isAllowedSalesforceHost('localhost'), false);
  assert.equal(isAllowedSalesforceHost('salesforce.com.attacker.test'), false);

  assert.equal(
    normalizeAllowedSalesforceInstanceUrl('https://acme.my.salesforce.com/services/data'),
    'https://acme.my.salesforce.com'
  );
  assert.equal(normalizeAllowedSalesforceInstanceUrl('http://acme.my.salesforce.com'), null);
  assert.equal(normalizeAllowedSalesforceInstanceUrl('https://127.0.0.1'), null);
});

test('binds OAuth state to browser nonce and enforces single-use consumption', () => {
  const { state, nonce, codeVerifier, codeChallenge } = createOAuthState({
    loginBaseUrl: 'https://test.salesforce.com',
    env: 'sandbox',
  });

  assert.ok(state.length >= 64);
  assert.ok(nonce.length >= 64);
  assert.ok(codeVerifier.length >= 32);
  assert.ok(codeChallenge.length >= 32);
  assert.notEqual(codeChallenge, codeVerifier);

  // Wrong nonce must fail and still consume the pending state
  const badAttempt = consumeOAuthState(state, 'wrong-nonce');
  assert.equal(badAttempt, null);
  const replayAfterBad = consumeOAuthState(state, nonce);
  assert.equal(replayAfterBad, null);

  // Fresh state + matching nonce succeeds once, then rejects replay
  const second = createOAuthState({
    loginBaseUrl: 'https://login.salesforce.com',
    env: 'production',
  });
  const consumed = consumeOAuthState(second.state, second.nonce);
  assert.ok(consumed);
  assert.equal(consumed.env, 'production');
  assert.equal(consumed.loginBaseUrl, 'https://login.salesforce.com');

  const replayed = consumeOAuthState(second.state, second.nonce);
  assert.equal(replayed, null);
});

test('generates valid S256 PKCE code challenge matching verifier', () => {
  const { codeVerifier, codeChallenge } = createPkcePair();
  const expected = crypto
    .createHash('sha256')
    .update(codeVerifier)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  assert.equal(codeChallenge, expected);
});

test('stores, retrieves, and revokes server-side Salesforce sessions cleanly', () => {
  const sid = 'test-sid-123';
  saveSalesforceSession(sid, {
    accessToken: 'sf-access-token',
    refreshToken: 'sf-refresh-token',
    instanceUrl: 'https://acme--uat.sandbox.my.salesforce.com',
    loginBaseUrl: 'https://test.salesforce.com',
    env: 'sandbox',
    username: 'dev@acme.com.uat',
    orgId: '00D000000000001EAA',
    apiVersion: '62.0',
  });

  const session = getSalesforceSession(sid);
  assert.ok(session);
  assert.equal(session.env, 'sandbox');
  assert.equal(session.username, 'dev@acme.com.uat');

  deleteSalesforceSession(sid);
  assert.equal(getSalesforceSession(sid), null);
});

test('validates APP_URL redirect URI and exact Origin CSRF check', () => {
  const prevAppUrl = process.env['APP_URL'];
  process.env['APP_URL'] = 'https://demo-app.run.app/';
  try {
    assert.equal(getRedirectUri('/auth/callback'), 'https://demo-app.run.app/auth/callback');
    assert.equal(isAllowedRequestOrigin('https://demo-app.run.app'), true);
    assert.equal(isAllowedRequestOrigin('http://localhost:3000'), false);
    assert.equal(
      isAllowedRequestOrigin('http://localhost:3000', { allowDirectLocalHttp: true }),
      true
    );
    assert.equal(
      isAllowedRequestOrigin('https://evil.run.app', { allowDirectLocalHttp: true }),
      false
    );
    assert.equal(isAllowedRequestOrigin(undefined), false);
  } finally {
    if (prevAppUrl === undefined) delete process.env['APP_URL'];
    else process.env['APP_URL'] = prevAppUrl;
  }
});

test('renders minimal safe postMessage callback HTML without leaking tokens', () => {
  const html = renderOAuthCallbackHtml(true);
  assert.match(html, /OAUTH_AUTH_SUCCESS/);
  assert.match(html, /window\.opener\.postMessage/);
  assert.doesNotMatch(html, /access_token/i);

  const errHtml = renderOAuthCallbackHtml(false, '<script>alert(1)</script>');
  assert.match(errHtml, /OAUTH_AUTH_ERROR/);
  assert.doesNotMatch(errHtml, /<script>alert/);
});

test('stores runtime OAuth credentials securely on server, masks clientId, and validates UI inputs', () => {
  clearRuntimeSalesforceConfig();
  assert.equal(getEffectiveSalesforceCredentials().source, 'none');

  setRuntimeSalesforceConfig('3MVG9_TEST_CONSUMER_KEY_1234', 'SECRET_KEY_VALUE_9876');
  const effective = getEffectiveSalesforceCredentials();
  assert.equal(effective.source, 'runtime');
  assert.equal(effective.maskedClientId, maskClientId('3MVG9_TEST_CONSUMER_KEY_1234'));
  assert.ok(effective.maskedClientId?.includes('••••'));

  clearRuntimeSalesforceConfig();
  assert.equal(getEffectiveSalesforceCredentials().source, 'none');

  assert.equal(
    validateOAuthConfigInput({
      clientId: 'short',
      clientSecret: 'validsecret123',
      env: 'sandbox',
    }),
    'Consumer Key appears invalid (must be at least 8 non-whitespace characters).'
  );
  assert.equal(
    validateOAuthConfigInput({
      clientId: '3MVG9_VALID_KEY',
      clientSecret: 'validsecret123',
      env: 'custom',
      customDomain: 'http://localhost:3000',
    }),
    'Custom My Domain must be a valid *.my.salesforce.com or *.salesforce.com HTTPS host.'
  );
  assert.equal(
    validateOAuthConfigInput({
      clientId: '3MVG9_VALID_KEY',
      clientSecret: 'validsecret123',
      env: 'production',
    }),
    null
  );
});
