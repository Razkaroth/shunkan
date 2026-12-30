import assert from "node:assert/strict";
import test from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { SHUNKAN_SOURCE } from "../components/marketing/home.tsx";
import PrivacyPage from "../app/(legal)/privacy/page.tsx";
import TermsPage from "../app/(legal)/terms/page.tsx";
import RefundPage from "../app/(legal)/refund/page.tsx";
import SourcePage from "../app/(legal)/source/page.tsx";

const AMOUNT = /\$\s*\d|\d[\d,.]*\s*(?:MXN|mxn|%)|(?:MXN|mxn)\s*\d/i;

function htmlOf(page: () => ReturnType<typeof PrivacyPage>): string {
	return renderToStaticMarkup(page());
}

test("privacy, terms, refund, and source pages are drafts and name no amount", () => {
	const pages = [
		htmlOf(PrivacyPage),
		htmlOf(TermsPage),
		htmlOf(RefundPage),
		htmlOf(SourcePage),
	];
	for (const html of pages) {
		assert.match(html, /data-testid="legal-page"/);
		assert.match(html, /Draft pending Raz(?:'|&#x27;|&apos;)s legal review/);
		assert.match(html, /pending Raz(?:'|&#x27;|&apos;)s legal review/);
		assert.doesNotMatch(html, AMOUNT);
	}
});

test("refund page states period-end cancellation and that the live price is unset", () => {
	const html = htmlOf(RefundPage);
	assert.match(html, /Cancellation of Basic takes effect at the end of the current billing period/);
	assert.match(html, /Recharge credit stays usable until the period ends/);
	assert.match(html, /The live Basic price is not set/);
	assert.match(html, /does not state a refund amount/);
});

test("source offer points at the public AGPL repository", () => {
	const html = htmlOf(SourcePage);
	assert.match(html, /AGPL-3\.0-only/);
	assert.ok(html.includes(`href="${SHUNKAN_SOURCE}"`));
	assert.equal(SHUNKAN_SOURCE, "https://github.com/Razkaroth/shunkan");
	assert.ok(html.includes(`href="${SHUNKAN_SOURCE}/blob/master/LICENSE"`));
});
