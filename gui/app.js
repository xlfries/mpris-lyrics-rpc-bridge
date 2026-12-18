
import Gtk from "gi://Gtk?version=4.0";
import Adw from "gi://Adw?version=1";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import Gdk from "gi://Gdk";
import Pango from "gi://Pango";

const APP_ID = "com.xlfries.MPRISLyricsRPCBridge";
const ROOT = GLib.get_current_dir();
const SOCKET_PATH = `${ROOT}/.runtime/bridge.sock`;
const ICON_DIR = `${ROOT}/gui/icons`;

Adw.init();

const css = `
window {
    background: #111318;
    color: #eeeeF2;
}

.main-window {
    background: #111318;
}

.titlebar {
    background: #17191f;
    border-bottom: 1px solid #292c35;
    min-height: 42px;
    padding: 0 8px;
}

.titlebar-title {
    color: #eeeeF2;
    font-size: 13px;
    font-weight: 700;
}

.titlebar-button {
    background: transparent;
    color: #b9bbc5;
    border-radius: 7px;
    min-width: 34px;
    min-height: 30px;
    padding: 0;
    font-size: 16px;
}

.titlebar-button:hover {
    background: #303441;
    color: #ffffff;
}

.titlebar-close:hover {
    background: #c42b3a;
    color: #ffffff;
}

.main-window {
    background: #111318;
}

.sidebar {
    background: #17191f;
    border-right: 1px solid #292c35;
}

.sidebar-title {
    font-size: 19px;
    font-weight: 800;
    padding: 20px 18px 14px 18px;
}

.sidebar-button {
    background: transparent;
    border-radius: 9px;
    padding: 11px 13px;
    margin: 3px 10px;
    color: #a9abb5;
    font-weight: 600;
}

.sidebar-button:hover {
    background: #252832;
    color: #ffffff;
}

.sidebar-button.active {
    background: #303441;
    color: #ffffff;
}

.page {
    padding: 28px;
}

.page-title {
    font-size: 28px;
    font-weight: 800;
    margin-bottom: 18px;
}

.card {
    background: #1b1e26;
    border: 1px solid #2b2e38;
    border-radius: 15px;
    padding: 18px;
}

.card-title {
    color: #a8abb8;
    font-size: 12px;
    font-weight: 800;
    letter-spacing: 1px;
}

.track-title {
    font-size: 25px;
    font-weight: 800;
}

.track-artist {
    font-size: 15px;
    color: #a9abb5;
}

.lyric-current {
    font-size: 21px;
    font-weight: 800;
    color: #ffffff;
}

.lyric-other {
    font-size: 15px;
    color: #777c8b;
}

.status-label {
    color: #a9abb5;
    font-size: 12px;
    font-weight: 700;
}

.status-value {
    color: #ffffff;
    font-size: 14px;
    font-weight: 700;
}

button.action {
    background: #303441;
    color: #ffffff;
    border-radius: 9px;
    padding: 9px 15px;
    font-weight: 700;
}

button.action:hover {
    background: #414657;
}

button.primary-action {
    background: #7357dc;
    color: #ffffff;
}

button.primary-action:hover {
    background: #8569ee;
}

.album-art {
    border-radius: 12px;
    background: #252832;
}

.lyrics-scroll {
    background: #17191f;
    border: 1px solid #2b2e38;
    border-radius: 12px;
    padding: 15px;
}

.lyric-row {
    padding: 9px 10px;
    border-radius: 8px;
}

.lyric-row.active {
    background: #303441;
}

.lyric-time {
    color: #777c8b;
    font-size: 12px;
    font-family: monospace;
}

.lyric-text {
    color: #c7c9d2;
    font-size: 15px;
}

.lyric-row.active .lyric-text {
    color: #ffffff;
    font-weight: 800;
}

.muted {
    color: #858997;
}

.setting-title {
    font-weight: 700;
    font-size: 15px;
}

.setting-description {
    color: #8d91a0;
    font-size: 12px;
}

.history-title {
    font-weight: 700;
    font-size: 15px;
}

.history-subtitle {
    color: #9296a4;
    font-size: 12px;
}

.queue-message {
    color: #a9abb5;
    font-size: 14px;
}

progressbar trough {
    background: #303441;
    border-radius: 10px;
    min-height: 7px;
}

progressbar progress {
    background: #8569ee;
    border-radius: 10px;
}

separator {
    background: #2b2e38;
}
`;

const provider = new Gtk.CssProvider();
provider.load_from_data(css, -1);
Gtk.StyleContext.add_provider_for_display(
    Gdk.Display.get_default(),
    provider,
    Gtk.STYLE_PROVIDER_PRIORITY_APPLICATION
);

function makeLabel(text, className = "") {
    const label = new Gtk.Label({
        label: text,
        xalign: 0,
        wrap: true
    });

    if (className) label.add_css_class(className);
    return label;
}

function makeButton(text, callback, className = "action") {
    const button = new Gtk.Button({ label: text });
    button.add_css_class(className);
    button.connect("clicked", callback);
    return button;
}

function makeCard() {
    const box = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 12
    });

    box.add_css_class("card");
    return box;
}

function makeSeparator() {
    return new Gtk.Separator({
        orientation: Gtk.Orientation.HORIZONTAL
    });
}

function formatTime(value) {
    const seconds = Math.max(0, Math.floor(Number(value) || 0));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function iconPath(name) {
    const path = `${ICON_DIR}/${name}.svg`;
    return GLib.file_test(path, GLib.FileTest.EXISTS) ? path : null;
}

function makeIcon(name, size = 20) {
    const path = iconPath(name);

    if (path) {
        const image = new Gtk.Image({ file: path });
        image.set_pixel_size(size);
        return image;
    }

    const fallback = new Gtk.Image({ icon_name: "image-missing-symbolic" });
    fallback.set_pixel_size(size);
    return fallback;
}

function setButtonIcon(button, name) {
    const icon = makeIcon(name, 18);
    button.set_child(icon);
}

function createArtwork() {
    const image = new Gtk.Image({
        icon_name: "audio-x-generic-symbolic"
    });

    image.set_pixel_size(120);
    image.set_size_request(190, 190);
    image.add_css_class("album-art");

    return image;
}

function setArtwork(image, url) {
    if (!url || !url.startsWith("http")) {
        image.set_from_icon_name("audio-x-generic-symbolic");
        image.set_pixel_size(120);
        return;
    }

    const file = Gio.File.new_for_uri(url);

    file.load_contents_async(null, (source, result) => {
        try {
            const [success, contents] = source.load_contents_finish(result);
            if (!success) return;

            const bytes = new GLib.Bytes(contents);
            const texture = Gdk.Texture.new_from_bytes(bytes);
            image.set_from_paintable(texture);
        } catch {
            image.set_from_icon_name("audio-x-generic-symbolic");
        }
    });
}

const application = new Adw.Application({
    application_id: APP_ID,
    flags: Gio.ApplicationFlags.DEFAULT_FLAGS
});

application.connect("activate", app => {
    const window = new Gtk.ApplicationWindow({
        application: app,
        title: "MPRIS Lyrics RPC Bridge",
        default_width: 1120,
        default_height: 760
    });

    window.add_css_class("main-window");

    const titlebar = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 8,
        hexpand: true,
        valign: Gtk.Align.CENTER
    });

    titlebar.add_css_class("titlebar");

    const titlebarTitle = makeLabel("MPRIS Lyrics RPC Bridge");
    titlebarTitle.add_css_class("titlebar-title");
    titlebarTitle.set_margin_start(8);
    titlebarTitle.set_hexpand(true);
    titlebar.append(titlebarTitle);

    const minimizeButton = new Gtk.Button({ label: "−" });
    minimizeButton.add_css_class("titlebar-button");
    minimizeButton.set_tooltip_text("Minimize");
    minimizeButton.connect("clicked", () => window.minimize());
    titlebar.append(minimizeButton);

    const maximizeButton = new Gtk.Button({ label: "□" });
    maximizeButton.add_css_class("titlebar-button");
    maximizeButton.set_tooltip_text("Maximize");
    titlebar.append(maximizeButton);

    function updateMaximizeButton() {
        if (window.is_maximized()) {
            maximizeButton.set_label("❐");
            maximizeButton.set_tooltip_text("Restore");
        } else {
            maximizeButton.set_label("□");
            maximizeButton.set_tooltip_text("Maximize");
        }
    }

    maximizeButton.connect("clicked", () => {
        if (window.is_maximized()) {
            window.unmaximize();
        } else {
            window.maximize();
        }

        updateMaximizeButton();
    });

    window.connect("notify::maximized", updateMaximizeButton);

    const closeButton = new Gtk.Button({ label: "×" });
    closeButton.add_css_class("titlebar-button");
    closeButton.add_css_class("titlebar-close");
    closeButton.set_tooltip_text("Close");
    closeButton.connect("clicked", () => window.close());
    titlebar.append(closeButton);

    const dragGesture = new Gtk.GestureDrag();

    dragGesture.connect("drag-begin", (gesture, x, y) => {
        if (window.is_maximized()) return;

        const surface = window.get_surface();
        const device = gesture.get_current_event_device();
        const timestamp = gesture.get_current_event_time();

        if (surface && device) {
            surface.begin_move(device, 1, x, y, timestamp);
        }
    });

    titlebar.add_controller(dragGesture);
    window.set_titlebar(titlebar);

    const root = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 0
    });

    window.set_child(root);

    const sidebar = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8
    });

    sidebar.set_size_request(220, -1);
    sidebar.add_css_class("sidebar");
    root.append(sidebar);

    const sidebarTitle = makeLabel("LYRICS RPC");
    sidebarTitle.add_css_class("sidebar-title");
    sidebar.append(sidebarTitle);

    const navBox = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 3
    });

    sidebar.append(navBox);

    const pages = new Gtk.Stack({
        transition_type: Gtk.StackTransitionType.CROSSFADE,
        transition_duration: 150,
        hexpand: true,
        vexpand: true
    });

    root.append(pages);

    const pageNames = [
        ["Overview", "dashboard"],
        ["Lyrics", "lyrics"],
        ["Queue", "queue"],
        ["History", "history"],
        ["Settings", "settings"]
    ];

    const navigation = [];
    let currentPage = "Overview";

    function showPage(name) {
        currentPage = name;
        pages.set_visible_child_name(name);

        for (const item of navigation) {
            item.button.remove_css_class("active");

            if (item.name === name) {
                item.button.add_css_class("active");
            }
        }
    }

    for (const [name, icon] of pageNames) {
        const button = new Gtk.Button({
            child: new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 12
            })
        });

        button.add_css_class("sidebar-button");

        const content = button.get_child();
        content.append(makeIcon(icon, 19));
        content.append(makeLabel(name));

        button.connect("clicked", () => showPage(name));
        navBox.append(button);

        navigation.push({ name, button });
    }

    const sidebarSpacer = new Gtk.Box({
        vexpand: true
    });

    sidebar.append(sidebarSpacer);

    const connectionLabel = makeLabel("Connecting to bridge...");
    connectionLabel.add_css_class("muted");
    connectionLabel.set_margin_start(16);
    connectionLabel.set_margin_end(12);
    connectionLabel.set_margin_bottom(18);
    sidebar.append(connectionLabel);

    const state = {
        track: null,
        lyric: {},
        lyrics: [],
        history: [],
        backend: "Unknown",
        backendStatus: "syncing",
        discord: "disconnected",
        presenceEnabled: true,
        redactionsEnabled: true,
        redactionCount: 0,
        cacheSize: 0,
        leadMs: 800,
        lyricsStatus: "idle",
        queue: {
            available: false,
            message: "Queue information is unavailable."
        }
    };

    let socket = null;
    let inputStream = null;
    let reconnectSource = null;
    let reconnectDelay = 2000;
    let artworkUrl = "";

    function sendCommand(type, extra = {}) {
        if (!socket || socket.is_closed()) return;

        try {
            const message = JSON.stringify({ type, ...extra }) + "\n";
            const bytes = new TextEncoder().encode(message);

            socket.get_output_stream().write_all(bytes, null);
        } catch {
            connectionLabel.set_label("Disconnected");
        }
    }

    function updateState(next) {
        if (!next || next.type !== "state") return;

        Object.assign(state, next);
        renderAll();
    }

    function disconnectSocket() {
        if (inputStream) {
            try { inputStream.close(null); } catch {}
        }

        if (socket) {
            try { socket.close(null); } catch {}
        }

        inputStream = null;
        socket = null;
        connectionLabel.set_label("Disconnected");
    }

    function connectSocket() {
        if (socket && !socket.is_closed()) return;

        const client = new Gio.SocketClient();
        const address = new Gio.UnixSocketAddress({ path: SOCKET_PATH });

        client.connect_async(address, null, (source, result) => {
            try {
                socket = source.connect_finish(result);
                inputStream = new Gio.DataInputStream({
                    base_stream: socket.get_input_stream()
                });

                reconnectDelay = 2000;
                connectionLabel.set_label("Connected to bridge");

                readSocket();
            } catch {
                disconnectSocket();
                connectionLabel.set_label("Waiting for bridge...");
                reconnectDelay = Math.min(reconnectDelay * 1.5, 10000);
            }
        });
    }

    function readSocket() {
        if (!inputStream) return;

        inputStream.read_line_async(
            GLib.PRIORITY_DEFAULT,
            null,
            (source, result) => {
                try {
                    const [line] = source.read_line_finish_utf8(result);

                    if (line === null) {
                        disconnectSocket();
                        return;
                    }

                    if (line.length) {
                        try {
                            updateState(JSON.parse(line));
                        } catch {}
                    }

                    readSocket();
                } catch {
                    disconnectSocket();
                }
            }
        );
    }

    const overview = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 18
    });

    overview.add_css_class("page");

    const overviewTitle = makeLabel("Overview");
    overviewTitle.add_css_class("page-title");
    overview.append(overviewTitle);

    const nowPlayingCard = makeCard();
    overview.append(nowPlayingCard);

    const nowPlayingHeading = makeLabel("NOW PLAYING");
    nowPlayingHeading.add_css_class("card-title");
    nowPlayingCard.append(nowPlayingHeading);

    const trackRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 22
    });

    nowPlayingCard.append(trackRow);

    const artwork = createArtwork();
    trackRow.append(artwork);

    const trackInfo = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 8,
        hexpand: true,
        valign: Gtk.Align.CENTER
    });

    trackRow.append(trackInfo);

    const trackTitle = makeLabel("Nothing playing");
    trackTitle.add_css_class("track-title");
    trackInfo.append(trackTitle);

    const trackArtist = makeLabel("Start playing music");
    trackArtist.add_css_class("track-artist");
    trackInfo.append(trackArtist);

    const trackAlbum = makeLabel("");
    trackAlbum.add_css_class("muted");
    trackInfo.append(trackAlbum);

    const progress = new Gtk.ProgressBar({
        show_text: false,
        fraction: 0
    });

    trackInfo.append(progress);

    const trackTime = makeLabel("0:00 / 0:00");
    trackTime.add_css_class("muted");
    trackInfo.append(trackTime);

    const playbackButtons = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 9
    });

    trackInfo.append(playbackButtons);

    const refreshButton = makeButton("Refresh", () => sendCommand("refresh"));
    setButtonIcon(refreshButton, "refresh");
    playbackButtons.append(refreshButton);

    const presenceButton = makeButton("Toggle Presence", () => {
        sendCommand("togglePresence");
    });

    playbackButtons.append(presenceButton);

    const lyricCard = makeCard();
    overview.append(lyricCard);

    const lyricHeading = makeLabel("CURRENT LYRICS");
    lyricHeading.add_css_class("card-title");
    lyricCard.append(lyricHeading);

    const previousLyric = makeLabel(" ");
    previousLyric.add_css_class("lyric-other");
    lyricCard.append(previousLyric);

    const currentLyric = makeLabel("Waiting for lyrics...");
    currentLyric.add_css_class("lyric-current");
    lyricCard.append(currentLyric);

    const nextLyric = makeLabel(" ");
    nextLyric.add_css_class("lyric-other");
    lyricCard.append(nextLyric);

    const statusGrid = new Gtk.Grid({
        column_spacing: 14,
        row_spacing: 14,
        column_homogeneous: true
    });

    overview.append(statusGrid);

    function statusCard(title) {
        const card = makeCard();
        card.append(makeLabel(title.toUpperCase(), "card-title"));

        const value = makeLabel("Unknown", "status-value");
        card.append(value);

        return { card, value };
    }

    const playbackStatus = statusCard("Playback");
    const backendStatus = statusCard("Backend");
    const discordStatus = statusCard("Discord");
    const lyricsStatus = statusCard("Lyrics");

    statusGrid.attach(playbackStatus.card, 0, 0, 1, 1);
    statusGrid.attach(backendStatus.card, 1, 0, 1, 1);
    statusGrid.attach(discordStatus.card, 2, 0, 1, 1);
    statusGrid.attach(lyricsStatus.card, 3, 0, 1, 1);

    pages.add_named(overview, "Overview");

    const lyricsPage = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 16
    });

    lyricsPage.add_css_class("page");

    const lyricsTitle = makeLabel("Lyrics");
    lyricsTitle.add_css_class("page-title");
    lyricsPage.append(lyricsTitle);

    const lyricsSubtitle = makeLabel("Synced lyrics for the current track");
    lyricsSubtitle.add_css_class("muted");
    lyricsPage.append(lyricsSubtitle);

    const lyricsScroll = new Gtk.ScrolledWindow({
        vexpand: true,
        hexpand: true,
        hscrollbar_policy: Gtk.PolicyType.NEVER
    });

    lyricsScroll.add_css_class("lyrics-scroll");
    lyricsPage.append(lyricsScroll);

    const lyricsList = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 3
    });

    lyricsScroll.set_child(lyricsList);

    pages.add_named(lyricsPage, "Lyrics");

    const queuePage = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 16
    });

    queuePage.add_css_class("page");

    const queueTitle = makeLabel("Queue");
    queueTitle.add_css_class("page-title");
    queuePage.append(queueTitle);

    const queueCard = makeCard();
    queuePage.append(queueCard);

    const queueIcon = makeIcon("queue", 48);
    queueIcon.set_halign(Gtk.Align.CENTER);
    queueCard.append(queueIcon);

    const queueMessage = makeLabel(
        "Queue information is unavailable.",
        "queue-message"
    );

    queueMessage.set_justify(Gtk.Justification.CENTER);
    queueMessage.set_halign(Gtk.Align.CENTER);
    queueCard.append(queueMessage);

    const queueExplanation = makeLabel(
        "The current MPRIS and Playerctl interfaces do not expose Spotify's queue. " +
        "This page will not invent tracks that aren't actually available."
    );

    queueExplanation.set_justify(Gtk.Justification.CENTER);
    queueExplanation.set_halign(Gtk.Align.CENTER);
    queueExplanation.add_css_class("muted");
    queueCard.append(queueExplanation);

    pages.add_named(queuePage, "Queue");

    const historyPage = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 16
    });

    historyPage.add_css_class("page");

    const historyTitle = makeLabel("History");
    historyTitle.add_css_class("page-title");
    historyPage.append(historyTitle);

    const historySubtitle = makeLabel("Recently played during this bridge session");
    historySubtitle.add_css_class("muted");
    historyPage.append(historySubtitle);

    const historyScroll = new Gtk.ScrolledWindow({
        vexpand: true,
        hexpand: true,
        hscrollbar_policy: Gtk.PolicyType.NEVER
    });

    historyPage.append(historyScroll);

    const historyList = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 10
    });

    historyScroll.set_child(historyList);

    pages.add_named(historyPage, "History");

    const settingsPage = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 18
    });

    settingsPage.add_css_class("page");

    const settingsTitle = makeLabel("Settings");
    settingsTitle.add_css_class("page-title");
    settingsPage.append(settingsTitle);

    const presenceCard = makeCard();
    settingsPage.append(presenceCard);

    presenceCard.append(makeLabel("DISCORD PRESENCE", "card-title"));

    const presenceRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12
    });

    presenceCard.append(presenceRow);

    const presenceInfo = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 4,
        hexpand: true
    });

    presenceRow.append(presenceInfo);
    presenceInfo.append(makeLabel("Enable Rich Presence", "setting-title"));
    presenceInfo.append(makeLabel(
        "Show your current Spotify track on Discord.",
        "setting-description"
    ));

    const presenceSwitch = new Gtk.Switch({
        valign: Gtk.Align.CENTER
    });

    presenceSwitch.connect("state-set", (_switch, enabled) => {
        sendCommand("setPresence", { enabled });
        return false;
    });

    presenceRow.append(presenceSwitch);

    const redactionCard = makeCard();
    settingsPage.append(redactionCard);

    redactionCard.append(makeLabel("LYRIC REDACTIONS", "card-title"));

    const redactionRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12
    });

    redactionCard.append(redactionRow);

    const redactionInfo = new Gtk.Box({
        orientation: Gtk.Orientation.VERTICAL,
        spacing: 4,
        hexpand: true
    });

    redactionRow.append(redactionInfo);
    redactionInfo.append(makeLabel("Enable redactions", "setting-title"));
    redactionInfo.append(makeLabel(
        "Apply your redactions.txt list to the GUI and Discord.",
        "setting-description"
    ));

    const redactionSwitch = new Gtk.Switch({
        valign: Gtk.Align.CENTER
    });

    redactionSwitch.connect("state-set", (_switch, enabled) => {
        sendCommand("setRedactions", { enabled });
        return false;
    });

    redactionRow.append(redactionSwitch);

    const redactionCount = makeLabel("0 entries loaded", "muted");
    redactionCard.append(redactionCount);

    const reloadButton = makeButton("Reload redactions.txt", () => {
        sendCommand("reloadRedactions");
    });

    redactionCard.append(reloadButton);

    const leadCard = makeCard();
    settingsPage.append(leadCard);

    leadCard.append(makeLabel("LYRIC SYNCHRONIZATION", "card-title"));
    leadCard.append(makeLabel("Lyric lead", "setting-title"));

    const leadDescription = makeLabel(
        "Adjust how early the active lyric changes.",
        "setting-description"
    );

    leadCard.append(leadDescription);

    const leadRow = new Gtk.Box({
        orientation: Gtk.Orientation.HORIZONTAL,
        spacing: 12
    });

    leadCard.append(leadRow);

    const leadScale = new Gtk.Scale({
        orientation: Gtk.Orientation.HORIZONTAL,
        adjustment: new Gtk.Adjustment({
            lower: 0,
            upper: 5000,
            step_increment: 100,
            page_increment: 500,
            value: 800
        }),
        hexpand: true,
        draw_value: false
    });

    leadRow.append(leadScale);

    const leadValue = makeLabel("800ms");
    leadValue.set_width_chars(8);
    leadRow.append(leadValue);

    leadScale.connect("value-changed", scale => {
        const value = Math.round(scale.get_value());
        leadValue.set_label(`${value}ms`);
        sendCommand("setLead", { value });
    });

    const aboutCard = makeCard();
    settingsPage.append(aboutCard);

    aboutCard.append(makeLabel("ABOUT", "card-title"));
    aboutCard.append(makeLabel("MPRIS Lyrics RPC Bridge"));
    aboutCard.append(makeLabel("Synchronized lyrics and Discord Rich Presence for Linux."));
    aboutCard.append(makeLabel("Playback: MPRIS over D-Bus", "muted"));
    aboutCard.append(makeLabel("Fallback: playerctl", "muted"));
    aboutCard.append(makeLabel("Lyrics: LRCLIB", "muted"));
    aboutCard.append(makeLabel("Presence: Discord Rich Presence", "muted"));
    aboutCard.append(makeLabel("Native GTK4 desktop interface with a shared backend.", "muted"));
    aboutCard.append(makeLabel("Licensed under the MIT License.", "muted"));

    pages.add_named(settingsPage, "Settings");

    function clearBox(box) {
        let child = box.get_first_child();

        while (child) {
            const next = child.get_next_sibling();
            box.remove(child);
            child = next;
        }
    }

    function renderLyrics() {
        clearBox(lyricsList);

        if (!state.lyrics?.length) {
            const message = makeLabel(
                state.lyricsStatus === "loading"
                    ? "Loading synced lyrics..."
                    : "No synced lyrics available for this track."
            );

            message.set_halign(Gtk.Align.CENTER);
            message.set_margin_top(35);
            lyricsList.append(message);
            return;
        }

        for (const line of state.lyrics) {
            const row = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 16
            });

            row.add_css_class("lyric-row");

            if (line.active) row.add_css_class("active");

            const time = makeLabel(formatTime(line.time));
            time.add_css_class("lyric-time");
            time.set_width_chars(6);

            const text = makeLabel(line.text);
            text.add_css_class("lyric-text");
            text.set_hexpand(true);

            row.append(time);
            row.append(text);
            lyricsList.append(row);
        }
    }

    function renderHistory() {
        clearBox(historyList);

        if (!state.history?.length) {
            const empty = makeLabel("No previous tracks yet.");
            empty.set_margin_top(20);
            historyList.append(empty);
            return;
        }

        for (const track of state.history) {
            const card = new Gtk.Box({
                orientation: Gtk.Orientation.HORIZONTAL,
                spacing: 14
            });

            card.add_css_class("card");

            const icon = makeIcon("album", 32);
            card.append(icon);

            const info = new Gtk.Box({
                orientation: Gtk.Orientation.VERTICAL,
                spacing: 5,
                hexpand: true
            });

            card.append(info);

            const title = makeLabel(track.title);
            title.add_css_class("history-title");
            info.append(title);

            const subtitle = makeLabel(
                `${track.artist}${track.album ? ` • ${track.album}` : ""}`
            );

            subtitle.add_css_class("history-subtitle");
            info.append(subtitle);

            historyList.append(card);
        }
    }

    function renderOverview() {
        const track = state.track;

        if (!track) {
            trackTitle.set_label("Nothing playing");
            trackArtist.set_label("Start playing music");
            trackAlbum.set_label("");
            trackTime.set_label("0:00 / 0:00");
            progress.set_fraction(0);

            previousLyric.set_label("");
            currentLyric.set_label("Waiting for lyrics...");
            nextLyric.set_label("");

            artwork.set_from_icon_name("audio-x-generic-symbolic");
            return;
        }

        trackTitle.set_label(track.title || "Unknown title");
        trackArtist.set_label(track.artist || "Unknown artist");
        trackAlbum.set_label(track.album || "Unknown album");

        const duration = Number(track.duration) || 0;
        const position = Number(track.position) || 0;

        trackTime.set_label(
            `${formatTime(position)} / ${formatTime(duration)}`
        );

        progress.set_fraction(
            duration > 0 ? Math.min(1, position / duration) : 0
        );

        if (track.artwork !== artworkUrl) {
            artworkUrl = track.artwork || "";
            setArtwork(artwork, artworkUrl);
        }

        previousLyric.set_label(state.lyric?.previous || " ");
        currentLyric.set_label(state.lyric?.current || (
            state.lyricsStatus === "loading"
                ? "Loading lyrics..."
                : "No current lyric"
        ));

        nextLyric.set_label(state.lyric?.next || " ");

        playbackStatus.value.set_label(
            track.playing ? "Playing" : track.status || "Paused"
        );

        backendStatus.value.set_label(state.backend || "Unknown");
        discordStatus.value.set_label(
            state.discord === "connected" ? "Connected" : "Disconnected"
        );

        lyricsStatus.value.set_label(
            state.lyricsStatus === "loaded"
                ? `${state.lyrics?.length || 0} lines`
                : state.lyricsStatus
        );
    }

    function renderSettings() {
        if (presenceSwitch.get_active() !== state.presenceEnabled) {
            presenceSwitch.set_active(state.presenceEnabled);
        }

        if (redactionSwitch.get_active() !== state.redactionsEnabled) {
            redactionSwitch.set_active(state.redactionsEnabled);
        }

        redactionCount.set_label(`${state.redactionCount} entries loaded`);

        if (Math.round(leadScale.get_value()) !== state.leadMs) {
            leadScale.set_value(state.leadMs);
        }

        leadValue.set_label(`${state.leadMs}ms`);
    }

    function renderQueue() {
        queueMessage.set_label(
            state.queue?.available
                ? "Queue information is available."
                : "Queue information is unavailable."
        );

        queueExplanation.set_label(
            state.queue?.message ||
            "The current playback interface does not expose Spotify's queue."
        );
    }

    function renderAll() {
        renderOverview();
        renderLyrics();
        renderHistory();
        renderSettings();
        renderQueue();

        connectionLabel.set_label("Connected to bridge");
    }

    showPage("Overview");

    window.connect("close-request", () => {
        disconnectSocket();

        if (reconnectSource) {
            GLib.Source.remove(reconnectSource);
            reconnectSource = null;
        }

        return false;
    });

    reconnectSource = GLib.timeout_add(
        GLib.PRIORITY_DEFAULT,
        2000,
        () => {
            if (!socket || socket.is_closed()) connectSocket();
            return GLib.SOURCE_CONTINUE;
        }
    );

    connectSocket();
    window.present();
});

application.run([]);

