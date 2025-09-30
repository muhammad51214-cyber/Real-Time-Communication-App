## Real-Time Collaboration App — CodeAlpha Internship Project

This project is a full‑stack real‑time collaboration app built during the CodeAlpha internship. It demonstrates end‑to‑end development of a modern web app using Django, Channels (WebSockets), and WebRTC for peer‑to‑peer media and data. Users can authenticate, join a room, start a multi‑party video call, share screens, draw collaboratively on a whiteboard, and exchange files via WebRTC data channels.

Key outcomes:
- Designed and implemented a real‑time architecture (ASGI + Channels) with secure signaling.
- Integrated WebRTC for A/V calls, screen sharing, and data channels (file transfer).
- Built a simple, responsive UI with Django templates and vanilla JS.
- Prepared production considerations: Redis channel layer, TURN servers, HTTPS, and deployment.

---

## Features
- Multi‑user video calling (peer‑to‑peer mesh)
- Screen sharing
- Collaborative whiteboard (WebSocket broadcast)
- File sharing (WebRTC data channels)
- User authentication (Django auth)
- Secure by default: DTLS/SRTP for media; WSS signaling

---

## Tech Stack
- Backend: Django 5, Channels 4, Daphne (ASGI)
- Frontend: HTML, CSS, Vanilla JS (`static/rtc.js`)
- Real‑time: WebSockets (signaling + whiteboard), WebRTC (media + data)
- Database: SQLite (dev)
- Runtime: ASGI (`collab.asgi:application`)

---

## Architecture Overview
- HTTP: Django views/templates serve pages and handle auth sessions.
- WebSocket signaling: Channels routes `/ws/rtc/<room>/` to `rtc/consumers.py` to coordinate peer connections and whiteboard events.
- WebRTC: Peers exchange SDP/ICE over the WebSocket, then establish encrypted P2P A/V and data channels.
- In development, an in‑memory channel layer is used; production should use Redis.

Important files:
- `collab/asgi.py` — ASGI app (Daphne entrypoint)
- `rtc/consumers.py` — WebSocket consumer (rooms, signaling, whiteboard)
- `static/rtc.js` — Client logic (getUserMedia, RTCPeerConnection, whiteboard, files)
- `templates/` — Views for auth, home, and room UI
- `collab/settings.py` — Channels config, static files, CSRF/Codespaces

---

## Full‑Stack Development Process (CodeAlpha)
1) Requirement discovery and scope
- Real‑time video calls, screen sharing, whiteboard, file sharing, and auth.

2) Backend scaffolding (Django + Channels)
- Project/app create, URLs, templates, static configuration.
- In‑memory channel layer for dev; ASGI via Daphne.

3) Authentication and UI wiring
- Django auth (register/login), base layout, room routing.

4) WebSocket signaling
- Consumer manages room groups, join/leave, broadcast of SDP/ICE.

5) WebRTC integration
- Media capture (getUserMedia), RTCPeerConnection setup, track handling.
- Screen sharing via getDisplayMedia; data channels for files.

6) Whiteboard collaboration
- Canvas events broadcast over WS to all peers in the room.

7) Hardening and security
- Session‑based auth for WebSockets, WSS in Codespaces, DTLS/SRTP for media.

8) Deployment prep
- Static assets, CSRF trusted origins for Codespaces, Redis/TURN guidance.

9) Testing and debugging
- Multi‑client tests in separate browser profiles; console/network inspection.

10) Documentation and retrospective
- This README, lessons learned, and a roadmap.

---

## Quick Start (GitHub Codespaces)
1. Open this repo in Codespaces.
2. Initialize the database:
   ```bash
   python manage.py migrate
   python manage.py createsuperuser
   ```
3. Run the ASGI server:
   ```bash
   daphne -b 0.0.0.0 -p 8000 collab.asgi:application
   ```
   Alternatively (dev):
   ```bash
   python manage.py runserver 0.0.0.0:8000
   ```
4. Open the forwarded URL, register or log in.
5. Join a room (e.g., `demo`). Open the same URL in another browser/profile and join the same room.

Environment variables (auto in Codespaces):
- `DJANGO_DEBUG=1` for dev
- `CODESPACE_NAME` and `PORT` used to set `CSRF_TRUSTED_ORIGINS`

---

## Local Setup (Laptop)
Prerequisites: Python 3.11+ (tested with 3.12)

```bash
python -m venv .venv
source .venv/bin/activate  # Windows: .venv\\Scripts\\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py createsuperuser
daphne -b 0.0.0.0 -p 8000 collab.asgi:application
```

Then visit http://localhost:8000 and follow the usage steps below.

---

## Usage
1) Log in or register.
2) Enter a room name and join.
3) Allow camera/microphone permissions.
4) Use controls to start/stop screen share, draw on whiteboard, and send files.
5) Open another tab or browser profile to simulate another participant.

---

## Production Notes
- Replace in‑memory Channel layer with Redis.
- Add a TURN server to improve connectivity behind NATs/strict firewalls (update ICE servers in `static/rtc.js`).
- Set `ALLOWED_HOSTS` and `CSRF_TRUSTED_ORIGINS` appropriately.
- Serve via HTTPS (TLS termination at a reverse proxy, e.g., Nginx).
- Use persistent storage for file/whiteboard history if needed; run `collectstatic` for static assets.

---

## Folder Structure
- `collab/` — Django project (settings, ASGI, URLs)
- `rtc/` — App (views, consumers, routing)
- `templates/` — UI templates (auth, home, room)
- `static/` — Client assets (JS/CSS)

---

## Roadmap / Improvements
- [ ] Chat messages and presence list
- [ ] Moderation and room authorization
- [ ] Persist whiteboard and shared files (S3/DB)
- [ ] TURN integration and configurable ICE servers
- [ ] SFU integration (mediasoup/Janus) for large rooms
- [ ] Dockerfile and CI/CD pipeline

---

## Acknowledgements
Built as part of the CodeAlpha Internship — Full‑Stack Development track. Thanks to the mentors and community for guidance on real‑time web development best practices.