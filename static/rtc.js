// Basic multi-user WebRTC mesh with Channels signaling, whiteboard, and datachannel file share.
// Notes:
// - For small rooms (<6) mesh is OK. For larger, consider an SFU like Janus/Mediasoup/Jitsi.
// - WebRTC encryption is enabled by default (DTLS-SRTP). Signaling over WSS via Django Channels.

(async function () {
  const room = window.APP_CONFIG.room;
  const myName = window.APP_CONFIG.username;
  const videos = document.getElementById("videos");
  const localVideo = document.getElementById("localVideo");
  const btnCam = document.getElementById("btnCam");
  const btnMic = document.getElementById("btnMic");
  const btnScreen = document.getElementById("btnScreen");
  const btnWhiteboard = document.getElementById("btnWhiteboard");
  const color = document.getElementById("color");
  const widthRange = document.getElementById("width");
  const toolSel = document.getElementById("tool");
  const board = document.getElementById("board");
  const overlay = document.getElementById("overlay");
  const ctx = board.getContext("2d");
  const octx = overlay ? overlay.getContext("2d") : null;
  const fileInput = document.getElementById("fileInput");
  const filesList = document.getElementById("files");
  const status = document.getElementById("status");
  const btnClear = document.getElementById("btnClear");

  const peers = new Map(); // username -> {pc, dc, streams, videoEl}
  let localStream = null;
  let whiteboardOn = true;

  const iceServers = [
    { urls: "stun:stun.l.google.com:19302" },
    // Add TURN for NAT traversal at scale:
    // { urls: "turn:YOUR_TURN_HOST:3478", username: "user", credential: "pass" },
  ];
  const pcConfig = { iceServers };

  function log(msg) { console.log(msg); status.textContent = msg; }

  // WebSocket
  const wsScheme = location.protocol === "https:" ? "wss" : "ws";
  const ws = new WebSocket(`${wsScheme}://${location.host}/ws/rtc/${encodeURIComponent(room)}/`);
  ws.onopen = () => log("Connected");
  ws.onclose = () => log("Disconnected");
  ws.onerror = (e) => console.error(e);

  ws.onmessage = async (ev) => {
    const { event, payload } = JSON.parse(ev.data);

    if (event === "presence") {
      if (payload.action === "join" && payload.user !== myName) {
        await ensurePeer(payload.user, true); // we initiate offer to newcomer
      }
      if (payload.action === "leave") {
        removePeer(payload.user);
      }
      return;
    }

    if (event === "signal") {
      const from = payload.from;
      if (from === myName) return;
      const to = payload.to;
      if (to && to !== myName) return; // targeted to someone else

      const data = payload.data;
      const pc = await ensurePeer(from, false);

      if (data.type === "offer") {
        await pc.setRemoteDescription(new RTCSessionDescription(data));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal(from, answer); // send back targeted to sender
      } else if (data.type === "answer") {
        await pc.setRemoteDescription(new RTCSessionDescription(data));
      } else if (data.candidate) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(data));
        } catch (err) {
          console.warn("ICE add error", err);
        }
      }
      return;
    }

    if (event === "whiteboard") {
      // Support both legacy {line} and new {action}
      if (payload.line) {
        const line = payload.line;
        drawLine(line.x1, line.y1, line.x2, line.y2, line.color, line.width, !!line.erase);
        return;
      }
      const action = payload.action;
      if (!action) return;
      switch (action.kind) {
        case 'line':
          drawLine(action.x1, action.y1, action.x2, action.y2, action.color, action.width, !!action.erase);
          break;
        case 'rect':
          drawRect(action.x, action.y, action.w, action.h, action.color, action.width);
          break;
        case 'text':
          drawText(action.x, action.y, action.text, action.color, action.size);
          break;
        case 'clear':
          clearBoard();
          break;
        default:
          break;
      }
    }
  };

  function send(type, obj) {
    ws.send(JSON.stringify({ type, ...obj }));
  }
  function sendSignal(to, data) {
    send("signal", { to, data });
  }
  function broadcastSignal(data) {
    send("signal", { data });
  }
  function sendWhiteboardAction(action) {
    send("whiteboard", { action });
  }

  async function ensurePeer(username, weInitiate) {
    if (peers.has(username)) return peers.get(username).pc;

    const pc = new RTCPeerConnection(pcConfig);

    // Data channel (file + control)
    let dc;
    if (weInitiate) {
      dc = pc.createDataChannel("data", { ordered: true });
      setupDataChannel(username, dc);
    } else {
      pc.ondatachannel = (ev) => {
        dc = ev.channel;
        setupDataChannel(username, dc);
      };
    }

    pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        broadcastSignal({ candidate: ev.candidate });
      }
    };

    pc.ontrack = (ev) => {
      let el = peers.get(username)?.videoEl;
      if (!el) {
        el = document.createElement("video");
        el.autoplay = true;
        el.playsInline = true;
        el.id = `video-${username}`;
        el.title = username;
        videos.appendChild(el);
      }
      el.srcObject = ev.streams[0];
    };

    // Add existing tracks
    if (localStream) {
      localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
    }

    peers.set(username, { pc, dc, videoEl: null });

    if (weInitiate) {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      // Target offer specifically to that user
      sendSignal(username, offer);
    }

    return pc;
  }

  function removePeer(username) {
    const p = peers.get(username);
    if (!p) return;
    try { p.dc && p.dc.close(); } catch {}
    try { p.pc && p.pc.close(); } catch {}
    const el = document.getElementById(`video-${username}`);
    if (el) el.remove();
    peers.delete(username);
  }

  function setupDataChannel(username, dc) {
    const state = () => log(`DC(${username}) ${dc.readyState}`);
    dc.onopen = state;
    dc.onclose = state;
    dc.onerror = (e) => console.error("dc error", e);

    // File receiving (chunks)
    let recvBuf = [];
    let recvSize = 0;
    let expected = null;
    let currentName = null;

    dc.onmessage = (ev) => {
      const data = ev.data;
      if (typeof data === "string") {
        const meta = JSON.parse(data);
        if (meta.__fileMeta) {
          expected = meta.size;
          currentName = meta.name;
          recvBuf = [];
          recvSize = 0;
        } else if (meta.__fileEnd) {
          const blob = new Blob(recvBuf);
          const li = document.createElement("li");
          const a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = currentName || "file.bin";
          a.textContent = `From ${username}: ${currentName} (${Math.round(blob.size/1024)} KB)`;
          li.appendChild(a);
          filesList.appendChild(li);
          // reset
          expected = null; currentName = null; recvBuf = []; recvSize = 0;
        }
      } else {
        recvBuf.push(data);
        recvSize += data.size || data.byteLength || 0;
      }
    };

    const peerObj = peers.get(username) || {};
    peerObj.dc = dc;
    peers.set(username, peerObj);
  }

  // UI: Camera/Mic/Screen
  btnCam.onclick = async () => {
    if (!localStream) {
      try {
        localStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        localVideo.srcObject = localStream;
        btnCam.textContent = "Stop Camera";
        btnMic.disabled = false;
        btnScreen.disabled = false;
        fileInput.disabled = false;
        // Add tracks to existing peers
        for (const { pc } of peers.values()) {
          localStream.getTracks().forEach((t) => pc.addTrack(t, localStream));
        }
      } catch (e) {
        alert("Failed to access camera/mic: " + e.message);
      }
    } else {
      localStream.getTracks().forEach(t => t.stop());
      localStream = null;
      localVideo.srcObject = null;
      btnCam.textContent = "Start Camera";
      btnMic.disabled = true;
      btnScreen.disabled = true;
    }
  };

  btnMic.onclick = () => {
    if (!localStream) return;
    const at = localStream.getAudioTracks()[0];
    if (!at) return;
    at.enabled = !at.enabled;
    btnMic.textContent = at.enabled ? "Mute" : "Unmute";
  };

  btnScreen.onclick = async () => {
    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = screen.getVideoTracks()[0];
      // Replace track in all peer connections
      for (const { pc } of peers.values()) {
        const sender = pc.getSenders().find(s => s.track && s.track.kind === "video");
        if (sender) await sender.replaceTrack(screenTrack);
      }
      // reflect locally
      const old = localStream?.getVideoTracks()[0];
      if (old && localStream) {
        localStream.removeTrack(old);
        old.stop();
        localStream.addTrack(screenTrack);
        localVideo.srcObject = localStream;
      }
      screenTrack.onended = async () => {
        // revert to camera
        if (!localStream) return;
        const camTrack = localStream.getVideoTracks()[0];
        for (const { pc } of peers.values()) {
          const sender = pc.getSenders().find(s => s.track && s.track.kind === "video");
          if (sender) await sender.replaceTrack(camTrack);
        }
      };
    } catch (e) {
      console.warn("Screen share cancelled/failed", e);
    }
  };

  // Whiteboard
  function drawLine(x1, y1, x2, y2, colorV, widthV, erase=false) {
    const prev = ctx.globalCompositeOperation;
    if (erase) ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = erase ? 'rgba(0,0,0,1)' : colorV;
    ctx.lineWidth = widthV;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
    ctx.globalCompositeOperation = prev;
  }

  function drawRect(x, y, w, h, colorV, widthV) {
    ctx.strokeStyle = colorV;
    ctx.lineWidth = widthV;
    ctx.lineCap = 'square';
    ctx.strokeRect(x, y, w, h);
  }

  function drawText(x, y, text, colorV, size) {
    ctx.fillStyle = colorV;
    ctx.font = `bold ${size || 18}px ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial`;
    ctx.textBaseline = 'top';
    ctx.fillText(text, x, y);
  }

  function clearBoard() {
    ctx.clearRect(0, 0, board.width, board.height);
  }

  let drawing = false, lx = 0, ly = 0, sx = 0, sy = 0;
  function getPos(ev) {
    const rect = board.getBoundingClientRect();
    const x = (ev.touches ? ev.touches[0].clientX : ev.clientX) - rect.left;
    const y = (ev.touches ? ev.touches[0].clientY : ev.clientY) - rect.top;
    return { x: x * (board.width/rect.width), y: y * (board.height/rect.height) };
  }

  function startDraw(ev) {
    if (!whiteboardOn) return;
    const p = getPos(ev);
    drawing = true;
    lx = p.x; ly = p.y; sx = p.x; sy = p.y;
  }
  function moveDraw(ev) {
    if (!drawing || !whiteboardOn) return;
    const p = getPos(ev);
    const tool = toolSel ? toolSel.value : 'pencil';
    if (tool === 'pencil' || tool === 'eraser') {
      const w = parseInt(widthRange.value, 10);
      const erase = (tool === 'eraser');
      drawLine(lx, ly, p.x, p.y, color.value, w, erase);
      sendWhiteboardAction({ kind: 'line', x1: lx, y1: ly, x2: p.x, y2: p.y, color: color.value, width: w, erase });
      lx = p.x; ly = p.y;
    } else if (tool === 'rect') {
      if (octx) {
        octx.clearRect(0,0,overlay.width,overlay.height);
        octx.strokeStyle = color.value;
        octx.lineWidth = parseInt(widthRange.value, 10);
        octx.setLineDash([6,4]);
        octx.strokeRect(sx, sy, p.x - sx, p.y - sy);
        octx.setLineDash([]);
      }
    }
  }
  function endDraw(ev) {
    if (!drawing) return; drawing = false;
    const tool = toolSel ? toolSel.value : 'pencil';
    if (tool === 'rect') {
      const p = ev ? getPos(ev) : {x: lx, y: ly};
      if (octx) octx.clearRect(0,0,overlay.width,overlay.height);
      const w = parseInt(widthRange.value, 10);
      drawRect(sx, sy, p.x - sx, p.y - sy, color.value, w);
      sendWhiteboardAction({ kind: 'rect', x: sx, y: sy, w: p.x - sx, h: p.y - sy, color: color.value, width: w });
    }
  }

  btnWhiteboard.onclick = () => {
    whiteboardOn = !whiteboardOn;
    btnWhiteboard.textContent = whiteboardOn ? "Whiteboard Off" : "Whiteboard On";
    if (btnClear) btnClear.disabled = !whiteboardOn;
  };

  // Initialize whiteboard state on load
  btnWhiteboard.textContent = whiteboardOn ? "Whiteboard Off" : "Whiteboard On";
  if (btnClear) btnClear.disabled = !whiteboardOn;

  if (btnClear) {
    btnClear.addEventListener('click', () => {
      if (!whiteboardOn) return;
      clearBoard();
      sendWhiteboardAction({ kind: 'clear' });
    });
  }

  board.addEventListener("mousedown", (e) => {
    const tool = toolSel ? toolSel.value : 'pencil';
    if (tool === 'text') {
      if (!whiteboardOn) return;
      const p = getPos(e);
      const t = prompt('Enter text');
      if (t && t.trim()) {
        const size = 14 + parseInt(widthRange.value,10) * 2;
        drawText(p.x, p.y, t, color.value, size);
        sendWhiteboardAction({ kind: 'text', x: p.x, y: p.y, text: t, color: color.value, size });
      }
      return;
    }
    startDraw(e);
  });
  board.addEventListener("mousemove", moveDraw);
  board.addEventListener("mouseup", endDraw);
  board.addEventListener("mouseleave", endDraw);
  board.addEventListener("touchstart", (e) => { e.preventDefault(); startDraw(e); }, {passive:false});
  board.addEventListener("touchmove", (e) => { e.preventDefault(); moveDraw(e); }, {passive:false});
  board.addEventListener("touchend", (e) => { e.preventDefault(); endDraw(e); }, {passive:false});

  // File share via data channel to all peers
  fileInput.onchange = async () => {
    const file = fileInput.files[0];
    if (!file) return;
    const CHUNK = 16 * 1024;
    const meta = JSON.stringify({ __fileMeta: true, name: file.name, size: file.size });

    for (const { dc } of peers.values()) {
      if (!dc || dc.readyState !== "open") continue;
      dc.send(meta);
      const reader = file.stream().getReader();
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        dc.send(value);
      }
      dc.send(JSON.stringify({ __fileEnd: true }));
    }
    fileInput.value = "";
  };

  // Auto-start camera for smoother UX (optional)
  try { await btnCam.onclick(); } catch {}

})();