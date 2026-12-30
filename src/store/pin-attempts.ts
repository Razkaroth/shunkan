/**
 * Failed profile-PIN attempts. Persisted at the install root so a hosted
 * process restart or another instance still sees the lockout.
 *
 * Five failures lock the profile, and the same five lock the client IP.
 * Each later lockout doubles the 15-minute wait.
 */

import crypto from "node:crypto";
import * as fs from "../persistence/data-file.ts";
import path from "node:path";
import { INSTALL } from "../../config.ts";

export const PIN_ATTEMPT_LIMIT = 5;
export const PIN_LOCKOUT_MS = 15 * 60 * 1000;
export const PIN_UNLOCK_FAILED = "Could not open that profile.";

interface AttemptBucket {
	failures: number;
	lockouts: number;
	lockedUntil: string | null;
}

interface AttemptFile {
	profiles: Record<string, AttemptBucket>;
	ips: Record<string, AttemptBucket>;
}

function emptyBucket(): AttemptBucket {
	return { failures: 0, lockouts: 0, lockedUntil: null };
}

function readJson(file: string): unknown {
	try {
		return JSON.parse(fs.readFileSync(file, "utf-8"));
	} catch {
		return null;
	}
}

function writeJson(file: string, value: unknown): void {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const tmp = `${file}.tmp-${crypto.randomUUID().slice(0, 8)}`;
	fs.writeFileSync(tmp, `${JSON.stringify(value, null, "\t")}\n`, "utf-8");
	fs.renameSync(tmp, file);
}

function sanitizeBucket(raw: unknown): AttemptBucket {
	if (!raw || typeof raw !== "object") return emptyBucket();
	const r = raw as Record<string, unknown>;
	return {
		failures: typeof r.failures === "number" && r.failures >= 0 ? Math.floor(r.failures) : 0,
		lockouts: typeof r.lockouts === "number" && r.lockouts >= 0 ? Math.floor(r.lockouts) : 0,
		lockedUntil: typeof r.lockedUntil === "string" ? r.lockedUntil : null,
	};
}

function readAttempts(): AttemptFile {
	const raw = readJson(INSTALL.pinAttempts) as Partial<AttemptFile> | null;
	const profiles: Record<string, AttemptBucket> = {};
	const ips: Record<string, AttemptBucket> = {};
	if (raw?.profiles && typeof raw.profiles === "object") {
		for (const [id, bucket] of Object.entries(raw.profiles)) profiles[id] = sanitizeBucket(bucket);
	}
	if (raw?.ips && typeof raw.ips === "object") {
		for (const [ip, bucket] of Object.entries(raw.ips)) ips[ip] = sanitizeBucket(bucket);
	}
	return { profiles, ips };
}

function writeAttempts(file: AttemptFile): void {
	writeJson(INSTALL.pinAttempts, file);
}

function locked(bucket: AttemptBucket, now: number): boolean {
	if (!bucket.lockedUntil) return false;
	return Date.parse(bucket.lockedUntil) > now;
}

function lockoutMs(lockouts: number): number {
	const exp = Math.max(0, lockouts);
	return PIN_LOCKOUT_MS * 2 ** exp;
}

function recordFailure(bucket: AttemptBucket, now: number): AttemptBucket {
	if (locked(bucket, now)) return bucket;
	const failures = bucket.failures + 1;
	if (failures < PIN_ATTEMPT_LIMIT) return { ...bucket, failures, lockedUntil: null };
	const lockouts = bucket.lockouts + 1;
	return {
		failures: 0,
		lockouts,
		lockedUntil: new Date(now + lockoutMs(bucket.lockouts)).toISOString(),
	};
}

function clearFailures(bucket: AttemptBucket): AttemptBucket {
	return { ...bucket, failures: 0, lockedUntil: null };
}

export function pinAttemptBlocked(profileId: string, ip: string | null, now = Date.now()): boolean {
	const file = readAttempts();
	if (locked(file.profiles[profileId] ?? emptyBucket(), now)) return true;
	if (ip && locked(file.ips[ip] ?? emptyBucket(), now)) return true;
	return false;
}

export function recordPinFailure(profileId: string, ip: string | null, now = Date.now()): void {
	const file = readAttempts();
	file.profiles[profileId] = recordFailure(file.profiles[profileId] ?? emptyBucket(), now);
	if (ip) file.ips[ip] = recordFailure(file.ips[ip] ?? emptyBucket(), now);
	writeAttempts(file);
}

export function clearPinFailures(profileId: string, ip: string | null): void {
	const file = readAttempts();
	if (file.profiles[profileId]) file.profiles[profileId] = clearFailures(file.profiles[profileId]!);
	if (ip && file.ips[ip]) file.ips[ip] = clearFailures(file.ips[ip]!);
	writeAttempts(file);
}
