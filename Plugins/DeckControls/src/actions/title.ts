/**
 * Renders the text shown on a key.
 *
 * Every action that has something worth reporting takes a template from its settings, so the
 * wording is the user's. Placeholders are written as {name} and filled from the values the
 * action passes in; an unknown one is left as it is rather than printed as "undefined".
 */

import streamDeck, { type DialAction, type KeyAction } from "@elgato/streamdeck";

/** Keeps a long device name from overflowing a key; the deck wraps the rest. */
const MAX_LENGTH = 48;

export function renderTitle(template: string, values: Record<string, string>): string {
	return template.replace(/\{(\w+)\}/g, (whole, name: string) => values[name] ?? whole).slice(0, MAX_LENGTH);
}

export async function applyTitle(
	target: KeyAction | DialAction,
	template: string | undefined,
	fallback: string,
	values: Record<string, string>
): Promise<void> {
	const text = renderTitle(template?.trim() || fallback, values);
	try {
		await target.setTitle(text);
	} catch (error) {
		streamDeck.logger.warn("Could not set the key title:", error);
	}
}

/**
 * Shortens a Windows device name for a key. Windows writes them as
 * "Fones de ouvido (A50 Game)", and the part in brackets is the one that identifies it.
 */
export function shortDeviceName(name: string): string {
	const bracketed = name.match(/\(([^)]+)\)\s*$/);
	return (bracketed ? bracketed[1] : name).trim();
}
