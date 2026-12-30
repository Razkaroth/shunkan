import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";

export const metadata: Metadata = {
	title: "Privacy — Shunkan",
	description: "Draft privacy notice for the hosted Shunkan app. Pending Raz's legal review.",
};

export default function PrivacyPage() {
	return (
		<LegalPage path="/privacy" title="Privacy">
			<p>
				This draft describes what the hosted Shunkan app stores and which services it uses. It follows the product as it is built. It does not add a retention period, a contact address, or a legal conclusion that the product decisions do not state.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Accounts and profiles</h2>
			<p>
				A person signs in with an email address and a password. One account can own many learner profiles. The parent pays once. Learners open profiles under that account.
			</p>
			<p>
				Product routes require a signed-in account, except the university trial when an operator has enabled it.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Learner records</h2>
			<p>
				Chats, jobs, the knowledge graph, settings, and prompt overrides are stored as learner records in the database. After profiles exist, those records live under the active profile. Learner images from the drawing pad are stored for that profile only. There is no public URL for those images.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">Model calls and billing</h2>
			<p>
				Model calls go through the Vercel AI Gateway. Stripe is the billing ledger. The app does not store a balance or a debt. One Stripe customer belongs to one account and is copied onto that account&apos;s profiles.
			</p>
			<h2 className="font-title text-2xl text-[#f4f1ea]">What this draft does not decide</h2>
			<p>
				This draft does not set a privacy contact, a retention schedule, or a statement of which privacy law applies. Those points wait for Raz&apos;s legal review.
			</p>
		</LegalPage>
	);
}
