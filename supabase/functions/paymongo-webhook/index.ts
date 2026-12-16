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
        .select("id,reservation_id,payment_status,amount")
        .eq("reservation_id", reservationId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      payment = data;
    }

    if (!payment && eventData?.id) {
      const { data } = await supabase
        .from("payments")
        .select("id,reservation_id,payment_status,amount")
        .or(`gateway_reference.eq.${eventData.id},gateway_checkout_id.eq.${eventData.id}`)
        .maybeSingle();
      payment = data;
    }

    if (!payment) {
      return new Response("Payment record not found", { status: 404 });
    }

    // Idempotent redelivery: already recorded as paid, nothing to redo.
    if (payment.payment_status === "paid") {
      return new Response(JSON.stringify({ received: true, duplicate: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }

    // Verify the paid amount against the trusted payments row before
    // confirming anything. (payment.paid events carry attributes.amount;
    // checkout_session events carry attributes.amount_total — centavos.)
    const paidCentavos = attributes.amount ?? attributes.amount_total;
    const expectedCentavos = payment.amount != null ? Math.round(Number(payment.amount) * 100) : null;
    if (paidCentavos != null && expectedCentavos != null && Number(paidCentavos) !== expectedCentavos) {
      console.error(`PayMongo amount mismatch for payment ${payment.id}: got ${paidCentavos}, expected ${expectedCentavos}`);
      await supabase
        .from("payments")
        .update({ payment_status: "failed" })
        .eq("id", payment.id);
      return new Response(JSON.stringify({ received: true, amount_mismatch: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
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

    // Confirm only reservations that can still legitimately confirm.
    // A verified payment for a cancelled/rejected reservation is recorded
    // on the payments row (for reconciliation/refund) but never resurrects
    // the reservation.
    const { data: reservation } = await supabase
      .from("reservations")
      .select("status")
      .eq("id", payment.reservation_id)
      .maybeSingle();
    if (reservation && reservation.status !== "cancelled" && reservation.status !== "rejected") {
      await supabase
        .from("reservations")
        .update({
          payment_status: "paid",
          status: "confirmed",
          confirmed_at: new Date().toISOString(),
        })
        .eq("id", payment.reservation_id);
    } else {
      console.warn(`PayMongo paid for non-confirmable reservation ${payment.reservation_id} (status ${reservation?.status})`);
    }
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
          .eq("id", payment.reservation_id)
          .in("status", ["awaiting_payment", "pending"]);
      }
    }
  }

  return new Response(JSON.stringify({ received: true }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
});
