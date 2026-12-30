/**
 * Read every page of a Stripe list. A missing next cursor with has_more
 * is incomplete: callers must not treat the first pages as the full set.
 */

export class StripeListError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "StripeListError";
	}
}

export async function collectCursorPages<T extends { id?: string | null }>(
	readPage: (startingAfter: string | undefined) => Promise<{ data: readonly T[]; has_more: boolean }>,
	incompleteMessage: string,
): Promise<T[]> {
	const items: T[] = [];
	let startingAfter: string | undefined;
	for (;;) {
		const page = await readPage(startingAfter);
		items.push(...page.data);
		if (!page.has_more) return items;
		const last = page.data[page.data.length - 1]?.id;
		if (!last || last === startingAfter) throw new StripeListError(incompleteMessage);
		startingAfter = last;
	}
}
