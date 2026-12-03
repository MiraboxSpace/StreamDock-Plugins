/**
 * Joins a chosen voice channel.
 *
 * Micup has no API that moves the running client into a voice channel: the Gateway command
 * only places the session that sends it, and the HTTP route only moves a member who is
 * already connected, and only for a moderator. What the app does expose is a deep link that
 * opens a channel and a global shortcut, "Switch voice channel", that joins whatever channel
 * is open. Doing both in order gets the user into the channel they picked.
 *
 * The key lights up while that channel is the one the account is connected to, and pressing it
 * again leaves, so one key both joins and hangs up.
 */

import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type WillAppearEvent,
	type WillDisappearEvent
} from "@elgato/streamdeck";
import { getChannelGuild } from "../micup/api";
import { session } from "../micup/session";
import { keySender } from "../windows/key-sender";

type Settings = {
	guildId?: string;
	channelId?: string;
};

const STATE_AWAY = 0;
const STATE_HERE = 1;

/** Time for the app to navigate before the shortcut is sent. Measured at ~1s; 1.5s is comfortable. */
const NAVIGATION_DELAY_MS = 1500;
const PRESS_DEBOUNCE_MS = 1000;

@action({ UUID: "com.mcristoni.windows-shortcuts.voice-channel" })
export class VoiceChannelAction extends SingletonAction<Settings> {
	private unsubscribe?: () => void;
	private readonly targets = new Map<string, Settings>();
	private lastPressAt = 0;

	override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
		this.unsubscribe ??= session.subscribe(() => this.refresh());
		this.targets.set(ev.action.id, ev.payload.settings);
		this.draw(ev.action.id);
	}

	override onWillDisappear(ev: WillDisappearEvent<Settings>): void {
		this.targets.delete(ev.action.id);
		if (this.targets.size === 0) {
			this.unsubscribe?.();
			this.unsubscribe = undefined;
		}
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>): void {
		this.targets.set(ev.action.id, ev.payload.settings);
		this.draw(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
		const now = Date.now();
		if (now - this.lastPressAt < PRESS_DEBOUNCE_MS) return;
		this.lastPressAt = now;

		const { channelId } = ev.payload.settings;
		if (!channelId) {
			streamDeck.logger.warn("Voice channel key pressed with no channel chosen");
			await ev.action.showAlert();
			return;
		}

		// A key saved before the server was recorded still works: ask the instance which guild
		// the channel belongs to, and remember it.
		let guildId = ev.payload.settings.guildId;
		if (!guildId && session.signedIn) {
			try {
				guildId = (await getChannelGuild(session.instance, session.token, channelId)) ?? undefined;
				if (guildId) await ev.action.setSettings({ ...ev.payload.settings, guildId });
			} catch (error) {
				streamDeck.logger.warn("Could not resolve the channel's server:", error);
			}
		}
		if (!guildId) {
			streamDeck.logger.warn("Voice channel key pressed with no server chosen");
			await ev.action.showAlert();
			return;
		}

		// Already in this channel: the key works as a toggle and leaves instead.
		if (session.voice?.channelId === channelId) {
			try {
				await keySender.press(session.disconnectCombo);
			} catch (error) {
				streamDeck.logger.error("Could not leave the voice channel:", error);
				await ev.action.showAlert();
			}
			return;
		}

		try {
			await keySender.open(`${session.appScheme}://-/channels/${guildId}/${channelId}`);
			await delay(NAVIGATION_DELAY_MS);
			await keySender.press(session.switchChannelCombo);
		} catch (error) {
			streamDeck.logger.error("Could not join the voice channel:", error);
			await ev.action.showAlert();
		}
	}

	private refresh(): void {
		for (const id of this.targets.keys()) this.draw(id);
	}

	private draw(id: string): void {
		const target = this.actions.toArray().find((candidate) => candidate.id === id);
		if (!target?.isKey()) return;
		const here = session.voice?.channelId === this.targets.get(id)?.channelId;
		target
			.setState(here ? STATE_HERE : STATE_AWAY)
			.catch((error) => streamDeck.logger.warn("Could not set the key state:", error));
	}
}

const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
