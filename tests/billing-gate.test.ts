/**
 * Spend gate: a commercial host refuses the model call when either Stripe
 * billing key is absent. Local tests keep the documented NODE_ENV=test bypass.
 */
import assert from "node:assert/strict";
import { after, describe, test } from "node:test";

const { runAsUser } = await import("../config.ts");
const { configureGatewayCustomer } = await import("../src/agent/gateway-provision.ts");
const { SpendBlockedError } = await import("../src/core/billing.ts");
const {
	commercialBillingHost,
	enforceSpendGate,
	localTestBillingBypass,
} = await import("../src/server/billing-gate.ts");

const env: Record<string, string | undefined> = process.env;
const previous = {
	NODE_ENV: env.NODE_ENV,
	VERCEL: env.VERCEL,
	VERCEL_ENV: env.VERCEL_ENV,
	SHUNKAN_BILLING_MODE: env.SHUNKAN_BILLING_MODE,
	STRIPE_RESTRICTED_ACCESS_KEY: env.STRIPE_RESTRICTED_ACCESS_KEY,
	STRIPE_BILLING_RESTRICTED_KEY: env.STRIPE_BILLING_RESTRICTED_KEY,
};

after(() => {
	restoreEnv("NODE_ENV", previous.NODE_ENV);
	restoreEnv("VERCEL", previous.VERCEL);
	restoreEnv("VERCEL_ENV", previous.VERCEL_ENV);
	restoreEnv("SHUNKAN_BILLING_MODE", previous.SHUNKAN_BILLING_MODE);
	restoreEnv("STRIPE_RESTRICTED_ACCESS_KEY", previous.STRIPE_RESTRICTED_ACCESS_KEY);
	restoreEnv("STRIPE_BILLING_RESTRICTED_KEY", previous.STRIPE_BILLING_RESTRICTED_KEY);
	configureGatewayCustomer(() => undefined);
});

function restoreEnv(name: string, value: string | undefined): void {
	if (value === undefined) delete env[name];
	else env[name] = value;
}

function setKeys(meters: string | undefined, bills: string | undefined): void {
	restoreEnv("STRIPE_RESTRICTED_ACCESS_KEY", meters);
	restoreEnv("STRIPE_BILLING_RESTRICTED_KEY", bills);
}

describe("spend gate billing keys", { concurrency: false }, () => {
	test("local tests keep the documented bypass when keys are absent", async () => {
		env.NODE_ENV = "test";
		delete env.VERCEL;
		delete env.VERCEL_ENV;
		delete env.SHUNKAN_BILLING_MODE;
		setKeys(undefined, undefined);
		configureGatewayCustomer(() => "cus_localtest");
		assert.equal(localTestBillingBypass(), true);
		assert.equal(commercialBillingHost(), false);
		await enforceSpendGate();
	});

	test("a commercial host refuses the model call when the metering key is absent", async () => {
		env.NODE_ENV = "production";
		delete env.VERCEL;
		delete env.VERCEL_ENV;
		delete env.SHUNKAN_BILLING_MODE;
		setKeys(undefined, "rk_test_billing");
		configureGatewayCustomer(() => "cus_commercial");
		assert.equal(commercialBillingHost(), true);
		await assert.rejects(
			() => enforceSpendGate(),
			(err: unknown) => err instanceof SpendBlockedError && err.message === "Billing is not configured on this host.",
		);
	});

	test("a commercial host refuses the model call when the billing key is absent", async () => {
		env.NODE_ENV = "production";
		delete env.VERCEL;
		delete env.VERCEL_ENV;
		delete env.SHUNKAN_BILLING_MODE;
		setKeys("rk_test_meter", undefined);
		configureGatewayCustomer(() => "cus_commercial");
		await assert.rejects(
			() => enforceSpendGate(),
			(err: unknown) => err instanceof SpendBlockedError && err.message === "Billing is not configured on this host.",
		);
	});

	test("a Vercel host refuses the model call when both billing keys are absent", async () => {
		env.NODE_ENV = "development";
		env.VERCEL = "1";
		delete env.VERCEL_ENV;
		delete env.SHUNKAN_BILLING_MODE;
		setKeys(undefined, undefined);
		configureGatewayCustomer(() => "cus_commercial");
		assert.equal(commercialBillingHost(), true);
		await assert.rejects(
			() => enforceSpendGate(),
			(err: unknown) => err instanceof SpendBlockedError && err.message === "Billing is not configured on this host.",
		);
	});

	test("an active profile with no customer still blocks on a commercial host", async () => {
		env.NODE_ENV = "production";
		delete env.VERCEL;
		delete env.VERCEL_ENV;
		delete env.SHUNKAN_BILLING_MODE;
		setKeys("rk_test_meter", "rk_test_billing");
		configureGatewayCustomer(() => undefined);
		await assert.rejects(
			() => runAsUser("usr_nocustomer", () => enforceSpendGate()),
			(err: unknown) => err instanceof SpendBlockedError,
		);
	});

	test("SHUNKAN_BILLING_MODE=off skips the key check on a non-commercial install", async () => {
		env.NODE_ENV = "production";
		delete env.VERCEL;
		delete env.VERCEL_ENV;
		env.SHUNKAN_BILLING_MODE = "off";
		setKeys(undefined, undefined);
		configureGatewayCustomer(() => "cus_localprod");
		assert.equal(commercialBillingHost(), false);
		await enforceSpendGate();
	});

	test("Vercel stays commercial even when SHUNKAN_BILLING_MODE=off", async () => {
		env.NODE_ENV = "production";
		env.VERCEL = "1";
		delete env.VERCEL_ENV;
		env.SHUNKAN_BILLING_MODE = "off";
		setKeys(undefined, undefined);
		configureGatewayCustomer(() => "cus_commercial");
		assert.equal(commercialBillingHost(), true);
		await assert.rejects(
			() => enforceSpendGate(),
			(err: unknown) => err instanceof SpendBlockedError && err.message === "Billing is not configured on this host.",
		);
	});
});
