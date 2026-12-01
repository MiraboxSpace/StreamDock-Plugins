/**
 * Drives the "browser sign-in" handoff from the Property Inspector.
 *
 * The plugin asks the instance for a code, the user approves it in a browser that is already
 * signed in, and the instance hands back a session token. No password ever reaches the plugin.
 */

import streamDeck from "@elgato/streamdeck";
import { getCurrentUser, pollHandoff, startHandoff } from "./api";
import { session } from "./session";

const POLL_INTERVAL_MS = 2_000;
/** The instance expires a handoff after five minutes; stop a little earlier. */
const GIVE_UP_AFTER_MS = 4.5 * 60 * 1000;

export type LoginUpdate =
	| { phase: "waiting"; code: string; approveUrl: string }
	| { phase: "done"; username: string }
	| { phase: "failed"; message: string }
	| { phase: "cancelled" };

let active: { cancel: () => void } | null = null;

export function cancelLogin(): void {
	active?.cancel();
	active = null;
}

/**
 * Starts a login and reports progress through `onUpdate`. Any login already running is cancelled,
 * so pressing the button twice never leaves two pollers behind.
 */
export async function startLogin(instance: string, onUpdate: (update: LoginUpdate) => void): Promise<void> {
	cancelLogin();

	let cancelled = false;
	active = {
		cancel: () => {
			cancelled = true;
		}
	};

	let handoff;
	try {
		handoff = await startHandoff(instance);
	} catch (error) {
		onUpdate({ phase: "failed", message: describe(error, "Could not reach the instance") });
		active = null;
		return;
	}
	if (cancelled) return;

	onUpdate({ phase: "waiting", code: handoff.code, approveUrl: handoff.approveUrl });
	streamDeck.system
		.openUrl(handoff.approveUrl)
		.catch((error) => streamDeck.logger.warn("Could not open the browser:", error));

	const deadline = Date.now() + GIVE_UP_AFTER_MS;
	while (!cancelled && Date.now() < deadline) {
		await delay(POLL_INTERVAL_MS);
		if (cancelled) return;

		let result;
		try {
			result = await pollHandoff(instance, handoff.code, handoff.pollSecret);
		} catch (error) {
			streamDeck.logger.warn("Handoff poll failed:", error);
			continue;
		}

		if (result.status === "completed") {
			let username = result.username;
			try {
				username = (await getCurrentUser(instance, result.token)).username || username;
			} catch (error) {
				streamDeck.logger.warn("Signed in but could not read the account:", error);
			}
			await session.update({ instance, token: result.token, username });
			onUpdate({ phase: "done", username });
			active = null;
			return;
		}

		if (result.status === "expired") {
			onUpdate({ phase: "failed", message: "The code expired before it was approved." });
			active = null;
			return;
		}
	}

	if (!cancelled) onUpdate({ phase: "failed", message: "Timed out waiting for approval." });
	active = null;
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function describe(error: unknown, fallback: string): string {
	return error instanceof Error && error.message ? error.message : fallback;
}
