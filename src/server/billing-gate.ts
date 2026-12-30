/**
 * Installed when the server barrel loads. An active profile with no Stripe
 * customer blocks the model call. A missing metering key or billing key
 * also blocks the call. The default is fail-closed. `NODE_ENV=production`
 * alone does not mark an install commercial. `SHUNKAN_BILLING_MODE=off`
 * skips the key check on a non-commercial install. Vercel always counts
 * as commercial. Local tests (`NODE_ENV=test`) keep the previous skip
 * when either key is absent, so the suite can run without Stripe. When
 * both keys are present, the call is allowed only while the subscription
 * is active and the credit decision allows it. Past due, canceled, and
 * no subscription block even if pay as you go is on.
 */
import { activeUserId } from "../../config.ts";
import { configureSpendGuard, gatewayCustomerId } from "../agent/gateway-provision.ts";
import { decideSpend, SpendBlockedError, subscriptionAllowsSpend, type FamilySubscription } from "../core/billing.ts";
import { payAsYouGoEnabled } from "./feature-flags.ts";
import { familySubscriptionStatus, remainingCreditPools } from "./stripe-billing.ts";

const BILLING_KEYS_MISSING = "Billing is not configured on this host.";

/** Local tests document this bypass. `pnpm test` sets `NODE_ENV=test`. */
export function localTestBillingBypass(): boolean {
	return process.env.NODE_ENV === "test";
}

/** Vercel deployments always count as commercial. */
export function vercelBillingHost(): boolean {
	if (process.env.VERCEL === "1") return true;
	const vercelEnv = process.env.VERCEL_ENV?.trim();
	return vercelEnv === "production" || vercelEnv === "preview";
}

/**
 * Missing billing keys refuse the model call unless this install opts out.
 * `NODE_ENV=production` is not the commercial signal.
 */
export function commercialBillingHost(): boolean {
	if (localTestBillingBypass()) return false;
	if (vercelBillingHost()) return true;
	return process.env.SHUNKAN_BILLING_MODE?.trim() !== "off";
}

function billingKeysPresent(): { meters: boolean; bills: boolean } {
	return {
		meters: Boolean(process.env.STRIPE_RESTRICTED_ACCESS_KEY?.trim()),
		bills: Boolean(process.env.STRIPE_BILLING_RESTRICTED_KEY?.trim()),
	};
}

/** Spend admission for one gateway model call. */
export async function enforceSpendGate(): Promise<void> {
	const customerId = gatewayCustomerId();
	if (activeUserId() && !customerId) throw new SpendBlockedError();
	const { meters, bills } = billingKeysPresent();
	if (!meters || !bills) {
		if (commercialBillingHost()) throw new SpendBlockedError(BILLING_KEYS_MISSING);
		return;
	}
	if (!customerId) return;
	let status: FamilySubscription;
	try {
		status = await familySubscriptionStatus(customerId);
	} catch (err) {
		console.warn("spend gate could not read the subscription", err instanceof Error ? err.message : err);
		throw new SpendBlockedError();
	}
	if (!subscriptionAllowsSpend(status)) throw new SpendBlockedError();
	const payAsYouGo = await payAsYouGoEnabled();
	let pools: { monthlyCentavos: number; rechargeCentavos: number };
	try {
		pools = await remainingCreditPools(customerId);
	} catch (err) {
		console.warn("credit balance could not be read", err instanceof Error ? err.message : err);
		if (payAsYouGo) return;
		throw new SpendBlockedError();
	}
	const decision = decideSpend(pools, payAsYouGo);
	if (!decision.allow) throw new SpendBlockedError();
}

configureSpendGuard(enforceSpendGate);
