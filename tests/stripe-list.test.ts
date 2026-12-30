/**
 * Stripe list paging. Invoice lines, upcoming-invoice lines, and credit
 * grants have to be read past the first page. Fake ids only.
 */
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { collectCursorPages, invoiceIdFromLinesUrl } from "../src/server/stripe-list.ts";

describe("stripe list paging", () => {
	test("collects every page until has_more is false", async () => {
		const pages = [
			{ data: [{ id: "il_1" }, { id: "il_2" }], has_more: true },
			{ data: [{ id: "il_3" }], has_more: true },
			{ data: [{ id: "il_4" }, { id: "il_5" }], has_more: false },
		];
		const seen: Array<string | undefined> = [];
		const items = await collectCursorPages(async (startingAfter) => {
			seen.push(startingAfter);
			const page = pages[seen.length - 1];
			assert.ok(page);
			return page;
		}, "Stripe list was incomplete.");
		assert.deepEqual(items.map((item) => item.id), ["il_1", "il_2", "il_3", "il_4", "il_5"]);
		assert.deepEqual(seen, [undefined, "il_2", "il_3"]);
	});

	test("keeps reading past five pages of grants", async () => {
		let calls = 0;
		const items = await collectCursorPages(async (startingAfter) => {
			calls += 1;
			const start = startingAfter ? Number(startingAfter.slice(3)) : 0;
			const data = [{ id: `gr_${start + 1}` }];
			return { data, has_more: calls < 7 };
		}, "Stripe credit grant list was incomplete.");
		assert.equal(calls, 7);
		assert.deepEqual(items.map((item) => item.id), ["gr_1", "gr_2", "gr_3", "gr_4", "gr_5", "gr_6", "gr_7"]);
	});

	test("reads the invoice id from a preview lines URL", () => {
		assert.equal(
			invoiceIdFromLinesUrl("/v1/invoices/in_testpreviewlines/lines"),
			"in_testpreviewlines",
		);
		assert.equal(invoiceIdFromLinesUrl("/v1/invoices/upcoming_in_testpreview/lines"), "upcoming_in_testpreview");
		assert.equal(invoiceIdFromLinesUrl(null), null);
	});

	test("refuses a truncated list when the next cursor is missing", async () => {
		await assert.rejects(
			() => collectCursorPages(async () => ({ data: [{ id: "" }], has_more: true }), "Stripe list was incomplete."),
			(err: unknown) => err instanceof Error && err.message === "Stripe list was incomplete.",
		);
	});
});
