/**
 * Toggles Micup's Performance mode.
 *
 * Nothing about this setting reaches the API or the Gateway — it is local to the client — so
 * the key presses Micup's "Toggle Performance mode" shortcut and keeps track of the state
 * itself. That means the key can drift if the mode is changed inside the app; pressing it once
 * puts the two back in step.
 */

import streamDeck, { action, SingletonAction, type KeyDownEvent, type WillAppearEvent } from "@elgato/streamdeck";
import { session } from "../micup/session";
import { keySender } from "../windows/key-sender";
import { applyTitle } from "./title";

type Settings = {
	/** Remembered here because Micup never reports this state. */
	on?: boolean;
	title?: string;
};

const STATE_OFF = 0;
const STATE_ON = 1;
const PRESS_DEBOUNCE_MS = 500;

@action({ UUID: "com.mcristoni.windows-shortcuts.performance" })
export class PerformanceModeAction extends SingletonAction<Settings> {
	private lastPressAt = 0;

	override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
		await this.draw(ev.action, ev.payload.settings);
	}

	override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
		const now = Date.now();
		if (now - this.lastPressAt < PRESS_DEBOUNCE_MS) return;
		this.lastPressAt = now;

		try {
			await keySender.press(session.performanceCombo);
			const settings = { ...ev.payload.settings, on: !ev.payload.settings.on };
			await ev.action.setSettings(settings);
			await this.draw(ev.action, settings);
		} catch (error) {
			streamDeck.logger.error("Could not toggle performance mode:", error);
			await ev.action.showAlert();
		}
	}

	private async draw(target: WillAppearEvent<Settings>["action"], settings: Settings): Promise<void> {
		if (!target.isKey()) return;
		const on = settings.on === true;
		await target.setState(on ? STATE_ON : STATE_OFF).catch(() => undefined);
		await applyTitle(target, settings.title, "Performance\n{state}", { state: on ? "on" : "off" });
	}
}
