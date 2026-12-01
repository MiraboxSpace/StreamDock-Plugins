/**
 * Reads the account's live voice state from the Micup Gateway.
 *
 * The plugin only listens here; it never sends a Voice State Update. A session can
 * only change its own voice membership, so a command sent from this socket would mute
 * the plugin's phantom session instead of the user's running client.
 */

import streamDeck from "@elgato/streamdeck";
import WebSocket from "ws";
import { discover } from "./api";

export type VoiceState = {
	/** Null when the account is not connected to voice anywhere. */
	channelId: string | null;
	selfMute: boolean;
	selfDeaf: boolean;
	selfVideo: boolean;
};

export const DISCONNECTED: VoiceState = { channelId: null, selfMute: false, selfDeaf: false, selfVideo: false };

type GatewayPayload = {
	op: number;
	d?: Record<string, unknown>;
	s?: number | null;
	t?: string | null;
};

const RECONNECT_MIN_MS = 2_000;
const RECONNECT_MAX_MS = 60_000;

export class VoiceGateway {
	private socket?: WebSocket;
	private heartbeat?: NodeJS.Timeout;
	private reconnectTimer?: NodeJS.Timeout;
	private sequence: number | null = null;
	private attempts = 0;
	private stopped = false;
	private userId?: string;

	private instance = "";
	private token = "";

	state: VoiceState = DISCONNECTED;
	/** The account's presence as Micup stores it, or null until READY reports it. */
	status: string | null = null;
	connected = false;

	constructor(private readonly onChange: () => void) {}

	/** Reconnects only when the credentials actually changed, so a settings save is cheap. */
	configure(instance: string, token: string): void {
		if (instance === this.instance && token === this.token && !this.stopped) return;
		this.instance = instance;
		this.token = token;
		this.stopped = false;
		this.attempts = 0;
		this.close();
		if (token) void this.connect();
	}

	stop(): void {
		this.stopped = true;
		this.close();
		this.setState(DISCONNECTED, false);
	}

	private close(): void {
		clearInterval(this.heartbeat);
		clearTimeout(this.reconnectTimer);
		this.heartbeat = undefined;
		this.reconnectTimer = undefined;
		const socket = this.socket;
		this.socket = undefined;
		if (socket) {
			socket.removeAllListeners();
			socket.close();
		}
	}

	private setState(state: VoiceState, connected: boolean): void {
		const changed =
			this.connected !== connected ||
			this.state.channelId !== state.channelId ||
			this.state.selfMute !== state.selfMute ||
			this.state.selfDeaf !== state.selfDeaf ||
			this.state.selfVideo !== state.selfVideo;
		this.state = state;
		this.connected = connected;
		if (changed) this.onChange();
	}

	private scheduleReconnect(): void {
		if (this.stopped || this.reconnectTimer) return;
		const delay = Math.min(RECONNECT_MIN_MS * 2 ** this.attempts++, RECONNECT_MAX_MS);
		this.reconnectTimer = setTimeout(() => {
			this.reconnectTimer = undefined;
			void this.connect();
		}, delay);
	}

	private async connect(): Promise<void> {
		if (this.stopped || !this.token) return;

		let url: string;
		try {
			url = (await discover(this.instance)).gateway;
		} catch (error) {
			streamDeck.logger.warn("Could not discover the Micup gateway:", error);
			this.setState(DISCONNECTED, false);
			this.scheduleReconnect();
			return;
		}
		if (this.stopped) return;

		const socket = new WebSocket(`${url}?v=1&encoding=json`);
		this.socket = socket;

		socket.on("message", (raw: Buffer) => this.onMessage(socket, raw));
		socket.on("error", (error: Error) => streamDeck.logger.warn("Micup gateway error:", error.message));
		socket.on("close", () => {
			if (socket !== this.socket) return;
			this.close();
			this.setState(DISCONNECTED, false);
			this.scheduleReconnect();
		});
	}

	private onMessage(socket: WebSocket, raw: Buffer): void {
		let payload: GatewayPayload;
		try {
			payload = JSON.parse(raw.toString());
		} catch {
			return;
		}
		if (payload.s != null) this.sequence = payload.s;

		if (payload.op === 10) {
			const interval = Number((payload.d as { heartbeat_interval?: number })?.heartbeat_interval ?? 41_250);
			this.heartbeat = setInterval(() => socket.send(JSON.stringify({ op: 1, d: this.sequence })), interval);
			socket.send(
				JSON.stringify({
					op: 2,
					d: {
						token: this.token,
						properties: { os: "Windows", browser: "Controls for Micup", device: "desktop" }
					}
				})
			);
			return;
		}

		// Opcode 7 asks for a reconnect; 9 reports the session is gone. Both are handled by closing.
		if (payload.op === 7 || payload.op === 9) {
			socket.close();
			return;
		}
		if (payload.op !== 0) return;

		if (payload.t === "READY") {
			this.attempts = 0;
			const data = payload.d as {
				user?: { id?: string };
				user_settings?: { status?: string };
				guilds?: Array<{ voice_states?: unknown[] }>;
			};
			this.userId = data.user?.id;
			this.status = data.user_settings?.status ?? this.status;
			const mine = (data.guilds ?? [])
				.flatMap((guild) => (guild.voice_states ?? []) as Array<Record<string, unknown>>)
				.find((voice) => voice.user_id === this.userId);
			this.setState(mine ? readVoiceState(mine) : DISCONNECTED, true);
			return;
		}

		if (payload.t === "VOICE_STATE_UPDATE" && payload.d && payload.d.user_id === this.userId) {
			this.setState(readVoiceState(payload.d), true);
		}

		if (payload.t === "USER_SETTINGS_UPDATE" && typeof payload.d?.status === "string") {
			this.status = payload.d.status;
			this.onChange();
		}
	}
}

function readVoiceState(data: Record<string, unknown>): VoiceState {
	return {
		channelId: (data.channel_id as string | null) ?? null,
		selfMute: data.self_mute === true,
		selfDeaf: data.self_deaf === true,
		selfVideo: data.self_video === true
	};
}
