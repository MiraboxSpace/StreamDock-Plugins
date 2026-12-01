/**
 * Shared behaviour of the Mute and Deafen keys.
 *
 * Pressing sends Micup's global shortcut; the resulting state comes back from the Gateway,
 * so the key shows what the app really has rather than what the plugin hoped for.
 * Without an account the plugin cannot read the state, so the key falls back to flipping
 * its own image optimistically and says so in the documentation.
 */

import streamDeck, { SingletonAction, type KeyDownEvent, type WillAppearEvent } from "@elgato/streamdeck";
import { session } from "../micup/session";
import { keySender } from "../windows/key-sender";

// Indexes of "States" in manifest.json
const STATE_OFF = 0;
const STATE_ON = 1;

/**
 * Some host apps deliver one physical press as more than one keyDown. Each extra press would
 * toggle again and land the user back where they started, so presses closer than this are dropped.
 */
const PRESS_DEBOUNCE_MS = 350;

export abstract class VoiceToggleAction extends SingletonAction {
	private unsubscribe?: () => void;
	/** Used only while signed out, when the Gateway cannot tell us the truth. */
	private optimistic = false;
	private lastPressAt = 0;

	/** Reads the flag this key reflects, or null when the state is unknown. */
	protected abstract isOn(): boolean | null;

	/** The configured shortcut for this key. */
	protected abstract combo(): string;

	override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		this.unsubscribe ??= session.subscribe(() => this.render());
		this.render(ev);
	}

	override onWillDisappear(): void {
		if (this.actions.toArray().length === 0) {
			this.unsubscribe?.();
			this.unsubscribe = undefined;
		}
	}

	override async onKeyDown(ev: KeyDownEvent): Promise<void> {
		const now = Date.now();
		const since = this.lastPressAt === 0 ? -1 : now - this.lastPressAt;
		// Logged on every press while the repeat problem is being measured: the gap is what
		// tells a second event from the deck apart from a second press by the user.
		streamDeck.logger.info(`keyDown ${this.combo()} | gap=${since === -1 ? "first" : `${since}ms`}`);

		if (since >= 0 && since < PRESS_DEBOUNCE_MS) {
			streamDeck.logger.info(`  ignored: repeat within ${PRESS_DEBOUNCE_MS}ms`);
			return;
		}
		this.lastPressAt = now;

		try {
			await keySender.press(this.combo());
			// Signed in, the Gateway reports the new state within milliseconds and redraws the key.
			if (!session.signedIn) {
				this.optimistic = !this.optimistic;
				this.render();
			}
		} catch (error) {
			streamDeck.logger.error(`Could not send ${this.combo()}:`, error);
			await ev.action.showAlert();
		}
	}

	/**
	 * Never throws and is never awaited: if the host is slow to answer, the rejection must not
	 * escape as an unhandled promise, which would take the whole plugin process down.
	 */
	private render(ev?: WillAppearEvent): void {
		const known = this.isOn();
		const on = known ?? this.optimistic;
		if (known !== null) this.optimistic = known;

		const state = on ? STATE_ON : STATE_OFF;
		const targets = ev ? [ev.action] : this.actions.toArray();
		for (const target of targets) {
			if (!target.isKey()) continue;
			target.setState(state).catch((error) => streamDeck.logger.warn("Could not set the key state:", error));
		}
	}
}
