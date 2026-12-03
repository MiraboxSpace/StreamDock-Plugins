/**
 * Minimal HTTP client for a Micup/Fluxer instance.
 *
 * Base URLs are never hard-coded: the instance publishes them at /.well-known/fluxer,
 * which is also what makes the plugin work with self-hosted deployments.
 */

export type Endpoints = {
	api: string;
	gateway: string;
	webapp: string;
};

export type HandoffStart = {
	code: string;
	expiresAt: string;
	pollSecret: string;
	approveUrl: string;
};

/** Discovery is cheap and rarely changes, so one result per instance is cached for the session. */
const discoveryCache = new Map<string, Promise<Endpoints>>();

export function normaliseInstance(instance: string): string {
	const trimmed = (instance || "https://micup.gg").trim().replace(/\/+$/, "");
	return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

export function discover(instance: string): Promise<Endpoints> {
	const origin = normaliseInstance(instance);
	const cached = discoveryCache.get(origin);
	if (cached) return cached;

	const pending = (async () => {
		const res = await fetch(`${origin}/.well-known/fluxer`);
		if (!res.ok) throw new Error(`${origin} did not answer discovery (${res.status})`);
		const doc = (await res.json()) as { endpoints?: Record<string, string> };
		const endpoints = doc.endpoints ?? {};
		if (!endpoints.api_public || !endpoints.gateway) throw new Error(`${origin} is not a Micup instance`);
		return {
			api: `${endpoints.api_public.replace(/\/+$/, "")}/v1`,
			gateway: endpoints.gateway,
			webapp: (endpoints.webapp ?? origin).replace(/\/+$/, "")
		};
	})();

	discoveryCache.set(origin, pending);
	pending.catch(() => discoveryCache.delete(origin));
	return pending;
}

export async function request<T>(
	api: string,
	route: string,
	{ method = "GET", token, body }: { method?: string; token?: string; body?: unknown } = {}
): Promise<T> {
	const headers: Record<string, string> = { "User-Agent": "ControlsForMicup" };
	if (token) headers.Authorization = token; // a user session token carries no scheme prefix
	if (body !== undefined) headers["Content-Type"] = "application/json";

	const res = await fetch(`${api}${route}`, {
		method,
		headers,
		body: body === undefined ? undefined : JSON.stringify(body)
	});

	const text = await res.text();
	const data = text ? JSON.parse(text) : null;
	if (!res.ok) {
		const code = (data as { code?: unknown } | null)?.code;
		throw new Error(`${method} ${route} failed (${res.status}${code ? ` ${code}` : ""})`);
	}
	return data as T;
}

/**
 * Starts the "browser sign-in" handoff. The plugin never sees the password: the instance
 * issues a code, the already signed-in browser approves it, and the token arrives here.
 */
export async function startHandoff(instance: string): Promise<HandoffStart> {
	const { api, webapp } = await discover(instance);
	const started = await request<{ code: string; expires_at: string; poll_secret?: string }>(
		api,
		"/auth/handoff/initiate",
		{ method: "POST" }
	);
	if (!started.poll_secret) throw new Error("This instance did not return a poll secret");
	return {
		code: started.code,
		expiresAt: started.expires_at,
		pollSecret: started.poll_secret,
		approveUrl: `${webapp}/login?handoff=1&code=${encodeURIComponent(started.code)}`
	};
}

export type HandoffPoll =
	| { status: "pending" }
	| { status: "expired" }
	| { status: "completed"; token: string; username: string };

/** The completed status, and therefore the token, is delivered exactly once. */
export async function pollHandoff(instance: string, code: string, pollSecret: string): Promise<HandoffPoll> {
	const { api } = await discover(instance);
	const status = await request<{ status: string; token?: string; user?: { username?: string } }>(
		api,
		`/auth/handoff/${encodeURIComponent(code)}/status`,
		{ method: "POST", body: { poll_secret: pollSecret } }
	);
	if (status.status === "completed" && status.token) {
		return { status: "completed", token: status.token, username: status.user?.username ?? "" };
	}
	return { status: status.status === "expired" ? "expired" : "pending" };
}

export async function getCurrentUser(instance: string, token: string): Promise<{ id: string; username: string }> {
	const { api } = await discover(instance);
	return request(api, "/users/@me", { token });
}

export type Guild = { id: string; name: string };
export type Channel = { id: string; name: string; type: number; position?: number };

/** Channel type 2 is a guild voice channel. */
const GUILD_VOICE = 2;

export async function listGuilds(instance: string, token: string): Promise<Guild[]> {
	const { api } = await discover(instance);
	const guilds = await request<Guild[]>(api, "/users/@me/guilds", { token });
	return guilds.map(({ id, name }) => ({ id, name }));
}

/** Returns the voice channels of a guild, in the order the app shows them. */
export async function listVoiceChannels(instance: string, token: string, guildId: string): Promise<Channel[]> {
	const { api } = await discover(instance);
	const channels = await request<Channel[]>(api, `/guilds/${guildId}/channels`, { token });
	return channels
		.filter((channel) => channel.type === GUILD_VOICE)
		.sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
		.map(({ id, name, type }) => ({ id, name, type }));
}

/** Used when a key stored a channel without its server, so the deep link can still be built. */
export async function getChannelGuild(instance: string, token: string, channelId: string): Promise<string | null> {
	const { api } = await discover(instance);
	const channel = await request<{ guild_id?: string }>(api, `/channels/${channelId}`, { token });
	return channel.guild_id ?? null;
}

/** "offline" is rejected by this route; "invisible" is the stored form of appearing offline. */
export type PresenceStatus = "online" | "idle" | "dnd" | "invisible";

export async function getStatus(instance: string, token: string): Promise<PresenceStatus | null> {
	const { api } = await discover(instance);
	const settings = await request<{ status?: string }>(api, "/users/@me/settings", { token });
	return (settings.status as PresenceStatus) ?? null;
}

export async function setStatus(instance: string, token: string, status: PresenceStatus): Promise<void> {
	const { api } = await discover(instance);
	await request(api, "/users/@me/settings", { method: "PATCH", token, body: { status } });
}
