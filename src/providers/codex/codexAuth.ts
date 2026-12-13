import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

const openaiKeys = createRemoteJWKSet(new URL('https://auth.openai.com/.well-known/jwks.json'));

/**
 * Sign-in-with-ChatGPT (SIWC) OAuth/PKCE flow, per
 * developers.openai.com/siwc/token-sharing-open-source/sign-in. Endpoint
 * URLs and parameter names below are docs-derived, not yet exercised against
 * a real round trip — this is explicitly unverified until the real-provider
 * test tier runs with the user present to complete the browser step.
 */
const AUTHORIZE_URL = 'https://auth.openai.com/api/accounts/authorize';
const TOKEN_URL = 'https://auth.openai.com/api/accounts/oauth/token';
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
const RESOURCE = 'https://api.openai.com/v1';
const INITIAL_CLIENT_ID = 'dynamic_agent_client';

export interface CodexTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms. */
  expiresAt: number;
  clientId: string;
  idToken?: string;
  subject?: string;
  scopes?: string[];
}

export interface SignInOptions {
  extAgentHostId: string;
  agentNameHint: string;
  /** Previously-issued client_id, if re-authenticating. */
  clientId?: string;
}

export interface SignInDeps {
  openExternal: (url: string) => Promise<void> | void;
  fetch?: typeof fetch;
  verificationKey?: JWTVerifyGetKey;
}

function base64url(buf: Buffer): string {
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function randomToken(): string {
  return base64url(randomBytes(32));
}

/**
 * Runs the full interactive sign-in: starts a loopback redirect listener,
 * opens the system browser, waits for the callback, exchanges the code.
 * Cannot be completed without the user's own interactive browser session —
 * callers must only invoke this when the user has asked to sign in now.
 */
export async function signIn(deps: SignInDeps, options: SignInOptions): Promise<CodexTokens> {
  const state = randomToken();
  const nonce = randomToken();
  const codeVerifier = randomToken();
  const codeChallenge = base64url(createHash('sha256').update(codeVerifier).digest());
  const clientId = options.clientId ?? INITIAL_CLIENT_ID;

  const { port, waitForCallback, close } = await startLoopbackListener(state);
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  const authorizeUrl = new URL(AUTHORIZE_URL);
  authorizeUrl.searchParams.set('client_id', clientId);
  authorizeUrl.searchParams.set('response_type', 'code');
  authorizeUrl.searchParams.set('redirect_uri', redirectUri);
  authorizeUrl.searchParams.set('scope', SCOPE);
  authorizeUrl.searchParams.set('resource', RESOURCE);
  authorizeUrl.searchParams.set('state', state);
  authorizeUrl.searchParams.set('nonce', nonce);
  authorizeUrl.searchParams.set('code_challenge_method', 'S256');
  authorizeUrl.searchParams.set('code_challenge', codeChallenge);
  authorizeUrl.searchParams.set('ext_agent_host_id', options.extAgentHostId);
  if (clientId === INITIAL_CLIENT_ID)
    authorizeUrl.searchParams.set('agent_name_hint', options.agentNameHint);

  let callback: CallbackResult;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await deps.openExternal(authorizeUrl.toString());
    callback = await Promise.race([
      waitForCallback(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Sign-in timed out; try again')), 5 * 60_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
    close();
  }
  if (callback.state !== state) {
    throw new Error(
      'Sign-in failed: returned state did not match the original request (possible CSRF)',
    );
  }
  if (callback.error || !callback.code) {
    throw new Error(
      `Sign-in failed: no authorization code returned (error=${callback.error ?? 'unknown'})`,
    );
  }

  if (
    clientId === INITIAL_CLIENT_ID &&
    (!callback.clientId || callback.clientId === INITIAL_CLIENT_ID)
  ) {
    throw new Error('Sign-in failed: registration did not return an issued client ID');
  }
  if (clientId !== INITIAL_CLIENT_ID && callback.clientId && callback.clientId !== clientId) {
    throw new Error('Sign-in failed: client ID changed during reauthorization');
  }
  const issuedClientId = callback.clientId ?? clientId;
  const tokenResponse = await (deps.fetch ?? fetch)(TOKEN_URL, {
    signal: AbortSignal.timeout(30_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code: callback.code,
      client_id: issuedClientId,
      redirect_uri: redirectUri,
      code_verifier: codeVerifier,
      resource: RESOURCE,
    }),
  });
  if (!tokenResponse.ok) {
    throw new Error(`Sign-in failed: token exchange returned HTTP ${tokenResponse.status}`);
  }
  const body = (await tokenResponse.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    id_token: string;
    scope: string;
  };

  const scopes = body.scope?.split(' ') ?? [];
  if (!scopes.includes('chatgpt.tokens.use.direct'))
    throw new Error('ChatGPT plan usage was not authorized');
  if (!body.access_token || !body.refresh_token || !(body.expires_in > 0) || !body.id_token) {
    throw new Error('Sign-in failed: incomplete token response');
  }
  const { payload } = await jwtVerify(body.id_token, deps.verificationKey ?? openaiKeys, {
    issuer: 'https://auth.openai.com',
    audience: issuedClientId,
    requiredClaims: ['sub', 'exp', 'nonce'],
  });
  if (payload.nonce !== nonce || typeof payload.sub !== 'string' || !payload.sub) {
    throw new Error('Sign-in failed: invalid ID-token identity or nonce');
  }
  return {
    idToken: body.id_token,
    subject: payload.sub,
    scopes,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
    clientId: issuedClientId,
  };
}

export async function refreshTokens(clientId: string, refreshToken: string): Promise<CodexTokens> {
  const tokenResponse = await fetch(TOKEN_URL, {
    signal: AbortSignal.timeout(30_000),
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
      client_id: clientId,
      resource: RESOURCE,
    }),
  });
  if (!tokenResponse.ok) {
    throw new Error(`Token refresh failed: HTTP ${tokenResponse.status}`);
  }
  const body = (await tokenResponse.json()) as {
    access_token: string;
    refresh_token: string;
    expires_in: number;
    scope: string;
  };
  const scopes = body.scope?.split(' ') ?? [];
  if (
    !body.access_token ||
    !body.refresh_token ||
    !(body.expires_in > 0) ||
    !scopes.includes('chatgpt.tokens.use.direct')
  ) {
    throw new Error(
      'Token refresh returned incomplete credentials or no ChatGPT plan permission; sign in again',
    );
  }
  return {
    scopes,
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
    clientId,
  };
}

interface CallbackResult {
  code?: string;
  state?: string;
  clientId?: string;
  error?: string;
}

async function startLoopbackListener(expectedState: string): Promise<{
  port: number;
  waitForCallback: () => Promise<CallbackResult>;
  close: () => void;
}> {
  let resolveCallback: ((result: CallbackResult) => void) | undefined;
  const callbackPromise = new Promise<CallbackResult>((resolve) => {
    resolveCallback = resolve;
  });

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (req.method !== 'GET' || url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    if (url.searchParams.get('state') !== expectedState) {
      res.writeHead(400).end('Invalid authorization state');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end(
      '<html><body>Authorization returned. Check Orpheus for the sign-in result. You can close this tab.</body></html>',
    );
    resolveCallback?.({
      code: url.searchParams.get('code') ?? undefined,
      state: url.searchParams.get('state') ?? undefined,
      clientId: url.searchParams.get('client_id') ?? undefined,
      error: url.searchParams.get('error') ?? undefined,
    });
    server.close();
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    port,
    waitForCallback: () => callbackPromise,
    close: () => {
      server.close();
      server.closeAllConnections();
    },
  };
}
