import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, Video, VideoOff, MonitorUp, Camera, PhoneOff, Eye, Send, Loader2, Volume2, ArrowLeft, RotateCw, Maximize, Minimize, Maximize2, X, Reply, Trash2, Shield, ShieldCheck, ShieldOff, MessageSquareOff, MessageSquare, Ban, CornerDownRight, Circle, Square, Download } from "lucide-react";
import { C, alpha, DEFAULT_AVATAR_COLOR } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import SubjectTag from "./SubjectTag";
import { VisibilityIcon } from "./VisibilityPicker";
import { translate, translate as tr } from "../i18n";
import { goToPerson } from "../nav";

// STUN công khai của Google để hai máy khác mạng tìm được đường kết nối trực tiếp
const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];
const POLL_MS = 1000;
const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

function useElapsed(since) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const s = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
}

// ---------- Ghi hình (chủ live) ----------
// Ghi ngay trên trình duyệt của chủ live rồi tải file về máy — video không đi qua server.
// Không ghi thẳng camera: đổi camera ⇄ màn hình giữa chừng thì MediaRecorder không đổi nguồn được.
// Thay vào đó vẽ khung hình đang phát lên một canvas 1280×720 cố định và ghi canvas đó (+ tiếng mic).
// Nhịp vẽ do một Web Worker đếm (timer trong worker không bị trình duyệt làm chậm như ở tab nền).
const REC_W = 1280;
const REC_H = 720;
const REC_FPS = 30;
const pickRecordingType = () =>
  ["video/mp4;codecs=avc1.42E01E,mp4a.40.2", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"].find(
    (t) => window.MediaRecorder?.isTypeSupported?.(t)
  );
export const canRecordLive = () => typeof window !== "undefined" && !!window.MediaRecorder && !!HTMLCanvasElement.prototype.captureStream && !!pickRecordingType();

function startCanvasRecorder(videoEl, audioTracks) {
  const canvas = document.createElement("canvas");
  canvas.width = REC_W;
  canvas.height = REC_H;
  const ctx = canvas.getContext("2d");
  const draw = () => {
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, REC_W, REC_H);
    const w = videoEl.videoWidth;
    const h = videoEl.videoHeight;
    if (!w || !h) return;
    const scale = Math.min(REC_W / w, REC_H / h); // vừa khung, giữ tỉ lệ
    const dw = w * scale;
    const dh = h * scale;
    ctx.drawImage(videoEl, (REC_W - dw) / 2, (REC_H - dh) / 2, dw, dh);
  };
  const workerUrl = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Math.round(1000 / REC_FPS)});`], { type: "text/javascript" }));
  const ticker = new Worker(workerUrl);
  ticker.onmessage = draw;
  draw();

  const videoTrack = canvas.captureStream(REC_FPS).getVideoTracks()[0];
  const mimeType = pickRecordingType();
  const recorder = new MediaRecorder(new MediaStream([videoTrack, ...audioTracks]), { mimeType, videoBitsPerSecond: 2_000_000, audioBitsPerSecond: 128_000 });
  const chunks = [];
  recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
  recorder.start(1000); // cắt mỗi giây → lỡ trình duyệt lỗi cũng không mất hết
  const startedAt = Date.now();

  // Dừng → Promise<{ blob, ext, seconds }>
  const stop = () =>
    new Promise((resolve) => {
      const finish = () => {
        ticker.terminate();
        URL.revokeObjectURL(workerUrl);
        videoTrack.stop();
        resolve({ blob: new Blob(chunks, { type: mimeType.split(";")[0] }), ext: mimeType.startsWith("video/mp4") ? "mp4" : "webm", seconds: Math.round((Date.now() - startedAt) / 1000) });
      };
      if (recorder.state === "inactive") return finish();
      recorder.onstop = finish;
      recorder.stop();
    });
  return { stop, startedAt };
}

const fileSize = (bytes) => (bytes >= 1024 ** 3 ? `${(bytes / 1024 ** 3).toFixed(2)} GB` : `${Math.max(0.1, bytes / 1024 ** 2).toFixed(1)} MB`);
const clock = (s) => {
  const hh = Math.floor(s / 3600);
  const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return hh ? `${hh}:${mm}:${ss}` : `${mm}:${ss}`;
};
function saveFile(url, name) {
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

// Menu khi bấm vào một tin nhắn trong chat (vẽ bằng portal để không bị khung chat cuộn cắt mất)
function MessageMenu({ anchor, items, onClose }) {
  const box = useRef(null);
  const [pos, setPos] = useState(null);
  const W = 230;
  useLayoutEffect(() => {
    const r = anchor.getBoundingClientRect();
    const h = box.current?.offsetHeight || 200;
    const top = r.bottom + 4 + h > window.innerHeight - 8 ? Math.max(8, r.top - 4 - h) : r.bottom + 4;
    setPos({ top, left: Math.min(Math.max(8, r.left), window.innerWidth - W - 8) });
  }, [anchor]);
  return createPortal(
    <>
      <div className="fixed inset-0 z-[60]" onClick={onClose} />
      <div
        ref={box}
        role="menu"
        className="fixed z-[61] rounded-xl p-1"
        style={{ width: W, top: pos?.top ?? -9999, left: pos?.left ?? -9999, background: C.card, border: `1px solid ${C.line}`, boxShadow: "0 12px 32px rgba(28,37,65,0.18)" }}
      >
        {items.map((it, i) =>
          it === "-" ? (
            <div key={i} className="my-1 mx-2" style={{ borderTop: `1px solid ${C.line}` }} />
          ) : (
            <button
              key={it.label}
              onClick={() => {
                onClose();
                it.onClick();
              }}
              className="w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm rounded-lg hover:brightness-95"
              style={{ ...font, background: C.card, color: it.danger ? C.coral : C.ink }}
            >
              <it.icon size={15} /> {it.label}
            </button>
          )
        )}
      </div>
    </>,
    document.body
  );
}

// Danh sách kiểm duyệt viên / bị cấm bình luận / bị chặn, kèm nút gỡ
function ModPanel({ isHost, moderators, muted, banned, onAction, onClose }) {
  const Section = ({ title, list, empty, action, label, show = true }) =>
    show && (
      <div>
        <div className="text-[10.5px] font-semibold uppercase tracking-wide mb-1" style={{ ...mono, color: C.mute }}>
          {title} ({list.length})
        </div>
        {list.length ? (
          list.map((p) => (
            <div key={p.userId} className="flex items-center gap-2 py-1">
              <span className="flex-1 min-w-0 truncate text-sm" style={{ ...font, color: C.ink }}>{p.name}</span>
              <button onClick={() => onAction(action, p)} className="text-[11px] font-semibold px-2 py-0.5 rounded-full hover:opacity-80" style={{ ...font, background: C.paper, color: C.ink2, border: `1px solid ${C.line}` }}>
                {label}
              </button>
            </div>
          ))
        ) : (
          <div className="text-xs py-1" style={{ ...font, color: C.mute }}>{empty}</div>
        )}
      </div>
    );
  return (
    <div className="absolute inset-0 z-10 flex flex-col" style={{ background: C.card }}>
      <div className="px-4 py-2.5 flex items-center gap-2 text-sm font-semibold" style={{ ...font, color: C.ink, borderBottom: `1px solid ${C.line}` }}>
        <Shield size={15} /> <span className="flex-1">{tr("Kiểm duyệt")}</span>
        <button onClick={onClose} className="p-1 rounded-full hover:opacity-70" title={tr("Đóng")}><X size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        <div className="text-xs leading-relaxed" style={{ ...font, color: C.mute }}>
          {tr(isHost ? translate("Bấm vào một tin nhắn trong khung chat để xoá tin, cấm bình luận, chặn người gửi hay đặt họ làm kiểm duyệt viên.") : translate("Bấm vào một tin nhắn trong khung chat để xoá tin, cấm bình luận hoặc chặn người gửi."))}
        </div>
        <Section title={tr("Kiểm duyệt viên")} list={moderators} empty={tr("Chưa có ai.")} action="remove_mod" label={tr("Gỡ quyền")} show={isHost || moderators.length > 0} />
        <Section title={tr("Bị cấm bình luận")} list={muted} empty={tr("Không có ai.")} action="unmute" label={tr("Bỏ cấm")} />
        <Section title={tr("Bị chặn khỏi live")} list={banned} empty={tr("Không có ai.")} action="unban" label={tr("Bỏ chặn")} />
      </div>
    </div>
  );
}

/**
 * Phòng livestream.
 * - Người phát (isHost): giữ một RTCPeerConnection cho mỗi người xem. Khi có tín hiệu "join"
 *   thì tạo kết nối mới, gắn camera/màn hình vào rồi gửi offer.
 * - Người xem: chờ offer từ người phát, trả answer, nhận video qua ontrack.
 * Tín hiệu (offer/answer/ICE) đi qua BE bằng cách poll mỗi giây.
 */
// minimized: người dùng sang mục khác → thu nhỏ thành cửa sổ nổi ở góc, buổi live vẫn tiếp tục.
// Chỉ đổi class (không gỡ thẻ <video>) để hình không bị ngắt.
export default function LiveRoom({ stream: initialInfo, isHost, mediaStream, noMic = false, currentUser, onExit, minimized = false, onExpand }) {
  const [info, setInfo] = useState(initialInfo);
  const [status, setStatus] = useState("live");
  const [viewerCount, setViewerCount] = useState(initialInfo.viewerCount || 0);
  const [chat, setChat] = useState([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  // Kiểm duyệt: vai trò của mình, danh sách do BE gửi về mỗi lần poll
  const [myRole, setMyRole] = useState(isHost ? "host" : "viewer"); // host | mod | viewer
  const [iAmMuted, setIAmMuted] = useState(false);
  const [moderators, setModerators] = useState([]);
  const [mutedList, setMutedList] = useState([]);
  const [bannedList, setBannedList] = useState([]);
  const [replyTo, setReplyTo] = useState(null); // tin đang trả lời
  const [msgMenu, setMsgMenu] = useState(null); // { anchor, msg }
  const [showModPanel, setShowModPanel] = useState(false);
  const chatInputRef = useRef(null);
  const canModerate = myRole === "host" || myRole === "mod";

  // Ghi hình (chủ live)
  const recorderRef = useRef(null); // { stop, startedAt }
  const [recording, setRecording] = useState(false); // chủ live: đang ghi; người xem: chủ live đang ghi
  const [recSeconds, setRecSeconds] = useState(0);
  const [recFile, setRecFile] = useState(null); // { url, name, size, seconds, saved }
  useEffect(() => {
    if (!isHost || !recording) return;
    const t = setInterval(() => setRecSeconds(Math.round((Date.now() - recorderRef.current.startedAt) / 1000)), 1000);
    return () => clearInterval(t);
  }, [isHost, recording]);

  // Người phát
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  // Người xem
  const [connected, setConnected] = useState(false);
  const [failed, setFailed] = useState(false);
  const [muted, setMuted] = useState(true); // trình duyệt chặn tự phát tiếng → bắt đầu tắt tiếng

  const videoRef = useRef(null);
  const chatRef = useRef(null);
  // Người phát: viewerId → { pc, session, remoteSet, pendingIce }
  const peers = useRef(new Map());
  // Người xem: kết nối hiện tại tới người phát
  const pcRef = useRef(null);
  // Mỗi lần người xem vào phòng tạo một mã phiên mới; mọi tín hiệu đều mang mã này để bỏ qua
  // tín hiệu của lần vào trước (vd. React StrictMode chạy effect 2 lần → vào phòng 2 lần)
  const sessionRef = useRef(null);
  const pendingIce = useRef([]); // ICE tới trước offer (người xem)
  const firstJoin = useRef(null);
  const cursors = useRef({ signalAfter: null, chatAfter: null });
  const cameraTrack = useRef(null);
  const localStream = useRef(mediaStream);
  const mounted = useRef(false);

  const hostId = String(info.host?._id || info.host);
  const elapsed = useElapsed(info.startedAt);
  const signal = (to, type, data) => api.sendLiveSignal(info._id, { to, type, data }).catch(() => {});

  // ICE sinh ra ngay khi setLocalDescription, có thể gửi đi TRƯỚC cả offer/answer → bên kia nhận ICE
  // khi chưa có kết nối. Nên giữ ICE lại, gửi offer/answer xong mới gửi ICE.
  const iceSender = (to, session) => {
    let ready = false;
    const queue = [];
    const send = (c) => signal(to, "ice", { session, candidate: c.toJSON() });
    return {
      onCandidate: (e) => e.candidate && (ready ? send(e.candidate) : queue.push(e.candidate)),
      flush: () => {
        ready = true;
        queue.splice(0).forEach(send);
      },
    };
  };

  // ---------- Người phát ----------

  const closePeer = (viewerId) => {
    peers.current.get(viewerId)?.pc.close();
    peers.current.delete(viewerId);
  };

  const connectViewer = async (viewerId, session) => {
    closePeer(viewerId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { pc, session, remoteSet: false, pendingIce: [] };
    peers.current.set(viewerId, peer);
    localStream.current.getTracks().forEach((t) => pc.addTrack(t, localStream.current));
    const ice = iceSender(viewerId, session);
    pc.onicecandidate = ice.onCandidate;
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed" && peers.current.get(viewerId)?.pc === pc) closePeer(viewerId);
    };
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await signal(viewerId, "offer", { session, type: offer.type, sdp: offer.sdp });
    ice.flush();
  };

  const hostHandleAnswer = async (viewerId, data) => {
    const peer = peers.current.get(viewerId);
    if (!peer || peer.session !== data.session || peer.remoteSet) return; // answer của phiên cũ
    await peer.pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
    peer.remoteSet = true;
    for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  };

  const hostHandleIce = async (viewerId, data) => {
    const peer = peers.current.get(viewerId);
    if (!peer || peer.session !== data.session) return;
    if (peer.remoteSet) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
    else peer.pendingIce.push(data.candidate);
  };

  // Thay track video đang gửi cho mọi người xem (camera ⇄ màn hình) mà không cần kết nối lại
  const replaceVideoTrack = async (track) => {
    const old = localStream.current.getVideoTracks()[0];
    if (old) localStream.current.removeTrack(old);
    localStream.current.addTrack(track);
    for (const { pc } of peers.current.values()) {
      const sender = pc.getSenders().find((s) => s.track?.kind === "video");
      if (sender) await sender.replaceTrack(track);
    }
    if (videoRef.current) videoRef.current.srcObject = localStream.current;
  };

  const toggleScreen = async () => {
    try {
      if (!sharing) {
        const screen = await navigator.mediaDevices.getDisplayMedia({ video: true });
        const track = screen.getVideoTracks()[0];
        if (!cameraTrack.current) cameraTrack.current = localStream.current.getVideoTracks()[0] || null;
        track.onended = () => stopScreen(); // bấm "Dừng chia sẻ" của trình duyệt
        await replaceVideoTrack(track);
        setSharing(true);
      } else {
        await stopScreen();
      }
    } catch {
      // người dùng huỷ hộp thoại chọn màn hình
    }
  };

  const stopScreen = async () => {
    const screenTrack = localStream.current.getVideoTracks()[0];
    if (cameraTrack.current && cameraTrack.current.readyState === "live") {
      await replaceVideoTrack(cameraTrack.current);
    }
    screenTrack?.stop();
    setSharing(false);
  };

  const toggleTrack = (kind, on, set) => {
    localStream.current.getTracks().filter((t) => t.kind === kind).forEach((t) => (t.enabled = !on));
    set(!on);
  };

  // ---------- Người xem ----------

  const viewerHandleOffer = async (from, data) => {
    if (data.session !== sessionRef.current) return; // offer của lần vào phòng trước
    pcRef.current?.close();
    setConnected(false);
    setFailed(false);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pcRef.current = pc;
    pc.ontrack = (e) => {
      const video = videoRef.current;
      if (video && video.srcObject !== e.streams[0]) {
        video.srcObject = e.streams[0];
        video.play().catch(() => {});
      }
    };
    const ice = iceSender(from, data.session);
    pc.onicecandidate = ice.onCandidate;
    // Chỉ coi là đã kết nối khi đường truyền thông suốt (ontrack chạy từ trước khi có hình thật)
    pc.onconnectionstatechange = () => {
      if (pcRef.current !== pc) return;
      if (pc.connectionState === "connected") {
        setConnected(true);
        setFailed(false);
      }
      if (pc.connectionState === "failed") setFailed(true);
    };
    await pc.setRemoteDescription({ type: data.type, sdp: data.sdp });
    for (const c of pendingIce.current.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await signal(from, "answer", { session: data.session, type: answer.type, sdp: answer.sdp });
    ice.flush();
  };

  const viewerHandleIce = async (data) => {
    if (data.session !== sessionRef.current) return;
    const pc = pcRef.current;
    if (pc?.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
    else pendingIce.current.push(data.candidate); // ICE tới trước offer
  };

  // Vào phòng với một mã phiên mới; người phát sẽ gửi offer kèm đúng mã này
  const joinRoom = () => {
    sessionRef.current = Math.random().toString(36).slice(2);
    pendingIce.current = [];
    pcRef.current?.close();
    pcRef.current = null;
    setConnected(false);
    setFailed(false);
    return api.joinLive(info._id, sessionRef.current);
  };

  const rejoin = () => joinRoom().catch((err) => setError(err.message));

  // ---------- Xử lý tín hiệu & vòng poll ----------

  const handleSignal = async (s) => {
    const data = s.data || {};
    try {
      if (isHost) {
        if (s.type === "join") await connectViewer(s.from, data.session);
        else if (s.type === "leave") closePeer(s.from);
        else if (s.type === "answer") await hostHandleAnswer(s.from, data);
        else if (s.type === "ice") await hostHandleIce(s.from, data);
      } else if (s.from === hostId) {
        if (s.type === "offer") await viewerHandleOffer(s.from, data);
        else if (s.type === "ice") await viewerHandleIce(data);
      }
    } catch (err) {
      console.warn("Lỗi xử lý tín hiệu", s.type, err);
    }
  };

  useEffect(() => {
    // Mỗi lần effect chạy có cờ riêng: lần chạy cũ (bị React StrictMode gỡ thử) tự dừng vòng poll
    // của nó, không đè lên lần chạy mới.
    let active = true;
    mounted.current = true;
    let timer;

    const tick = async () => {
      if (!active) return;
      try {
        const res = await api.pollLive(info._id, cursors.current);
        if (!active) return;
        for (const s of res.signals) {
          await handleSignal(s);
          cursors.current.signalAfter = s._id;
        }
        if (res.chat.length) {
          setChat((c) => {
            const known = new Set(c.map((m) => m._id));
            return [...c, ...res.chat.filter((m) => !known.has(m._id))];
          });
          cursors.current.chatAfter = res.chat[res.chat.length - 1].createdAt;
        }
        if (res.removed?.length) {
          const gone = new Set(res.removed);
          setChat((c) => (c.some((m) => gone.has(m._id)) ? c.filter((m) => !gone.has(m._id)) : c));
        }
        if (res.me) {
          setMyRole(res.me.role);
          setIAmMuted(res.me.muted);
        }
        if (!isHost) setRecording(!!res.recording);
        setModerators(res.moderators || []);
        setMutedList(res.muted || []);
        setBannedList(res.banned || []);
        setViewerCount(res.viewerCount);
        // Người xem rời đi mà không kịp báo (đóng tab) → đóng kết nối thừa
        if (isHost && res.viewers) {
          for (const id of peers.current.keys()) if (!res.viewers.includes(id)) closePeer(id);
        }
        if (res.status === "ended") {
          setStatus("ended");
          return; // dừng poll
        }
      } catch (err) {
        if (err.status === 404) {
          setStatus("ended");
          return;
        }
        if (err.data?.code === "LIVE_BANNED") {
          pcRef.current?.close();
          setStatus("banned");
          return;
        }
      }
      if (active) timer = setTimeout(tick, POLL_MS);
    };

    (async () => {
      if (isHost) {
        if (videoRef.current) videoRef.current.srcObject = mediaStream;
        cameraTrack.current = mediaStream.getVideoTracks()[0] || null;
      } else {
        try {
          // Ref giữ nguyên qua lần gỡ/gắn lại của StrictMode → chỉ vào phòng đúng 1 lần
          if (!firstJoin.current) firstJoin.current = joinRoom();
          const joined = await firstJoin.current;
          if (!active) return;
          setInfo((i) => ({ ...i, ...joined, host: i.host }));
        } catch (err) {
          if (!active) return;
          setError(err.message);
          if (err.status === 410) setStatus("ended");
          if (err.data?.code === "LIVE_BANNED") setStatus("banned");
          return;
        }
      }
      tick();
    })();

    return () => {
      active = false;
      mounted.current = false;
      clearTimeout(timer);
      // Ở chế độ dev, React StrictMode gỡ rồi gắn lại component ngay lập tức. Đợi một nhịp:
      // nếu đã được gắn lại thì không làm gì; chỉ khi rời phòng thật mới tắt camera/kết thúc live.
      setTimeout(() => {
        if (mounted.current) return;
        if (isHost) {
          // Đang ghi mà rời phòng → chốt bản ghi và tải về luôn, không để mất
          if (recorderRef.current) {
            const rec = recorderRef.current;
            recorderRef.current = null;
            rec.stop().then(({ blob, ext }) => saveFile(URL.createObjectURL(blob), recordingName(ext)));
          }
          // Rời phòng = kết thúc buổi live (sang mục khác thì phòng chỉ thu nhỏ, không bị gỡ)
          api.endLive(info._id).catch(() => {});
          for (const id of [...peers.current.keys()]) closePeer(id);
          localStream.current?.getTracks().forEach((t) => t.stop());
          cameraTrack.current?.stop();
        } else {
          pcRef.current?.close();
          api.leaveLive(info._id).catch(() => {});
        }
      }, 0);
    };
  }, [info._id]);

  useEffect(() => {
    chatRef.current?.scrollTo({ top: chatRef.current.scrollHeight });
  }, [chat]);

  const recordingName = (ext) => {
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
    const title = (info.title || "live").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 50);
    return `GocHoc-${title || "live"}-${stamp}.${ext}`;
  };

  const startRecording = () => {
    if (!videoRef.current || recorderRef.current) return;
    if (recFile && !recFile.saved && !confirm(tr("Bản ghi trước chưa được tải về. Ghi mới sẽ bỏ bản ghi đó, tiếp tục?"))) return;
    try {
      if (recFile) URL.revokeObjectURL(recFile.url);
      setRecFile(null);
      recorderRef.current = startCanvasRecorder(videoRef.current, localStream.current.getAudioTracks());
      setRecSeconds(0);
      setRecording(true);
      api.setLiveRecording(info._id, true).catch(() => {});
    } catch (err) {
      recorderRef.current = null;
      setError(tr("Không bắt đầu ghi hình được: {e}", { e: err.message }));
    }
  };

  // Dừng ghi → giữ file trong bộ nhớ trình duyệt để chủ live bấm tải về
  const stopRecording = async () => {
    const rec = recorderRef.current;
    if (!rec) return null;
    recorderRef.current = null;
    setRecording(false);
    api.setLiveRecording(info._id, false).catch(() => {});
    const { blob, ext, seconds } = await rec.stop();
    const file = { url: URL.createObjectURL(blob), name: recordingName(ext), size: blob.size, seconds, saved: false };
    setRecFile(file);
    return file;
  };

  const downloadRecording = (file = recFile) => {
    if (!file) return;
    saveFile(file.url, file.name);
    setRecFile((f) => (f && f.url === file.url ? { ...f, saved: true } : f));
  };

  const discardRecording = () => {
    if (!recFile) return;
    if (!recFile.saved && !confirm(tr("Bỏ bản ghi này? Bản ghi chưa được tải về sẽ mất."))) return;
    URL.revokeObjectURL(recFile.url);
    setRecFile(null);
  };

  // Người phát rời phòng = kết thúc buổi live. Đang ghi / có bản ghi chưa tải → tự tải về trước khi rời.
  const endLive = async () => {
    const pending = recording || (recFile && !recFile.saved);
    if (!confirm(tr(pending ? translate("Kết thúc buổi phát trực tiếp? Bản ghi hình sẽ được tải về máy.") : translate("Kết thúc buổi phát trực tiếp?")))) return;
    const file = recording ? await stopRecording() : recFile;
    if (file && !file.saved) downloadRecording(file);
    await api.endLive(info._id).catch(() => {});
    onExit();
  };

  const sendChat = async (e) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft("");
    const reply = replyTo;
    setReplyTo(null);
    try {
      const msg = await api.sendLiveChat(info._id, text, reply?._id);
      setChat((c) => (c.some((m) => m._id === msg._id) ? c : [...c, msg]));
    } catch (err) {
      setError(err.message);
      if (err.data?.code === "LIVE_MUTED") setIAmMuted(true);
    }
  };

  const moderate = async (action, target, extra = {}) => {
    setError("");
    try {
      await api.moderateLive(info._id, { action, userId: target.userId, ...extra });
      if (action === "delete_message") setChat((c) => c.filter((m) => m._id !== extra.messageId));
      if (action === "ban" && extra.purge) setChat((c) => c.filter((m) => String(m.userId) !== String(target.userId)));
      // Cập nhật ngay, lần poll sau BE gửi danh sách chuẩn
      const person = { userId: String(target.userId), name: target.name };
      const without = (list) => list.filter((p) => p.userId !== person.userId);
      if (action === "add_mod") setModerators((l) => [...without(l), person]);
      if (action === "remove_mod") setModerators(without);
      if (action === "mute") setMutedList((l) => [...without(l), person]);
      if (action === "unmute") setMutedList(without);
      if (action === "ban") setBannedList((l) => [...without(l), person]);
      if (action === "unban") setBannedList(without);
    } catch (err) {
      setError(err.message);
    }
  };

  const isModUser = (id) => moderators.some((p) => p.userId === String(id));
  const isMutedUser = (id) => mutedList.some((p) => p.userId === String(id));

  // Các mục trong menu khi bấm vào một tin nhắn
  const menuItems = (m) => {
    const uid = String(m.userId);
    const mine = uid === String(currentUser?.id);
    const target = { userId: uid, name: m.name };
    const items = [];
    if (!mine && status === "live" && !iAmMuted)
      items.push({
        icon: Reply,
        label: tr("Trả lời @{name}", { name: m.name }),
        onClick: () => {
          setReplyTo(m);
          setTimeout(() => chatInputRef.current?.focus(), 0);
        },
      });
    // Kiểm duyệt viên không xử lý được chủ live / kiểm duyệt viên khác
    const canActOn = !mine && uid !== hostId && (myRole === "host" || (myRole === "mod" && !isModUser(uid)));
    if (mine || canActOn) {
      if (items.length) items.push("-");
      items.push({ icon: Trash2, label: tr("Xoá tin nhắn"), onClick: () => moderate("delete_message", target, { messageId: m._id }) });
    }
    if (canActOn) {
      items.push(
        isMutedUser(uid)
          ? { icon: MessageSquare, label: tr("Bỏ cấm bình luận"), onClick: () => moderate("unmute", target) }
          : { icon: MessageSquareOff, label: tr("Cấm bình luận"), onClick: () => moderate("mute", target) }
      );
      items.push({
        icon: Ban,
        label: tr("Chặn khỏi buổi live"),
        danger: true,
        onClick: () => {
          if (!confirm(tr("Chặn {name} khỏi buổi live? Họ sẽ không xem và không bình luận được nữa, các tin của họ cũng bị xoá.", { name: m.name }))) return;
          moderate("ban", target, { purge: true });
        },
      });
      if (myRole === "host") {
        items.push("-");
        items.push(
          isModUser(uid)
            ? { icon: ShieldOff, label: tr("Gỡ quyền kiểm duyệt"), onClick: () => moderate("remove_mod", target) }
            : { icon: ShieldCheck, label: tr("Đặt làm kiểm duyệt viên"), onClick: () => moderate("add_mod", target) }
        );
      }
    }
    if (myRole === "mod" && mine) {
      items.push({ icon: ShieldOff, label: tr("Thôi làm kiểm duyệt viên"), onClick: () => moderate("remove_mod", target) });
    }
    return items;
  };

  // Xem toàn màn hình (khung video kèm các nút điều khiển)
  const stageRef = useRef(null);
  const [fullscreen, setFullscreen] = useState(false);
  useEffect(() => {
    const onChange = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else stageRef.current?.requestFullscreen?.().catch(() => {});
  };

  const host = info.host || {};
  const controlBtn = (active, onClick, OnIcon, OffIcon, title, danger) => (
    <button
      onClick={onClick}
      title={title}
      className="w-10 h-10 rounded-full flex items-center justify-center hover:opacity-85"
      style={{ background: danger ? C.coral : active ? "rgba(255,255,255,0.18)" : "rgba(228,87,46,0.85)", color: "#fff" }}
    >
      {active ? <OnIcon size={18} /> : <OffIcon size={18} />}
    </button>
  );

  const closeMini = () => (isHost && status === "live" ? endLive() : onExit());

  return (
    <div
      className={minimized ? "fixed z-40 right-4 md:right-[88px] bottom-20 md:bottom-4 w-72 sm:w-80 rounded-2xl" : "space-y-3"}
      style={minimized ? { boxShadow: "0 12px 32px rgba(28,37,65,0.35)" } : undefined}
    >
      <button
        onClick={isHost && status === "live" ? endLive : onExit}
        className={`${minimized ? "hidden" : "flex"} items-center gap-1.5 text-xs font-medium hover:opacity-70`}
        style={{ ...mono, color: C.mute }}
      >
        <ArrowLeft size={14} /> {tr(isHost && status === "live" ? translate("Kết thúc và quay lại") : translate("Quay lại danh sách"))}
      </button>

      <div className={`rounded-2xl overflow-hidden flex flex-col ${minimized ? "" : "lg:flex-row"}`} style={{ background: C.card, border: `1px solid ${C.line}` }}>
        {/* Video */}
        <div className="flex-1 min-w-0">
          <div ref={stageRef} className={`relative bg-black ${fullscreen ? "w-full h-full" : "aspect-video"}`}>
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={isHost || muted}
              className="w-full h-full object-contain"
              style={isHost && !sharing ? { transform: "scaleX(-1)" } : undefined}
            />

            <div className="absolute top-3 left-3 flex items-center gap-2">
              <span
                className="flex items-center gap-1.5 text-[11px] font-bold px-2 py-1 rounded-md"
                style={{ ...font, background: status === "live" ? C.coral : "rgba(0,0,0,0.6)", color: "#fff" }}
              >
                {status === "live" && <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />}
                {status === "live" ? `LIVE · ${elapsed}` : tr("ĐÃ KẾT THÚC")}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md" style={{ ...font, background: "rgba(0,0,0,0.6)", color: "#fff" }}>
                <Eye size={12} /> {viewerCount}
              </span>
              {recording && status === "live" && (
                <span
                  className="flex items-center gap-1.5 text-[11px] font-bold px-2 py-1 rounded-md"
                  style={{ ...font, background: "rgba(0,0,0,0.6)", color: "#fff" }}
                  title={tr(isHost ? translate("Đang ghi hình — file lưu trên máy bạn") : translate("Chủ live đang ghi hình buổi phát này"))}
                >
                  <span className="w-2 h-2 rounded-full animate-pulse" style={{ background: "#ff3b30" }} />
                  {isHost ? `REC ${clock(recSeconds)}` : tr("Đang ghi hình")}
                </span>
              )}
            </div>
            {document.fullscreenEnabled && !minimized && (
              <button
                onClick={toggleFullscreen}
                title={tr(fullscreen ? translate("Thoát toàn màn hình") : translate("Toàn màn hình"))}
                className="absolute top-3 right-3 w-8 h-8 rounded-md flex items-center justify-center hover:opacity-85"
                style={{ background: "rgba(0,0,0,0.6)", color: "#fff" }}
              >
                {fullscreen ? <Minimize size={16} /> : <Maximize size={16} />}
              </button>
            )}

            {/* Trạng thái phía người xem */}
            {!isHost && status === "live" && !connected && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm" style={{ ...font, color: "#fff" }}>
                {failed ? (
                  <>
                    {tr("Không kết nối được tới người phát.")}
                    <button onClick={rejoin} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: "rgba(255,255,255,0.2)" }}>
                      <RotateCw size={14} /> {tr("Thử lại")}
                    </button>
                  </>
                ) : (
                  <>
                    <Loader2 className="animate-spin" size={26} /> {tr("Đang kết nối...")}
                  </>
                )}
              </div>
            )}
            {!isHost && connected && muted && status === "live" && (
              <button
                onClick={() => setMuted(false)}
                className="absolute bottom-3 left-3 flex items-center gap-1.5 text-xs font-semibold px-3 py-1.5 rounded-full"
                style={{ ...font, background: "rgba(0,0,0,0.65)", color: "#fff" }}
              >
                <Volume2 size={14} /> {tr("Bấm để bật tiếng")}
              </button>
            )}
            {(status === "ended" || status === "banned") && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-center px-6" style={{ ...font, color: "#fff", background: "rgba(0,0,0,0.75)" }}>
                {tr(status === "banned" ? translate("Bạn đã bị chặn khỏi buổi phát trực tiếp này.") : translate("Buổi phát trực tiếp đã kết thúc."))}
              </div>
            )}

            {/* Nút điều khiển của người phát */}
            {isHost && status === "live" && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-2 py-1.5 rounded-full" style={{ background: "rgba(0,0,0,0.55)" }}>
                {!noMic && controlBtn(micOn, () => toggleTrack("audio", micOn, setMicOn), Mic, MicOff, tr(micOn ? translate("Tắt mic") : translate("Bật mic")))}
                {controlBtn(camOn, () => toggleTrack("video", camOn, setCamOn), Video, VideoOff, tr(camOn ? translate("Tắt hình") : translate("Bật hình")))}
                {navigator.mediaDevices?.getDisplayMedia &&
                  controlBtn(true, toggleScreen, sharing ? Camera : MonitorUp, MonitorUp, tr(sharing ? translate("Quay lại camera") : translate("Chia sẻ màn hình")))}
                {canRecordLive() && (
                  <button
                    onClick={recording ? stopRecording : startRecording}
                    title={tr(recording ? translate("Dừng ghi hình") : translate("Ghi hình buổi live (lưu về máy bạn)"))}
                    className="w-10 h-10 rounded-full flex items-center justify-center hover:opacity-85"
                    style={{ background: recording ? "#fff" : "rgba(255,255,255,0.18)", color: recording ? "#ff3b30" : "#fff" }}
                  >
                    {recording ? <Square size={15} fill="#ff3b30" /> : <Circle size={17} fill="#ff3b30" color="#ff3b30" />}
                  </button>
                )}
                {controlBtn(true, endLive, PhoneOff, PhoneOff, tr("Kết thúc"), true)}
              </div>
            )}
          </div>

          {/* Thanh dưới cửa sổ thu nhỏ */}
          {minimized && (
            <div className="flex items-center gap-2 pl-3 pr-1.5 py-1.5">
              <div className="flex-1 min-w-0 text-xs font-semibold truncate" style={{ ...font, color: C.ink }} title={info.title}>
                {isHost ? tr("Bạn đang phát: ") : ""}{info.title}
              </div>
              <button onClick={onExpand} title={tr("Mở lại phòng live")} className="w-7 h-7 rounded-full flex items-center justify-center hover:opacity-70" style={{ color: C.ink }}>
                <Maximize2 size={15} />
              </button>
              <button onClick={closeMini} title={tr(isHost && status === "live" ? translate("Kết thúc buổi live") : translate("Đóng"))} className="w-7 h-7 rounded-full flex items-center justify-center hover:opacity-70" style={{ color: C.coral }}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className={`p-4 items-start gap-3 ${minimized ? "hidden" : "flex"}`}>
            <button type="button" onClick={() => goToPerson(host)} className="shrink-0 hover:opacity-80">
              <Avatar label={host.name || "?"} size={40} color={host.avatarColor && host.avatarColor !== DEFAULT_AVATAR_COLOR ? host.avatarColor : C.mustard} src={host.avatarUrl} />
            </button>
            <div className="min-w-0">
              <div className="font-semibold leading-snug" style={{ fontFamily: "'Fraunces', serif", color: C.ink }}>{info.title}</div>
              <div className="flex items-center gap-1.5 flex-wrap text-xs mt-0.5" style={{ ...font, color: C.mute }}>
                <button type="button" onClick={() => goToPerson(host)} className="hover:underline">{host.name}</button> <RoleBadge role={host.role} /> · <VisibilityIcon value={info.visibility} />
                {info.subject && <SubjectTag name={info.subject} />}
              </div>
            </div>
          </div>
          {isHost && recFile && !minimized && (
            <div className="mx-4 mb-3 flex flex-wrap items-center gap-2 text-xs px-3 py-2 rounded-lg" style={{ ...font, background: C.paper, border: `1px solid ${C.line}`, color: C.ink2 }}>
              <span className="w-2 h-2 rounded-full shrink-0" style={{ background: recFile.saved ? C.green : "#ff3b30" }} />
              <span className="flex-1 min-w-0">
                <b style={{ color: C.ink }}>{tr("Bản ghi {t}", { t: clock(recFile.seconds) })}</b> · {fileSize(recFile.size)}
                {" · "}{tr(recFile.saved ? translate("đã tải về") : translate("chưa tải về"))}
              </span>
              <button onClick={() => downloadRecording()} className="flex items-center gap-1.5 font-semibold px-3 py-1.5 rounded-full hover:opacity-90" style={{ background: C.ink, color: C.paper }}>
                <Download size={13} /> {tr("Tải về")}
              </button>
              <button onClick={discardRecording} className="px-2 py-1.5 rounded-full hover:opacity-70" style={{ color: C.mute }}>
                {tr("Bỏ@@recording")}
              </button>
            </div>
          )}
          {isHost && noMic && status === "live" && !minimized && (
            <div className="mx-4 mb-3 flex items-center gap-2 text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.mustard, "1c")}`, color: C.ink2 }}>
              <MicOff size={14} color={C.mustardDeep} className="shrink-0" />
              {tr("Không tìm thấy micro nên buổi live đang phát hình không có tiếng. Cắm tai nghe có mic rồi phát lại nếu cần nói.")}
            </div>
          )}
          {error && !minimized && <div className="px-4 pb-3 text-xs" style={{ ...font, color: C.coral }}>{error}</div>}
        </div>

        {/* Chat */}
        <div className={`lg:w-80 shrink-0 relative h-80 lg:h-auto ${minimized ? "hidden" : ""}`} style={{ borderLeft: `1px solid ${C.line}`, borderTop: `1px solid ${C.line}` }}>
        <div className="flex flex-col h-full lg:absolute lg:inset-0">
          <div className="px-4 py-2.5 flex items-center gap-2 text-sm font-semibold" style={{ ...font, color: C.ink, borderBottom: `1px solid ${C.line}` }}>
            <span className="flex-1">{tr("Trò chuyện trực tiếp")}</span>
            {myRole === "mod" && (
              <span className="flex items-center gap-1 text-[10.5px] font-semibold px-1.5 py-0.5 rounded" style={{ background: alpha(C.green, "1c"), color: C.greenDeep }}>
                <ShieldCheck size={11} /> {tr("Kiểm duyệt viên@@badge")}
              </span>
            )}
            {canModerate && (
              <button onClick={() => setShowModPanel(true)} className="p-1.5 rounded-full hover:bg-black/5 relative" title={tr("Kiểm duyệt")} style={{ color: C.ink2 }}>
                <Shield size={16} />
                {mutedList.length + bannedList.length > 0 && <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 rounded-full" style={{ background: C.coral }} />}
              </button>
            )}
          </div>
          {showModPanel && canModerate && (
            <ModPanel
              isHost={myRole === "host"}
              moderators={moderators}
              muted={mutedList}
              banned={bannedList}
              onAction={(action, p) => moderate(action, p)}
              onClose={() => setShowModPanel(false)}
            />
          )}
          <div ref={chatRef} className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
            {chat.length ? (
              chat.map((m) => {
                const uid = String(m.userId);
                const fromHost = uid === hostId;
                const fromMod = !fromHost && isModUser(uid);
                const mentionsMe = m.replyTo && String(m.replyTo.userId) === String(currentUser?.id);
                return (
                  <button
                    key={m._id}
                    type="button"
                    onClick={(e) => status === "live" && menuItems(m).length > 0 && setMsgMenu({ anchor: e.currentTarget, msg: m })}
                    className="w-full text-left text-sm leading-snug break-words px-2 py-1 rounded-lg hover:bg-black/5"
                    style={{ ...font, background: mentionsMe ? alpha(C.mustard, "1f") : undefined }}
                    title={status === "live" ? tr("Bấm để trả lời hoặc quản lý tin nhắn") : undefined}
                  >
                    {m.replyTo && (
                      <span className="flex items-center gap-1 text-[11px] truncate mb-0.5" style={{ color: C.mute }}>
                        <CornerDownRight size={11} className="shrink-0" /> {m.replyTo.name}: {m.replyTo.text}
                      </span>
                    )}
                    <span className="font-semibold" style={{ color: fromHost ? C.coral : fromMod ? C.greenDeep : C.ink }}>
                      {m.name}
                    </span>{" "}
                    {fromHost && <span className="text-[10px] font-bold px-1 py-px rounded" style={{ background: C.coral, color: "#fff" }}>{tr("Chủ live")}</span>}
                    {fromMod && <ShieldCheck size={12} className="inline -mt-0.5" color={C.greenDeep} aria-label={tr("Kiểm duyệt viên@@badge")} />}{" "}
                    <RoleBadge role={m.role} />{" "}
                    {m.replyTo && <span className="font-semibold" style={{ color: C.greenDeep }}>@{m.replyTo.name} </span>}
                    <span style={{ color: C.ink2 }}>{m.text}</span>
                  </button>
                );
              })
            ) : (
              <div className="text-xs text-center mt-6" style={{ ...font, color: C.mute }}>{tr("Chưa có tin nhắn nào. Hãy chào mọi người!")}</div>
            )}
          </div>
          {replyTo && (
            <div className="px-3 pt-2 flex items-center gap-2 text-xs" style={{ ...font, color: C.ink2, borderTop: `1px solid ${C.line}` }}>
              <Reply size={13} className="shrink-0" />
              <span className="flex-1 min-w-0 truncate">
                {tr("Trả lời")} <b style={{ color: C.greenDeep }}>@{replyTo.name}</b>: {replyTo.text}
              </span>
              <button onClick={() => setReplyTo(null)} className="p-0.5 hover:opacity-70" title={tr("Huỷ trả lời")}><X size={14} /></button>
            </div>
          )}
          <form onSubmit={sendChat} className="p-2 flex items-center gap-2" style={replyTo ? undefined : { borderTop: `1px solid ${C.line}` }}>
            <input
              ref={chatInputRef}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setReplyTo(null)}
              maxLength={300}
              disabled={status !== "live" || iAmMuted}
              placeholder={status === "banned" ? tr("Bạn đã bị chặn") : status !== "live" ? tr("Buổi live đã kết thúc") : iAmMuted ? tr("Bạn đã bị cấm bình luận trong buổi live này") : replyTo ? tr("Trả lời @{name}...", { name: replyTo.name }) : tr("Nhắn gì đó...")}
              className="flex-1 px-3 py-2 rounded-full text-sm outline-none disabled:opacity-60"
              style={{ ...font, background: C.paper, color: C.ink }}
            />
            <button
              type="submit"
              disabled={!draft.trim() || status !== "live" || iAmMuted}
              className="w-9 h-9 rounded-full flex items-center justify-center disabled:opacity-40"
              style={{ background: C.ink, color: C.paper }}
            >
              <Send size={15} />
            </button>
          </form>
        </div>
        </div>
      </div>
      {msgMenu && <MessageMenu anchor={msgMenu.anchor} items={menuItems(msgMenu.msg)} onClose={() => setMsgMenu(null)} />}
    </div>
  );
}
