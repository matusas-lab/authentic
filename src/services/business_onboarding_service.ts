import { batch } from "@legendapp/state";
import { z } from "zod";
import { supabase } from "../lib/supabase/client";
import type { Branch } from "../models/branch";
import type { Business } from "../models/business";
import {
  activateBusinessContext,
  upsertBranch,
  upsertBusiness,
} from "../repositories/business_repository";
import { registerCurrentDevice } from "./device_registration_service";

export const BUSINESS_TYPE_VALUES = [
  "retail_shop",
  "wholesale",
  "service_provider",
  "hospitality",
] as const;

export type BusinessTypeOption = (typeof BUSINESS_TYPE_VALUES)[number];

const BUSINESS_TYPE_LABELS: Record<BusinessTypeOption, string> = {
  retail_shop: "Retail Shop",
  wholesale: "Wholesale",
  service_provider: "Service Provider",
  hospitality: "Restaurant / Hotel / Pension",
};

export const BUSINESS_TYPE_OPTIONS: readonly {
  value: BusinessTypeOption;
  label: string;
}[] = BUSINESS_TYPE_VALUES.map((value) => ({
  value,
  label: BUSINESS_TYPE_LABELS[value],
}));

export const STAFF_SIZE_VALUES = ["1", "2-5", "6-15", "16+"] as const;
export type StaffSizeOption = (typeof STAFF_SIZE_VALUES)[number];

const STAFF_SIZE_LABELS: Record<StaffSizeOption, string> = {
  "1": "Just me (1)",
  "2-5": "2–5",
  "6-15": "6–15",
  "16+": "16+",
};

export const STAFF_SIZE_OPTIONS: readonly {
  value: StaffSizeOption;
  label: string;
}[] = STAFF_SIZE_VALUES.map((value) => ({
  value,
  label: STAFF_SIZE_LABELS[value],
}));

export interface BusinessSegmentationMetadata {
  business_types: BusinessTypeOption[];
  city?: string;
  staff_size?: StaffSizeOption;
}

export const onboardOwnerBusinessSchema = z.object({
  businessName: z
    .string()
    .trim()
    .min(1, "Business name is required")
    .max(120, "Business name must be 120 characters or fewer"),
  displayName: z.string().trim().max(120).optional(),
  businessTypes: z
    .array(z.enum(BUSINESS_TYPE_VALUES))
    .min(1, "Select at least one business type"),
  city: z
    .string()
    .trim()
    .max(80, "City must be 80 characters or fewer")
    .optional(),
  staffSize: z.enum(STAFF_SIZE_VALUES).optional(),
  currencyCode: z.string().trim().min(3).max(3).optional(),
  timezone: z.string().trim().min(1).max(64).optional(),
});

export type OnboardOwnerBusinessInput = z.infer<
  typeof onboardOwnerBusinessSchema
>;

export interface OnboardOwnerBusinessRpcPayload {
  business: Business;
  branch: Branch | null;
  member_id: string;
  already_existed: boolean;
}

export interface OnboardingUserLike {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
}

export interface OnboardingSupabasePort {
  getUser: () => Promise<{
    data: { user: OnboardingUserLike | null };
    error: { message: string } | null;
  }>;
  rpc: (
    fn: "onboard_owner_business",
    args: {
      p_business_name: string;
      p_display_name: string | null;
      p_business_code: string | null;
      p_currency_code: string;
      p_timezone: string;
      p_business_types: BusinessTypeOption[];
      p_city: string | null;
      p_staff_size: StaffSizeOption | null;
    },
  ) => PromiseLike<{
    data: OnboardOwnerBusinessRpcPayload | null;
    error: { message: string; code?: string } | null;
  }>;
}

export type OnboardOwnerBusinessResult =
  | {
      status: "ok";
      userId: string;
      businessId: string;
      branchId: string | null;
      alreadyExisted: boolean;
    }
  | {
      status: "error";
      message: string;
    };

function getDefaultOnboardingPort(): OnboardingSupabasePort {
  return {
    getUser: () => supabase.auth.getUser(),
    rpc: (fn, args) =>
      (supabase.rpc as unknown as OnboardingSupabasePort["rpc"])(fn, args),
  };
}

export function buildBusinessSegmentationMetadata(
  input: Pick<OnboardOwnerBusinessInput, "businessTypes" | "city" | "staffSize">,
): BusinessSegmentationMetadata {
  const uniqueTypes = Array.from(new Set(input.businessTypes));
  const cleanCity = input.city?.trim();
  return {
    business_types: uniqueTypes,
    ...(cleanCity ? { city: cleanCity } : {}),
    ...(input.staffSize ? { staff_size: input.staffSize } : {}),
  };
}

export async function onboardOwnerBusiness(
  input: OnboardOwnerBusinessInput,
  options?: {
    client?: OnboardingSupabasePort;
  },
): Promise<OnboardOwnerBusinessResult> {
  const parsed = onboardOwnerBusinessSchema.safeParse(input);
  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ?? "Invalid business onboarding input.",
    };
  }

  const client = options?.client ?? getDefaultOnboardingPort();

  const userRes = await client.getUser();
  const user = userRes.data.user;
  if (userRes.error || !user) {
    return {
      status: "error",
      message:
        userRes.error?.message ??
        "You must be signed in to onboard a business.",
    };
  }

  const segmentation = buildBusinessSegmentationMetadata(parsed.data);

  const { data, error } = await client.rpc("onboard_owner_business", {
    p_business_name: parsed.data.businessName,
    p_display_name: parsed.data.displayName || null,
    p_business_code: null,
    p_currency_code: (parsed.data.currencyCode ?? "ETB").toUpperCase(),
    p_timezone: parsed.data.timezone ?? "Africa/Addis_Ababa",
    p_business_types: segmentation.business_types,
    p_city: segmentation.city ?? null,
    p_staff_size: segmentation.staff_size ?? null,
  });

  if (error || !data?.business) {
    return {
      status: "error",
      message: error?.message ?? "Failed to create business.",
    };
  }

  batch(() => {
    upsertBusiness(data.business);
    if (data.branch) {
      upsertBranch(data.branch);
    }
    activateBusinessContext({
      businessId: data.business.id,
      branchId: data.branch?.id ?? null,
      clearPreauthSeed: !data.already_existed,
    });
  });

  void registerCurrentDevice({
    businessId: data.business.id,
    branchId: data.branch?.id ?? null,
  }).catch(() => {});

  return {
    status: "ok",
    userId: user.id,
    businessId: data.business.id,
    branchId: data.branch?.id ?? null,
    alreadyExisted: Boolean(data.already_existed),
  };
}
