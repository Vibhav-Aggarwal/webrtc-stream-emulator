# WebRTC Stream Emulator (`wse`)

A lightweight, zero-extension developer utility for injecting synthetic video streams into active WebRTC sessions using the Chrome DevTools Protocol (CDP).

Built for automated WebRTC QA, latency benchmarking, and driverless virtual feed testing.

---

## Highlights

- **Zero Extensions Required**: Connects directly via CDP without installing browser add-ons.
- **Zero Kernel Drivers**: Operates entirely in user-space via HTML5 Canvas and WebRTC APIs.
- **Dynamic Track Swapping**: Replaces video tracks on active `RTCPeerConnection` instances without renegotiation or call drops.
- **Compositor Keep-Alive**: Prevents encoder sleep and black frames through active frame rendering.
- **Zero External Dependencies**: Pure Node.js implementation utilizing built-in WebSocket and fetch APIs.

---

## Installation

```bash
git clone https://github.com/Vibhav-Aggarwal/webrtc-stream-emulator.git
cd webrtc-stream-emulator
npm link
```

---

## Prerequisites

Start Chromium or Google Chrome with remote debugging enabled:

```bash
chrome --remote-debugging-port=9334
```

---

## CLI Usage

```bash
# List available pages and sessions
wse list --port 9334

# Freeze active video feed onto a persistent synthetic keyframe
wse freeze --target meet.google.com --port 9334

# Record an 8-second camera sample and loop it continuously
wse loop 8 --target meet.google.com --port 9334

# Roll back to live hardware camera
wse restore --target meet.google.com --port 9334

# Query real-time outbound RTP metrics (frame rate, bitrate, frames sent)
wse stats --target meet.google.com --port 9334
```

---

## Architecture Overview

```text
Browser Context                  CDP Client (wse)
+-----------------------+        +---------------------------+
| RTCPeerConnection     | <----- | Dynamic Track Replacement |
|   getSenders()        |        | (replaceTrack API)        |
+-----------------------+        +---------------------------+
           ^                                   ^
           |                                   |
+-----------------------+        +---------------------------+
| Canvas CaptureStream  | <----- | Temporal Buffer / Loop    |
| (Micro-delta Render)  |        | (MediaRecorder WebM)      |
+-----------------------+        +---------------------------+
```

1. **Discovery**: Locates in-memory `RTCPeerConnection` instances using CDP runtime queries.
2. **Buffer Synthesis**: Captures frames or short intervals using `MediaRecorder`.
3. **Continuous Clock**: Feeds frames through an offscreen canvas at a consistent frame rate.
4. **Hot-Swap**: Executes `RTCRtpSender.replaceTrack()` to maintain stream continuity.

---

## License

MIT License. Developed by Vibhav Aggarwal.
