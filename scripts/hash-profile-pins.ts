/**
 * Hash leftover plaintext profile PINs in users.json.
 *
 *   pnpm exec tsx scripts/hash-profile-pins.ts           # dry-run, prints the count
 *   pnpm exec tsx scripts/hash-profile-pins.ts --write   # hash and clear plaintext
 *
 * Refuses to run when NODE_ENV=production or VERCEL_ENV=production,
 * unless both --write and --allow-production are set.
 */
import { pathToFileURL } from "node:url";
import { migratePlaintextPins } from "../src/server/users.ts";

export function productionHost(env: { NODE_ENV?: string; VERCEL_ENV?: string } = process.env): boolean {
	return env.NODE_ENV === "production" || env.VERCEL_ENV === "production";
}

/** Production writes need both flags. Dry-run stays refused on production. */
export function productionWriteAllowed(
	argv: readonly string[],
	env: { NODE_ENV?: string; VERCEL_ENV?: string } = process.env,
): boolean {
	if (!productionHost(env)) return true;
	return argv.includes("--write") && argv.includes("--allow-production");
}

function main(): void {
	if (!productionWriteAllowed(process.argv)) {
		console.error("[hash-profile-pins] refusing to run against production");
		process.exit(1);
	}
	const write = process.argv.includes("--write");
	const dryRun = !write;
	const result = migratePlaintextPins({ dryRun });
	const mode = dryRun ? "dry-run" : "write";
	console.log(
		`[hash-profile-pins] ${mode}: hashed ${result.hashed}, already hashed ${result.alreadyHashed}, unchanged ${result.unchanged}`,
	);
}

const entry = process.argv[1] ? pathToFileURL(process.argv[1]).href : "";
if (import.meta.url === entry) main();
