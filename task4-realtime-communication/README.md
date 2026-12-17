# Huddle - Real-Time Communication App (Task 4)

A video conferencing + collaboration tool.
Frontend: HTML, CSS, JavaScript, WebRTC | Backend: Node.js + Express + Socket.io | Auth: bcrypt + JWT

## Features
- Multi-user video calling (WebRTC mesh, up to 8 people), mic / camera toggles, pre-join preview
- Screen sharing (the presenter's tile is spotlighted for everyone)
- File sharing (up to 25 MB, sent peer-to-peer in encrypted chunks, with progress)
- Whiteboard for drawing: pen colours, size, eraser, clear, save as PNG, late joiners get the existing drawing
- Chat inside the meeting with unread badge
- Data encryption
  - Video and audio: WebRTC DTLS-SRTP (always on)
  - Chat, files, whiteboard strokes: extra AES-256-GCM encryption in the browser
  - The key comes from the secret half of the invite code (`ROOM.SECRET`). It lives in the link's #fragment,
    which browsers never send to a server, so even the Huddle server cannot read your meeting content.
  - A key ID is shown in the header; everyone in the meeting should see the same one.
- User authentication: register / login (passwords hashed with bcrypt, JWT sessions, authenticated Socket.io)

## Option 1: Just open it (demo mode)
Open `frontend/index.html` in Chrome, Edge or Firefox. Create two accounts in two TABS, start a meeting in one,
paste the invite link in the other. Calls work between tabs of the same browser (allow camera and microphone).

## Option 2: Full stack (calls between different computers)
1. Install Node.js 16+ (https://nodejs.org)
2. Terminal:
       cd backend
       npm install
       npm start
3. Open http://localhost:3000 , create an account, click "New meeting", press "Invite" and send the link.

Important for real use:
- Browsers only allow camera access on https:// or http://localhost. To call from other computers,
  serve the app over HTTPS (deploy it, or use a tunnel such as `npx cloudflared tunnel --url http://localhost:3000`
  or ngrok) and share that https link.
- Only a public STUN server is configured. People behind strict corporate firewalls may need a TURN server
  (add it to `ICE` at the top of `frontend/js/rtc.js`).
- Mesh calls send video to everyone directly, which is great for small groups. For large meetings use an SFU.

## How it works
- `signal.js`: Socket.io signaling (join room, relay offers / answers / ICE). Demo mode swaps in a localStorage signaling channel.
- `rtc.js`: one RTCPeerConnection per participant, plus a data channel carrying encrypted JSON and file chunks.
- `e2e.js`: Web Crypto helpers (PBKDF2 key derivation, AES-GCM).
- `whiteboard.js`: canvas drawing with normalized coordinates, streamed as small encrypted segments.
- `backend/server.js`: REST auth + Socket.io rooms (max 8 per room). It only ever sees signaling data.

## Structure
    backend/   server.js, package.json, data/ (users stored in db.json, created on first run)
    frontend/  index.html, css/style.css, js/{e2e,api,signal,rtc,whiteboard,app}.js
