// Read-only Gmail sign-in, done with the person's own Google Cloud project (their own OAuth client).
// Only the gmail.readonly permission is ever asked for, so Google itself stops anything from sending or deleting mail.
// The sign-in is the "copy the address" way: the person approves in Google, the browser lands on a page that does not load
// (127.0.0.1), and they paste that address back. No public web address or open port is needed on this machine.
import { createHash, randomBytes } from 'node:crypto';

export const GMAIL_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly';
export const REDIRECT = 'http://127.0.0.1:8765/';
const AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_URL = () => process.env.APIARY_GOOGLE_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const API = () => process.env.APIARY_GMAIL_API || 'https://gmail.googleapis.com/gmail/v1';
const b64u = (b) => Buffer.from(b).toString('base64url');
const fail = (status, message) => Object.assign(new Error(message), { status });

export function newSession() {
  const verifier = b64u(randomBytes(48)), state = b64u(randomBytes(16));
  return { verifier, state, challenge: b64u(createHash('sha256').update(verifier).digest()) };
}

export function authUrl({ clientId, session }) {
  const q = new URLSearchParams({ client_id: clientId, redirect_uri: REDIRECT, response_type: 'code', scope: GMAIL_SCOPE, access_type: 'offline', prompt: 'consent select_account', include_granted_scopes: 'false', state: session.state, code_challenge: session.challenge, code_challenge_method: 'S256' });
  return `${AUTH_URL}?${q}`;
}

// The person pastes the address the browser ended on (or just the code). Returns the code.
export function codeFrom(pasted, state) {
  const text = String(pasted || '').trim();
  if (!text) throw fail(400, 'Paste the address from the browser first');
  let code = text, got = null;
  if (/[?&](code|error)=/.test(text)) {
    const qs = new URLSearchParams(text.slice(text.indexOf('?') + 1).split('#')[0]);
    if (qs.get('error')) throw fail(400, qs.get('error') === 'access_denied' ? 'Google was told no. Start again and choose Continue or Allow.' : `Google said: ${qs.get('error')}`);
    code = qs.get('code') || ''; got = qs.get('state');
    if (got !== null && got !== state) throw fail(400, 'That address belongs to a different sign-in. Start again and use the newest link.');
  }
  if (!code || /\s/.test(code)) throw fail(400, 'That does not look like the address from the browser. It starts with http://127.0.0.1:8765/?code=');
  return code;
}

async function post(url, body, f = fetch) {
  const r = await f(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body).toString() });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw fail(400, j.error_description || j.error || `Google answered ${r.status}`);
  return j;
}

export async function exchange({ clientId, clientSecret, code, verifier }, f = fetch) {
  const t = await post(TOKEN_URL(), { client_id: clientId, client_secret: clientSecret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: REDIRECT }, f);
  const scopes = String(t.scope || '').split(/\s+/).filter(Boolean);
  if (!scopes.includes(GMAIL_SCOPE)) throw fail(400, 'Google did not grant read access to Gmail. Start again and allow it.');
  const extra = scopes.filter((s) => s !== GMAIL_SCOPE && !/^(openid|email|profile|https:\/\/www\.googleapis\.com\/auth\/userinfo\.(email|profile))$/.test(s));
  if (extra.length) throw fail(400, 'Google granted more than read-only access, so nothing was saved.');
  if (!t.refresh_token) throw fail(400, 'Google did not give a long-lasting sign-in. Remove Apiary under your Google account, Security, Third-party access, then start again.');
  return { refreshToken: t.refresh_token, accessToken: t.access_token };
}

export async function emailOf(accessToken, f = fetch) {
  const r = await f(`${API()}/users/me/profile`, { headers: { authorization: `Bearer ${accessToken}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.emailAddress) throw fail(400, 'Signed in, but Gmail would not say which address this is.');
  return j.emailAddress;
}

// What is stored in the vault: one value that the helper reads. Nothing here can send or delete mail.
export const pack = (c, s, r) => JSON.stringify({ c, s, r });
export const unpack = (v) => { try { const o = JSON.parse(v); return o.c && o.s && o.r ? o : null; } catch { return null; } };
export const refresh = async ({ c, s, r }, f = fetch) => (await post(TOKEN_URL(), { client_id: c, client_secret: s, refresh_token: r, grant_type: 'refresh_token' }, f)).access_token;
export const apiBase = API;
