import { action } from "@elgato/streamdeck";
import { session } from "../micup/session";
import { VoiceToggleAction } from "./voice-toggle";

@action({ UUID: "com.mcristoni.windows-shortcuts.camera" })
export class CameraAction extends VoiceToggleAction {
	protected override isOn(): boolean | null {
		return session.voice?.selfVideo ?? null;
	}

	protected override combo(): string {
		return session.cameraCombo;
	}
}
