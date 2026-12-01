import { cookies } from "next/headers";
import { PICKUP_COOKIE, type PickupChoice, parsePickupCookie } from "./pickup-choice";

/** The pickup time chosen for this Branch on the visitor's device (FE #85), for Server Components. */
export async function readPickupChoice(branchId: string): Promise<PickupChoice | null> {
  const store = await cookies();
  return parsePickupCookie(store.get(PICKUP_COOKIE)?.value, branchId);
}
