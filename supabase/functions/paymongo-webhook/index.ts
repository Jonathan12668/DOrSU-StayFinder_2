import { createClient } from "npm:@supabase/supabase-js@2.57.0";

async function hmacSha256Hex(secret: string, payload: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return Array.from(new Uint8Array(signature), (byte) =>
    byte.toString(16).padStart(2, "0")
  ).join("");
}

function safeEqual(left: string, right: string) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

Deno.serve(async (request) => {
  if (request.method !== "POST") {
    return new Response("Method not allowed", { status: 405 });
  }

  const rawBody = await request.text();
  const webhookSecret = Deno.env.get("PAYMONGO_WEBHOOK_SECRET");
  const signatureHeader = request.headers.get("paymongo-signature");

  if (!webhookSecret) {
    return new Response("Webhook is not configured", { status: 500 });
  }
  if (!signatureHeader) {
    return new Response("Missing PayMongo signature", { status: 401 });
  }

  const parts = Object.fromEntries(
    signatureHeader.split(",").map((part) => {
      const [key, value] = part.trim().split("=");
      return [key, value];
    }),
  );
  const timestamp = parts.t;
  const validSignature = parts.te || parts.li;

  if (!timestamp || !validSignature) {
    return new Response("Invalid PayMongo signature format", { status: 401 });
  }

  const ageSeconds = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(ageSeconds) || ageSeconds > 300) {
    return new Response("PayMongo signature expired", { status: 401 });
  }

  const expected = await hmacSha256Hex(webhookSecret, `${timestamp}.${rawBody}`);
  if (!safeEqual(validSignature, expected)) {
    return new Response("Invalid PayMongo signature", { status: 401 });
  }

  let event;
  try {
    event = JSON.parse(rawBody);
  } catch {
    return new Response("Invalid webhook JSON", { status: 400 });
  }

  const eventType = event?.data?.attributes?.type;
  const eventData = event?.data?.attributes?.data;
  const attributes = eventData?.attributes || {};
  const metadata = attributes?.metadata || event?.data?.attributes?.metadata || {};
  const reservationId =
    metadata?.reservation_id ||
    attributes?.checkout_session_id ||
    attributes?.checkout_session?.id ||
    null;

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    return new Response("Database configuration is incomplete", { status: 500 });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false },
  });

  if (eventType === "checkout_session.payment.paid" || eventType === "payment.paid") {
    let payment = null;

    if (reservationId) {
      const { data } = await supabase
        .from("payments")
        .select("id,reservation_id")
        .eq("reservation_id", reservationId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      payment = data;
    }

    if (!payment && eventData?.id) {
      const { data } = await supabase
        .from("payments")
        .select("id,reservation_id")
        .or(`gateway_reference.eq.${eventData.id},gateway_checkout_id.eq.${eventData.id}`)
        .maybeSingle();
      payment = data;
    }

    if (!payment) {
      return new Response("Payment record not found", { status: 404 });
    }

    const paymentMethod =
      attributes?.source?.type ||
      attributes?.source?.id ||
      "gcash/maya";

    await supabase
      .from("payments")
      .update({
        payment_status: "paid",
        payment_method: paymentMethod,
        paid_at: new Date().toISOString(),
      })
      .eq("id", payment.id);

    await supabase
      .from("reservations")
      .update({
        payment_status: "paid",
        status: "confirmed",
        confirmed_at: new Date().toISOString(),
      })
      .eq("id", payment.reservation_id);
  } else if (
    eventType === "checkout_session.payment.failed" ||
    eventType === "payment.failed"
  ) {
    const lookupValue = reservationId;
    if (lookupValue) {
      const { data: payment } = await supabase
        .from("payments")
        .select("id,reservation_id")
        .eq("reservation_id", lookupValue)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (payment) {
        await supabase
          .from("payments")
          .update({ payment_status: "failed" })
          .eq("id", payment.id);
        await supabase
          .from("reservations")
          .update({ payment_status: "failed" })
          .eq("id", payment.reservation_id);
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
