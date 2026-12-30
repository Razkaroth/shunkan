import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = {
	title: "Refund and cancellation — Shunkan",
	description: "Draft refund and cancellation notice for Shunkan. Pending Raz's legal review.",
};

export default function RefundPage() {
	return (
		<LegalPage path="/refund" title="Refund and cancellation">
			<p>
				This draft states the cancellation rule the product has decided. It does not invent a refund amount. The live Basic price is not set.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Cancellation</h2>
			<p>
				Cancellation of Basic takes effect at the end of the current billing period.
			</p>
			<p>
				Recharge credit stays usable until the period ends.
			</p>
			<p>
				Unused monthly credit is not spendable after the period ends.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Refunds</h2>
			<p>
				This draft does not state a refund amount. No refund amount has been set.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Price</h2>
			<p>
				The live Basic price is not set. The price lives only in the private pricing settings. This page does not name a price or any other amount.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Billing portal</h2>
			<p>
				Settings can open the Stripe Customer Portal for an account that already has a Stripe customer.
			</p>
		</LegalPage>
	);
}
