/**
 * Shunkan pricing decisions. Stripe is the ledger: the Vercel AI Gateway
 * writes meter `token-billing-tokens` for the profile's customer, and
 * Billing Credit Grants pay the metered price. Nothing here stores a
 * balance or a debt.
 *
 * The Basic plan's monthly price and commission percentage are the
 * Payload global `pricing`. The monthly token grant is that price times
 * that percentage. The rest of the price is revenue. Recharge grants the
 * full amount paid, with no expiry, and is applied only after the monthly
 * grant. Pay as you go is the third step, and only when the feature flag
 * says so. An unset price or commission is not a price and not a grant.
 */

export const BILLING_CURRENCY = "mxn" as const;

/**
 * Stripe applies the lowest priority number first. Monthly credit is 0 so
 * it is spent before recharge at 100.
 */
export const MONTHLY_GRANT_PRIORITY = 0;
export const RECHARGE_GRANT_PRIORITY = 100;

/**
 * The usage invoice is finalized at period end. One hour lets that invoice
 * still see the grant. The next period's usage is invoiced a month later,
 * so the grace does not roll the allotment forward. The licensed fee is
 * not a metered price, so the grace cannot pay the revenue portion.
 */
export const MONTHLY_GRANT_GRACE_SECONDS = 60 * 60;

export const GRANT_KIND_METADATA = "shunkan_kind";
export const MONTHLY_GRANT_KIND = "monthly";
export const RECHARGE_GRANT_KIND = "recharge";

const MIN_RECHARGE_MXN = 1;
const MAX_RECHARGE_MXN = 100_000;

export type FamilySubscription = "active" | "past_due" | "canceled" | "none";

/** Stripe subscription statuses for one customer. past_due wins over active. No subscription is none. */
export function familySubscriptionFromStatuses(statuses: readonly string[]): FamilySubscription {
	if (statuses.length === 0) return "none";
	if (statuses.includes("past_due")) return "past_due";
	if (statuses.includes("active")) return "active";
	return "canceled";
}

/** The spend gate allows a model call only while the family's subscription is active. */
export function subscriptionAllowsSpend(status: FamilySubscription): boolean {
	return status === "active";
}

/** A second Basic checkout is refused while the current one is active or past due. */
export function secondBasicCheckoutRefused(status: FamilySubscription): boolean {
	return status === "active" || status === "past_due";
}

export interface BasicSubscriptionView {
	id: string;
	created: number;
	status: string;
	priceIds: readonly string[];
}

/** A token-only subscription does not count as Basic. */
export function basicCheckoutBlocked(subscriptions: readonly BasicSubscriptionView[], basicPriceId: string): boolean {
	return subscriptions.some((subscription) =>
		(subscription.status === "active" || subscription.status === "past_due")
		&& subscription.priceIds.includes(basicPriceId),
	);
}

/** Every live Basic subscription except the oldest one. The oldest stays. */
export function basicSubscriptionsToCancel(subscriptions: readonly BasicSubscriptionView[], basicPriceId: string): string[] {
	const live = subscriptions.filter((subscription) =>
		(subscription.status === "active" || subscription.status === "past_due")
		&& subscription.priceIds.includes(basicPriceId),
	);
	if (live.length <= 1) return [];
	const ranked = [...live].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
	return ranked.slice(1).map((subscription) => subscription.id);
}

export interface FailedPayment {
	invoiceId: string;
	amountCentavos: number;
	currency: string;
	created: number;
}

/** The newest invoice Stripe already tried and did not pay. Stripe stays the ledger. */
export function lastFailedPayment<T extends { id?: string | null; status?: string | null; attempted?: boolean | null; paid?: boolean | null; amount_due?: number | null; currency?: string | null; created?: number | null }>(
	invoices: readonly T[],
): FailedPayment | null {
	for (const invoice of invoices) {
		if (!invoice.id || !invoice.attempted || invoice.paid) continue;
		if (invoice.status === "void" || invoice.status === "draft" || invoice.status === "paid") continue;
		if (typeof invoice.amount_due !== "number" || typeof invoice.created !== "number" || typeof invoice.currency !== "string") continue;
		return {
			invoiceId: invoice.id,
			amountCentavos: invoice.amount_due,
			currency: invoice.currency,
			created: invoice.created,
		};
	}
	return null;
}

export interface CreditPools {
	/** Centavos of the current period's allotment still available. */
	monthlyCentavos: number;
	/** Centavos of non-expiring recharge still available. */
	rechargeCentavos: number;
}

export type SpendSource = "monthly" | "recharge" | "payg";

export type SpendDecision =
	| { allow: true; source: SpendSource }
	| { allow: false; source: "blocked" };

export class SpendBlockedError extends Error {
	readonly source = "blocked" as const;
	constructor(message = "Monthly tokens and recharge credits are used up. Recharge to continue.") {
		super(message);
		this.name = "SpendBlockedError";
	}
}

function wholeCentavos(value: number): number {
	if (!Number.isFinite(value) || value <= 0) return 0;
	return Math.floor(value);
}

/**
 * Monthly allotment, then non-expiring recharge, then pay as you go only
 * when the flag is on. An empty pair with the flag off is a block, not a
 * charge: this app does not extend credit.
 */
export function decideSpend(pools: CreditPools, payAsYouGo: boolean): SpendDecision {
	if (wholeCentavos(pools.monthlyCentavos) > 0) return { allow: true, source: "monthly" };
	if (wholeCentavos(pools.rechargeCentavos) > 0) return { allow: true, source: "recharge" };
	if (payAsYouGo) return { allow: true, source: "payg" };
	return { allow: false, source: "blocked" };
}

/** Unbilled metered usage draws the monthly allotment first, then recharge. */
export function remainingAfterUsage(pools: CreditPools, unbilledCentavos: number): CreditPools {
	let usage = wholeCentavos(unbilledCentavos);
	const monthly = wholeCentavos(pools.monthlyCentavos);
	const recharge = wholeCentavos(pools.rechargeCentavos);
	const fromMonthly = Math.min(monthly, usage);
	usage -= fromMonthly;
	const fromRecharge = Math.min(recharge, usage);
	return {
		monthlyCentavos: monthly - fromMonthly,
		rechargeCentavos: recharge - fromRecharge,
	};
}

export interface GrantSnapshot {
	kind: typeof MONTHLY_GRANT_KIND | typeof RECHARGE_GRANT_KIND;
	availableCentavos: number;
	/** Unix seconds. Null means the grant does not expire. */
	expiresAt: number | null;
	voided: boolean;
}

/** The app stops spending a monthly grant at period end, before the Stripe grace. */
export function monthlyGrantSpendable(expiresAt: number | null, nowSeconds: number): boolean {
	if (expiresAt === null) return true;
	return expiresAt - MONTHLY_GRANT_GRACE_SECONDS > nowSeconds;
}

export function poolsFromGrants(
	grants: readonly GrantSnapshot[],
	unbilledCentavos: number,
	nowSeconds: number,
): CreditPools {
	let monthly = 0;
	let recharge = 0;
	for (const grant of grants) {
		if (grant.voided) continue;
		const available = wholeCentavos(grant.availableCentavos);
		if (available === 0) continue;
		if (grant.kind === MONTHLY_GRANT_KIND) {
			if (!monthlyGrantSpendable(grant.expiresAt, nowSeconds)) continue;
			monthly += available;
			continue;
		}
		if (grant.expiresAt !== null && grant.expiresAt <= nowSeconds) continue;
		recharge += available;
	}
	return remainingAfterUsage({ monthlyCentavos: monthly, rechargeCentavos: recharge }, unbilledCentavos);
}

/** Missing, null, and false are off. Only an explicit true enables pay as you go. */
export function payAsYouGoFromFlags(flags: { payAsYouGo?: boolean | null } | null | undefined): boolean {
	return flags?.payAsYouGo === true;
}

export interface PlanTerms {
	/** Whole centavos of the licensed monthly price. */
	monthlyPriceCentavos: number;
	/** Commission share from 0 through 100. The grant is this percent of the price. */
	commissionPercent: number;
}

/** Whole centavos, or null when the peso amount is not a positive price. */
function pesosToCentavos(mxn: number): number | null {
	if (!Number.isFinite(mxn) || mxn <= 0) return null;
	const centavos = Math.round(mxn * 100);
	if (!Number.isSafeInteger(centavos) || centavos < 1) return null;
	if (Math.abs(mxn * 100 - centavos) > 1e-6) return null;
	return centavos;
}

/**
 * Both numbers have to be present. A missing field, a non-positive price,
 * or a percentage outside 0–100 is unset. This does not fill in a price.
 */
export function planTermsFromPricing(doc: {
	monthlyPriceMxn?: number | null;
	commissionPercent?: number | null;
} | null | undefined): PlanTerms | null {
	if (!doc) return null;
	const price = doc.monthlyPriceMxn;
	const percent = doc.commissionPercent;
	if (typeof price !== "number" || typeof percent !== "number") return null;
	if (!Number.isFinite(percent) || percent < 0 || percent > 100) return null;
	const monthlyPriceCentavos = pesosToCentavos(price);
	if (monthlyPriceCentavos === null) return null;
	return { monthlyPriceCentavos, commissionPercent: percent };
}

/** Centavos granted as monthly tokens: the price times the commission percentage. */
export function monthlyAllotmentCentavos(terms: PlanTerms): number {
	const raw = (terms.monthlyPriceCentavos * terms.commissionPercent) / 100;
	if (!Number.isFinite(raw) || raw <= 0) return 0;
	const centavos = Math.round(raw);
	if (!Number.isSafeInteger(centavos) || centavos < 1) return 0;
	return centavos;
}

export function invoiceLinePriceId(line: {
	pricing?: { price_details?: { price?: string | { id?: string } | null } | null } | null;
}): string | null {
	const price = line.pricing?.price_details?.price;
	if (typeof price === "string" && price) return price;
	if (price && typeof price === "object" && typeof price.id === "string" && price.id) return price.id;
	return null;
}

function discountCentavos(amounts: readonly { amount?: number | null }[] | null | undefined): number {
	let total = 0;
	for (const entry of amounts ?? []) {
		if (typeof entry.amount === "number" && Number.isFinite(entry.amount) && entry.amount > 0) {
			total += Math.floor(entry.amount);
		}
	}
	return total;
}

/**
 * Net centavos of one invoice line after that line's discounts.
 * Stripe `amount` is already net when it differs from `subtotal`.
 * A missing amount is not a paid line.
 */
export function invoiceLineNetCentavos(line: {
	amount?: number | null;
	subtotal?: number | null;
	discount_amounts?: readonly { amount?: number | null }[] | null;
}): number {
	const discounts = discountCentavos(line.discount_amounts);
	if (typeof line.amount === "number" && Number.isFinite(line.amount)) {
		const amount = Math.floor(line.amount);
		if (typeof line.subtotal === "number" && Number.isFinite(line.subtotal) && discounts > 0 && amount === Math.floor(line.subtotal)) {
			return Math.max(0, amount - discounts);
		}
		return Math.max(0, amount);
	}
	if (typeof line.subtotal === "number" && Number.isFinite(line.subtotal)) {
		return Math.max(0, Math.floor(line.subtotal) - discounts);
	}
	return 0;
}

export interface InvoiceLineGrantView {
	priceId: string | null;
	amountCentavos: number;
	periodStart: number | null;
	periodEnd: number | null;
}

/** The Basic subscription line, if this invoice has one. Amounts on matching lines are summed. */
export function basicLineFromInvoice(
	lines: readonly InvoiceLineGrantView[],
	basicPriceId: string,
): { amountCentavos: number; periodStart: number | null; periodEnd: number | null } | null {
	let found = false;
	let amountCentavos = 0;
	let periodStart: number | null = null;
	let periodEnd: number | null = null;
	for (const line of lines) {
		if (line.priceId !== basicPriceId) continue;
		if (!found) {
			periodStart = line.periodStart;
			periodEnd = line.periodEnd;
			found = true;
		}
		if (Number.isFinite(line.amountCentavos) && line.amountCentavos > 0) {
			amountCentavos += Math.floor(line.amountCentavos);
		}
	}
	if (!found) return null;
	return { amountCentavos, periodStart, periodEnd };
}

export function meteredUsageCentavos(
	lines: readonly { priceId: string | null; subtotalCentavos: number }[],
	tokenPriceId: string,
): number {
	let total = 0;
	for (const line of lines) {
		if (line.priceId !== tokenPriceId) continue;
		total += wholeCentavos(line.subtotalCentavos);
	}
	return total;
}

export interface MonthlyGrantSpec {
	amountCentavos: number;
	currency: typeof BILLING_CURRENCY;
	priority: number;
	expiresAt: number;
	effectiveAt: number | null;
	idempotencyKey: string;
	metadata: {
		shunkan_kind: typeof MONTHLY_GRANT_KIND;
		invoice: string;
		basic_centavos: string;
		allotment_centavos: string;
	};
	name: string;
	category: "paid";
}

export type MonthlyGrantDecision =
	| { action: "ignore" }
	| { action: "wait" }
	| { action: "grant"; spec: MonthlyGrantSpec };

/**
 * Commission share of a paid Basic invoice, scoped later to the token price
 * only. Usage invoices that do not contain the Basic price grant nothing,
 * so a recharge subscription cannot mint a monthly allotment. The grant
 * requires the Basic line amount, not the invoice-wide amount paid.
 * A qualifying invoice with no plan terms waits: this does not invent a grant.
 */
export function resolveMonthlyGrant(invoice: {
	id: string;
	currency: string | null;
	billingReason: string | null;
	basicLineAmountCentavos: number;
	hasBasicPrice: boolean;
	periodStart: number | null;
	periodEnd: number | null;
}, terms: PlanTerms | null): MonthlyGrantDecision {
	if (!invoice.hasBasicPrice) return { action: "ignore" };
	if (invoice.currency !== BILLING_CURRENCY) return { action: "ignore" };
	if (invoice.billingReason !== "subscription_create" && invoice.billingReason !== "subscription_cycle") return { action: "ignore" };
	if (!invoice.id || invoice.periodEnd === null) return { action: "ignore" };
	if (!terms) return { action: "wait" };
	if (invoice.basicLineAmountCentavos < terms.monthlyPriceCentavos) return { action: "ignore" };
	const allotment = monthlyAllotmentCentavos(terms);
	if (allotment <= 0) return { action: "ignore" };
	return {
		action: "grant",
		spec: {
			amountCentavos: allotment,
			currency: BILLING_CURRENCY,
			priority: MONTHLY_GRANT_PRIORITY,
			expiresAt: invoice.periodEnd + MONTHLY_GRANT_GRACE_SECONDS,
			effectiveAt: invoice.periodStart,
			idempotencyKey: `shunkan_monthly_${invoice.id}`,
			metadata: {
				shunkan_kind: MONTHLY_GRANT_KIND,
				invoice: invoice.id,
				basic_centavos: String(terms.monthlyPriceCentavos),
				allotment_centavos: String(allotment),
			},
			name: "Monthly token allotment",
			category: "paid",
		},
	};
}

export interface RechargeGrantSpec {
	amountCentavos: number;
	currency: typeof BILLING_CURRENCY;
	priority: number;
	idempotencyKey: string;
	metadata: {
		shunkan_kind: typeof RECHARGE_GRANT_KIND;
		session: string;
	};
	name: string;
	category: "paid";
}

/** The whole recharge payment becomes credit. It does not expire. */
export function rechargeGrantForPayment(session: {
	id: string;
	kind: string | null;
	paymentStatus: string | null;
	currency: string | null;
	amountCentavos: number | null;
}): RechargeGrantSpec | null {
	if (session.kind !== RECHARGE_GRANT_KIND) return null;
	if (session.paymentStatus !== "paid") return null;
	if (session.currency !== BILLING_CURRENCY) return null;
	if (!session.id || session.amountCentavos === null) return null;
	const amount = wholeCentavos(session.amountCentavos);
	if (amount < MIN_RECHARGE_MXN * 100 || amount > MAX_RECHARGE_MXN * 100) return null;
	return {
		amountCentavos: amount,
		currency: BILLING_CURRENCY,
		priority: RECHARGE_GRANT_PRIORITY,
		idempotencyKey: `shunkan_recharge_${session.id}`,
		metadata: { shunkan_kind: RECHARGE_GRANT_KIND, session: session.id },
		name: "Recharge",
		category: "paid",
	};
}

/** Integer MXN from the recharge form. Fractional pesos are refused. */
export function rechargeCentavosFromMxn(value: unknown): number | null {
	const mxn = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : Number.NaN;
	if (!Number.isInteger(mxn) || mxn < MIN_RECHARGE_MXN || mxn > MAX_RECHARGE_MXN) return null;
	return mxn * 100;
}
