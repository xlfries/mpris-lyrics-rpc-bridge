# MPRIS Lyrics RPC Bridge

A Linux application that retrieves synchronized lyrics from LRCLIB using MPRIS playback metadata and publishes track information through Discord Rich Presence.

Spotify Desktop is the primary example player. Other compatible MPRIS players may work depending on their metadata support.

## Features

- **MPRIS Playback Detection:** Reads playback metadata and state through D-Bus.
- **Playerctl Fallback:** Provides an alternative playback detection backend.
- **Synchronized Lyrics:** Retrieves timed lyrics from LRCLIB and follows playback position.
- **Discord Rich Presence:** Displays track information and lyric excerpts in Discord.
- **GTK4 Interface:** Optional desktop interface built with GTK4 and GJS.
- **Lyric Redaction:** Replaces configured words and phrases when redaction is enabled.
- **Playback History:** Maintains a session history of recently played tracks.
- **Album Artwork:** Displays available track artwork.
- **Configurable Playback Behavior:** Supports configurable lyric timing and presence settings.

## Requirements

### Headless

- Linux
- Node.js
- D-Bus
- An MPRIS-compatible media player
- Discord desktop client
- playerctl for fallback playback detection

### GUI

All headless requirements, plus:

- GTK4
- GJS

Spotify Desktop is used in the examples below.

## Installation

Clone the repository:

```
git clone https://github.com/xlfries/mpris-lyrics-rpc-bridge
cd mpris-lyrics-rpc-bridge
```

Install dependencies:

```
npm install
```

## Running

### Headless

Run the backend directly in a terminal:

```
node server.js
```

The headless backend operates without the GTK4 interface.

### GUI (Optional)

Launch the desktop interface separately:

```
gjs -m gui/app.js
```

The GUI connects to the backend and provides playback information, synchronized lyrics, history, and settings.

## Configuration

Create a .env file in the project directory if environment variables are required.

Lyric redactions are configured in redactions.txt. Add one word or phrase per line. Matching text is replaced with `****` when redaction is enabled.

## License

This project is licensed under the MIT License. See [LICENSE](LICENSE) for details.

## Disclaimer

This is an independent community project and is not affiliated with, endorsed by, or officially connected to Spotify or Discord.

Made by xlfries.
