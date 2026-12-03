import { action } from "@elgato/streamdeck";
import { session } from "../micup/session";
import { VoiceToggleAction } from "./voice-toggle";

@action({ UUID: "com.mcristoni.windows-shortcuts.deafen" })
export class DeafenAction extends VoiceToggleAction {
	protected override isOn(): boolean | null {
		return session.voice?.selfDeaf ?? null;
	}

	protected override combo(): string {
		return session.deafenCombo;
	}
}
