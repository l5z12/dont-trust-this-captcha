interface Env {
  STATE: KVNamespace;
}

const TOKEN_PREFIX = "token:";
const COUNT_KEY = "download_count";

async function getCount(kv: KVNamespace): Promise<number> {
  const raw = await kv.get(COUNT_KEY);
  const n = raw ? parseInt(raw, 10) : 0;
  return Number.isFinite(n) ? n : 0;
}

type Writer = WritableStreamDefaultWriter<Uint8Array>;

const encoder = new TextEncoder();
const encodeEvent = (event: string, data: unknown) =>
  encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export class TokenBroker implements DurableObject {
  private waiters = new Map<string, Set<Writer>>();
  private env: Env;

  constructor(_state: DurableObjectState, env: Env) {
    this.env = env;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (req.method === "GET" && url.pathname === "/wait") {
      const hex = url.searchParams.get("hex");
      if (!hex) return new Response("missing hex", { status: 400 });

      const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
      const writer = writable.getWriter();
      this.addWaiter(hex, writer);

      writer.write(encoder.encode(": ready\n\n")).catch(() => {
        this.removeWaiter(hex, writer);
      });

      // Keep the stream alive through intermediate proxies. Comment lines
      // are ignored by EventSource and won't trip the client's message
      // handlers. Also serves as a dead-client detector — a failed write
      // triggers cleanup.
      const heartbeat = setInterval(() => {
        writer.write(encoder.encode(": hb\n\n")).catch(() => {
          clearInterval(heartbeat);
          this.removeWaiter(hex, writer);
        });
      }, 20_000);

      writer.closed.catch(() => {}).finally(() => {
        clearInterval(heartbeat);
        this.removeWaiter(hex, writer);
      });

      // Race-fill: if the token was consumed between the client's request
      // and this handler running, flush the event immediately.
      const stillPending = await this.env.STATE.get(TOKEN_PREFIX + hex);
      if (!stillPending) {
        const count = await getCount(this.env.STATE);
        try {
          await writer.write(encodeEvent("consumed", { count }));
          await writer.close();
        } catch {}
        this.removeWaiter(hex, writer);
      }

      return new Response(readable, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-store",
          "x-accel-buffering": "no",
        },
      });
    }

    if (req.method === "POST" && url.pathname === "/notify") {
      const hex = url.searchParams.get("hex");
      const count = parseInt(url.searchParams.get("count") ?? "0", 10);
      if (!hex) return new Response("missing hex", { status: 400 });

      const set = this.waiters.get(hex);
      if (set && set.size > 0) {
        const payload = encodeEvent("consumed", { count });
        await Promise.all(
          Array.from(set).map(async (w) => {
            try {
              await w.write(payload);
              await w.close();
            } catch {
              /* client already gone */
            }
          }),
        );
        this.waiters.delete(hex);
      }
      return new Response("ok");
    }

    return new Response("not found", { status: 404 });
  }

  private addWaiter(hex: string, writer: Writer) {
    let set = this.waiters.get(hex);
    if (!set) {
      set = new Set();
      this.waiters.set(hex, set);
    }
    set.add(writer);
  }

  private removeWaiter(hex: string, writer: Writer) {
    const set = this.waiters.get(hex);
    if (!set) return;
    set.delete(writer);
    if (set.size === 0) this.waiters.delete(hex);
  }
}
