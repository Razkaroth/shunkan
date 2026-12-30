/**
 * Profile PIN hashes. argon2id is the default (OWASP: 19 MiB, 2 iterations,
 * parallelism 1). If the native library cannot load, Node scrypt with a
 * per-PIN salt is the fallback (OWASP: N=2^17, r=8, p=1).
 */

import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";

const ARGON2_MEMORY_KIB = 19_456;
const ARGON2_TIME_COST = 2;
const ARGON2_PARALLELISM = 1;
const ARGON2_HASH_LENGTH = 32;

const SCRYPT_N = 2 ** 17;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 32;
const SCRYPT_SALT_BYTES = 16;

type Argon2Module = {
	hashSync: (password: string | Buffer, options?: Record<string, unknown>) => string;
	verifySync: (hashed: string, password: string | Buffer) => boolean;
	Algorithm: { Argon2id: number };
};

let argon2: Argon2Module | null | undefined;

function loadArgon2(): Argon2Module | null {
	if (argon2 !== undefined) return argon2;
	try {
		const require = createRequire(import.meta.url);
		argon2 = require("@node-rs/argon2") as Argon2Module;
	} catch {
		argon2 = null;
	}
	return argon2;
}

export function pinHashingAvailable(): "argon2id" | "scrypt" {
	return loadArgon2() ? "argon2id" : "scrypt";
}

function hashWithScrypt(pin: string): string {
	const salt = randomBytes(SCRYPT_SALT_BYTES);
	const hash = scryptSync(pin, salt, SCRYPT_KEYLEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P });
	return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

function verifyScrypt(pin: string, stored: string): boolean {
	const parts = stored.split("$");
	if (parts.length !== 6 || parts[0] !== "scrypt") return false;
	const n = Number(parts[1]);
	const r = Number(parts[2]);
	const p = Number(parts[3]);
	if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p)) return false;
	let salt: Buffer;
	let expected: Buffer;
	try {
		salt = Buffer.from(parts[4]!, "base64url");
		expected = Buffer.from(parts[5]!, "base64url");
	} catch {
		return false;
	}
	if (salt.length === 0 || expected.length === 0) return false;
	const actual = scryptSync(pin, salt, expected.length, { N: n, r, p });
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function isPinHash(value: unknown): value is string {
	return typeof value === "string" && (value.startsWith("$argon2id$") || value.startsWith("scrypt$"));
}

export function hashPin(pin: string): string {
	const lib = loadArgon2();
	if (!lib) return hashWithScrypt(pin);
	return lib.hashSync(pin, {
		algorithm: lib.Algorithm.Argon2id,
		memoryCost: ARGON2_MEMORY_KIB,
		timeCost: ARGON2_TIME_COST,
		parallelism: ARGON2_PARALLELISM,
		outputLen: ARGON2_HASH_LENGTH,
	});
}

export function verifyPinHash(pin: string, stored: string): boolean {
	if (stored.startsWith("$argon2id$")) {
		const lib = loadArgon2();
		if (!lib) return false;
		try {
			return lib.verifySync(stored, pin);
		} catch {
			return false;
		}
	}
	if (stored.startsWith("scrypt$")) return verifyScrypt(pin, stored);
	return false;
}
