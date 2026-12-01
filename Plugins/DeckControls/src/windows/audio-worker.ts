/**
 * Talks to the Windows audio worker: list devices, switch the default device, and read or
 * change the volume of a single application.
 *
 * Unlike the key worker, this script is too large to pass through -EncodedCommand (the command
 * line would exceed the Windows limit), so it is written to a temporary file at startup and run
 * from there. Generating a file at runtime is fine; what the plugin must never do is read the
 * files it was shipped with, which Marketplace DRM encrypts.
 */

import streamDeck from "@elgato/streamdeck";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { createInterface } from "node:readline";
import workerScript from "./audio.ps1";

export type AudioDevice = { id: string; name: string; isDefault: boolean; isDefaultComms: boolean };
export type DeviceFlow = "input" | "output";
/** Windows keeps an ordinary default and a separate one for calls. */
export type DeviceRole = "default" | "communications" | "both";

type Response = { id?: number; ok?: boolean; error?: string; ready?: boolean; [key: string]: unknown };

type PendingRequest = {
	resolve: (value: Response) => void;
	reject: (error: Error) => void;
	timer: NodeJS.Timeout;
};

/** Enumerating endpoints and compiling the interop can take a few seconds on first use. */
const REQUEST_TIMEOUT_MS = 20_000;

class AudioWorker {
	private child?: ChildProcessWithoutNullStreams;
	private directory?: string;
	private readonly pending = new Map<number, PendingRequest>();
	private nextId = 1;

	listDevices(flow: DeviceFlow): Promise<AudioDevice[]> {
		return this.send({ command: "list", flow }).then((response) => (response.devices as AudioDevice[]) ?? []);
	}

	async setDefaultDevice(deviceId: string, role: DeviceRole = "default"): Promise<void> {
		await this.send({ command: "setDefault", deviceId, role });
	}

	getVolume(processName: string): Promise<{ volume: number; muted: boolean }> {
		return this.send({ command: "getVolume", process: processName }).then((response) => ({
			volume: Number(response.volume ?? 0),
			muted: response.muted === true
		}));
	}

	async setVolume(processName: string, volume: number): Promise<void> {
		await this.send({ command: "setVolume", process: processName, volume });
	}

	adjustVolume(processName: string, delta: number): Promise<number> {
		return this.send({ command: "adjustVolume", process: processName, delta }).then((response) =>
			Number(response.volume ?? 0)
		);
	}

	toggleMute(processName: string): Promise<boolean> {
		return this.send({ command: "toggleMute", process: processName }).then((response) => response.muted === true);
	}

	private send(request: Record<string, unknown>): Promise<Response> {
		const child = this.ensureProcess();
		const id = this.nextId++;

		return new Promise((resolve, reject) => {
			const timer = setTimeout(
				() => this.fail(child, new Error(`Timed out on "${request.command}"`)),
				REQUEST_TIMEOUT_MS
			);
			this.pending.set(id, { resolve, reject, timer });
			child.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
		});
	}

	private ensureProcess(): ChildProcessWithoutNullStreams {
		if (this.child) return this.child;

		this.directory = mkdtempSync(path.join(tmpdir(), "micup-audio-"));
		const scriptPath = path.join(this.directory, "audio.ps1");
		writeFileSync(scriptPath, workerScript, "utf8");

		const child = spawn(
			"powershell.exe",
			["-NoLogo", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", scriptPath],
			{ windowsHide: true }
		);

		child.stdout.setEncoding("utf8");
		child.stderr.setEncoding("utf8");
		createInterface({ input: child.stdout }).on("line", (line) => this.onLine(line));
		child.stderr.on("data", (data: string) => streamDeck.logger.error(`[audio] ${data.trim()}`));
		child.stdin.on("error", (error) => this.fail(child, error));
		child.on("error", (error) => this.fail(child, error));
		child.on("exit", (code) => this.fail(child, new Error(`Audio worker exited (code ${code})`)));

		this.child = child;
		return child;
	}

	private onLine(line: string): void {
		const text = line.trim();
		if (text === "") return;

		let payload: Response;
		try {
			payload = JSON.parse(text);
		} catch {
			streamDeck.logger.warn(`[audio] unexpected output: ${text.slice(0, 200)}`);
			return;
		}
		if (payload.ready) return;

		const request = payload.id === undefined ? undefined : this.pending.get(payload.id);
		if (!request) return;
		this.pending.delete(payload.id as number);
		clearTimeout(request.timer);

		if (payload.ok) request.resolve(payload);
		else request.reject(new Error(payload.error ?? "audio worker failed"));
	}

	/** Kills the process and rejects everything queued; the next call spawns a fresh worker. */
	private fail(child: ChildProcessWithoutNullStreams, error: Error): void {
		if (this.child !== child) return;

		this.child = undefined;
		child.kill();
		if (this.directory) {
			rmSync(this.directory, { recursive: true, force: true });
			this.directory = undefined;
		}

		const pending = [...this.pending.values()];
		this.pending.clear();
		for (const request of pending) {
			clearTimeout(request.timer);
			request.reject(error);
		}
	}
}

export const audioWorker = new AudioWorker();
