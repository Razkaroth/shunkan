import Link from "next/link";
import { LhMark } from "@/components/lh-mark";
import { SHUNKAN_SOURCE } from "@/components/marketing/home";

export const LEGAL_DRAFT_NOTICE =
	"Draft pending Raz's legal review. This text is not a finished legal notice.";

export const LEGAL_PAGES = [
	{ href: "/privacy", label: "Privacy" },
	{ href: "/terms", label: "Terms" },
	{ href: "/refund", label: "Refund and cancellation" },
	{ href: "/source", label: "Source" },
] as const;

export function LegalNav({ current }: { current?: string }) {
	return (
		<nav aria-label="Legal pages" className="flex flex-wrap gap-x-6 gap-y-2 font-mono text-sm tracking-[0.08em]">
			{LEGAL_PAGES.map((page) => (
				<a
					key={page.href}
					href={page.href}
					aria-current={current === page.href ? "page" : undefined}
					className={
						current === page.href
							? "text-[#f4f1ea] underline decoration-[#f4f1ea] underline-offset-4"
							: "text-[#d0d0d0] underline decoration-[#434343] underline-offset-4 hover:decoration-[#f4f1ea]"
					}
				>
					{page.label}
				</a>
			))}
		</nav>
	);
}

export function LegalPage({
	path,
	title,
	children,
}: {
	path: string;
	title: string;
	children: React.ReactNode;
}) {
	return (
		<div className="legal-page min-h-dvh bg-[#141414] text-[#e6e6e6]" data-testid="legal-page">
			<style>{`
				.legal-page a:focus-visible {
					outline: 1px solid #e6e6e6;
					outline-offset: 4px;
				}
			`}</style>
			<header className="flex flex-col gap-6 border-b border-[#434343] px-6 py-6 md:flex-row md:items-center md:justify-between md:px-14">
				<Link href="/" className="flex items-center gap-3 font-mono text-sm tracking-[0.14em] text-[#f4f1ea]">
					<LhMark className="size-6" />
					<span>Shunkan</span>
				</Link>
				<LegalNav current={path} />
			</header>
			<main className="mx-auto w-full max-w-[42rem] px-6 py-12 md:px-0 md:py-16">
				<p
					className="border border-[#e2b657] px-4 py-3 font-sans text-base leading-relaxed text-[#f4f1ea]"
					data-testid="legal-draft-notice"
					role="note"
				>
					{LEGAL_DRAFT_NOTICE}
				</p>
				<h1 className="font-title mt-10 text-[clamp(2.25rem,5vw,3.5rem)] leading-[1.05] text-[#f4f1ea]">{title}</h1>
				<div className="legal-copy mt-8 space-y-6 font-sans text-lg leading-relaxed text-[#d0d0d0]">{children}</div>
			</main>
			<footer className="border-t border-[#434343] px-6 py-10 md:px-14">
				<p className="font-mono text-sm tracking-[0.08em] text-[#a3a3a3]">
					Source:{" "}
					<a
						href={SHUNKAN_SOURCE}
						className="break-all text-[#f4f1ea] underline decoration-[#434343] underline-offset-4 hover:decoration-[#f4f1ea]"
						rel="noreferrer"
						target="_blank"
					>
						{SHUNKAN_SOURCE}
					</a>
				</p>
			</footer>
		</div>
	);
}
