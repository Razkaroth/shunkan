import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";
import { SHUNKAN_SOURCE } from "@/components/marketing/home";

export const metadata: Metadata = {
	title: "Terms — Shunkan",
	description: "Draft terms for the hosted Shunkan app. Pending Raz's legal review.",
};

export default function TermsPage() {
	return (
		<LegalPage path="/terms" title="Terms">
			<p>
				This draft states how the hosted Shunkan app works today. It does not add a governing law, a liability limit, or another legal conclusion that the product decisions do not state.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">The hosted app</h2>
			<p>
				Shunkan hosts LearnHarness as a Next.js application with accounts, a database, and an AI gateway. There is no Electron shell in this hosted line.
			</p>
			<p>
				The license is AGPL-3.0-only. The source is public at{" "}
				<a
					href={SHUNKAN_SOURCE}
					className="break-all text-[#f4f1ea] underline decoration-[#434343] underline-offset-4 hover:decoration-[#f4f1ea]"
					rel="noreferrer"
					target="_blank"
				>
					{SHUNKAN_SOURCE}
				</a>
				.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Accounts</h2>
			<p>
				A product request with no signed-in account goes to the login page. One account owns its learner profiles. Public account signup is available on the login page.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Billing</h2>
			<p>
				Stripe is the billing ledger. The live Basic price is not set. The price lives only in the private pricing settings. An empty setting is not a price. Plan checkout waits until those settings are set.
			</p>
			<p>
				Settings can open the Stripe Customer Portal for an account that already has a Stripe customer.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">What this draft does not decide</h2>
			<p>
				This draft does not set acceptable-use rules, a termination clause, or a dispute forum. Those points wait for Raz&apos;s legal review.
			</p>
		</LegalPage>
	);
}
