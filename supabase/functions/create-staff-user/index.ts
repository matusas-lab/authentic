import { createClient } from "npm:@supabase/supabase-js@2";
import { type CreateStaffUserPorts, handleCreateStaffUser } from "./handler.ts";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: CORS_HEADERS });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

  if (!supabaseUrl || !serviceRoleKey) {
    return new Response(
      JSON.stringify({ error: "Server configuration error." }),
      {
        status: 500,
        headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
      },
    );
  }

  const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    return new Response(JSON.stringify({ error: "Invalid JSON body." }), {
      status: 400,
      headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
    });
  }

  const ports: CreateStaffUserPorts = {
    getCallerUser: async (jwt) => {
      const { data, error } = await supabaseAdmin.auth.getUser(jwt);
      return {
        user: data.user ? { id: data.user.id, email: data.user.email } : null,
        error: error ? { message: error.message } : null,
      };
    },
    getBusiness: async (businessId) => {
      const { data, error } = await supabaseAdmin
        .from("businesses")
        .select("id, code, normalized_code, status, archived_at")
        .eq("id", businessId)
        .maybeSingle();
      return {
        business: data,
        error: error ? { message: error.message } : null,
      };
    },
    getCallerMembership: async (businessId, userId) => {
      const { data, error } = await supabaseAdmin
        .from("business_members")
        .select("id, role, status")
        .eq("business_id", businessId)
        .eq("user_id", userId)
        .maybeSingle();
      return {
        member: data,
        error: error ? { message: error.message } : null,
      };
    },
    listActiveBranches: async (businessId) => {
      const { data, error } = await supabaseAdmin
        .from("branches")
        .select("id, is_main, is_active")
        .eq("business_id", businessId)
        .eq("is_active", true);
      return {
        branches: data ?? [],
        error: error ? { message: error.message } : null,
      };
    },
    isStaffEmailTaken: async (email) => {
      const { data, error } = await supabaseAdmin.rpc("is_staff_email_taken", {
        p_email: email,
      });
      return {
        taken: Boolean(data),
        error: error ? { message: error.message } : null,
      };
    },
    createAuthUser: async ({
      email,
      password,
      emailConfirm,
      appMetadata,
      userMetadata,
    }) => {
      const { data, error } = await supabaseAdmin.auth.admin.createUser({
        email,
        password,
        email_confirm: emailConfirm,
        app_metadata: appMetadata,
        user_metadata: userMetadata,
      });
      return {
        user: data.user ? { id: data.user.id, email: data.user.email } : null,
        error: error
          ? {
              message: error.message,
              code: (error as { code?: string }).code,
            }
          : null,
      };
    },
    deleteAuthUser: async (userId) => {
      const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
      return { error: error ? { message: error.message } : null };
    },
    insertBusinessMember: async (row) => {
      const { data, error } = await supabaseAdmin
        .from("business_members")
        .insert(row)
        .select("id")
        .single();
      return {
        member: data,
        error: error ? { message: error.message, code: error.code } : null,
      };
    },
    deleteBusinessMember: async (memberId) => {
      const { error } = await supabaseAdmin
        .from("business_members")
        .delete()
        .eq("id", memberId);
      return { error: error ? { message: error.message } : null };
    },
    insertBranchMemberships: async (rows) => {
      const { error } = await supabaseAdmin
        .from("branch_memberships")
        .insert(rows);
      return { error: error ? { message: error.message } : null };
    },
  };

  const result = await handleCreateStaffUser(
    {
      method: req.method,
      authorizationHeader: req.headers.get("authorization"),
      body,
    },
    ports,
  );

  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
});
