/**
 * MULTI-USER PROFILES (2026-10-27): the profile shape, the avatar
 * palette, and the validation rules — pure, browser-safe. The registry
 * itself lives in src/store/users.ts; the session/route seam in
 * src/server/users.ts.
 *
 * The PIN gates opening a profile in the app. Stored PINs are hashed.
 */

import type { AppLanguage } from "./i18n.ts";

export const PROFILE_COLORS = ["rose", "orange", "amber", "lime", "teal", "sky", "indigo", "violet"] as const;
export type ProfileColor = (typeof PROFILE_COLORS)[number];

/** Each swatch's avatar gradient: light stop → deep stop. */
export const PROFILE_GRADIENTS: Record<ProfileColor, readonly [string, string]> = {
	rose: ["#fda4af", "#e11d48"],
	orange: ["#fdba74", "#ea580c"],
	amber: ["#fcd34d", "#d97706"],
	lime: ["#bef264", "#65a30d"],
	teal: ["#5eead4", "#0d9488"],
	sky: ["#7dd3fc", "#0284c7"],
	indigo: ["#a5b4fc", "#4f46e5"],
	violet: ["#c4b5fd", "#7c3aed"],
};

export type ProfileRole = "admin" | "member";

/** One stored profile (users.json). `pinHash` is the stored PIN. `pin` is
 *  leftover plaintext, kept only until migration or the next successful unlock. */
export interface Profile {
	id: string;
	name: string;
	color: ProfileColor;
	role: ProfileRole;
	pin?: string;
	pinHash?: string;
	/** Stripe customer (`cus_…`) billed for this profile's gateway token usage. Absent means the request is not metered. */
	stripeCustomerId?: string;
	/** Payload user id of the account that owns this profile. Absent until an operator or signup attaches one. */
	ownerId?: string;
	/** The one university-trial friend. Absent on every other profile. */
	trial?: boolean;
	createdAt: string;
}

/** What the browser sees: never the PIN itself. */
export interface PublicProfile {
	id: string;
	name: string;
	color: ProfileColor;
	role: ProfileRole;
	hasPin: boolean;
	trial?: boolean;
	/** The profile's app language, from its own settings record. Set by
	 *  the server's snapshot; the pure projection can't read settings. */
	language?: AppLanguage;
}

/** Install-wide switches the admin owns (host.json). */
export interface HostSettings {
	restrictedSignups: boolean;
}

export const DEFAULT_HOST_SETTINGS: HostSettings = { restrictedSignups: false };

/** GET /api/users — everything the select screen needs. */
export interface UsersSnapshot {
	profiles: PublicProfile[];
	host: HostSettings;
	/** The signed-in profile on this browser, if any. */
	current: PublicProfile | null;
	/** True when the select screen may offer "Add profile". */
	canSignUp: boolean;
	/** Unclaimed install with learner records at the root: the first
	 *  profile takes them over. */
	existingData: boolean;
}

export const PROFILE_NAME_MAX = 32;

export function isProfileColor(value: unknown): value is ProfileColor {
	return typeof value === "string" && (PROFILE_COLORS as readonly string[]).includes(value);
}

export function publicProfile(profile: Profile): PublicProfile {
	return {
		id: profile.id,
		name: profile.name,
		color: profile.color,
		role: profile.role,
		hasPin: profileHasPin(profile),
		...(profile.trial ? { trial: true } : {}),
	};
}

/** Trimmed, inner whitespace collapsed. */
export function normalizeProfileName(raw: string): string {
	return raw.trim().replace(/\s+/g, " ");
}

/** null = valid; otherwise the reason, shown inline. */
export function profileNameProblem(name: string, others: readonly { name: string }[] = []): string | null {
	if (name.length === 0) return "Enter a name.";
	if (name.length > PROFILE_NAME_MAX) return `Keep the name under ${PROFILE_NAME_MAX + 1} characters.`;
	const lower = name.toLowerCase();
	if (others.some((p) => p.name.toLowerCase() === lower)) return "Another profile already has that name.";
	return null;
}

/** PINs are 4–8 digits. */
export function isValidPin(value: unknown): value is string {
	return typeof value === "string" && /^\d{4,8}$/.test(value);
}

/** True when a stored hash or leftover plaintext PIN is present. */
export function profileHasPin(profile: { pin?: string; pinHash?: string }): boolean {
	return Boolean(profile.pinHash) || isValidPin(profile.pin);
}

/** Stripe customer ids the AI Gateway meter events accept. */
export function isStripeCustomerId(value: unknown): value is string {
	return typeof value === "string" && /^cus_[A-Za-z0-9]+$/.test(value);
}

/** Payload user ids stored on a profile. */
export function isOwnerId(value: unknown): value is string {
	return typeof value === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(value);
}

/** First letter of the first two words; a single word gives its first two letters. */
export function profileInitials(name: string): string {
	const words = normalizeProfileName(name).split(" ").filter(Boolean);
	if (words.length === 0) return "?";
	if (words.length === 1) return Array.from(words[0]!).slice(0, 2).join("").toUpperCase();
	return (Array.from(words[0]!)[0]! + Array.from(words[1]!)[0]!).toUpperCase();
}

/** The avatar's CSS background. */
export function profileGradient(color: ProfileColor): string {
	const [from, to] = PROFILE_GRADIENTS[color];
	return `linear-gradient(135deg, ${from} 0%, ${to} 100%)`;
}
