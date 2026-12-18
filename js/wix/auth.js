// Declarations of auth.ts: what this file exports, their arguments and what they return.
// import { type Tokens } from "./client.js";
// import { type LoginResult, type LoginState } from "./auth-core.js";
// export type { LoginResult, LoginState };
// export interface LoginOptions {
//     returnTo?: string;
// }
// export declare const PROFILE_ON_SIGNUP = true;
// export declare function loggedInHint(): boolean;
// export declare function loginMember(email: string, password: string, _options?: LoginOptions): Promise<LoginResult>;
// export declare function registerMember(email: string, password: string, profile?: {
//     firstName?: string;
//     lastName?: string;
// }, _options?: LoginOptions): Promise<LoginResult>;
// export declare function verifyMemberEmail(verificationCode: string): Promise<LoginResult>;
// export declare function logoutUrl(returnTo: string): Promise<string>;
// export declare function logoutMember(returnTo?: string): Promise<void>;
// export declare function memberTokensForSession(sessionToken: string): Promise<Tokens>;
// Member authentication over REST — the twin of app/wix/members/auth.ts. Same exports, same
// LoginResult; the state and error-code rules come from auth-core (the SAME file the SDK transport
// uses). The custom credential flow, as the docs order it: login/register with the VISITOR token →
// a one-shot sessionToken (5-minute life) → a redirect session that authorizes it (PKCE,
// web_message) → an authorization code → POST /oauth2/token grantType authorization_code → MEMBER
// tokens, adopted by ./client.js so every later call (the current-member read, a member's own
// records) runs as the member and the refresh keeps the member. All from a page with the public
// client id; nothing elevated. Porting: keep the paths and bodies; the exchange is three calls.
// docs: https://dev.wix.com/docs/go-headless/authentication/members/custom-login-page/build-a-custom-login-page-rest.md
// docs: https://dev.wix.com/docs/api-reference/business-management/headless/redirects/create-redirect-session.md
import { WIX_CLIENT_ID } from "./config.js";
import { WixApiError, clearTokens, loadTokens, mintTokens, setTokens, wixRequest } from "./client.js";
import { NO_SESSION_ERROR, authOutcome, failure, loginErrorCode, registerErrorCode, toLoginResult, } from "./auth-core.js";
/** register() carries first/last name on this transport. */
export const PROFILE_ON_SIGNUP = true;
const REDIRECT_SESSION = "/headless/v1/redirect-session";
const GOOGLE_REDIRECT_SESSION = "/_api/redirects-api/v1/redirect-session";
const CANONICAL_APP_ORIGIN = "https://vistaar-crm.vercel.app";
/** The stateToken of a login/registration that stopped at email verification — verifyMemberEmail continues it. */
let pendingStateToken = null;
/** True when the persisted token set is a member's (no network) — the store skips the profile read when false. */
export function loggedInHint() {
    return loadTokens()?.role === "member";
}
// A SUCCESS carries the one-shot session token: exchange it for member tokens and adopt them. Other
// states pass through; a verification state keeps its stateToken for verifyMemberEmail.
async function finish(raw) {
    const outcome = authOutcome(raw);
    if (outcome.state === "SUCCESS") {
        pendingStateToken = null;
        if (!outcome.sessionToken)
            return failure(NO_SESSION_ERROR);
        setTokens(await memberTokensForSession(outcome.sessionToken));
        return { state: "SUCCESS" };
    }
    if (outcome.stateToken)
        pendingStateToken = outcome.stateToken;
    return toLoginResult(outcome);
}
const message = (e) => (e instanceof Error ? e.message : String(e));
/**
 * Sign in with email + password. A wrong password or unknown email is a FAILURE result (errorCode
 * invalidPassword / invalidEmail, Wix's message in `error`), never a throw.
 * POST /_api/iam/authentication/v2/login  { loginId: { email }, password }  → { state, sessionToken?, stateToken? }
 */
export async function loginMember(email, password, _options = {}) {
    let raw;
    try {
        raw = await wixRequest("/_api/iam/authentication/v2/login", { body: { loginId: { email }, password } });
    }
    catch (e) {
        return failure(message(e), e instanceof WixApiError ? loginErrorCode(e.code) : undefined);
    }
    return finish(raw);
}
/**
 * Sign up with email + password (+ first/last name). An email already registered is a FAILURE with
 * errorCode emailAlreadyExists. Whether the result is SUCCESS, EMAIL_VERIFICATION_REQUIRED, or
 * OWNER_APPROVAL_REQUIRED is the site's signup policy (dashboard), not the caller's.
 * POST /_api/iam/authentication/v2/register  { loginId: { email }, password, profile?: { firstName, lastName } }
 */
export async function registerMember(email, password, profile, _options = {}) {
    let raw;
    try {
        raw = await wixRequest("/_api/iam/authentication/v2/register", {
            body: { loginId: { email }, password, ...(profile ? { profile } : {}) },
        });
    }
    catch (e) {
        return failure(message(e), e instanceof WixApiError ? registerErrorCode(e.code, e.details) : undefined);
    }
    return finish(raw);
}
/**
 * Continue an EMAIL_VERIFICATION_REQUIRED flow with the code from the email; the state token of the
 * last login/registration is kept here. A FAILURE when nothing is waiting or the code is wrong.
 * POST /_api/iam/verification/v1/auth/verify  { code, stateToken }  → { state, sessionToken?, stateToken? }
 */
export async function verifyMemberEmail(verificationCode) {
    if (!pendingStateToken)
        return failure("No sign-in is waiting for a verification code.");
    let raw;
    try {
        raw = await wixRequest("/_api/iam/verification/v1/auth/verify", { body: { code: verificationCode, stateToken: pendingStateToken } });
    }
    catch (e) {
        return failure(message(e));
    }
    return finish(raw);
}
/**
 * The Wix logout URL for the current member — navigating the document there ends the Wix session
 * and lands on `returnTo` (an absolute URL). Called with the MEMBER token.
 * POST /headless/v1/redirect-session  { logout: { clientId }, callbacks: { postFlowUrl } }  → { redirectSession: { fullUrl } }
 */
export async function logoutUrl(returnTo) {
    const res = await wixRequest(REDIRECT_SESSION, { body: { logout: { clientId: WIX_CLIENT_ID }, callbacks: { postFlowUrl: returnTo } } });
    const url = res?.redirectSession?.fullUrl;
    if (!url)
        throw new Error("Logout couldn't start: no redirect URL returned.");
    return url;
}
/** Log out: drop the member tokens (the next call is a fresh visitor) and navigate to Wix's logout, which returns to `returnTo`. */
export async function logoutMember(returnTo = "/") {
    const target = typeof window !== "undefined" ? new URL(returnTo, window.location.origin).href : returnTo;
    const url = await logoutUrl(target);
    clearTokens();
    if (typeof window !== "undefined")
        window.location.assign(url);
}
/**
 * sessionToken → member tokens. Three calls, as the docs order them:
 *  1. POST /headless/v1/redirect-session
 *       { auth: { authRequest: { clientId, codeChallenge, codeChallengeMethod: "S256", responseMode: "web_message",
 *                                responseType: "code", scope: "offline_access", state, sessionToken }, prompt: "none" } }
 *       → { redirectSession: { fullUrl } }   (with the visitor token)
 *  2. fullUrl is a page whose script posts { code, state, error } to its parent — a hidden iframe in a
 *     browser (its origin must be one of the OAuth app's allowed domains, or the message is dropped
 *     and this times out); without a DOM (a server-side port, a Node check) the same page is fetched
 *     and read.
 *  3. POST /oauth2/token { clientId, grantType: "authorization_code", code, codeVerifier }
 *       → member access + refresh tokens (role "member"); the code is single-use.
 */
export async function memberTokensForSession(sessionToken) {
    const { verifier, challenge } = await pkce();
    const state = randomString();
    const res = await wixRequest(REDIRECT_SESSION, {
        body: {
            auth: {
                authRequest: {
                    clientId: WIX_CLIENT_ID,
                    codeChallenge: challenge,
                    codeChallengeMethod: "S256",
                    responseMode: "web_message",
                    responseType: "code",
                    scope: "offline_access",
                    state,
                    sessionToken,
                },
                prompt: "none",
            },
        },
    });
    const url = res?.redirectSession?.fullUrl;
    if (!url)
        throw new Error("Login couldn't finish: no authorization URL returned.");
    const code = await authorizationCode(url, state);
    return mintTokens({ grantType: "authorization_code", code, codeVerifier: verifier }, "member");
}
// The authorize page posts { code, state, error }. Browser: a hidden iframe and a message listener
// keyed on our state (the SDK's own mechanism). No DOM: fetch the page and read the same three values.
async function authorizationCode(url, state) {
    if (typeof document === "undefined") {
        const html = await (await fetch(url)).text();
        const field = (name) => html.match(new RegExp(`'${name}':\\s*'([^']*)'`))?.[1];
        const error = field("error");
        if (error)
            throw new Error(`Login was refused: ${error}`);
        const code = field("code");
        if (!code || field("state") !== state)
            throw new Error("Login couldn't finish: no authorization code.");
        return code;
    }
    return new Promise((resolve, reject) => {
        const frame = document.createElement("iframe");
        frame.style.display = "none";
        const done = () => {
            window.removeEventListener("message", onMessage);
            clearTimeout(timer);
            frame.remove();
        };
        const onMessage = (e) => {
            const data = e.data;
            if (!data || data.state !== state)
                return; // a message not meant for us
            done();
            if (data.error)
                reject(new Error(`Login was refused: ${data.error}`));
            else if (data.code)
                resolve(data.code);
            else
                reject(new Error("Login couldn't finish: no authorization code."));
        };
        const timer = setTimeout(() => {
            done();
            reject(new Error("Login timed out. Is this page's origin on the OAuth app's allowed domains?"));
        }, 120_000);
        window.addEventListener("message", onMessage);
        frame.src = url;
        document.body.appendChild(frame);
    });
}
// PKCE: a 43-char base64url verifier, its SHA-256 as the S256 challenge. Web Crypto (browser + Node).
function base64url(bytes) {
    let s = "";
    for (const b of bytes)
        s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function randomString() {
    return base64url(crypto.getRandomValues(new Uint8Array(32)));
}
async function pkce() {
    const verifier = randomString();
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return { verifier, challenge: base64url(new Uint8Array(digest)) };
}


/**
 * Start a direct Wix social identity-provider OAuth flow.
 * Uses the published site's registered callback URI, PKCE and an OAuth state token.
 */
const GOOGLE_IDP = "0e6a50f5-b523-4e29-990d-f37fa2ffdd69";
const FACEBOOK_IDP = "3ecad13f-52c3-483d-911f-31dbcf2a6d23";
async function startSocialLogin(provider, idp, returnTo = "/") {
    const providerKey = provider.toLowerCase();
    const storageKey = "ekdant-" + providerKey + "-oauth";
    const queryKey = "start" + provider + "Login";
    if (window.location.origin !== CANONICAL_APP_ORIGIN) {
        const canonical = new URL("/", CANONICAL_APP_ORIGIN);
        canonical.searchParams.set(queryKey, "1");
        window.location.replace(canonical.href);
        return;
    }
    const base = CANONICAL_APP_ORIGIN;
    const redirectUri = new URL("/auth/callback.html", base).href;
    const { verifier, challenge } = await pkce();
    const state = randomString();
    const returnUrl = new URL(returnTo, base).href;
    localStorage.setItem(storageKey, JSON.stringify({ verifier, state, redirectUri, returnUrl, startedAt: Date.now() }));
    await accessVisitorToken();
    const response = await wixRequest(GOOGLE_REDIRECT_SESSION, {
        body: {
            auth: {
                authRequest: {
                    clientId: WIX_CLIENT_ID,
                    redirectUri,
                    codeChallenge: challenge,
                    codeChallengeMethod: "S256",
                    responseMode: "fragment",
                    responseType: "code",
                    scope: "offline_access",
                    state,
                    idp
                }
            }
        }
    });
    const url = response?.redirectSession?.fullUrl;
    if (!url) throw new Error("Wix did not return the " + provider + " sign-in URL.");
    window.location.assign(url);
}
export function startGoogleLogin(returnTo = "/") {
    return startSocialLogin("Google", GOOGLE_IDP, returnTo);
}
export function startFacebookLogin(returnTo = "/") {
    return startSocialLogin("Facebook", FACEBOOK_IDP, returnTo);
}

/** Mint/reuse visitor token without changing the existing visitor/member session. */
async function accessVisitorToken() {
    const tokens = loadTokens();
    if (tokens?.role === "visitor" && tokens.expiresAt - 60000 > Date.now()) return tokens.accessToken;
    const visitor = await mintTokens({ grantType: "anonymous" }, "visitor");
    setTokens(visitor);
    return visitor.accessToken;
}

/**
 * Consume a Wix social callback fragment and exchange its authorization code into member tokens.
 * The same callback handles the configured Google and Facebook connections.
 */
export async function completeSocialLogin() {
    const candidates = [
        { key: "ekdant-google-oauth", provider: "Google" },
        { key: "ekdant-facebook-oauth", provider: "Facebook" }
    ].map(item => {
        const raw = localStorage.getItem(item.key);
        if (!raw) return null;
        try { return { ...item, stored: JSON.parse(raw) }; } catch { return { ...item, stored: null }; }
    }).filter(Boolean).sort((a, b) => Number(b.stored?.startedAt || 0) - Number(a.stored?.startedAt || 0));
    const selected = candidates[0];
    if (!selected) throw new Error("Social sign-in session expired. Please try again.");
    const { key, provider, stored } = selected;
    if (!stored?.state || !stored?.verifier || !stored?.redirectUri || Date.now() - stored.startedAt > 10 * 60 * 1000) {
        localStorage.removeItem(key);
        throw new Error(provider + " sign-in session expired. Please try again.");
    }
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    const returnedState = params.get("state");
    const code = params.get("code");
    const error = params.get("error");
    const description = params.get("error_description");
    if (error) throw new Error(description || error);
    if (!code || returnedState !== stored.state) throw new Error(provider + " sign-in verification failed. Please retry.");
    const raw = await fetch("https://www.wixapis.com/oauth2/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
            clientId: WIX_CLIENT_ID,
            grantType: "authorization_code",
            redirectUri: stored.redirectUri,
            code,
            codeVerifier: stored.verifier
        })
    });
    const data = await raw.json();
    if (!raw.ok || !data.access_token || !data.refresh_token) {
        throw new Error(data.error_description || data.error || "Wix could not complete " + provider + " sign-in.");
    }
    setTokens({
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
        expiresAt: Date.now() + Number(data.expires_in || 14400) * 1000,
        role: "member"
    });
    localStorage.removeItem(key);
    window.location.replace(stored.returnUrl || "/");
}
export async function completeGoogleLogin() { return completeSocialLogin(); }
export async function completeFacebookLogin() { return completeSocialLogin(); }

/** Send a Wix-managed password recovery link and return the member to Vistaar after reset. */
export async function sendPasswordResetEmail(email) {
    const normalized = String(email || "").trim().toLowerCase();
    if (!normalized) throw new Error("Enter your email address first.");
    return wixRequest("/_api/iam/recovery/v1/send-email", {
        body: {
            email: normalized,
            redirect: {
                url: CANONICAL_APP_ORIGIN + "/auth/callback.html",
                clientId: WIX_CLIENT_ID
            }
        }
    });
}
