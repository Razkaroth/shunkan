/**
 * PIN hashes, leftover-plaintext migration, session cookie lifetime, and
 * the persisted PIN attempt lockout.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

const ROOT = fs.mkdtempSync(path.join(os.tmpdir(), "lh-pin-session-"));
process.env.LH_DATA_DIR = ROOT;

const config = await import("../config.ts");
const users = await import("../src/server/users.ts");
const { hashPin, verifyPinHash, pinHashingAvailable } = await import("../src/server/pin-hash.ts");
const { SESSION_MAX_AGE_SEC } = await import("../src/store/users.ts");
const { PIN_ATTEMPT_LIMIT, PIN_UNLOCK_FAILED } = await import("../src/store/pin-attempts.ts");
const { productionWriteAllowed } = await import("../scripts/hash-profile-pins.ts");

after(() => fs.rmSync(ROOT, { recursive: true, force: true }));

const OWNER = "parent_ada";

function req(ip?: string, proto?: string): Request {
	const headers = new Headers();
	if (ip) headers.set("x-forwarded-for", ip);
	if (proto) headers.set("x-forwarded-proto", proto);
	return new Request(`${proto === "https" ? "https" : "http"}://localhost/api/users/session`, { headers });
}

describe("PIN hashing and session hardening", () => {
	it("hashes with argon2id when the native library loads, otherwise scrypt", () => {
		const hashed = hashPin("1234");
		assert.equal(verifyPinHash("1234", hashed), true);
		assert.equal(verifyPinHash("0000", hashed), false);
		if (pinHashingAvailable() === "argon2id") assert.match(hashed, /^\$argon2id\$/);
		else assert.match(hashed, /^scrypt\$/);
		assert.notEqual(hashPin("1234"), hashed, "each hash uses a fresh salt");
	});

	it("sets a 30-day HttpOnly Lax cookie, Secure on HTTPS", () => {
		const http = users.sessionCookieHeader("abc", req());
		assert.match(http, /HttpOnly/);
		assert.match(http, /SameSite=Lax/);
		assert.match(http, new RegExp(`Max-Age=${SESSION_MAX_AGE_SEC}`));
		assert.doesNotMatch(http, /Secure/);
		const https = users.sessionCookieHeader("abc", req(undefined, "https"));
		assert.match(https, /Secure/);
	});

	it("migrates leftover plaintext PINs, including dry-run counts", () => {
		const { profile } = users.createProfile(undefined, { name: "Ada", color: "teal" }, OWNER);
		const raw = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { version: number; profiles: Record<string, unknown>[] };
		raw.profiles = raw.profiles.map((row) => (row.id === profile.id ? { ...row, pin: "2468", pinHash: undefined } : row));
		fs.writeFileSync(config.INSTALL.users, `${JSON.stringify(raw, null, "\t")}\n`);

		const dry = users.migratePlaintextPins({ dryRun: true });
		assert.equal(dry.hashed, 1);
		const stillPlain = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: { pin?: string }[] };
		assert.equal(stillPlain.profiles[0]?.pin, "2468");

		const written = users.migratePlaintextPins({ dryRun: false });
		assert.equal(written.hashed, 1);
		const stored = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: { pin?: string; pinHash?: string }[] };
		assert.equal(stored.profiles[0]?.pin, undefined);
		assert.ok(stored.profiles[0]?.pinHash);
		assert.equal(users.unlockProfile(profile.id, "2468", OWNER).length > 0, true);

		const again = users.migratePlaintextPins({ dryRun: false });
		assert.equal(again.hashed, 0);
		assert.equal(again.alreadyHashed, 1);

		const session = users.unlockProfile(profile.id, "2468", OWNER);
		users.updateProfile(
			new Request("http://localhost/api/users", { headers: { cookie: `${users.SESSION_COOKIE}=${session}` } }),
			profile.id,
			{ pin: null },
		);
	});

	it("matches leftover plaintext PINs only when the digits are equal", () => {
		const admin = users.usersSnapshot(undefined, OWNER).profiles[0]!;
		const created = users.createProfile(
			new Request("http://localhost/api/users", {
				headers: { cookie: `${users.SESSION_COOKIE}=${users.unlockProfile(admin.id, undefined, OWNER)}` },
			}),
			{ name: "Di", color: "rose" },
			OWNER,
		);
		const raw = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: Record<string, unknown>[] };
		raw.profiles = raw.profiles.map((row) => (row.id === created.profile.id ? { ...row, pin: "1357", pinHash: undefined } : row));
		fs.writeFileSync(config.INSTALL.users, `${JSON.stringify(raw, null, "\t")}\n`);
		assert.throws(
			() => users.unlockProfile(created.profile.id, "13570", OWNER),
			(err: unknown) => err instanceof users.UsersError && err.status === 401,
		);
		users.unlockProfile(created.profile.id, "1357", OWNER);
		const stored = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: { id: string; pin?: string; pinHash?: string }[] };
		const row = stored.profiles.find((item) => item.id === created.profile.id);
		assert.equal(row?.pin, undefined);
		assert.ok(row?.pinHash);
	});

	it("hashes leftover plaintext on the next successful unlock", () => {
		const admin = users.usersSnapshot(undefined, OWNER).profiles[0]!;
		const created = users.createProfile(
			new Request("http://localhost/api/users", {
				headers: { cookie: `${users.SESSION_COOKIE}=${users.unlockProfile(admin.id, undefined, OWNER)}` },
			}),
			{ name: "Bo", color: "sky" },
			OWNER,
		);
		const raw = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: Record<string, unknown>[] };
		raw.profiles = raw.profiles.map((row) => (row.id === created.profile.id ? { ...row, pin: "1357", pinHash: undefined } : row));
		fs.writeFileSync(config.INSTALL.users, `${JSON.stringify(raw, null, "\t")}\n`);
		users.unlockProfile(created.profile.id, "1357", OWNER);
		const stored = JSON.parse(fs.readFileSync(config.INSTALL.users, "utf8")) as { profiles: { id: string; pin?: string; pinHash?: string }[] };
		const row = stored.profiles.find((item) => item.id === created.profile.id);
		assert.equal(row?.pin, undefined);
		assert.ok(row?.pinHash);
	});

	it("locks a profile after five failed PINs and uses a generic error", () => {
		const admin = users.usersSnapshot(undefined, OWNER).profiles[0]!;
		const session = users.unlockProfile(admin.id, undefined, OWNER);
		const created = users.createProfile(
			new Request("http://localhost/api/users", { headers: { cookie: `${users.SESSION_COOKIE}=${session}` } }),
			{ name: "Cy", color: "amber", pin: "9999" },
			OWNER,
		);
		for (let i = 0; i < PIN_ATTEMPT_LIMIT; i++) {
			assert.throws(
				() => users.unlockProfile(created.profile.id, "0000", OWNER, req("203.0.113.9")),
				(err: unknown) => err instanceof users.UsersError && err.status === 401 && err.message === PIN_UNLOCK_FAILED,
			);
		}
		assert.throws(
			() => users.unlockProfile(created.profile.id, "9999", OWNER, req("203.0.113.9")),
			(err: unknown) => err instanceof users.UsersError && err.status === 401 && err.message === PIN_UNLOCK_FAILED,
		);
		const attempts = JSON.parse(fs.readFileSync(config.INSTALL.pinAttempts, "utf8")) as {
			profiles: Record<string, { lockouts: number; lockedUntil: string | null }>;
		};
		assert.equal(attempts.profiles[created.profile.id]?.lockouts, 1);
		assert.ok(attempts.profiles[created.profile.id]?.lockedUntil);
	});

	it("refuses production unless --write and --allow-production are both set", () => {
		const production = { NODE_ENV: "production" };
		assert.equal(productionWriteAllowed([], production), false);
		assert.equal(productionWriteAllowed(["--write"], production), false);
		assert.equal(productionWriteAllowed(["--allow-production"], production), false);
		assert.equal(productionWriteAllowed(["--write", "--allow-production"], production), true);
		assert.equal(productionWriteAllowed(["--write"], { NODE_ENV: "test" }), true);
		assert.equal(productionWriteAllowed(["--allow-production"], { VERCEL_ENV: "production" }), false);
		assert.equal(productionWriteAllowed(["--write", "--allow-production"], { VERCEL_ENV: "production" }), true);
	});
});
