
"use strict";

require("dotenv").config();

const { Client } = require("@xhayper/discord-rpc");
const dbus = require("@jellybrick/dbus-next");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const net = require("node:net");
const fs = require("node:fs");
const path = require("node:path");

const exec = promisify(execFile);
const ROOT = __dirname;
const RUNTIME_DIR = path.join(ROOT, ".runtime");
const SOCKET_PATH = path.join(RUNTIME_DIR, "bridge.sock");
const REDACTIONS_PATH = path.join(ROOT, "redactions.txt");

const CONFIG = {
    clientId: process.env.DISCORD_CLIENT_ID || "",
    player: (process.env.PLAYER || "spotify").toLowerCase(),
    assetKey: process.env.ASSET_KEY || "",
    pollMs: Math.max(500, Number(process.env.POLL_MS || 1000)),
    playerctlTimeout: Number(process.env.PLAYERCTL_TIMEOUT_MS || 3000),
    maxPerWindow: Number(process.env.MAX_PER_WINDOW || 4),
    windowMs: Number(process.env.WINDOW_MS || 20000),
    minGapMs: Number(process.env.MIN_GAP_MS || 2000),
    leadMs: Math.max(0, Math.min(5000, Number(process.env.LEAD_MS || 800))),
    debug: process.env.DEBUG === "1"
};

const C = {
    reset: "\x1b[0m",
    bold: "\x1b[1m",
    dim: "\x1b[2m",
    red: "\x1b[31m",
    green: "\x1b[32m",
    yellow: "\x1b[33m",
    blue: "\x1b[34m",
    magenta: "\x1b[35m",
    cyan: "\x1b[36m",
    gray: "\x1b[90m",
    white: "\x1b[37m"
};

const paint = (value, code) =>
    process.env.NO_COLOR ? String(value) : `${code}${value}${C.reset}`;

function log(message, code = C.white) {
    const time = new Date().toLocaleTimeString("en-US", { hour12: false });
    console.log(`${paint(`[${time}]`, C.gray)} ${paint(message, code)}`);
}

function debug(message) {
    if (CONFIG.debug) log(message, C.gray);
}

function clean(value) {
    return String(value ?? "").replace(/\0/g, "").replace(/\s+/g, " ").trim();
}

function normalize(value) {
    return clean(value)
        .normalize("NFKD")
        .replace(/[\u0300-\u036f]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, " ")
        .trim();
}

function truncate(value, max = 128) {
    const text = clean(value);
    return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function truncateWords(value, max = 64) {
    const text = clean(value);

    if (text.length <= max) return text;

    const limit = Math.max(1, max - 3);
    const shortened = text.slice(0, limit);
    const boundary = shortened.lastIndexOf(" ");

    return `${(boundary > 0 ? shortened.slice(0, boundary) : shortened).trimEnd()}...`;
}

function secondsToTime(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function unwrap(value) {
    if (value && typeof value === "object" && "signature" in value && "value" in value) {
        return unwrap(value.value);
    }

    if (Array.isArray(value)) return value.map(unwrap);

    if (value instanceof Map) {
        return Object.fromEntries(
            [...value.entries()].map(([key, item]) => [String(key), unwrap(item)])
        );
    }

    if (value && typeof value === "object") {
        return Object.fromEntries(
            Object.entries(value).map(([key, item]) => [key, unwrap(item)])
        );
    }

    return value;
}

function toNumber(value) {
    try {
        return Number(value ?? 0);
    } catch {
        return 0;
    }
}

function normalizeTrack(metadata, status, position, backend) {
    const data = unwrap(metadata || {});
    const title = clean(data["xesam:title"]) || "Unknown title";
    const rawArtists = data["xesam:artist"] || [];

    const artist = Array.isArray(rawArtists)
        ? rawArtists.map(clean).filter(Boolean).join(", ")
        : clean(rawArtists);

    const rawAlbum = clean(data["xesam:album"]);
    const album =
        normalize(rawAlbum) &&
        normalize(rawAlbum) !== normalize(title) &&
        normalize(rawAlbum) !== normalize(artist)
            ? rawAlbum
            : "";

    const duration = Math.max(0, toNumber(data["mpris:length"]) / 1000000);
    const trackId = clean(data["mpris:trackid"]);
    const artworkValue = clean(data["mpris:artUrl"]);
    const artwork = /^https?:\/\//i.test(artworkValue) ? artworkValue : "";
    const normalizedStatus = clean(status).toLowerCase();

    return {
        title,
        artist: artist || "Unknown artist",
        album,
        duration,
        position: Math.max(0, toNumber(position)),
        status: normalizedStatus,
        playing: normalizedStatus === "playing",
        trackId,
        artwork,
        backend,
        key: trackId || `${normalize(title)}|${normalize(artist)}`
    };
}

class RedactionFilter {
    constructor() {
        this.words = [];
        this.enabled = true;
        this.load();
    }

    load() {
        try {
            if (!fs.existsSync(REDACTIONS_PATH)) {
                fs.writeFileSync(
                    REDACTIONS_PATH,
                    "# Add one word or phrase per line. Matching is case-insensitive.\n",
                    { mode: 0o600 }
                );
            }

            const entries = fs.readFileSync(REDACTIONS_PATH, "utf8")
                .split(/\r?\n/)
                .map(line => line.trim())
                .filter(line => line && !line.startsWith("#"));

            this.words = [...new Set(entries)].sort((a, b) => b.length - a.length);
            log(`Loaded ${this.words.length} redaction entries`, C.cyan);
        } catch (error) {
            this.words = [];
            log(`Could not load redactions.txt: ${error.message}`, C.red);
        }
    }

    apply(value) {
        let result = String(value ?? "");

        if (!this.enabled || !this.words.length || !result) return result;

        for (const word of this.words) {
            const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const expression = new RegExp(
                `(^|[^\\p{L}\\p{N}_])(${escaped})(?=$|[^\\p{L}\\p{N}_])`,
                "giu"
            );

            result = result.replace(expression, (_match, prefix) => `${prefix}****`);
        }

        return result;
    }
}

class MprisBackend {
    constructor() {
        this.bus = null;
        this.service = null;
        this.properties = null;
        this.lastDiscovery = 0;
    }

    async connect() {
        if (!this.bus) {
            this.bus = dbus.sessionBus();

            this.bus.on("error", error => {
                log(`D-Bus error: ${error.message}`, C.red);
                this.reset();
            });
        }

        if (!this.service || Date.now() - this.lastDiscovery > 5000) {
            await this.discover();
        }

        return Boolean(this.properties);
    }

    async discover() {
        const root = await this.bus.getProxyObject(
            "org.freedesktop.DBus",
            "/org/freedesktop/DBus"
        );

        const names = await root.getInterface("org.freedesktop.DBus").ListNames();
        const players = names.filter(name =>
            name.startsWith("org.mpris.MediaPlayer2.")
        );

        const selected = CONFIG.player === "auto"
            ? players.find(name => name.toLowerCase().includes("spotify")) || players[0]
            : players.find(name => name.toLowerCase().includes(CONFIG.player));

        this.lastDiscovery = Date.now();

        if (!selected) {
            this.service = null;
            this.properties = null;
            throw new Error("No matching MPRIS player");
        }

        if (selected === this.service && this.properties) return;

        const object = await this.bus.getProxyObject(
            selected,
            "/org/mpris/MediaPlayer2"
        );

        this.properties = object.getInterface("org.freedesktop.DBus.Properties");
        this.service = selected;

        log(`MPRIS connected: ${selected}`, C.green);
    }

    async get(property) {
        return unwrap(
            await this.properties.Get("org.mpris.MediaPlayer2.Player", property)
        );
    }

    async read() {
        await this.connect();

        const [metadata, status, position] = await Promise.all([
            this.get("Metadata"),
            this.get("PlaybackStatus"),
            this.get("Position")
        ]);

        return normalizeTrack(
            metadata,
            status,
            toNumber(position) / 1000000,
            "MPRIS"
        );
    }

    reset() {
        this.service = null;
        this.properties = null;
        this.lastDiscovery = 0;
    }

    disconnect() {
        try {
            this.bus?.disconnect();
        } catch {}

        this.bus = null;
        this.reset();
    }
}

class PlayerctlBackend {
    async command(args) {
        const player = CONFIG.player === "auto" ? "spotify" : CONFIG.player;

        const result = await exec(
            "playerctl",
            ["--player", player, ...args],
            {
                timeout: CONFIG.playerctlTimeout,
                maxBuffer: 1024 * 1024
            }
        );

        return clean(result.stdout);
    }

    async read() {
        const fields = [
            "title",
            "artist",
            "album",
            "mpris:length",
            "mpris:artUrl"
        ];

        const values = await Promise.all(
            fields.map(field =>
                this.command(["metadata", field]).catch(() => "")
            )
        );

        const [title, artist, album, duration, artwork] = values;

        const [status, position] = await Promise.all([
            this.command(["status"]).catch(() => "Stopped"),
            this.command(["position"]).catch(() => "0")
        ]);

        return normalizeTrack({
            "xesam:title": title,
            "xesam:artist": artist ? [artist] : [],
            "xesam:album": album,
            "mpris:length": toNumber(duration),
            "mpris:artUrl": artwork
        }, status, position, "Playerctl");
    }
}

class PlaybackManager {
    constructor() {
        this.mpris = new MprisBackend();
        this.playerctl = new PlayerctlBackend();
        this.backend = "MPRIS";
        this.previousKey = "";
        this.previousPosition = 0;
        this.previousPositionTime = 0;
        this.lastWarning = 0;
        this.lastError = "";
    }

    async read() {
        let track;

        try {
            track = await this.mpris.read();
            this.backend = "MPRIS";
        } catch (error) {
            this.mpris.reset();

            if (Date.now() - this.lastWarning > 10000) {
                log(`MPRIS unavailable: ${error.message}`, C.yellow);
                this.lastWarning = Date.now();
            }
        }

        if (!track) {
            try {
                track = await this.playerctl.read();
                this.backend = "Playerctl";
            } catch (error) {
                this.lastError = error.message;

                if (Date.now() - this.lastWarning > 10000) {
                    log(`Playerctl unavailable: ${error.message}`, C.red);
                    this.lastWarning = Date.now();
                }

                return null;
            }
        }

        this.lastError = "";

        const now = Date.now();

        if (
            track.key === this.previousKey &&
            track.playing &&
            track.position <= 0 &&
            this.previousPosition > 0
        ) {
            track.position =
                this.previousPosition + (now - this.previousPositionTime) / 1000;
        }

        this.previousKey = track.key;
        this.previousPosition = track.position;
        this.previousPositionTime = now;

        if (track.duration > 0) {
            track.position = Math.min(track.position, track.duration);
        }

        return track;
    }

    disconnect() {
        this.mpris.disconnect();
    }
}

class LyricsEngine {
    constructor() {
        this.cache = new Map();
        this.currentKey = "";
        this.lines = [];
        this.requestId = 0;
        this.status = "idle";
    }

    setCache(key, value) {
        this.cache.delete(key);
        this.cache.set(key, value);

        while (this.cache.size > 100) {
            this.cache.delete(this.cache.keys().next().value);
        }
    }

    async request(url) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);

        try {
            const response = await fetch(url, {
                signal: controller.signal,
                headers: {
                    "User-Agent": "Spotify-Lyrics-RPC-Bridge/4.2"
                }
            });

            if (!response.ok) {
                throw new Error(`LRCLIB HTTP ${response.status}`);
            }

            return await response.json();
        } finally {
            clearTimeout(timer);
        }
    }

    parse(source) {
        const result = [];
        const pattern = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;

        for (const line of String(source).split(/\r?\n/)) {
            const timestamps = [...line.matchAll(pattern)];

            if (!timestamps.length) continue;

            const text = clean(line.replace(pattern, ""));
            if (!text) continue;

            for (const match of timestamps) {
                const fraction = match[3] || "0";

                result.push({
                    time:
                        Number(match[1]) * 60 +
                        Number(match[2]) +
                        Number(fraction) / (10 ** fraction.length),
                    text
                });
            }
        }

        return result.sort((a, b) => a.time - b.time);
    }

    async lookup(track) {
        const key = [
            normalize(track.title),
            normalize(track.artist),
            normalize(track.album),
            Math.round(track.duration)
        ].join("|");

        if (this.cache.has(key)) {
            debug("Lyrics cache hit");
            return this.cache.get(key);
        }

        const exact = new URLSearchParams({
            track_name: track.title,
            artist_name: track.artist,
            album_name: track.album,
            duration: String(Math.round(track.duration))
        });

        let result = null;

        try {
            result = await this.request(
                `https://lrclib.net/api/get?${exact}`
            );
        } catch (error) {
            debug(`Exact lookup: ${error.message}`);
        }

        if (!result?.syncedLyrics) {
            const search = new URLSearchParams({
                q: `${track.title} ${track.artist}`
            });

            try {
                const results = await this.request(
                    `https://lrclib.net/api/search?${search}`
                );

                if (Array.isArray(results)) {
                    const title = normalize(track.title);
                    const artist = normalize(track.artist);

                    result = results.find(item =>
                        normalize(item.trackName) === title &&
                        normalize(item.artistName) === artist &&
                        item.syncedLyrics
                    ) || results.find(item => item.syncedLyrics) || null;
                }
            } catch (error) {
                debug(`Search lookup: ${error.message}`);
            }
        }

        const lines = result?.syncedLyrics
            ? this.parse(result.syncedLyrics)
            : [];

        this.setCache(key, lines);
        return lines;
    }

    async load(track, onUpdate = () => {}) {
        if (track.key === this.currentKey) return;

        const id = ++this.requestId;

        this.currentKey = track.key;
        this.lines = [];
        this.status = "loading";

        onUpdate();

        log(`Looking up lyrics: ${track.title}`, C.cyan);

        try {
            const lines = await this.lookup(track);

            if (id !== this.requestId) return;

            this.lines = lines;
            this.status = lines.length ? "loaded" : "not_found";

            log(
                lines.length
                    ? `Loaded ${lines.length} synced lyric lines`
                    : "No synced lyrics found",
                lines.length ? C.green : C.yellow
            );
        } catch (error) {
            if (id !== this.requestId) return;

            this.status = "error";
            log(`Lyrics error: ${error.message}`, C.red);
        }

        onUpdate();
    }

    getIndex(position) {
        const target = Math.max(0, position + CONFIG.leadMs / 1000);
        let low = 0;
        let high = this.lines.length - 1;
        let found = -1;

        while (low <= high) {
            const middle = (low + high) >> 1;

            if (this.lines[middle].time <= target) {
                found = middle;
                low = middle + 1;
            } else {
                high = middle - 1;
            }
        }

        return found;
    }

    getContext(position, redact = value => value) {
        if (!this.lines.length) {
            return {
                previous: "",
                current: "",
                next: "",
                index: -1,
                total: 0
            };
        }

        const found = this.getIndex(position);

        return {
            previous: found > 0
                ? truncate(redact(this.lines[found - 1].text), 180)
                : "",
            current: found >= 0
                ? truncate(redact(this.lines[found].text), 180)
                : "",
            next: found < this.lines.length - 1
                ? truncate(redact(this.lines[found + 1].text), 180)
                : "",
            index: found,
            total: this.lines.length
        };
    }

    getLine(position, redact = value => value) {
        const index = this.getIndex(position);
        return index >= 0 ? redact(this.lines[index].text) : "";
    }

    reset() {
        this.requestId++;
        this.currentKey = "";
        this.lines = [];
        this.status = "idle";
    }
}

class DiscordPresence {
    constructor() {
        this.client = null;
        this.ready = false;
        this.enabled = true;
        this.pending = null;
        this.sending = false;
        this.timer = null;
        this.lastHash = "";
        this.lastSent = 0;
        this.sendTimes = [];
        this.lastError = 0;
    }

    async connect() {
        if (!CONFIG.clientId) {
            throw new Error("DISCORD_CLIENT_ID is missing");
        }

        this.client = new Client({ clientId: CONFIG.clientId });

        this.client.on("ready", () => {
            this.ready = true;
            log("Discord RPC connected", C.green);
            if (this.pending) this.pump();
        });

        this.client.on("disconnected", () => {
            this.ready = false;
            log("Discord RPC disconnected", C.yellow);
        });

        this.client.on("error", error => {
            log(`Discord error: ${error.message}`, C.red);
        });

        await this.client.login();
    }


build(track, lyric) {
    const album = clean(track.album || track.artist || "Unknown Album");
    const fallback = clean(track.artist || "Unknown Artist");
    const source = clean(lyric);

    const STATE_LIMIT = 34;
    const LARGE_TEXT_LIMIT = 28;

    const fitText = (value, limit) => {
        const characters = Array.from(clean(value));

        if (characters.length <= limit) {
            return characters.join("");
        }

        return `${characters.slice(0, limit - 1).join("").trimEnd()}…`;
    };

    const splitLyric = (value) => {
        const words = clean(value).split(/\s+/);
        let first = "";
        let remaining = [];

        for (let i = 0; i < words.length; i++) {
            const candidate = first ? `${first} ${words[i]}` : words[i];

            if (Array.from(candidate).length > STATE_LIMIT) {
                remaining = words.slice(i);
                break;
            }

            first = candidate;
        }

        if (!remaining.length) {
            return { first, remaining: "" };
        }

        let second = "";

        for (const word of remaining) {
            const candidate = second ? `${second} ${word}` : word;

            if (Array.from(candidate).length > LARGE_TEXT_LIMIT) {
                break;
            }

            second = candidate;
        }

        return {
            first,
            remaining: second
        };
    };

    const displayLyric = Array.from(source).length >= 2
        ? source
        : fallback;

    const split = splitLyric(displayLyric);

    const activity = {
        type: 2,
        details: fitText(track.title || "Unknown Track", 128),
        state: fitText(split.first || fallback, STATE_LIMIT),
        instance: false,
        largeImageText: fitText(split.remaining || album, LARGE_TEXT_LIMIT),
        smallImageText: "MPRIS Lyrics RPC Bridge"
    };

    const image = track.artwork || CONFIG.assetKey;

    if (image) {
        activity.largeImageKey = image;
    }

    if (track.startedAt) {
        activity.startTimestamp = track.startedAt;
    }

    if (track.duration > 0 && track.startedAt) {
        activity.endTimestamp =
            track.startedAt + track.duration * 1000;
    }

    debug(
        [
            "RPC TEXT DEBUG",
            `details=${JSON.stringify(activity.details)}`,
            `state=${JSON.stringify(activity.state)}`,
            `stateChars=${Array.from(activity.state).length}`,
            `largeImageText=${JSON.stringify(activity.largeImageText)}`,
            `largeImageTextChars=${Array.from(activity.largeImageText).length}`,
            `overflow=${Boolean(split.remaining)}`,
            `artwork=${Boolean(activity.largeImageKey)}`
        ].join(" | ")
    );

    return activity;
}


    queue(activity) {
        if (!this.enabled) return;

        const hash = JSON.stringify(activity);

        if (hash === this.lastHash && !this.pending) return;

        this.pending = { activity, hash };
        this.pump();
    }

    pump() {
        if (
            this.sending ||
            !this.ready ||
            !this.enabled ||
            !this.pending
        ) {
            return;
        }

        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = null;
        }

        const now = Date.now();
        this.sendTimes = this.sendTimes.filter(
            time => now - time < CONFIG.windowMs
        );

        let wait = Math.max(
            0,
            CONFIG.minGapMs - (now - this.lastSent)
        );

        if (this.sendTimes.length >= CONFIG.maxPerWindow) {
            wait = Math.max(
                wait,
                CONFIG.windowMs - (now - this.sendTimes[0])
            );
        }

        if (wait > 0) {
            this.timer = setTimeout(() => {
                this.timer = null;
                this.pump();
            }, wait + 25);

            return;
        }

        const item = this.pending;
        this.pending = null;
        this.sending = true;

        Promise.resolve()
            .then(() => this.client.user.setActivity(item.activity))
            .then(() => {
                this.lastSent = Date.now();
                this.sendTimes.push(this.lastSent);
                this.lastHash = item.hash;
                log(`RPC updated: ${item.activity.details}`, C.green);
            })
            .catch(error => {
                if (Date.now() - this.lastError > 5000) {
                    log(`RPC update failed: ${error.message}`, C.red);
                    this.lastError = Date.now();
                }

                this.pending = item;
            })
            .finally(() => {
                this.sending = false;
                if (this.pending) this.pump();
            });
    }

    clear() {
        this.pending = null;
        this.lastHash = "";

        if (!this.ready || !this.client?.user) return;

        try {
            const result = this.client.user.clearActivity?.();

            if (result?.catch) {
                result.catch(error =>
                    debug(`Clear presence: ${error.message}`)
                );
            }
        } catch (error) {
            debug(`Clear presence: ${error.message}`);
        }
    }

    toggle() {
        this.enabled = !this.enabled;

        if (!this.enabled) {
            this.clear();
            log("Presence disabled", C.yellow);
        } else {
            log("Presence enabled", C.green);
        }

        return this.enabled;
    }

    disconnect() {
        if (this.timer) clearTimeout(this.timer);

        this.timer = null;
        this.pending = null;
        this.ready = false;

        try {
            this.client?.destroy?.();
        } catch {}
    }
}

class Dashboard {
    constructor() {
        this.lastDraw = 0;
    }

    draw(track, lyrics, playback, presence, redactions) {
        if (Date.now() - this.lastDraw < 10000) return;

        this.lastDraw = Date.now();

        console.log("");
        console.log(paint("╭──────────────────────────────────────────────╮", C.magenta));
        console.log(paint("│           SPOTIFY LYRICS RPC BRIDGE           │", C.magenta));
        console.log(paint("╰──────────────────────────────────────────────╯", C.magenta));
        console.log(`${paint("Track", C.cyan)}      ${track ? truncate(`${track.title} - ${track.artist}`, 90) : "Nothing playing"}`);
        console.log(`${paint("Album", C.cyan)}      ${track?.album || "Unknown"}`);
        console.log(`${paint("Playback", C.cyan)}   ${track?.status || "Unavailable"}`);
        console.log(`${paint("Position", C.cyan)}   ${track ? `${secondsToTime(track.position)} / ${secondsToTime(track.duration)}` : "N/A"}`);
        console.log(`${paint("Backend", C.cyan)}    ${playback.backend}`);
        console.log(`${paint("Lyrics", C.cyan)}     ${lyrics.lines.length} synced lines`);
        console.log(`${paint("Presence", C.cyan)}   ${presence.enabled ? "Enabled" : "Disabled"}`);
        console.log(`${paint("Discord", C.cyan)}    ${presence.ready ? "Connected" : "Disconnected"}`);
        console.log(`${paint("Redactions", C.cyan)} ${redactions.enabled ? "Enabled" : "Disabled"} (${redactions.words.length} entries)`);
        console.log(`${paint("Lead", C.cyan)}       ${CONFIG.leadMs}ms`);
        console.log(`${paint("Cache", C.cyan)}      ${lyrics.cache.size} tracks`);
        console.log(paint("────────────────────────────────────────────────", C.gray));
        console.log(paint("T toggle presence | +/- adjust lead | Q quit", C.gray));
        console.log("");
    }
}

class IpcServer {
    constructor() {
        this.server = null;
        this.clients = new Set();
        this.getState = null;
        this.onCommand = null;
    }

    async prepareSocket() {
        fs.mkdirSync(RUNTIME_DIR, {
            recursive: true,
            mode: 0o700
        });

        try {
            fs.chmodSync(RUNTIME_DIR, 0o700);
        } catch {}

        if (!fs.existsSync(SOCKET_PATH)) return;

        const stat = fs.lstatSync(SOCKET_PATH);

        if (!stat.isSocket()) {
            throw new Error(
                `IPC path exists but is not a socket: ${SOCKET_PATH}`
            );
        }

        await new Promise((resolve, reject) => {
            const probe = net.createConnection(SOCKET_PATH);

            probe.once("connect", () => {
                probe.destroy();
                reject(
                    new Error("Another bridge instance is already using the IPC socket")
                );
            });

            probe.once("error", error => {
                if (
                    error.code === "ECONNREFUSED" ||
                    error.code === "ENOENT"
                ) {
                    try {
                        fs.unlinkSync(SOCKET_PATH);
                        resolve();
                    } catch (unlinkError) {
                        reject(unlinkError);
                    }
                } else {
                    reject(error);
                }
            });
        });
    }

    async start(getState, onCommand) {
        this.getState = getState;
        this.onCommand = onCommand;

        await this.prepareSocket();

        this.server = net.createServer(
            socket => this.handleClient(socket)
        );

        await new Promise((resolve, reject) => {
            this.server.once("error", reject);

            this.server.listen(SOCKET_PATH, () => {
                this.server.removeListener("error", reject);
                resolve();
            });
        });

        fs.chmodSync(SOCKET_PATH, 0o600);
        log(`GUI IPC listening: ${SOCKET_PATH}`, C.green);
    }

    handleClient(socket) {
        this.clients.add(socket);
        socket.setEncoding("utf8");

        let buffer = "";

        socket.on("data", chunk => {
            buffer += chunk;

            if (buffer.length > 65536) {
                socket.destroy();
                return;
            }

            let newline;

            while ((newline = buffer.indexOf("\n")) !== -1) {
                const line = buffer.slice(0, newline).trim();
                buffer = buffer.slice(newline + 1);

                if (!line) continue;

                try {
                    Promise.resolve(
                        this.onCommand?.(JSON.parse(line))
                    ).catch(error =>
                        debug(`IPC command error: ${error.message}`)
                    );
                } catch {
                    debug("Ignored malformed IPC message");
                }
            }
        });

        socket.on("error", error =>
            debug(`IPC client error: ${error.message}`)
        );

        socket.on("close", () => this.clients.delete(socket));

        this.send(socket, this.getState?.(true));
    }

    send(socket, data) {
        if (!data || socket.destroyed) return;

        try {
            const payload = `${JSON.stringify(data)}\n`;

            if (!socket.write(payload)) {
                debug("IPC client write buffer is full");
            }
        } catch (error) {
            debug(`IPC send error: ${error.message}`);
        }
    }

    broadcast(data) {
        if (!data) return;

        for (const socket of this.clients) {
            this.send(socket, data);
        }
    }

    close() {
        for (const socket of this.clients) {
            socket.destroy();
        }

        this.clients.clear();

        try {
            this.server?.close();
        } catch {}

        this.server = null;

        try {
            if (fs.existsSync(SOCKET_PATH)) {
                fs.unlinkSync(SOCKET_PATH);
            }
        } catch {}
    }
}

async function main() {
    const playback = new PlaybackManager();
    const lyrics = new LyricsEngine();
    const presence = new DiscordPresence();
    const dashboard = new Dashboard();
    const redactions = new RedactionFilter();
    const ipc = new IpcServer();

    const history = [];

    let currentTrack = null;
    let currentLyric = "";
    let running = true;
    let polling = false;
    let pollTimer = null;
    let dashboardTimer = null;
    let lastActiveIndex = -2;
    let lastLyricsSignature = "";
    let lastStopped = false;

    let cachedLyricRows = [];

    function addHistory(track) {
        if (!track) return;

        const entry = {
            title: track.title,
            artist: track.artist,
            album: track.album,
            artwork: track.artwork,
            playedAt: Date.now(),
            key: track.key
        };

        if (history[0]?.key === entry.key) return;

        history.unshift(entry);

        if (history.length > 100) {
            history.length = 100;
        }
    }

    function refreshLyricRows(activeIndex) {
        const signature = `${lyrics.currentKey}|${lyrics.status}|${redactions.enabled}|${redactions.words.join("|")}`;

        const contentChanged = signature !== lastLyricsSignature;

        if (contentChanged) {
            cachedLyricRows = lyrics.lines.map((line, index) => ({
                time: line.time,
                text: redactions.apply(line.text),
                index,
                active: index === activeIndex
            }));

            lastLyricsSignature = signature;
            lastActiveIndex = activeIndex;

            return true;
        }

        if (activeIndex !== lastActiveIndex) {
            for (const row of cachedLyricRows) {
                row.active = row.index === activeIndex;
            }

            lastActiveIndex = activeIndex;
            return true;
        }

        return false;
    }

    function buildState(full = false, includeLyrics = false) {
        const redact = value => redactions.apply(value);

        const lyricContext = currentTrack
            ? lyrics.getContext(currentTrack.position, redact)
            : {
                previous: "",
                current: "",
                next: "",
                index: -1,
                total: 0
            };

        const activeIndex = currentTrack
            ? lyrics.getIndex(currentTrack.position)
            : -1;

        const rowsChanged = refreshLyricRows(activeIndex);

        const state = {
            type: "state",

            track: currentTrack ? {
                title: currentTrack.title,
                artist: currentTrack.artist,
                album: currentTrack.album,
                duration: currentTrack.duration,
                position: currentTrack.position,
                status: currentTrack.status,
                playing: currentTrack.playing,
                artwork: currentTrack.artwork,
                backend: currentTrack.backend
            } : null,

            lyric: lyricContext,

            backend: playback.backend,
            backendStatus: currentTrack
                ? "healthy"
                : playback.lastError
                    ? "alert"
                    : "syncing",

            backendError: playback.lastError,
            discord: presence.ready ? "connected" : "disconnected",
            presenceEnabled: presence.enabled,
            redactionsEnabled: redactions.enabled,
            redactionCount: redactions.words.length,
            cacheSize: lyrics.cache.size,
            leadMs: CONFIG.leadMs,
            lyricsStatus: lyrics.status,
            history,
            queue: {
                available: false,
                message: "The current MPRIS/Playerctl connection does not expose Spotify's queue."
            },
            socket: SOCKET_PATH
        };

        if (full || includeLyrics || rowsChanged) {
            state.lyrics = cachedLyricRows;
        }

        return state;
    }

    function publishState(includeLyrics = false) {
        ipc.broadcast(buildState(false, includeLyrics));
    }

    async function poll() {
        if (!running || polling) return;

        polling = true;

        try {
            const track = await playback.read();

            if (!track || !track.title || track.status === "stopped") {
                if (currentTrack || !lastStopped) {
                    if (currentTrack) {
                        log("Playback stopped", C.yellow);
                    }

                    currentTrack = null;
                    currentLyric = "";
                    lyrics.reset();

                    cachedLyricRows = [];
                    lastLyricsSignature = "";
                    lastActiveIndex = -2;

                    presence.clear();
                    lastStopped = true;

                    publishState(true);
                }

                return;
            }

            lastStopped = false;

            const changed =
                !currentTrack || currentTrack.key !== track.key;

            if (changed) {
                if (currentTrack) {
                    addHistory(currentTrack);
                }

                currentTrack = {
                    ...track,
                    startedAt: Date.now() - track.position * 1000
                };

                currentLyric = "";
                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                log(`NEW TRACK: ${track.title} - ${track.artist}`, C.magenta);

                if (track.album) {
                    log(`Album: ${track.album}`, C.gray);
                }

                if (track.artwork) {
                    log("Artwork URL detected", C.green);
                }

                log(`Duration: ${secondsToTime(track.duration)}`, C.gray);

                lyrics.load(track, () => {
                    cachedLyricRows = [];
                    lastLyricsSignature = "";
                    lastActiveIndex = -2;
                    publishState(true);
                }).catch(error => {
                    log(`Lyrics lookup failed: ${error.message}`, C.red);
                });
            } else {
                currentTrack = {
                    ...track,
                    startedAt: currentTrack.startedAt
                };
            }

            const lyric = lyrics.getLine(
                track.position,
                value => redactions.apply(value)
            );

            if (lyric !== currentLyric) {
                currentLyric = lyric;

                if (lyric) {
                    debug(`Lyric: ${lyric}`);
                }
            }

            presence.queue(presence.build(currentTrack, lyric));

            const activeIndex = lyrics.getIndex(currentTrack.position);
            const rowsChanged = refreshLyricRows(activeIndex);

            publishState(rowsChanged);
        } catch (error) {
            log(`Polling error: ${error.message}`, C.red);
            publishState();
        } finally {
            polling = false;

            if (running) {
                pollTimer = setTimeout(poll, CONFIG.pollMs);
            }
        }
    }

    async function handleCommand(message) {
        if (!message || typeof message !== "object") return;

        switch (message.type) {
            case "togglePresence":
                presence.toggle();

                if (presence.enabled && currentTrack) {
                    presence.queue(
                        presence.build(currentTrack, currentLyric)
                    );
                }

                publishState();
                break;

            case "setPresence":
                if (
                    typeof message.enabled === "boolean" &&
                    message.enabled !== presence.enabled
                ) {
                    presence.toggle();
                }

                if (presence.enabled && currentTrack) {
                    presence.queue(
                        presence.build(currentTrack, currentLyric)
                    );
                }

                publishState();
                break;

            case "refresh":
                if (pollTimer) {
                    clearTimeout(pollTimer);
                    pollTimer = null;
                }

                poll();
                break;

            case "setLead": {
                const value = Number(message.value);

                if (Number.isFinite(value)) {
                    CONFIG.leadMs = Math.max(
                        0,
                        Math.min(5000, Math.round(value))
                    );

                    log(`Lyric lead: ${CONFIG.leadMs}ms`, C.cyan);

                    cachedLyricRows = [];
                    lastLyricsSignature = "";
                    lastActiveIndex = -2;

                    publishState(true);
                }

                break;
            }

            case "toggleRedactions":
                redactions.enabled = !redactions.enabled;

                log(
                    `Lyric redactions ${redactions.enabled ? "enabled" : "disabled"}`,
                    C.cyan
                );

                if (currentTrack) {
                    currentLyric = lyrics.getLine(
                        currentTrack.position,
                        value => redactions.apply(value)
                    );

                    if (presence.enabled) {
                        presence.queue(
                            presence.build(currentTrack, currentLyric)
                        );
                    }
                }

                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                publishState(true);
                break;

            case "setRedactions":
                if (typeof message.enabled === "boolean") {
                    redactions.enabled = message.enabled;
                }

                if (currentTrack) {
                    currentLyric = lyrics.getLine(
                        currentTrack.position,
                        value => redactions.apply(value)
                    );

                    if (presence.enabled) {
                        presence.queue(
                            presence.build(currentTrack, currentLyric)
                        );
                    }
                }

                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                publishState(true);
                break;

            case "reloadRedactions":
                redactions.load();

                if (currentTrack) {
                    currentLyric = lyrics.getLine(
                        currentTrack.position,
                        value => redactions.apply(value)
                    );

                    if (presence.enabled) {
                        presence.queue(
                            presence.build(currentTrack, currentLyric)
                        );
                    }
                }

                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                publishState(true);
                break;

            case "quit":
                shutdown();
                break;

            default:
                debug(`Unknown IPC command: ${message.type}`);
        }
    }

    function shutdown() {
        if (!running) return;

        running = false;

        if (pollTimer) {
            clearTimeout(pollTimer);
        }

        if (dashboardTimer) {
            clearInterval(dashboardTimer);
        }

        log("Shutting down...", C.yellow);

        if (process.stdin.isTTY) {
            try {
                process.stdin.setRawMode(false);
            } catch {}
        }

        process.stdin.pause();

        ipc.close();
        presence.disconnect();
        playback.disconnect();

        log("Disconnected", C.gray);
        process.exit(0);
    }

    log("Starting MPRIS Lyrics RPC Bridge 2.0.0", C.magenta);
    log(`Player: ${CONFIG.player}`, C.cyan);
    log(`Polling: ${CONFIG.pollMs}ms`, C.cyan);
    log(`RPC limit: ${CONFIG.maxPerWindow}/${CONFIG.windowMs}ms`, C.cyan);
    log(`Lyric lead: ${CONFIG.leadMs}ms`, C.cyan);

    try {
        await ipc.start(
            () => buildState(true, true),
            handleCommand
        );
    } catch (error) {
        log(`GUI IPC failed: ${error.message}`, C.red);
        process.exitCode = 1;
        return;
    }

    if (CONFIG.clientId) {
        try {
            await presence.connect();
        } catch (error) {
            log(`Discord connection failed: ${error.message}`, C.red);
            log("Playback and GUI will continue without Discord RPC.", C.yellow);
        }
    } else {
        log(
            "DISCORD_CLIENT_ID is missing. Discord RPC is disabled.",
            C.yellow
        );
    }

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    if (process.stdin.isTTY) {
        process.stdin.setEncoding("utf8");
        process.stdin.setRawMode(true);
        process.stdin.resume();

        process.stdin.on("data", input => {
            const key = input.toLowerCase();

            if (key === "q" || key === "\u0003") {
                shutdown();
                return;
            }

            if (key === "t") {
                presence.toggle();

                if (presence.enabled && currentTrack) {
                    presence.queue(
                        presence.build(currentTrack, currentLyric)
                    );
                }

                publishState();
                return;
            }

            if (key === "+" || key === "=") {
                CONFIG.leadMs = Math.min(5000, CONFIG.leadMs + 100);

                log(`Lyric lead: ${CONFIG.leadMs}ms`, C.cyan);

                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                publishState(true);
                return;
            }

            if (key === "-") {
                CONFIG.leadMs = Math.max(0, CONFIG.leadMs - 100);

                log(`Lyric lead: ${CONFIG.leadMs}ms`, C.cyan);

                cachedLyricRows = [];
                lastLyricsSignature = "";
                lastActiveIndex = -2;

                publishState(true);
            }
        });
    }

    dashboardTimer = setInterval(() => {
        dashboard.draw(
            currentTrack,
            lyrics,
            playback,
            presence,
            redactions
        );
    }, 1000);

    log("Controls: T toggle | +/- adjust lead | Q quit", C.gray);
    log("GUI IPC is ready.", C.green);

    poll();
}

main().catch(error => {
    log(`Fatal error: ${error.stack || error.message}`, C.red);
    process.exitCode = 1;
});

