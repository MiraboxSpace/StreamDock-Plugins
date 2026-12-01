/**
 * Presses Micup's global keyboard shortcuts through a long-lived PowerShell worker.
 *
 * Starting PowerShell and compiling the interop costs a few hundred milliseconds, so the
 * process is kept alive and each later keystroke takes a few milliseconds. The worker answers
 * in order, so a FIFO queue is enough to match responses to requests.
 */

import streamDeck from "@elgato/streamdeck";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { createInterface } from "node:readline";
import workerScript from "./send-key.ps1";

type PendingRequest = {
	resolve: () => void;
	reject: (error: Error) => void;
	timer: NodeJS.Timeout;
};

// The worker is bundled into plugin.js and handed to PowerShell directly, so the plugin never
// reads a script file at runtime (Marketplace DRM encrypts the installed plugin files).
const ENCODED_WORKER = Buffer.from(workerScript, "utf16le").toString("base64");

// The first request includes compiling the Add-Type interop, which can take a moment.
const REQUEST_TIMEOUT_MS = 15_000;

class KeySender {
	private child?: ChildProcessWithoutNullStreams;
	private pending: PendingRequest[] = [];

	/** Presses a combo such as "ctrl+shift+m". Resolves once Windows accepted the input. */
	press(combo: string): Promise<void> {
		return this.send(`key ${combo}`, `sending "${combo}"`);
	}

	/** Opens a deep link such as micup://-/channels/{guild}/{channel} with the default handler. */
	open(url: string): Promise<void> {
		return this.send(`open ${url}`, `opening "${url}"`);
	}

	private send(command: string, description: string): Promise<void> {
		const child = this.ensureProcess();

		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => this.fail(child, new Error(`Timed out ${description}`)), REQUEST_TIMEOUT_MS);
			this.pending.push({ resolve, reject, timer });
			child.stdin.write(`${command}\n`);
		});
	}

	private ensureProcess(): ChildProcessWithoutNullStreams {
		if (this.child) return this.child;

		const child = spawn(
			"powershell.exe",
			["-NoLogo", "-NoProfile", "-NonInteractive", "-EncodedCommand", ENCODED_WORKER],
			{ windowsHide: true }
		);

		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		createInterface({ input: child.stdout }).on("line", (line) => this.onLine(line));
		child.stderr.on("data", (data: string) => streamDeck.logger.error(`[send-key] ${data.trim()}`));
		child.stdin.on("error", (error) => this.fail(child, error));
		child.on("error", (error) => this.fail(child, error));
		child.on("exit", (code) => this.fail(child, new Error(`Key worker exited (code ${code})`)));

		this.child = child;
		return child;
	}

	private onLine(line: string): void {
		const response = line.trim();
		if (response === "" || response === "ready") return;

		const request = this.pending.shift();
		if (!request) return;

		clearTimeout(request.timer);
		if (response === "ok") {
			request.resolve();
		} else {
			request.reject(new Error(response.replace(/^error:/, "")));
		}
	}

	/** Kills the process and rejects everything queued; the next press spawns a fresh worker. */
	private fail(child: ChildProcessWithoutNullStreams, error: Error): void {
		if (this.child !== child) return;

		this.child = undefined;
		child.kill();

		const pending = this.pending;
		this.pending = [];
		for (const request of pending) {
			clearTimeout(request.timer);
			request.reject(error);
		}
	}
}

export const keySender = new KeySender();
