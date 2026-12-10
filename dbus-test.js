const dbus = require("@jellybrick/dbus-next");

const PREFIX = "org.mpris.MediaPlayer2.";
const BUS = "org.freedesktop.DBus";
const PATH = "/org/freedesktop/DBus";

function unwrap(value) {
    if (value && typeof value === "object") {
        if ("value" in value && "signature" in value) {
            return unwrap(value.value);
        }

        if (value instanceof Map) {
            return Object.fromEntries(
                [...value.entries()].map(([key, item]) => [
                    String(key),
                    unwrap(item)
                ])
            );
        }

        if (Array.isArray(value)) {
            return value.map(unwrap);
        }

        const entries = Object.entries(value);

        if (entries.length) {
            return Object.fromEntries(
                entries.map(([key, item]) => [key, unwrap(item)])
            );
        }
    }

    return value;
}

async function main() {
    const bus = dbus.sessionBus();

    try {
        const root = await bus.getProxyObject(BUS, PATH);
        const dbusInterface = root.getInterface(BUS);
        const names = await dbusInterface.ListNames();

        const players = names.filter(name => name.startsWith(PREFIX));

        console.log("Available players:", players);

        const spotify = players.find(name =>
            name.toLowerCase().includes("spotify")
        );

        if (!spotify) {
            console.log("Spotify was not found.");
            return;
        }

        const object = await bus.getProxyObject(
            spotify,
            "/org/mpris/MediaPlayer2"
        );

        const properties = object.getInterface(
            "org.freedesktop.DBus.Properties"
        );

        const get = async name => unwrap(
            await properties.Get(
                "org.mpris.MediaPlayer2.Player",
                name
            )
        );

        const rawMetadata = await get("Metadata");
        const metadata = rawMetadata instanceof Map
            ? Object.fromEntries(rawMetadata)
            : rawMetadata;

        const read = key => unwrap(metadata?.[key]);

        const title = read("xesam:title") ?? "Unknown";
        const artists = read("xesam:artist") ?? [];
        const album = read("xesam:album") ?? "Unknown";
        const duration = Number(read("mpris:length") ?? 0);
        const artwork = read("mpris:artUrl") ?? "Unavailable";

        const status = await get("PlaybackStatus");
        const position = Number(await get("Position"));

        console.log("\nSpotify Playback");
        console.log("----------------");
        console.log("Title:", title);
        console.log("Artist:", Array.isArray(artists) ? artists.join(", ") : String(artists));
        console.log("Album:", album);
        console.log("Status:", status);
        console.log("Position:", (position / 1_000_000).toFixed(2), "seconds");
        console.log("Duration:", (duration / 1_000_000).toFixed(2), "seconds");
        console.log("Artwork:", artwork);

    } catch (error) {
        console.error("D-Bus error:", error);
    } finally {
        bus.disconnect();
    }
}

main();
