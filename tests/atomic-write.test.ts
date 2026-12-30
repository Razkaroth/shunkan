import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it } from "node:test";
import { removeLeftoverTemps, writeFileAtomicSync } from "../src/persistence/atomic-write.ts";

describe("writeFileAtomicSync", () => {
	it("replaces a file with the complete new bytes and keeps mode 0o600", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-atomic-"));
		const file = path.join(dir, "record.json");
		fs.writeFileSync(file, "old");
		writeFileAtomicSync(file, '{"ok":true}', { mode: 0o600 });
		assert.equal(fs.readFileSync(file, "utf8"), '{"ok":true}');
		assert.equal(fs.statSync(file).mode & 0o777, 0o600);
		fs.writeFileSync(`${file}.tmp-leftover`, "stale");
		fs.unlinkSync(file);
		removeLeftoverTemps(file);
		assert.equal(fs.existsSync(`${file}.tmp-leftover`), false);
	});

	it("syncs the parent directory after a successful rename", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-atomic-dir-"));
		const file = path.join(dir, "record.json");
		fs.writeFileSync(file, "old");
		const synced: string[] = [];
		const originalOpen = fs.openSync;
		const originalFsync = fs.fsyncSync;
		fs.openSync = ((target: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
			const fd = originalOpen(target, flags, mode);
			if (typeof target === "string" && target === dir) synced.push(`open:${target}`);
			return fd;
		}) as typeof fs.openSync;
		fs.fsyncSync = ((fd: number) => {
			synced.push(`fsync:${fd}`);
			return originalFsync(fd);
		}) as typeof fs.fsyncSync;
		try {
			writeFileAtomicSync(file, '{"ok":true}');
		} finally {
			fs.openSync = originalOpen;
			fs.fsyncSync = originalFsync;
		}
		assert.equal(fs.readFileSync(file, "utf8"), '{"ok":true}');
		assert.ok(synced.some((entry) => entry === `open:${dir}`), `parent directory was not opened: ${synced.join(",")}`);
	});

	it("keeps a successful write when the parent directory fsync returns EINVAL", () => {
		const dir = fs.mkdtempSync(path.join(os.tmpdir(), "lh-atomic-einval-"));
		const file = path.join(dir, "record.json");
		fs.writeFileSync(file, "old");
		const originalOpen = fs.openSync;
		const originalFsync = fs.fsyncSync;
		let directoryFd: number | undefined;
		fs.openSync = ((target: fs.PathLike, flags: fs.OpenMode, mode?: fs.Mode) => {
			const fd = originalOpen(target, flags, mode);
			if (typeof target === "string" && target === dir) directoryFd = fd;
			return fd;
		}) as typeof fs.openSync;
		fs.fsyncSync = ((fd: number) => {
			if (fd === directoryFd) {
				const error = new Error("EINVAL: invalid argument, fsync") as NodeJS.ErrnoException;
				error.code = "EINVAL";
				throw error;
			}
			return originalFsync(fd);
		}) as typeof fs.fsyncSync;
		try {
			writeFileAtomicSync(file, '{"ok":true}');
		} finally {
			fs.openSync = originalOpen;
			fs.fsyncSync = originalFsync;
		}
		assert.equal(fs.readFileSync(file, "utf8"), '{"ok":true}');
	});
});
