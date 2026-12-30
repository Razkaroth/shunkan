import type { Metadata } from "next";
import { LegalPage } from "@/components/marketing/legal";
import { SHUNKAN_SOURCE } from "@/components/marketing/home";

const LICENSE_URL = `${SHUNKAN_SOURCE}/blob/master/LICENSE`;

export const metadata: Metadata = {
	title: "Source offer — Shunkan",
	description: "AGPL-3.0-only source offer for the hosted Shunkan app. Draft pending Raz's legal review.",
};

export default function SourcePage() {
	return (
		<LegalPage path="/source" title="Source offer">
			<p>
				This hosted app is licensed AGPL-3.0-only. The corresponding source is offered at the public repository below.
			</p>
			<p>
				<a
					href={SHUNKAN_SOURCE}
					className="break-all text-[#f4f1ea] underline decoration-[#434343] underline-offset-4 hover:decoration-[#f4f1ea]"
					rel="noreferrer"
					target="_blank"
					data-testid="source-offer-repo"
				>
					{SHUNKAN_SOURCE}
				</a>
			</p>
			<p>The license text is in the repository:</p>
			<p>
				<a
					href={LICENSE_URL}
					className="break-all text-[#f4f1ea] underline decoration-[#434343] underline-offset-4 hover:decoration-[#f4f1ea]"
					rel="license noreferrer"
					target="_blank"
				>
					{LICENSE_URL}
				</a>
			</p>
			<p>
				<code className="font-mono text-base text-[#f4f1ea]">package.json</code> names the license{" "}
				<code className="font-mono text-base text-[#f4f1ea]">AGPL-3.0-only</code>.
			</p>
		</LegalPage>
	);
}
