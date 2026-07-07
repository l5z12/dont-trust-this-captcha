/*
 * dont-trust-this-captcha
 * ----------------------------------------------------------------------------
 * Educational demonstration of the "ClickFix" / fake-CAPTCHA social
 * engineering pattern. The PowerShell payload served at /verify/:hex prints a
 * warning banner and a link back to this repository. It writes no files,
 * establishes no persistence, and makes no further network requests.
 *
 * This project exists solely to help end users, students, and defenders
 * recognize this attack. Deploying this or any modified copy to deceive real
 * visitors, harvest clicks, distribute malware, or as part of any phishing
 * or social-engineering campaign is expressly forbidden by the author and
 * is a criminal act in most jurisdictions.
 *
 * If you host this (modified or unmodified) as a network service, AGPL-3.0
 * §13 obliges you to offer users of that service the corresponding source
 * code. The URL below satisfies that obligation for the unmodified upstream.
 *
 * Source:  https://github.com/l5z12/dont-trust-this-captcha
 * License: AGPL-3.0-or-later — see LICENSE
 */
import { renderScript } from "./script";
export { TokenBroker } from "./broker";

interface Env {
  STATE: KVNamespace;
  ASSETS: Fetcher;
  BROKER: DurableObjectNamespace;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET_KEY: string;
}

const COUNT_KEY = "download_count";
const TOKEN_PREFIX = "token:";
const TOKEN_TTL_SECONDS = 60 * 10;
const HEX_RE = /^[a-f0-9]{4,64}$/;

async function getCount(kv: KVNamespace): Promise<number> {
  const raw = await kv.get(COUNT_KEY);
  const n = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(n) ? n : 0;
}

async function bumpCount(kv: KVNamespace): Promise<number> {
  const next = (await getCount(kv)) + 1;
  await kv.put(COUNT_KEY, String(next));
  return next;
}

function randomHex(bytes: number): string {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => b.toString(16).padStart(2, "0")).join("");
}

function json(data: unknown, init: ResponseInit = {}): Response {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
      ...(init.headers ?? {}),
    },
  });
}

async function verifyTurnstile(
  token: string,
  secret: string,
  remoteip: string | null,
): Promise<boolean> {
  const form = new FormData();
  form.append("secret", secret);
  form.append("response", token);
  if (remoteip) form.append("remoteip", remoteip);
  const resp = await fetch(
    "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    { method: "POST", body: form },
  );
  if (!resp.ok) return false;
  const data = (await resp.json()) as { success?: boolean };
  return data.success === true;
}

function brokerStub(env: Env): DurableObjectStub {
  return env.BROKER.get(env.BROKER.idFromName("global"));
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "GET" && url.pathname === "/api/config") {
      return json({
        siteKey: env.TURNSTILE_SITE_KEY,
        count: await getCount(env.STATE),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/verify-turnstile") {
      let body: { token?: string };
      try {
        body = (await req.json()) as { token?: string };
      } catch {
        return json({ ok: false, error: "bad_json" }, { status: 400 });
      }
      const token = body.token;
      if (!token || typeof token !== "string") {
        return json({ ok: false, error: "missing_token" }, { status: 400 });
      }
      const ip = req.headers.get("cf-connecting-ip");
      const ok = await verifyTurnstile(token, env.TURNSTILE_SECRET_KEY, ip);
      if (!ok) {
        return json({ ok: false, error: "turnstile_failed" }, { status: 403 });
      }
      const hex = randomHex(8);
      await env.STATE.put(TOKEN_PREFIX + hex, "1", {
        expirationTtl: TOKEN_TTL_SECONDS,
      });
      return json({ ok: true, path: `/verify/${hex}` });
    }

    const eventsMatch = url.pathname.match(/^\/api\/token-events\/([a-f0-9]{4,64})$/);
    if (req.method === "GET" && eventsMatch) {
      const hex = eventsMatch[1];
      if (!HEX_RE.test(hex)) return new Response("bad hex", { status: 400 });
      const stub = brokerStub(env);
      return stub.fetch(`https://broker.local/wait?hex=${hex}`);
    }

    if (req.method === "GET" && url.pathname === "/api/count") {
      return json({ count: await getCount(env.STATE) });
    }

    const runMatch = url.pathname.match(/^\/verify\/([a-f0-9]{4,64})$/);
    if (req.method === "GET" && runMatch) {
      const hex = runMatch[1];
      const exists = await env.STATE.get(TOKEN_PREFIX + hex);
      if (!exists) {
        return new Response(
          "Write-Host 'This verification link is invalid or has expired.' -ForegroundColor Red\n",
          {
            status: 404,
            headers: {
              "content-type": "text/plain; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        );
      }
      await env.STATE.delete(TOKEN_PREFIX + hex);
      const n = await bumpCount(env.STATE);
      // Tell the broker to notify any SSE listeners. Register with waitUntil
      // so the edge doesn't cancel the subrequest when we return the PS
      // response body — that's the difference that made this work locally
      // but not on prod.
      ctx.waitUntil(
        brokerStub(env)
          .fetch(`https://broker.local/notify?hex=${hex}&count=${n}`, {
            method: "POST",
          })
          .catch(() => {}),
      );
      return new Response(renderScript(n, url.origin), {
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "cache-control": "no-store",
        },
      });
    }

    return new Response("Not found", { status: 404 });
  },
} satisfies ExportedHandler<Env>;
