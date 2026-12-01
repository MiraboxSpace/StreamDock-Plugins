/**
 * Controls the Micup volume in the Windows mixer.
 *
 * This is the per-application volume (ISimpleAudioVolume), so it changes how loud Micup is
 * without touching other programs. It is not a per-user volume: Micup exposes no API for that,
 * and only its own client knows who is speaking.
 *
 * Windows only creates an audio session once the app has played something, so a key pressed
 * before Micup makes any sound reports that instead of failing silently.
 */

import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type WillAppearEvent,
	type WillDisappearEvent
} from "@elgato/streamdeck";
import { audioWorker } from "../windows/audio-worker";
import { applyTitle } from "./title";

type Mode = "set" | "up" | "down" | "mute";

type Settings = {
	mode?: Mode;
	/** Target volume for "set", as a percentage. */
	level?: number;
	/** Step for "up" and "down", as a percentage. */
	step?: number;
	title?: string;
};

/** The Micup desktop app's process name. */
const PROCESS = "Micup";

@action({ UUID: "com.mcristoni.windows-shortcuts.volume" })
export class AppVolumeAction extends SingletonAction<Settings> {
	private readonly keys = new Map<string, Settings>();

	override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
		this.keys.set(ev.action.id, ev.payload.settings);
		await this.showVolume();
	}

	override onWillDisappear(ev: WillDisappearEvent<Settings>): void {
		this.keys.delete(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>): void {
		this.keys.set(ev.action.id, ev.payload.settings);
	}

	override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
		const { mode = "down", level = 50, step = 10 } = ev.payload.settings;

		try {
			switch (mode) {
				case "set":
					await audioWorker.setVolume(PROCESS, clamp(level) / 100);
					break;
				case "up":
					await audioWorker.adjustVolume(PROCESS, clamp(step) / 100);
					break;
				case "down":
					await audioWorker.adjustVolume(PROCESS, -clamp(step) / 100);
					break;
				case "mute":
					await audioWorker.toggleMute(PROCESS);
					break;
			}
			await this.showVolume();
		} catch (error) {
			streamDeck.logger.error(`Could not change the ${PROCESS} volume:`, error);
			await ev.action.showAlert();
		}
	}

	/** Writes the current volume on every key of this action, so the number is always visible. */
	private async showVolume(): Promise<void> {
		let volumeText = "?";
		let muted = false;
		try {
			const reading = await audioWorker.getVolume(PROCESS);
			muted = reading.muted;
			volumeText = `${Math.round(reading.volume * 100)}%`;
		} catch (error) {
			streamDeck.logger.warn(`Could not read the ${PROCESS} volume:`, error);
		}

		for (const target of this.actions.toArray()) {
			if (!target.isKey()) continue;
			const settings = this.keys.get(target.id);
			await applyTitle(target, settings?.title, "{volume}", {
				volume: muted ? "muted" : volumeText,
				muted: muted ? "muted" : ""
			});
		}
	}
}

const clamp = (value: number) => Math.min(100, Math.max(0, Number(value) || 0));
