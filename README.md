# Real-Time Collaboration App (Django + WebRTC) for GitHub Codespaces

Features:
- Multi-user video calling (peer-to-peer mesh)
- Screen sharing
- Whiteboard (real-time drawing via WebSocket)
- File sharing (WebRTC data channels)
- User authentication (Django auth)
- Secure by default: WebRTC uses DTLS/SRTP; signaling over WSS in Codespaces

## Quick Start (Codespaces)

1. Open this repo in GitHub Codespaces.
2. Wait for dependencies to install (postCreateCommand).
3. Initialize DB:
   ```bash
   python manage.py migrate
   python manage.py createsuperuser
   ```
4. Run the ASGI server:
   ```bash
   daphne -b 0.0.0.0 -p 8000 collab.asgi:application
   ```
   Alternatively (for dev):
   ```bash
   python manage.py runserver 0.0.0.0:8000
   ```
5. Open the forwarded URL. Register or log in.
6. Join a room (e.g., "demo"). Open the same URL in another browser/profile and join the same room.

## Notes

- Mesh topology is suitable for small rooms (<6). For larger rooms, use an SFU (e.g., Jitsi/Janus/mediasoup) or a media server.
- Add a TURN server for reliable NAT traversal in production. Update `static/rtc.js` ICE servers.
- For production:
  - Use Redis for Channels (replace InMemory channel layer).
  - Restrict `ALLOWED_HOSTS`, configure `CSRF_TRUSTED_ORIGINS`.
  - Serve over HTTPS with proper certificates.
  - Harden authentication (e.g., 2FA, stronger password policies).
- Whiteboard and signaling traverse your server (WSS). Media/file data uses peer-to-peer encrypted channels.

## Structure

- Django app: `rtc`
- ASGI + Channels: `collab/asgi.py`, `rtc/consumers.py`
- WebSocket path: `/ws/rtc/<room>/`
- UI templates under `templates/`, client logic `static/rtc.js`

## Security

- Signaling and whiteboard over WSS (TLS in Codespaces).
- Media (A/V) and data channels are encrypted via DTLS-SRTP by WebRTC.
- Authenticate users via Django sessions. WebSocket consumer checks `user.is_authenticated`.

## Extensibility

- Add chat, presence lists, moderation, and room authorization.
- Persist drawings/files if needed (use storage/S3).
- Replace mesh with SFU for scale.