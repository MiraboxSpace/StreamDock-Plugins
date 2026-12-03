/**
 * Holds everything the actions share: the saved settings, one Gateway connection,
 * and the list of actions that want to be redrawn when the voice state changes.
 */

import streamDeck from "@elgato/streamdeck";
import { DISCONNECTED, VoiceGateway, type VoiceState } from "./gateway";
import { getStatus, normaliseInstance } from "./api";

export type GlobalSettings = {
	instance?: string;
	token?: string;
	username?: string;
	muteCombo?: string;
	deafenCombo?: string;
	switchChannelCombo?: string;
	cameraCombo?: string;
	performanceCombo?: string;
	disconnectCombo?: string;
};

export const DEFAULT_INSTANCE = "https://micup.gg";
/** Micup's stock shortcuts. They only reach the app while "Global keybind" is on for that row. */
export const DEFAULT_MUTE_COMBO = "ctrl+shift+m";
export const DEFAULT_DEAFEN_COMBO = "ctrl+shift+d";
/** Micup ships no shortcut for this one, so the user has to create it. */
export const DEFAULT_SWITCH_CHANNEL_COMBO = "ctrl+shift+f12";
/** Micup ships no shortcut for these either. */
export const DEFAULT_CAMERA_COMBO = "ctrl+shift+f11";
export const DEFAULT_PERFORMANCE_COMBO = "ctrl+shift+alt+p";
export const DEFAULT_DISCONNECT_COMBO = "ctrl+shift+f10";

type Listener = () => void;

class Session {
	private readonly listeners = new Set<Listener>();
	private settings: GlobalSettings = {};
	private readonly gateway = new VoiceGateway(() => this.notify());

	/** Null while the plugin has no token, meaning the real state is unknown. */
	get voice(): VoiceState | null {
		return this.gateway.connected ? this.gateway.state : null;
	}

	get signedIn(): boolean {
		return Boolean(this.settings.token);
	}

	get token(): string {
		return this.settings.token ?? "";
	}

	/** The account presence Micup reports, or null while it is unknown. */
	get status(): string | null {
		return this.gateway.status;
	}

	/** Applied straight away after a successful change, so the key does not wait for the Gateway. */
	setStatus(status: string): void {
		this.gateway.status = status;
		this.notify();
	}

	get username(): string {
		return this.settings.username ?? "";
	}

	get instance(): string {
		return normaliseInstance(this.settings.instance ?? DEFAULT_INSTANCE);
	}

	get muteCombo(): string {
		return this.settings.muteCombo?.trim() || DEFAULT_MUTE_COMBO;
	}

	get deafenCombo(): string {
		return this.settings.deafenCombo?.trim() || DEFAULT_DEAFEN_COMBO;
	}

	get switchChannelCombo(): string {
		return this.settings.switchChannelCombo?.trim() || DEFAULT_SWITCH_CHANNEL_COMBO;
	}

	get cameraCombo(): string {
		return this.settings.cameraCombo?.trim() || DEFAULT_CAMERA_COMBO;
	}

	get performanceCombo(): string {
		return this.settings.performanceCombo?.trim() || DEFAULT_PERFORMANCE_COMBO;
	}

	get disconnectCombo(): string {
		return this.settings.disconnectCombo?.trim() || DEFAULT_DISCONNECT_COMBO;
	}

	/** Deep link scheme of the desktop app; derived from the instance host. */
	get appScheme(): string {
		return this.instance.includes("micup.gg") ? "micup" : "fluxer";
	}

	subscribe(listener: Listener): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private notify(): void {
		for (const listener of this.listeners) {
			try {
				listener();
			} catch (error) {
				streamDeck.logger.error("Listener failed:", error);
			}
		}
	}

	/** Reads the saved settings and connects, or disconnects when the account was removed. */
	async load(): Promise<void> {
		this.settings = await streamDeck.settings.getGlobalSettings<GlobalSettings>();
		this.apply();
	}

	async update(patch: GlobalSettings): Promise<void> {
		this.settings = { ...this.settings, ...patch };
		await streamDeck.settings.setGlobalSettings(this.settings);
		this.apply();
	}

	async signOut(): Promise<void> {
		await this.update({ token: undefined, username: undefined });
	}

	private apply(): void {
		if (this.settings.token) {
			this.gateway.configure(this.instance, this.settings.token);
			// READY usually carries the status, but reading it keeps the key right if it does not.
			void this.loadStatus();
		} else {
			this.gateway.stop();
			this.gateway.status = null;
		}
		this.notify();
	}

	private async loadStatus(): Promise<void> {
		try {
			const status = await getStatus(this.instance, this.token);
			if (status && this.gateway.status === null) this.setStatus(status);
		} catch (error) {
			streamDeck.logger.warn("Could not read the current status:", error);
		}
	}
}

export const session = new Session();
export { DISCONNECTED };
