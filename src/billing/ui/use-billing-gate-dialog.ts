/**
 * Billing Gate Dialog Store (#1099)
 *
 * Opens the globally-mounted gate dialog from anywhere — including the query
 * client's global mutation error handler, which opens it on
 * INSUFFICIENT_CREDITS.
 */

import { createDialogStore } from '@/ui/create-dialog-store';

/** Why the gate opened — the `reason` on `billing_gate_shown` (#1301). */
export type BillingGateReason = 'insufficient' | 'zero' | 'manual';

const store = createDialogStore<BillingGateReason>();
// Read only while the gate is open, in the browser, like the store's payload.
let gateDetail: string | undefined;

/** `detail` replaces the gate's stock line, e.g. why a run is not a free one. */
export const openBillingGate = (
  reason: BillingGateReason = 'manual',
  detail?: string
) => {
  gateDetail = detail;
  store.open(reason);
};
export const getBillingGateReason = () => store.getPayload() ?? 'manual';
export const getBillingGateDetail = () => gateDetail;
export const closeBillingGate = store.close;
export const useBillingGateDialogOpen = store.useIsOpen;
