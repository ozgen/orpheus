import { createServer } from 'node:http';
import { randomBytes, createHash } from 'node:crypto';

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
}

export interface SignInOptions {
  extAgentHostId: string;
  agentNameHint: string;
  /** Previously-issued client_id, if re-authenticating. */
  clientId?: string;
}

export interface SignInDeps {
  openExternal: (url: string) => Promise<void> | void;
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

  const { port, waitForCallback } = await startLoopbackListener();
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
  authorizeUrl.searchParams.set('agent_name_hint', options.agentNameHint);

  await deps.openExternal(authorizeUrl.toString());

  const callback = await waitForCallback();
  if (callback.state !== state) {
    throw new Error(
      'Sign-in failed: returned state did not match the original request (possible CSRF)',
    );
  }
  if (!callback.code) {
    throw new Error(
      `Sign-in failed: no authorization code returned (error=${callback.error ?? 'unknown'})`,
    );
  }

  const issuedClientId = callback.clientId ?? clientId;
  const tokenResponse = await fetch(TOKEN_URL, {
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
  };

  return {
    accessToken: body.access_token,
    refreshToken: body.refresh_token,
    expiresAt: Date.now() + body.expires_in * 1000,
    clientId: issuedClientId,
  };
}

export async function refreshTokens(clientId: string, refreshToken: string): Promise<CodexTokens> {
  const tokenResponse = await fetch(TOKEN_URL, {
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
  };
  return {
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

async function startLoopbackListener(): Promise<{
  port: number;
  waitForCallback: () => Promise<CallbackResult>;
}> {
  let resolveCallback: ((result: CallbackResult) => void) | undefined;
  const callbackPromise = new Promise<CallbackResult>((resolve) => {
    resolveCallback = resolve;
  });

  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    if (url.pathname !== '/callback') {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end('<html><body>Sign-in complete. You can close this tab.</body></html>');
    resolveCallback?.({
      code: url.searchParams.get('code') ?? undefined,
      state: url.searchParams.get('state') ?? undefined,
      clientId: url.searchParams.get('client_id') ?? undefined,
      error: url.searchParams.get('error') ?? undefined,
    });
    server.close();
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    port,
    waitForCallback: () => callbackPromise,
  };
}
