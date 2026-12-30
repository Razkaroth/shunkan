/**
 * Payment-failure and subscription webhooks re-read live Stripe so the
 * admin billing view does not wait for the next model call. Tests use
 * obvious fake ids. No mail provider is configured.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, test } from "node:test";
import Stripe from "stripe";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "lh-billing-webhook-"));
process.env.LH_DATA_DIR = ROOT;

const { runAsUser } = await import("../config.ts");
const { configureGatewayCustomer } = await import("../src/agent/gateway-provision.ts");
const { SpendBlockedError } = await import("../src/core/billing.ts");
const { enforceSpendGate } = await import("../src/server/billing-gate.ts");
const stripeBilling = await import("../src/server/stripe-billing.ts");
const users = await import("../src/server/users.ts");

const FAKE_CUSTOMER = "cus_testfamily";
const FAKE_BASIC_PRICE = "price_test_basic";
const FAKE_TOKEN_PRICE = "price_test_token";
const FAKE_INVOICE = "in_test_failed";
const FAKE_AMOUNT_DUE = 1;
const WEBHOOK_SECRET = "whsec_test_billing";
const BILLING_KEY = "rk_test_billing";

const env: Record<string, string | undefined> = process.env;
const previous = {
	NODE_ENV: env.NODE_ENV,
	STRIPE_BILLING_RESTRICTED_KEY: env.STRIPE_BILLING_RESTRICTED_KEY,
	STRIPE_RESTRICTED_ACCESS_KEY: env.STRIPE_RESTRICTED_ACCESS_KEY,
	STRIPE_WEBHOOK_SECRET: env.STRIPE_WEBHOOK_SECRET,
	STRIPE_BASIC_PRICE_ID: env.STRIPE_BASIC_PRICE_ID,
	STRIPE_TOKEN_PRICE_ID: env.STRIPE_TOKEN_PRICE_ID,
};

interface FakeStripeState {
	subscriptionStatus: "active" | "past_due" | "canceled";
	invoiceReads: number;
	subscriptionReads: number;
	grantCreates: number;
}

function restoreEnv(name: string, value: string | undefined): void {
	if (value === undefined) delete env[name];
	else env[name] = value;
}

function configureBillingEnv(): void {
	env.STRIPE_BILLING_RESTRICTED_KEY = BILLING_KEY;
	env.STRIPE_RESTRICTED_ACCESS_KEY = "rk_test_meter";
	env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
	env.STRIPE_BASIC_PRICE_ID = FAKE_BASIC_PRICE;
	env.STRIPE_TOKEN_PRICE_ID = FAKE_TOKEN_PRICE;
}

function fakeStripe(state: FakeStripeState): Stripe {
	const sdk = new Stripe(BILLING_KEY);
	const subscription = {
		id: "sub_test_basic",
		object: "subscription",
		created: 1,
		status: state.subscriptionStatus,
		customer: FAKE_CUSTOMER,
		items: {
			object: "list",
			data: [{ price: { id: FAKE_BASIC_PRICE } }, { price: { id: FAKE_TOKEN_PRICE } }],
			has_more: false,
		},
	};
	return {
		webhooks: sdk.webhooks,
		subscriptions: {
			list: async (params: { status?: string }) => {
				state.subscriptionReads += 1;
				const match = params.status === state.subscriptionStatus
					|| (state.subscriptionStatus === "canceled" && params.status === "canceled");
				return { data: match ? [subscription] : [], has_more: false };
			},
		},
		invoices: {
			list: async () => {
				state.invoiceReads += 1;
				return {
					data: [{
						id: FAKE_INVOICE,
						attempted: true,
						paid: false,
						status: "open",
						amount_due: FAKE_AMOUNT_DUE,
						currency: "mxn",
						created: 2,
					}],
					has_more: false,
				};
			},
			createPreview: async () => {
				const err = new Error("No upcoming invoices") as Error & { code: string };
				err.code = "invoice_upcoming_none";
				throw err;
			},
		},
		billing: {
			creditGrants: {
				list: async () => ({ data: [], has_more: false }),
				create: async () => {
					state.grantCreates += 1;
					throw new Error("payment-failure webhook must not create a grant");
				},
			},
			creditBalanceSummaries: {
				retrieve: async () => ({ balances: [] }),
			},
		},
	} as unknown as Stripe;
}

function signedEvent(type: string, object: Record<string, unknown>): { payload: string; signature: string } {
	const payload = JSON.stringify({
		id: "evt_test_billing",
		object: "event",
		type,
		data: { object },
	});
	const signature = new Stripe(BILLING_KEY).webhooks.generateTestHeaderString({
		payload,
		secret: WEBHOOK_SECRET,
	});
	return { payload, signature };
}

after(() => {
	stripeBilling.configureBillingClient(undefined);
	stripeBilling.clearCreditPoolCache();
	configureGatewayCustomer(() => undefined);
	restoreEnv("NODE_ENV", previous.NODE_ENV);
	restoreEnv("STRIPE_BILLING_RESTRICTED_KEY", previous.STRIPE_BILLING_RESTRICTED_KEY);
	restoreEnv("STRIPE_RESTRICTED_ACCESS_KEY", previous.STRIPE_RESTRICTED_ACCESS_KEY);
	restoreEnv("STRIPE_WEBHOOK_SECRET", previous.STRIPE_WEBHOOK_SECRET);
	restoreEnv("STRIPE_BASIC_PRICE_ID", previous.STRIPE_BASIC_PRICE_ID);
	restoreEnv("STRIPE_TOKEN_PRICE_ID", previous.STRIPE_TOKEN_PRICE_ID);
	fs.rmSync(ROOT, { recursive: true, force: true });
});

describe("payment-failure webhook", { concurrency: false }, () => {
	test("invoice.payment_failed re-reads live Stripe and does not grant credit", async () => {
		configureBillingEnv();
		const state: FakeStripeState = {
			subscriptionStatus: "past_due",
			invoiceReads: 0,
			subscriptionReads: 0,
			grantCreates: 0,
		};
		stripeBilling.configureBillingClient(fakeStripe(state));
		const { payload, signature } = signedEvent("invoice.payment_failed", {
			id: FAKE_INVOICE,
			object: "invoice",
			customer: FAKE_CUSTOMER,
			attempted: true,
			paid: false,
			status: "open",
			amount_due: FAKE_AMOUNT_DUE,
			currency: "mxn",
		});
		const response = await stripeBilling.billingWebhookResponse(payload, signature);
		assert.equal(response.status, 200);
		assert.deepEqual(await response.json(), { received: true });
		assert.ok(state.subscriptionReads > 0, "webhook reads live subscription status");
		assert.ok(state.invoiceReads > 0, "webhook reads live failed invoices");
		assert.equal(state.grantCreates, 0);
	});

	test("subscription updates re-read live Stripe", async () => {
		configureBillingEnv();
		for (const type of ["customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted"] as const) {
			const state: FakeStripeState = {
				subscriptionStatus: type === "customer.subscription.deleted" ? "canceled" : "past_due",
				invoiceReads: 0,
				subscriptionReads: 0,
				grantCreates: 0,
			};
			stripeBilling.configureBillingClient(fakeStripe(state));
			const { payload, signature } = signedEvent(type, {
				id: "sub_test_basic",
				object: "subscription",
				customer: FAKE_CUSTOMER,
				status: state.subscriptionStatus,
			});
			const response = await stripeBilling.billingWebhookResponse(payload, signature);
			assert.equal(response.status, 200, type);
			assert.ok(state.subscriptionReads > 0, `${type} reads live subscription status`);
			assert.ok(state.invoiceReads > 0, `${type} reads live failed invoices`);
			assert.equal(state.grantCreates, 0);
		}
	});

	test("the admin billing view still reads live Stripe after a payment failure", async () => {
		configureBillingEnv();
		const admin = users.createProfile(undefined, { name: "Ada", color: "teal" }, "parent_webhook");
		stripeBilling.bindProfileStripeCustomer(admin.profile.id, FAKE_CUSTOMER);
		const state: FakeStripeState = {
			subscriptionStatus: "past_due",
			invoiceReads: 0,
			subscriptionReads: 0,
			grantCreates: 0,
		};
		stripeBilling.configureBillingClient(fakeStripe(state));
		const { payload, signature } = signedEvent("invoice.payment_failed", {
			id: FAKE_INVOICE,
			object: "invoice",
			customer: FAKE_CUSTOMER,
		});
		assert.equal((await stripeBilling.billingWebhookResponse(payload, signature)).status, 200);
		const readsAfterWebhook = { invoices: state.invoiceReads, subscriptions: state.subscriptionReads };
		const req = new Request("http://localhost/api/billing/families", {
			headers: { cookie: `${users.SESSION_COOKIE}=${encodeURIComponent(admin.sessionId!)}` },
		});
		const rows = await stripeBilling.familyBillingReport(req);
		assert.equal(rows.length, 1);
		assert.equal(rows[0]?.subscription, "past_due");
		assert.equal(rows[0]?.lastFailedPayment?.invoiceId, FAKE_INVOICE);
		assert.equal(rows[0]?.lastFailedPayment?.amountCentavos, FAKE_AMOUNT_DUE);
		assert.ok(state.invoiceReads > readsAfterWebhook.invoices, "admin view reads invoices from Stripe");
		assert.ok(state.subscriptionReads > readsAfterWebhook.subscriptions, "admin view reads subscriptions from Stripe");
	});

	test("the spend gate still reads live Stripe and blocks a past-due family", async () => {
		configureBillingEnv();
		env.NODE_ENV = "production";
		const state: FakeStripeState = {
			subscriptionStatus: "past_due",
			invoiceReads: 0,
			subscriptionReads: 0,
			grantCreates: 0,
		};
		stripeBilling.configureBillingClient(fakeStripe(state));
		configureGatewayCustomer(() => FAKE_CUSTOMER);
		await runAsUser("usr_webhookgate", async () => {
			await assert.rejects(() => enforceSpendGate(), (err: unknown) => err instanceof SpendBlockedError);
		});
		assert.ok(state.subscriptionReads > 0, "spend gate reads live subscription status");
	});
});
