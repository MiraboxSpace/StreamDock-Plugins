/**
 * Sets the account presence: online, idle, do not disturb or invisible.
 *
 * No shortcut and no permission involved — this is `PATCH /v1/users/@me/settings`.
 * The key shows the icon of the status it sets, bright while that status is current.
 */

import streamDeck, {
	action,
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	type WillAppearEvent,
	type WillDisappearEvent
} from "@elgato/streamdeck";
import { setStatus, type PresenceStatus } from "../micup/api";
import { session } from "../micup/session";

type Settings = {
	status?: PresenceStatus;
};

/**
 * A plain PNG path, not an inline SVG data URI: StreamDock-based hosts do not render
 * SVG images reliably, and feeding them one leaves the key blank.
 */
function icon(status: PresenceStatus, active: boolean): string {
	return `imgs/actions/status/${status}-${active ? "on" : "off"}.png`;
}

@action({ UUID: "com.mcristoni.windows-shortcuts.status" })
export class StatusAction extends SingletonAction<Settings> {
	private unsubscribe?: () => void;
	/**
	 * Settings per visible key, taken from the events that already carry them.
	 * Asking the host with getSettings() can hang on StreamDock-based apps.
	 */
	private readonly chosen = new Map<string, PresenceStatus>();

	override async onWillAppear(ev: WillAppearEvent<Settings>): Promise<void> {
		this.unsubscribe ??= session.subscribe(() => this.refresh());
		this.chosen.set(ev.action.id, ev.payload.settings.status ?? "online");
		await this.draw(ev.action.id);
	}

	override onWillDisappear(ev: WillDisappearEvent<Settings>): void {
		this.chosen.delete(ev.action.id);
		if (this.chosen.size === 0) {
			this.unsubscribe?.();
			this.unsubscribe = undefined;
		}
	}

	override async onDidReceiveSettings(ev: DidReceiveSettingsEvent<Settings>): Promise<void> {
		this.chosen.set(ev.action.id, ev.payload.settings.status ?? "online");
		await this.draw(ev.action.id);
	}

	override async onKeyDown(ev: KeyDownEvent<Settings>): Promise<void> {
		const wanted = ev.payload.settings.status ?? this.chosen.get(ev.action.id) ?? "online";
		if (!session.signedIn) {
			streamDeck.logger.warn("Status pressed while signed out");
			await ev.action.showAlert();
			return;
		}

		try {
			await setStatus(session.instance, session.token, wanted);
			session.setStatus(wanted);
		} catch (error) {
			streamDeck.logger.error(`Could not set status to ${wanted}:`, error);
			await ev.action.showAlert();
		}
	}

	/** Never throws: a failed redraw must not take the plugin down. */
	private refresh(): void {
		for (const id of this.chosen.keys()) void this.draw(id);
	}

	private async draw(id: string): Promise<void> {
		try {
			const target = this.actions.toArray().find((candidate) => candidate.id === id);
			if (!target?.isKey()) return;
			const status = this.chosen.get(id) ?? "online";
			await target.setImage(icon(status, session.status === status));
		} catch (error) {
			streamDeck.logger.warn("Could not draw the status key:", error);
		}
	}
}
