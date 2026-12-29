import { z } from "zod";
import type {
  Tables,
  TablesInsert,
  TablesUpdate,
} from "../lib/supabase/database.types";
import { generateUuidV4, nowIsoString } from "./_id";

export type FailedParse = Tables<"failed_parses">;
export type FailedParseInsert = TablesInsert<"failed_parses">;
export type FailedParseUpdate = TablesUpdate<"failed_parses">;

export const failedParseSchema = z.object({
  id: z.string().uuid(),
  business_id: z.string().uuid().nullable(),
  source_device_id: z.string().uuid().nullable(),
  sender: z.string().min(1),
  body: z.string(),
  reason: z.string().nullable(),
  parser_version: z.string().nullable(),
  received_at: z.string().min(1),
});

export interface CreateFailedParseParams {
  id?: string;
  business_id?: string | null;
  source_device_id?: string | null;
  sender: string;
  body: string;
  reason?: string | null;
  parser_version?: string | null;
  received_at?: string;
}

export function createFailedParse(params: CreateFailedParseParams): FailedParse {
  return {
    id: params.id ?? generateUuidV4(),
    business_id: params.business_id ?? null,
    source_device_id: params.source_device_id ?? null,
    sender: params.sender,
    body: params.body,
    reason: params.reason ?? null,
    parser_version: params.parser_version ?? null,
    received_at: params.received_at ?? nowIsoString(),
  };
}
