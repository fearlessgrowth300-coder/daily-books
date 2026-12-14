// Daybook payments: start a ₦500/month Paystack subscription, confirm it, and open the Paystack page to manage it.
// Needs the Edge Function secret PAYSTACK_SECRET_KEY (added by the Daybook owner in Supabase, never in the app).
// Optional secret PAYSTACK_PLAN_CODE: use an existing Paystack plan instead of the one this function makes.
import { createClient } from "npm:@supabase/supabase-js@2";

const PRICE_KOBO = 50000; // ₦500
const PLAN_NAME = "Daybook monthly";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

class Fail extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

async function paystack(path: string, init: RequestInit = {}) {
  const key = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!key) throw new Fail("not_configured", "Payments are not set up yet.", 503);
  const res = await fetch("https://api.paystack.co" + path, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || body.status === false) throw new Fail("paystack", body.message || `Paystack error ${res.status}`, 502);
  return body.data;
}

async function planCode(): Promise<string> {
  const fixed = Deno.env.get("PAYSTACK_PLAN_CODE");
  if (fixed) return fixed;
  const plans = await paystack("/plan?perPage=100");
  const found = (plans || []).find((p: any) =>
    p.name === PLAN_NAME && Number(p.amount) === PRICE_KOBO && p.interval === "monthly" && p.currency === "NGN" && !p.is_deleted && !p.is_archived);
  if (found) return found.plan_code;
  const made = await paystack("/plan", {
    method: "POST",
    body: JSON.stringify({ name: PLAN_NAME, amount: PRICE_KOBO, interval: "monthly", currency: "NGN", description: "Daybook shared books, ₦500 a month" }),
  });
  return made.plan_code;
}

function callbackFrom(req: Request, wanted: unknown): string | undefined {
  if (typeof wanted !== "string") return undefined;
  let u: URL;
  try { u = new URL(wanted); } catch { return undefined; }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && !local) return undefined;
  const origin = req.headers.get("origin");
  if (!origin || new URL(origin).origin !== u.origin) return undefined; // only send people back to the site they paid from
  u.search = ""; u.hash = "";
  return u.toString();
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method" }, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await asUser.auth.getUser();
    if (!user) throw new Fail("signin", "Please log in again.", 401);
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const action = String(body.action || "");

    const mine = async () =>
      (await admin.from("subscriptions").select("status,paid_until,subscription_code,customer_code").eq("user_id", user.id).maybeSingle()).data;

    if (action === "start") {
      if (!user.email) throw new Fail("email", "Add an email address to your account to pay.");
      const plan = await planCode();
      const init = await paystack("/transaction/initialize", {
        method: "POST",
        body: JSON.stringify({
          email: user.email,
          amount: PRICE_KOBO,
          currency: "NGN",
          plan,
          callback_url: callbackFrom(req, body.callback),
          metadata: { user_id: user.id, purpose: "daybook_subscription" },
        }),
      });
      await admin.from("subscriptions").upsert({ user_id: user.id, email: user.email, updated_at: new Date().toISOString() }, { onConflict: "user_id", ignoreDuplicates: false });
      return json({ url: init.authorization_url, reference: init.reference });
    }

    if (action === "verify") {
      const ref = String(body.reference || "");
      if (!/^[A-Za-z0-9._=-]{1,100}$/.test(ref)) throw new Fail("reference", "That payment reference does not look right.");
      const t = await paystack("/transaction/verify/" + encodeURIComponent(ref));
      let meta = t.metadata;
      if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch { meta = {}; } }
      if (t.status !== "success") return json({ active: false, status: t.status });
      if (!meta || meta.user_id !== user.id) throw new Fail("owner", "This payment belongs to another account.", 403);
      if (t.currency !== "NGN" || Number(t.amount) < PRICE_KOBO) throw new Fail("amount", "This payment is not a Daybook subscription.");
      const { data: until, error } = await admin.rpc("record_payment", {
        p_reference: t.reference, p_user: user.id, p_amount: Number(t.amount), p_currency: t.currency,
        p_source: "verify", p_email: t.customer?.email ?? user.email ?? null, p_customer: t.customer?.customer_code ?? null,
      });
      if (error) throw new Fail("db", "Daybook could not save the payment. Try again.", 500);
      return json({ active: true, paid_until: until });
    }

    if (action === "manage") {
      const s = await mine();
      if (!s?.subscription_code) throw new Fail("nosub", "Your subscription is still being set up. Try again in a minute.", 404);
      const link = await paystack(`/subscription/${encodeURIComponent(s.subscription_code)}/manage/link`);
      return json({ url: link.link });
    }

    if (action === "status") {
      const s = await mine();
      const { data: active } = await admin.rpc("sub_active", { p_uid: user.id });
      return json({ active: !!active, status: s?.status ?? "none", paid_until: s?.paid_until ?? null, configured: !!Deno.env.get("PAYSTACK_SECRET_KEY") });
    }

    throw new Fail("action", "Unknown request.");
  } catch (e) {
    if (e instanceof Fail) return json({ error: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ error: "server", message: "Something went wrong. Try again." }, 500);
  }
});
