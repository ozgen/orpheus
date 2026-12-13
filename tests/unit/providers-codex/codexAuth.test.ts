import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { signIn } from '../../../src/providers/codex/codexAuth.ts';

for (const invalid of [
  'none',
  'nonce',
  'audience',
  'issuer',
  'expired',
  'scope',
  'clientId',
  'state',
] as const) {
  test(`OAuth loopback and ID-token validation: ${invalid}`, async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    let nonce = '';
    let invalidStateRejected = false;
    const attempt = signIn(
      {
        verificationKey: async () => publicKey,
        openExternal: async (url) => {
          const auth = new URL(url);
          nonce = auth.searchParams.get('nonce')!;
          const callback = new URL(auth.searchParams.get('redirect_uri')!);
          callback.searchParams.set('code', 'fake-code');
          callback.searchParams.set(
            'client_id',
            invalid === 'clientId' ? 'dynamic_agent_client' : 'oaiapp_test',
          );
          callback.searchParams.set(
            'state',
            invalid === 'state' ? 'attacker' : auth.searchParams.get('state')!,
          );
          const response = await fetch(callback);
          if (invalid === 'state') {
            invalidStateRejected = response.status === 400;
            callback.searchParams.set('state', auth.searchParams.get('state')!);
            callback.searchParams.set('error', 'access_denied');
            await fetch(callback);
          }
        },
        fetch: async () => {
          const idToken = await new SignJWT({ nonce: invalid === 'nonce' ? 'wrong' : nonce })
            .setProtectedHeader({ alg: 'RS256' })
            .setSubject('verified-user')
            .setIssuer(
              invalid === 'issuer' ? 'https://attacker.example' : 'https://auth.openai.com',
            )
            .setAudience(invalid === 'audience' ? 'wrong-client' : 'oaiapp_test')
            .setExpirationTime(invalid === 'expired' ? 1 : Math.floor(Date.now() / 1000) + 60)
            .sign(privateKey);
          return new Response(
            JSON.stringify({
              access_token: 'test',
              refresh_token: 'test-refresh',
              expires_in: 3600,
              id_token: idToken,
              scope: invalid === 'scope' ? 'openid' : 'openid chatgpt.tokens.use.direct',
            }),
          );
        },
      },
      { extAgentHostId: 'urn:uuid:test', agentNameHint: 'orpheus' },
    );
    if (invalid === 'none') {
      const tokens = await attempt;
      assert.equal(tokens.subject, 'verified-user');
      assert.equal(tokens.clientId, 'oaiapp_test');
    } else {
      await assert.rejects(attempt);
      if (invalid === 'state') assert.equal(invalidStateRejected, true);
    }
  });
}
