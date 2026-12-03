import webpush from "npm:web-push@3.6.7";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  const token = authHeader.replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  if (!url || !anonKey || !serviceKey || !publicKey || !privateKey || !subject) {
    return json({ error: "Server configuration is incomplete" }, 500);
  }

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: userData, error: userError } = await userClient.auth.getUser(token);
  if (userError || !userData.user) return json({ error: "Unauthorized" }, 401);

  let body: { messageId?: string } = {};
  try { body = await req.json(); } catch { return json({ error: "Invalid JSON" }, 400); }
  if (!body.messageId || typeof body.messageId !== "string") {
    return json({ error: "messageId is required" }, 400);
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: message, error: messageError } = await admin
    .from("direct_messages")
    .select("id,sender_id,receiver_id")
    .eq("id", body.messageId)
    .maybeSingle();

  if (messageError || !message) return json({ error: "Message not found" }, 404);
  if (message.sender_id !== userData.user.id) return json({ error: "Forbidden" }, 403);

  webpush.setVapidDetails(subject, publicKey, privateKey);
  const { data: subscriptions, error: subscriptionError } = await admin
    .from("push_subscriptions")
    .select("id,endpoint,subscription")
    .eq("user_id", message.receiver_id);

  if (subscriptionError) return json({ error: subscriptionError.message }, 500);
  if (!subscriptions?.length) return json({ success: true, sent: 0 });

  const payload = JSON.stringify({
    title: "EDU CHAT",
    body: "Una ujumbe mpya. Fungua EDU CHAT kuusoma.",
    url: "/Educational-materials/",
    tag: `edu-chat-${message.id}`,
  });

  let sent = 0;
  const expired: number[] = [];
  for (const row of subscriptions) {
    try {
      await webpush.sendNotification(row.subscription, payload);
      sent++;
    } catch (error) {
      const statusCode = (error as { statusCode?: number })?.statusCode;
      if (statusCode === 404 || statusCode === 410) expired.push(row.id);
      else console.error("Push delivery failed:", statusCode, error);
    }
  }

  if (expired.length) {
    await admin.from("push_subscriptions").delete().in("id", expired);
  }
  return json({ success: true, sent, removedExpired: expired.length });
});
