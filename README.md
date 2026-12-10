# Spotify Lyrics & Rich Presence Bridge

A native Linux desktop application that fetches synchronized Spotify lyrics and displays them through Discord Rich Presence.

Spotify Lyrics & Rich Presence Bridge connects Spotify playback, synchronized lyrics, and Discord into one desktop experience.

## Features

- **Synchronized Lyrics:** Fetches timed lyrics and follows the currently playing track.
- **Discord Rich Presence:** Displays the current song and lyric excerpts in your Discord activity.
- **Native GTK4 Interface:** A dedicated desktop GUI built with GTK4 and GJS.
- **Live Playback Updates:** Tracks changes in playback, position, and currently playing songs.
- **Lyric Redaction:** Hide selected words or phrases in the GUI and Discord presence.
- **Playback History:** Keeps a session history of recently played tracks.
- **Artwork Support:** Displays album artwork and track information.
- **Customizable Presence:** Configure Discord presence and lyric timing behavior.

## Requirements

- Linux
- Node.js
- GTK4
- GJS
- A running Spotify desktop client
- Discord desktop client
- playerctl
- D-Bus support

## Installation

Clone the repository:
```
git clone https://github.com/xlfries/spotify-lyrics-rpc-bridge.git
cd spotify-lyrics-rpc-bridge
```

Install dependencies:
```
npm install
```

Launch the backend:
```
node server.js
```

Hooray you have finished:)

## **GUI (Optional)**

The GTK4 desktop interface is completely optional. The backend can run independently without launching the GUI.

To run the backend only:

```
node server.js
```

To launch the desktop interface, open a separate terminal and run:

```
gjs -m gui/app.js
```

The GUI provides playback information, synchronized lyrics, playback history, and settings, but it is not required for Discord Rich Presence to work.

The backend handles Spotify playback detection, lyric fetching, and Discord Rich Presence independently.

## Configuration

Create a .env file in the project directory if your configuration requires environment variables.

Lyric redactions are managed through redactions.txt. Add one word or phrase per line. Matching text is replaced with `****` when redaction is enabled.

## Project Structure

spotify-lyrics-rpc-bridge/
├── backupicons/
├── gui/
│   ├── icons/
│   └── app.js
├── .gitignore
├── dbus-test.js
├── package.json
├── package-lock.json
├── redactions.txt
└── server.js

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

## Disclaimer

This is an independent community project and is not affiliated with, endorsed by, or officially connected to Spotify or Discord.
