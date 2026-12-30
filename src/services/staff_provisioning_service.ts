import { supabase } from "../lib/supabase/client";
import {
  type CreatedStaffUserResult,
  type CreateStaffUserInput,
  createStaffUserInputSchema,
  type ParsedCreateStaffUserInput,
} from "../models/business_member";

export interface StaffProvisioningPort {
  getSession: () => Promise<{
    data: { session: { access_token: string } | null };
    error: { message: string } | null;
  }>;
  invokeCreateStaffUser: (params: {
    accessToken: string;
    body: ParsedCreateStaffUserInput;
  }) => Promise<{
    data: CreatedStaffUserResult | null;
    error: { message: string; status?: number; code?: string } | null;
  }>;
}

export type CreateStaffUserOutcome =
  | {
      status: "ok";
      data: CreatedStaffUserResult;
    }
  | {
      status: "error";
      message: string;
      code?: string;
    };

async function extractEdgeFunctionError(
  error: unknown,
): Promise<{ message: string; status?: number; code?: string }> {
  const fallbackMessage =
    error instanceof Error ? error.message : "Failed to create Staff account.";

  if (
    error &&
    typeof error === "object" &&
    "context" in error &&
    error.context &&
    typeof (error.context as { json?: unknown }).json === "function"
  ) {
    const responseLike = error.context as {
      status?: number;
      json: () => Promise<unknown>;
    };
    try {
      const payload = (await responseLike.json()) as Record<
        string,
        unknown
      > | null;
      if (payload && typeof payload.error === "string") {
        return {
          message: payload.error,
          status: responseLike.status,
          code: typeof payload.code === "string" ? payload.code : undefined,
        };
      }
    } catch {
      // Ignore JSON parse errors and fall back to the outer error message.
    }
  }

  return { message: fallbackMessage };
}

function getDefaultStaffProvisioningPort(): StaffProvisioningPort {
  return {
    getSession: () => supabase.auth.getSession(),
    invokeCreateStaffUser: async ({ accessToken, body }) => {
      const { data, error } =
        await supabase.functions.invoke<CreatedStaffUserResult>(
          "create-staff-user",
          {
            body,
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        );

      if (error) {
        return {
          data: null,
          error: await extractEdgeFunctionError(error),
        };
      }

      return {
        data: data ?? null,
        error: null,
      };
    },
  };
}

/**
 * Provisions a new Staff member in the given Business via the
 * `create-staff-user` Edge Function.
 */
export async function createStaffUser(
  input: CreateStaffUserInput,
  options?: {
    client?: StaffProvisioningPort;
  },
): Promise<CreateStaffUserOutcome> {
  const parsed = createStaffUserInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ?? "Invalid staff provisioning input.",
    };
  }

  const client = options?.client ?? getDefaultStaffProvisioningPort();
  const sessionRes = await client.getSession();
  const accessToken = sessionRes.data.session?.access_token;

  if (sessionRes.error || !accessToken) {
    return {
      status: "error",
      message:
        sessionRes.error?.message ??
        "You must be signed in to create staff accounts.",
    };
  }

  const { data, error } = await client.invokeCreateStaffUser({
    accessToken,
    body: parsed.data,
  });

  if (error || !data) {
    return {
      status: "error",
      message: error?.message ?? "Failed to create Staff account.",
      ...(error?.code ? { code: error.code } : {}),
    };
  }

  return {
    status: "ok",
    data,
  };
}
