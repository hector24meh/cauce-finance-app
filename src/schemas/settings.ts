import { z } from "zod";
import { isValidTimeZone } from "@/lib/dates";

export const profileSchema = z.object({
  name: z.string().trim().min(2, "Ingresa tu nombre").max(80),
  timezone: z.string().refine(isValidTimeZone, "Zona horaria no válida"),
});
export type ProfileInput = z.infer<typeof profileSchema>;
