import "server-only";
import { cache } from "react";
import { todayInTimeZone } from "@/lib/dates";
import { requireUser, type SessionUser } from "@/lib/auth/session";

export interface UserContext {
  user: SessionUser;
  /** "Hoy" como fecha calendario en la zona horaria del usuario. */
  today: Date;
}

export const getUserContext = cache(async (): Promise<UserContext> => {
  const user = await requireUser();
  return { user, today: todayInTimeZone(user.timezone) };
});
