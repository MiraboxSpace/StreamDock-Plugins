import streamDeck from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";
import { DeafenAction } from "./actions/deafen";
import { DoNotDisturbAction } from "./actions/do-not-disturb";
import { MuteAction } from "./actions/mute";
import { AppVolumeAction } from "./actions/app-volume";
import { PerformanceModeAction } from "./actions/performance-mode";
import { CameraAction } from "./actions/camera";
import { StatusAction } from "./actions/status";
import { VoiceChannelAction } from "./actions/voice-channel";
import { listGuilds, listVoiceChannels } from "./micup/api";
import { audioWorker } from "./windows/audio-worker";
import { cancelLogin, startLogin } from "./micup/login";
import { DEFAULT_INSTANCE, session } from "./micup/session";

streamDeck.actions.registerAction(new DoNotDisturbAction());
streamDeck.actions.registerAction(new MuteAction());
streamDeck.actions.registerAction(new DeafenAction());
streamDeck.actions.registerAction(new StatusAction());
streamDeck.actions.registerAction(new VoiceChannelAction());
streamDeck.actions.registerAction(new CameraAction());
streamDeck.actions.registerAction(new PerformanceModeAction());
streamDeck.actions.registerAction(new AppVolumeAction());

type InspectorMessage = {
	command?: string;
	instance?: string;
	muteCombo?: string;
	deafenCombo?: string;
	switchChannelCombo?: string;
	cameraCombo?: string;
	performanceCombo?: string;
	disconnectCombo?: string;
	guildId?: string;
};

// Safety net. The host app answers some requests slowly or not at all, and a rejected promise
// that nobody catches ends the Node process, which the host then restarts in a loop.
process.on("unhandledRejection", (reason) => {
	streamDeck.logger.error("Unhandled rejection (ignored to keep the plugin alive):", reason);
});

function reply(payload: JsonObject): void {
	streamDeck.ui
		.sendToPropertyInspector(payload)
		.catch((error) => streamDeck.logger.warn("Could not reach the property inspector:", error));
}

function sendStatus(): void {
	const voice = session.voice;
	streamDeck.ui
		.sendToPropertyInspector({
			type: "status",
			signedIn: session.signedIn,
			username: session.username,
			instance: session.instance,
			muteCombo: session.muteCombo,
			deafenCombo: session.deafenCombo,
			inVoice: voice ? voice.channelId !== null : false,
			live: voice !== null
		})
		.catch((error) => streamDeck.logger.warn("Could not reach the property inspector:", error));
}

streamDeck.ui.onSendToPlugin(async (ev) => {
	const message = (ev.payload ?? {}) as InspectorMessage;

	switch (message.command) {
		case "status":
			sendStatus();
			return;

		case "login":
			await startLogin(message.instance?.trim() || DEFAULT_INSTANCE, (update) => {
				streamDeck.ui
					.sendToPropertyInspector({ type: "login", ...update })
					.catch((error) => streamDeck.logger.warn("Could not reach the property inspector:", error));
				if (update.phase === "done") sendStatus();
			});
			return;

		case "cancelLogin":
			cancelLogin();
			return;

		case "signOut":
			cancelLogin();
			await session.signOut();
			sendStatus();
			return;

		case "saveSettings":
			await session.update({
				instance: message.instance?.trim() || DEFAULT_INSTANCE,
				...(message.muteCombo === undefined ? {} : { muteCombo: message.muteCombo.trim() }),
				...(message.deafenCombo === undefined ? {} : { deafenCombo: message.deafenCombo.trim() }),
				...(message.switchChannelCombo === undefined
					? {}
					: { switchChannelCombo: message.switchChannelCombo.trim() }),
				...(message.cameraCombo === undefined ? {} : { cameraCombo: message.cameraCombo.trim() }),
				...(message.performanceCombo === undefined
					? {}
					: { performanceCombo: message.performanceCombo.trim() }),
				...(message.disconnectCombo === undefined ? {} : { disconnectCombo: message.disconnectCombo.trim() })
			});
			sendStatus();
			return;

		case "listGuilds": {
			const guilds = session.signedIn ? await listGuilds(session.instance, session.token).catch(() => []) : [];
			reply({ type: "guilds", guilds });
			return;
		}

		case "listChannels": {
			const channels =
				session.signedIn && message.guildId
					? await listVoiceChannels(session.instance, session.token, message.guildId).catch(() => [])
					: [];
			reply({ type: "channels", guildId: message.guildId, channels });
			return;
		}

		default:
			streamDeck.logger.warn(`Unknown command from the property inspector: ${message.command}`);
	}
});

// Keep the property inspector in step with the live voice state while it is open.
session.subscribe(() => {
	if (streamDeck.ui.action) sendStatus();
});

await streamDeck.connect();

try {
	await session.load();
} catch (error) {
	streamDeck.logger.error("Could not read the saved settings:", error);
}
