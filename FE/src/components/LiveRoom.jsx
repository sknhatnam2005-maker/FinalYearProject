import React, { useState, useEffect, useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";
import { Mic, MicOff, Video, VideoOff, MonitorUp, Camera, PhoneOff, Eye, Send, Loader2, Volume2, ArrowLeft, RotateCw, Maximize, Minimize, Maximize2, X, Reply, Trash2, Shield, ShieldCheck, ShieldOff, MessageSquareOff, MessageSquare, Ban, CornerDownRight } from "lucide-react";
import { C, alpha, DEFAULT_AVATAR_COLOR } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";
import RoleBadge from "./RoleBadge";
import SubjectTag from "./SubjectTag";
import { VisibilityIcon } from "./VisibilityPicker";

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
        <Shield size={15} /> <span className="flex-1">Kiểm duyệt</span>
        <button onClick={onClose} className="p-1 rounded-full hover:opacity-70" title="Đóng"><X size={16} /></button>
      </div>
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-4">
        <div className="text-xs leading-relaxed" style={{ ...font, color: C.mute }}>
          Bấm vào một tin nhắn trong khung chat để xoá tin, cấm bình luận hoặc chặn người gửi{isHost ? ", hay đặt họ làm kiểm duyệt viên" : ""}.
        </div>
        <Section title="Kiểm duyệt viên" list={moderators} empty="Chưa có ai." action="remove_mod" label="Gỡ quyền" show={isHost || moderators.length > 0} />
        <Section title="Bị cấm bình luận" list={muted} empty="Không có ai." action="unmute" label="Bỏ cấm" />
        <Section title="Bị chặn khỏi live" list={banned} empty="Không có ai." action="unban" label="Bỏ chặn" />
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

  // Người phát rời phòng = kết thúc buổi live
  const endLive = async () => {
    if (!confirm("Kết thúc buổi phát trực tiếp?")) return;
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
        label: `Trả lời @${m.name}`,
        onClick: () => {
          setReplyTo(m);
          setTimeout(() => chatInputRef.current?.focus(), 0);
        },
      });
    // Kiểm duyệt viên không xử lý được chủ live / kiểm duyệt viên khác
    const canActOn = !mine && uid !== hostId && (myRole === "host" || (myRole === "mod" && !isModUser(uid)));
    if (mine || canActOn) {
      if (items.length) items.push("-");
      items.push({ icon: Trash2, label: "Xoá tin nhắn", onClick: () => moderate("delete_message", target, { messageId: m._id }) });
    }
    if (canActOn) {
      items.push(
        isMutedUser(uid)
          ? { icon: MessageSquare, label: "Bỏ cấm bình luận", onClick: () => moderate("unmute", target) }
          : { icon: MessageSquareOff, label: "Cấm bình luận", onClick: () => moderate("mute", target) }
      );
      items.push({
        icon: Ban,
        label: "Chặn khỏi buổi live",
        danger: true,
        onClick: () => {
          if (!confirm(`Chặn ${m.name} khỏi buổi live? Họ sẽ không xem và không bình luận được nữa, các tin của họ cũng bị xoá.`)) return;
          moderate("ban", target, { purge: true });
        },
      });
      if (myRole === "host") {
        items.push("-");
        items.push(
          isModUser(uid)
            ? { icon: ShieldOff, label: "Gỡ quyền kiểm duyệt", onClick: () => moderate("remove_mod", target) }
            : { icon: ShieldCheck, label: "Đặt làm kiểm duyệt viên", onClick: () => moderate("add_mod", target) }
        );
      }
    }
    if (myRole === "mod" && mine) {
      items.push({ icon: ShieldOff, label: "Thôi làm kiểm duyệt viên", onClick: () => moderate("remove_mod", target) });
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
        <ArrowLeft size={14} /> {isHost && status === "live" ? "Kết thúc và quay lại" : "Quay lại danh sách"}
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
                {status === "live" ? `LIVE · ${elapsed}` : "ĐÃ KẾT THÚC"}
              </span>
              <span className="flex items-center gap-1 text-[11px] font-semibold px-2 py-1 rounded-md" style={{ ...font, background: "rgba(0,0,0,0.6)", color: "#fff" }}>
                <Eye size={12} /> {viewerCount}
              </span>
            </div>
            {document.fullscreenEnabled && !minimized && (
              <button
                onClick={toggleFullscreen}
                title={fullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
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
                    Không kết nối được tới người phát.
                    <button onClick={rejoin} className="flex items-center gap-1.5 px-3 py-1.5 rounded-full" style={{ background: "rgba(255,255,255,0.2)" }}>
                      <RotateCw size={14} /> Thử lại
                    </button>
                  </>
                ) : (
                  <>
                    <Loader2 className="animate-spin" size={26} /> Đang kết nối...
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
                <Volume2 size={14} /> Bấm để bật tiếng
              </button>
            )}
            {(status === "ended" || status === "banned") && (
              <div className="absolute inset-0 flex items-center justify-center text-sm text-center px-6" style={{ ...font, color: "#fff", background: "rgba(0,0,0,0.75)" }}>
                {status === "banned" ? "Bạn đã bị chặn khỏi buổi phát trực tiếp này." : "Buổi phát trực tiếp đã kết thúc."}
              </div>
            )}

            {/* Nút điều khiển của người phát */}
            {isHost && status === "live" && (
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2 px-2 py-1.5 rounded-full" style={{ background: "rgba(0,0,0,0.55)" }}>
                {!noMic && controlBtn(micOn, () => toggleTrack("audio", micOn, setMicOn), Mic, MicOff, micOn ? "Tắt mic" : "Bật mic")}
                {controlBtn(camOn, () => toggleTrack("video", camOn, setCamOn), Video, VideoOff, camOn ? "Tắt hình" : "Bật hình")}
                {navigator.mediaDevices?.getDisplayMedia &&
                  controlBtn(true, toggleScreen, sharing ? Camera : MonitorUp, MonitorUp, sharing ? "Quay lại camera" : "Chia sẻ màn hình")}
                {controlBtn(true, endLive, PhoneOff, PhoneOff, "Kết thúc", true)}
              </div>
            )}
          </div>

          {/* Thanh dưới cửa sổ thu nhỏ */}
          {minimized && (
            <div className="flex items-center gap-2 pl-3 pr-1.5 py-1.5">
              <div className="flex-1 min-w-0 text-xs font-semibold truncate" style={{ ...font, color: C.ink }} title={info.title}>
                {isHost ? "Bạn đang phát: " : ""}{info.title}
              </div>
              <button onClick={onExpand} title="Mở lại phòng live" className="w-7 h-7 rounded-full flex items-center justify-center hover:opacity-70" style={{ color: C.ink }}>
                <Maximize2 size={15} />
              </button>
              <button onClick={closeMini} title={isHost && status === "live" ? "Kết thúc buổi live" : "Đóng"} className="w-7 h-7 rounded-full flex items-center justify-center hover:opacity-70" style={{ color: C.coral }}>
                <X size={16} />
              </button>
            </div>
          )}
          <div className={`p-4 items-start gap-3 ${minimized ? "hidden" : "flex"}`}>
            <Avatar label={host.name || "?"} size={40} color={host.avatarColor && host.avatarColor !== DEFAULT_AVATAR_COLOR ? host.avatarColor : C.mustard} src={host.avatarUrl} />
            <div className="min-w-0">
              <div className="font-semibold leading-snug" style={{ fontFamily: "'Fraunces', serif", color: C.ink }}>{info.title}</div>
              <div className="flex items-center gap-1.5 flex-wrap text-xs mt-0.5" style={{ ...font, color: C.mute }}>
                {host.name} <RoleBadge role={host.role} /> · <VisibilityIcon value={info.visibility} />
                {info.subject && <SubjectTag name={info.subject} />}
              </div>
            </div>
          </div>
          {isHost && noMic && status === "live" && !minimized && (
            <div className="mx-4 mb-3 flex items-center gap-2 text-xs px-3 py-2 rounded-lg" style={{ ...font, background: `${alpha(C.mustard, "1c")}`, color: C.ink2 }}>
              <MicOff size={14} color={C.mustardDeep} className="shrink-0" />
              Không tìm thấy micro nên buổi live đang phát hình không có tiếng. Cắm tai nghe có mic rồi phát lại nếu cần nói.
            </div>
          )}
          {error && !minimized && <div className="px-4 pb-3 text-xs" style={{ ...font, color: C.coral }}>{error}</div>}
        </div>

        {/* Chat */}
        <div className={`lg:w-80 shrink-0 relative h-80 lg:h-auto ${minimized ? "hidden" : ""}`} style={{ borderLeft: `1px solid ${C.line}`, borderTop: `1px solid ${C.line}` }}>
        <div className="flex flex-col h-full lg:absolute lg:inset-0">
          <div className="px-4 py-2.5 flex items-center gap-2 text-sm font-semibold" style={{ ...font, color: C.ink, borderBottom: `1px solid ${C.line}` }}>
            <span className="flex-1">Trò chuyện trực tiếp</span>
            {myRole === "mod" && (
              <span className="flex items-center gap-1 text-[10.5px] font-semibold px-1.5 py-0.5 rounded" style={{ background: alpha(C.green, "1c"), color: C.greenDeep }}>
                <ShieldCheck size={11} /> Kiểm duyệt viên
              </span>
            )}
            {canModerate && (
              <button onClick={() => setShowModPanel(true)} className="p-1.5 rounded-full hover:bg-black/5 relative" title="Kiểm duyệt" style={{ color: C.ink2 }}>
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
                    title={status === "live" ? "Bấm để trả lời hoặc quản lý tin nhắn" : undefined}
                  >
                    {m.replyTo && (
                      <span className="flex items-center gap-1 text-[11px] truncate mb-0.5" style={{ color: C.mute }}>
                        <CornerDownRight size={11} className="shrink-0" /> {m.replyTo.name}: {m.replyTo.text}
                      </span>
                    )}
                    <span className="font-semibold" style={{ color: fromHost ? C.coral : fromMod ? C.greenDeep : C.ink }}>
                      {m.name}
                    </span>{" "}
                    {fromHost && <span className="text-[10px] font-bold px-1 py-px rounded" style={{ background: C.coral, color: "#fff" }}>Chủ live</span>}
                    {fromMod && <ShieldCheck size={12} className="inline -mt-0.5" color={C.greenDeep} aria-label="Kiểm duyệt viên" />}{" "}
                    <RoleBadge role={m.role} />{" "}
                    {m.replyTo && <span className="font-semibold" style={{ color: C.greenDeep }}>@{m.replyTo.name} </span>}
                    <span style={{ color: C.ink2 }}>{m.text}</span>
                  </button>
                );
              })
            ) : (
              <div className="text-xs text-center mt-6" style={{ ...font, color: C.mute }}>Chưa có tin nhắn nào. Hãy chào mọi người!</div>
            )}
          </div>
          {replyTo && (
            <div className="px-3 pt-2 flex items-center gap-2 text-xs" style={{ ...font, color: C.ink2, borderTop: `1px solid ${C.line}` }}>
              <Reply size={13} className="shrink-0" />
              <span className="flex-1 min-w-0 truncate">
                Trả lời <b style={{ color: C.greenDeep }}>@{replyTo.name}</b>: {replyTo.text}
              </span>
              <button onClick={() => setReplyTo(null)} className="p-0.5 hover:opacity-70" title="Huỷ trả lời"><X size={14} /></button>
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
              placeholder={status === "banned" ? "Bạn đã bị chặn" : status !== "live" ? "Buổi live đã kết thúc" : iAmMuted ? "Bạn đã bị cấm bình luận trong buổi live này" : replyTo ? `Trả lời @${replyTo.name}...` : "Nhắn gì đó..."}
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
