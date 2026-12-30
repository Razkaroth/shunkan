/**
 * Upcoming-invoice preview lines for remaining credit. Stripe's preview
 * id is not the id on the preview's own lines URL. Tests use obvious
 * fake ids and fake amounts.
 */
import assert from "node:assert/strict";
import { after, beforeEach, describe, test } from "node:test";
import Stripe from "stripe";

const stripeBilling = await import("../src/server/stripe-billing.ts");

const FAKE_CUSTOMER = "cus_testpreview";
const FAKE_BASIC_PRICE = "price_test_basic";
const FAKE_TOKEN_PRICE = "price_test_token";
const FAKE_PREVIEW_ID = "upcoming_in_testpreview";
const FAKE_LINES_INVOICE_ID = "in_testpreviewlines";
const FAKE_GRANT = "credgr_testpreview";
const FAKE_MONTHLY_AVAILABLE = 8_000;
const FAKE_FIRST_PAGE_USAGE = 1_000;
const FAKE_SECOND_PAGE_USAGE = 2_000;
const BILLING_KEY = "rk_test_billing";

const env: Record<string, string | undefined> = process.env;
const previous = {
	STRIPE_BILLING_RESTRICTED_KEY: env.STRIPE_BILLING_RESTRICTED_KEY,
	STRIPE_BASIC_PRICE_ID: env.STRIPE_BASIC_PRICE_ID,
	STRIPE_TOKEN_PRICE_ID: env.STRIPE_TOKEN_PRICE_ID,
};

interface FakePreviewState {
	previewId: string | null;
	linesUrl: string | null;
	hasMore: boolean;
	listLineItemIds: string[];
	rejectUpcomingId: boolean;
}

function restoreEnv(name: string, value: string | undefined): void {
	if (value === undefined) delete env[name];
	else env[name] = value;
}

function meteredLine(id: string, subtotal: number) {
	return {
		id,
		object: "line_item",
		subtotal,
		pricing: { price_details: { price: FAKE_TOKEN_PRICE } },
	};
}

function fakeStripe(state: FakePreviewState): Stripe {
	return {
		invoices: {
			createPreview: async () => ({
				id: state.previewId,
				object: "invoice",
				lines: {
					object: "list",
					data: [meteredLine("il_preview_1", FAKE_FIRST_PAGE_USAGE)],
					has_more: state.hasMore,
					url: state.linesUrl,
				},
			}),
			listLineItems: async (id: string, params?: { starting_after?: string }) => {
				state.listLineItemIds.push(id);
				if (state.rejectUpcomingId && id.startsWith("upcoming_in")) {
					const err = new Error("No such invoice") as Error & { code: string };
					err.code = "resource_missing";
					throw err;
				}
				if (id !== FAKE_LINES_INVOICE_ID) {
					const err = new Error("No such invoice") as Error & { code: string };
					err.code = "resource_missing";
					throw err;
				}
				if (!params?.starting_after) {
					return {
						data: [meteredLine("il_preview_1", FAKE_FIRST_PAGE_USAGE)],
						has_more: true,
					};
				}
				return {
					data: [meteredLine("il_preview_2", FAKE_SECOND_PAGE_USAGE)],
					has_more: false,
				};
			},
		},
		billing: {
			creditGrants: {
				list: async () => ({
					data: [{
						id: FAKE_GRANT,
						metadata: { shunkan_kind: "monthly" },
						voided_at: null,
						expires_at: Math.floor(Date.now() / 1000) + 30 * 24 * 60 * 60,
					}],
					has_more: false,
				}),
			},
			creditBalanceSummaries: {
				retrieve: async () => ({
					balances: [{
						available_balance: {
							type: "monetary",
							monetary: { currency: "mxn", value: FAKE_MONTHLY_AVAILABLE },
						},
					}],
				}),
			},
		},
	} as unknown as Stripe;
}

beforeEach(() => {
	env.STRIPE_BILLING_RESTRICTED_KEY = BILLING_KEY;
	env.STRIPE_BASIC_PRICE_ID = FAKE_BASIC_PRICE;
	env.STRIPE_TOKEN_PRICE_ID = FAKE_TOKEN_PRICE;
	stripeBilling.clearCreditPoolCache();
});

after(() => {
	stripeBilling.configureBillingClient(undefined);
	stripeBilling.clearCreditPoolCache();
	restoreEnv("STRIPE_BILLING_RESTRICTED_KEY", previous.STRIPE_BILLING_RESTRICTED_KEY);
	restoreEnv("STRIPE_BASIC_PRICE_ID", previous.STRIPE_BASIC_PRICE_ID);
	restoreEnv("STRIPE_TOKEN_PRICE_ID", previous.STRIPE_TOKEN_PRICE_ID);
});

describe("preview invoice lines", { concurrency: false }, () => {
	test("pages a preview with has_more using the preview lines URL, not the upcoming_in id", async () => {
		const state: FakePreviewState = {
			previewId: FAKE_PREVIEW_ID,
			linesUrl: `/v1/invoices/${FAKE_LINES_INVOICE_ID}/lines`,
			hasMore: true,
			listLineItemIds: [],
			rejectUpcomingId: true,
		};
		stripeBilling.configureBillingClient(fakeStripe(state));
		const pools = await stripeBilling.remainingCreditPools(FAKE_CUSTOMER);
		assert.deepEqual(state.listLineItemIds, [FAKE_LINES_INVOICE_ID, FAKE_LINES_INVOICE_ID]);
		assert.equal(pools.monthlyCentavos, FAKE_MONTHLY_AVAILABLE - FAKE_FIRST_PAGE_USAGE - FAKE_SECOND_PAGE_USAGE);
		assert.equal(pools.rechargeCentavos, 0);
	});

	test("a preview with has_more and no listable id does not fail the credit read", async () => {
		const state: FakePreviewState = {
			previewId: null,
			linesUrl: null,
			hasMore: true,
			listLineItemIds: [],
			rejectUpcomingId: true,
		};
		stripeBilling.configureBillingClient(fakeStripe(state));
		const pools = await stripeBilling.remainingCreditPools(FAKE_CUSTOMER);
		assert.deepEqual(state.listLineItemIds, []);
		assert.equal(pools.monthlyCentavos, FAKE_MONTHLY_AVAILABLE - FAKE_FIRST_PAGE_USAGE);
	});
});
