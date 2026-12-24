import { config } from "../config.js";

/**
 * The order-status simulator. The whole plan is decided when the order is
 * placed, and the current status is worked out from the clock. Nothing has to
 * keep running in the background, so it survives restarts and serverless hosts.
 */
export const LIFECYCLE = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
export type OrderStatus = (typeof LIFECYCLE)[number] | "CANCELLED";

export interface StatusEvent {
  status: OrderStatus;
  at: Date;
}

export const TERMINAL: OrderStatus[] = ["DELIVERED", "CANCELLED"];
export const CANCELLABLE: OrderStatus[] = ["PLACED", "ACCEPTED"];

export function planOrder(placedAt: Date, prepMinutes: number, travelMinutes: number): StatusEvent[] {
  const { acceptAfterMs, prepareAfterMs, msPerMinute } = config.simulator;
  const at = (ms: number) => new Date(placedAt.getTime() + ms);
  const ready = prepareAfterMs + prepMinutes * msPerMinute;
  return [
    { status: "PLACED", at: placedAt },
    { status: "ACCEPTED", at: at(acceptAfterMs) },
    { status: "PREPARING", at: at(prepareAfterMs) },
    { status: "OUT_FOR_DELIVERY", at: at(ready) },
    { status: "DELIVERED", at: at(ready + travelMinutes * msPerMinute) },
  ];
}

/** Steps of the plan that have already happened. Statuses can never be skipped. */
export const eventsUntil = (plan: StatusEvent[], now: Date) => plan.filter((event) => event.at <= now);
