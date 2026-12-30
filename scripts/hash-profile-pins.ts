/**
 * Hash leftover plaintext profile PINs in users.json.
 *
 *   pnpm exec tsx scripts/hash-profile-pins.ts           # dry-run, prints the count
 *   pnpm exec tsx scripts/hash-profile-pins.ts --write   # hash and clear plaintext
 *
 * Refuses to run when NODE_ENV=production or VERCEL_ENV=production.
 */
import { migratePlaintextPins } from "../src/server/users.ts";

function productionHost(): boolean {
	return process.env.NODE_ENV === "production" || process.env.VERCEL_ENV === "production";
}

function main(): void {
	if (productionHost()) {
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

main();
