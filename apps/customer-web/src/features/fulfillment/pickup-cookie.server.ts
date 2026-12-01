import { cookies } from "next/headers";
import { PICKUP_COOKIE, type PickupChoice, currentChoice, parsePickupCookie } from "./pickup-choice";

/**
 * The pickup time chosen for this Branch on the visitor's device (FE #85), for Server Components; `null` when there is
 * none or its time has passed (then the earliest pickup applies, as the sheet and checkout do).
 */
export async function readPickupChoice(branchId: string, now: Date = new Date()): Promise<PickupChoice | null> {
  const store = await cookies();
  return currentChoice(parsePickupCookie(store.get(PICKUP_COOKIE)?.value, branchId), now);
}
