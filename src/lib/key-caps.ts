import { z } from "zod";

/** A key's spending cap as a USDC amount ("0.50"), or empty / null for "no cap". */
export const CapSchema = z
  .string()
  .regex(/^\d+(\.\d{1,6})?$/, "Use a USDC amount like 1 or 0.50")
  .nullable()
  .optional()
  .or(z.literal(""));
