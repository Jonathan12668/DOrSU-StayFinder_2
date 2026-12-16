import { createClient } from "npm:@supabase/supabase-js@2.57.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader) throw new Error("Authentication required");

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const paymongoSecretKey = Deno.env.get("PAYMONGO_SECRET_KEY");
    const appBaseUrl = Deno.env.get("APP_BASE_URL")?.replace(/\/$/, "");

    if (!supabaseUrl || !serviceRoleKey || !paymongoSecretKey || !appBaseUrl) {
      throw new Error("Payment environment configuration is incomplete");
    }

    const body = await request.json();
    const reservationId = body.reservation_id;
    if (typeof reservationId !== "string" || !reservationId) {
      throw new Error("A valid reservation ID is required");
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false },
    });

    const token = authHeader.replace(/^Bearer\s+/i, "");
    const { data: authData, error: authError } = await supabase.auth.getUser(token);
    if (authError || !authData.user) throw new Error("Authentication required");

    const { data: reservation, error: reservationError } = await supabase
      .from("reservations")
      .select(`
        id,
        renter_id,
        status,
        payment_status,
        payment_deadline,
        move_in_date,
        requested_quantity,
        price_per_unit,
        deposit_amount,
        house_name_snapshot,
        room_name_snapshot
      `)
      .eq("id", reservationId)
      .maybeSingle();

    if (reservationError) throw reservationError;
    if (!reservation) throw new Error("Reservation not found");
    if (reservation.renter_id !== authData.user.id) {
      throw new Error("Not authorized to pay this reservation");
    }
    if (reservation.status !== "awaiting_payment") {
      throw new Error("This reservation is not awaiting payment");
    }
    if (reservation.payment_status === "paid") {
      throw new Error("This reservation has already been paid");
    }
    if (reservation.payment_status !== "pending") {
      throw new Error("This reservation is not ready for payment");
    }
    if (reservation.payment_deadline && new Date(reservation.payment_deadline) <= new Date()) {
      throw new Error("The payment deadline has passed");
    }

    const amountPesos = reservation.deposit_amount != null
      ? Number(reservation.deposit_amount)
      : Number(reservation.price_per_unit) * Number(reservation.requested_quantity || 1);

    if (!Number.isFinite(amountPesos) || amountPesos <= 0) {
      throw new Error("Invalid reservation payment amount");
    }

    // Reuse a recent pending checkout instead of minting a new PayMongo
    // session on every click (repeat clicks / second tab must not create
    // duplicate sessions). Checkout sessions stay payable for 30 days;
    // we reuse only 7-day-old rows to be conservative.
    const { data: pendingPayment } = await supabase
      .from("payments")
      .select("id,gateway_checkout_id,gateway_checkout_url,created_at,updated_at")
      .eq("reservation_id", reservationId)
      .eq("payment_status", "pending")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingPayment?.gateway_checkout_url) {
      const stamp = pendingPayment.updated_at || pendingPayment.created_at;
      const ageMs = stamp ? Date.now() - new Date(stamp).getTime() : Infinity;
      if (ageMs >= 0 && ageMs < 7 * 24 * 60 * 60 * 1000) {
        return new Response(JSON.stringify({
          checkout_url: pendingPayment.gateway_checkout_url,
          checkout_id: pendingPayment.gateway_checkout_id,
          reused: true,
        }), {
          status: 200,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const amountCentavos = Math.round(amountPesos * 100);
    const description = `${reservation.house_name_snapshot || "StayFinder"} - ${reservation.room_name_snapshot || "Room reservation"}`;

    const paymongoResponse = await fetch("https://api.paymongo.com/v1/checkout_sessions", {
      method: "POST",
      headers: {
        "Authorization": `Basic ${btoa(paymongoSecretKey + ":")}`,
        "Content-Type": "application/json",
        "Accept": "application/json",
      },
      body: JSON.stringify({
        data: {
          attributes: {
            send_email_receipt: true,
            show_description: true,
            show_line_items: true,
            description,
            line_items: [{
              amount: amountCentavos,
              currency: "PHP",
              name: description,
              quantity: 1,
            }],
            payment_method_types: ["gcash", "maya"],
            success_url: `${appBaseUrl}/account?tab=reservations&payment=success&reservation=${reservationId}`,
            cancel_url: `${appBaseUrl}/account?tab=reservations&payment=cancelled&reservation=${reservationId}`,
            metadata: {
              reservation_id: reservationId,
              renter_id: authData.user.id,
            },
          },
        },
      }),
    });

    const paymongoBody = await paymongoResponse.json();
    if (!paymongoResponse.ok) {
      const message = paymongoBody?.errors?.[0]?.detail || "Unable to create PayMongo checkout";
      throw new Error(message);
    }

    const checkout = paymongoBody.data;
    const checkoutId = checkout.id;
    const checkoutUrl = checkout.attributes?.checkout_url;
    if (!checkoutId || !checkoutUrl) {
      throw new Error("PayMongo did not return a checkout URL");
    }

    const existingPayment = pendingPayment;

    if (existingPayment) {
      await supabase
        .from("payments")
        .update({
          gateway_name: "paymongo",
          gateway_reference: checkoutId,
          gateway_checkout_id: checkoutId,
          gateway_checkout_url: checkoutUrl,
          payment_method: "gcash/maya",
          amount: amountPesos,
        })
        .eq("id", existingPayment.id);
    } else {
      const { error: paymentError } = await supabase
        .from("payments")
        .insert({
          reservation_id: reservationId,
          amount: amountPesos,
          payment_method: "gcash/maya",
          gateway_name: "paymongo",
          gateway_reference: checkoutId,
          gateway_checkout_id: checkoutId,
          gateway_checkout_url: checkoutUrl,
          payment_status: "pending",
        });
      if (paymentError) throw paymentError;
    }

    return new Response(JSON.stringify({
      checkout_url: checkoutUrl,
      checkout_id: checkoutId,
    }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    return new Response(JSON.stringify({
      error: error instanceof Error ? error.message : "Unable to create checkout",
    }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
