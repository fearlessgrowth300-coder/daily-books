// Daybook payments: Paystack calls this address for every payment and subscription change.
// Set it in Paystack: Settings > API Keys & Webhooks > Webhook URL.
// Every call is checked against PAYSTACK_SECRET_KEY, so nobody else can fake a payment.
import { createClient } from "npm:@supabase/supabase-js@2";

const PRICE_KOBO = 120000; // ₦1,200
const OLD_PRICE_KOBO = 50000; // ₦500 checkouts opened before 14 Dec 2026 still count when they are paid
const enc = new TextEncoder();

async function signatureOk(raw: string, sig: string | null, key: string) {
  if (!sig) return false;
  const k = await crypto.subtle.importKey("raw", enc.encode(key), { name: "HMAC", hash: "SHA-512" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(raw)));
  const hex = Array.from(mac, (b) => b.toString(16).padStart(2, "0")).join("");
  const a = enc.encode(hex), b = enc.encode(sig.trim().toLowerCase());
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("ok");
  const key = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!key) return new Response("not configured", { status: 503 });
  const raw = await req.text();
  if (!(await signatureOk(raw, req.headers.get("x-paystack-signature"), key))) return new Response("bad signature", { status: 401 });

  let ev: any;
  try { ev = JSON.parse(raw); } catch { return new Response("bad body", { status: 400 }); }
  const d = ev?.data ?? {};
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

  const customerCode: string | null = d.customer?.customer_code ?? null;
  const email: string | null = d.customer?.email ?? null;
  let meta = d.metadata;
  if (typeof meta === "string") { try { meta = JSON.parse(meta); } catch { meta = {}; } }

  // Who is this? The Daybook id we sent at checkout, else the Paystack customer, else the email.
  async function whoIs(): Promise<string | null> {
    if (meta && typeof meta.user_id === "string" && /^[0-9a-f-]{36}$/i.test(meta.user_id)) return meta.user_id;
    if (customerCode) {
      const { data } = await admin.from("subscriptions").select("user_id").eq("customer_code", customerCode).maybeSingle();
      if (data) return data.user_id;
    }
    if (email) {
      const { data } = await admin.rpc("user_id_by_email", { p_email: email });
      if (data) return data as string;
    }
    return null;
  }

  try {
    const uid = await whoIs();
    if (!uid) return new Response("ok"); // not a Daybook person: nothing to do

    switch (ev.event) {
      case "charge.success": {
        if (d.status !== "success" || d.currency !== "NGN" || Number(d.amount) < (meta && meta.purpose === "daybook_30_days" ? OLD_PRICE_KOBO : PRICE_KOBO)) break;
        await admin.rpc("record_payment", {
          p_reference: String(d.reference), p_user: uid, p_amount: Number(d.amount), p_currency: d.currency,
          p_source: "webhook", p_email: email, p_customer: customerCode,
        });
        break;
      }
      case "subscription.create":
      case "subscription.enable":
        await admin.from("subscriptions").upsert({
          user_id: uid, email, customer_code: customerCode,
          subscription_code: d.subscription_code ?? null, email_token: d.email_token ?? null,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });
        break;
      case "subscription.not_renew":
        await admin.from("subscriptions").update({ status: "non-renewing", updated_at: new Date().toISOString() }).eq("user_id", uid);
        break;
      case "subscription.disable":
        await admin.from("subscriptions").update({ status: "cancelled", updated_at: new Date().toISOString() }).eq("user_id", uid);
        break;
      case "invoice.payment_failed":
        await admin.from("subscriptions").update({ status: "payment_failed", updated_at: new Date().toISOString() }).eq("user_id", uid);
        break;
    }
  } catch (e) {
    console.error(e);
    return new Response("error", { status: 500 }); // Paystack tries again later
  }
  return new Response("ok");
});
