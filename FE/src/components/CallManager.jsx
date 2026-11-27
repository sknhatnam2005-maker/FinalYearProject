import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import { Phone, PhoneOff, Video, VideoOff, Mic, MicOff, Loader2, X, Minimize2, Maximize2, MonitorUp, MonitorX } from "lucide-react";
import { C, BRAND } from "../constants";
import { api } from "../api";
import Avatar from "./Avatar";

import { translate } from "../i18n";
// Gọi thoại / video 1-1 bằng WebRTC (cùng cách với livestream: tín hiệu bắt tay đi qua BE bằng polling).
// CallProvider bọc cả app: hỏi cuộc gọi đến mỗi 2,5 giây, hiện thẻ "Cuộc gọi đến" và cửa sổ cuộc gọi.
// Trang khác bắt đầu cuộc gọi bằng useCall().startCall(user, "audio" | "video"),
// gọi nhóm bằng startGroupCall(group, type) / joinGroupCall(cuộc gọi đang diễn ra).

const ICE_SERVERS = [{ urls: "stun:stun.l.google.com:19302" }];
const INCOMING_POLL_MS = 2500;
const CALL_POLL_MS = 1000;
const LIVE = ["ringing", "active"];

const font = { fontFamily: "'Inter', sans-serif" };
const mono = { fontFamily: "'IBM Plex Mono', monospace" };

const CallContext = createContext({ startCall: () => {}, inCall: false });
export const useCall = () => useContext(CallContext);

// Micro và camera đều không bắt buộc: máy thiếu thiết bị vẫn gọi được (chỉ nghe/xem bên kia).
// Chỉ báo lỗi khi người dùng chặn quyền.
async function getCallMedia(type) {
  if (!navigator.mediaDevices) {
    throw new Error(translate("Trình duyệt không cho dùng micro/camera ở đây. Hãy mở bằng http://localhost hoặc HTTPS."));
  }
  const mic = await navigator.mediaDevices.getUserMedia({ audio: true }).catch((e) => e);
  const cam =
    type === "video"
      ? await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } } }).catch((e) => e)
      : null;
  const got = (x) => x instanceof MediaStream;
  const denied = [mic, cam].find((x) => x && !got(x) && x.name === "NotAllowedError");
  if (denied) {
    [mic, cam].filter(got).forEach((s) => s.getTracks().forEach((t) => t.stop()));
    throw new Error(translate("Bạn chưa cho phép dùng micro/camera. Hãy bật quyền trong trình duyệt (biểu tượng ổ khoá cạnh thanh địa chỉ) rồi thử lại."));
  }
  return {
    stream: new MediaStream([mic, cam].filter(got).flatMap((s) => s.getTracks())),
    noMic: !got(mic),
    noCam: type === "video" && !got(cam),
  };
}

const stopStream = (stream) => stream?.getTracks().forEach((t) => t.stop());

// Chuông bằng Web Audio (không cần file âm thanh). incoming: chuông đến; outgoing: tiếng "tút" chờ
function startTone(kind) {
  let ctx;
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
  } catch {
    return () => {};
  }
  const beep = (freqs, at, dur) => {
    freqs.forEach((f) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = f;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.08, at + 0.03);
      gain.gain.setValueAtTime(0.08, at + dur - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + dur);
    });
  };
  const ring = () => {
    const t = ctx.currentTime + 0.05;
    if (kind === "incoming") {
      beep([880, 660], t, 0.35);
      beep([880, 660], t + 0.5, 0.35);
    } else {
      beep([440, 480], t, 1.5);
    }
  };
  ring();
  const id = setInterval(ring, kind === "incoming" ? 2500 : 4000);
  return () => {
    clearInterval(id);
    ctx.close().catch(() => {});
  };
}

function useElapsed(since) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!since) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [since]);
  if (!since) return "";
  const s = Math.max(0, Math.floor((now - new Date(since)) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

const END_TEXT = {
  ended: translate("Cuộc gọi đã kết thúc"),
  declined: translate("Người nhận đã từ chối"),
  missed: translate("Không có người trả lời"),
  canceled: translate("Đã huỷ cuộc gọi"),
};

function RoundButton({ onClick, title, bg, children, disabled, size = 52 }) {
  return (
    <button
      onClick={onClick}
      title={title}
      disabled={disabled}
      className="rounded-full flex items-center justify-center transition-transform hover:scale-105 disabled:opacity-40 disabled:hover:scale-100"
      style={{ width: size, height: size, background: bg, color: "#fff" }}
    >
      {children}
    </button>
  );
}

// ---------- Cửa sổ cuộc gọi ----------

// ---------- Hình của mình: camera / chia sẻ màn hình ----------
// Mọi cuộc gọi (kể cả gọi thoại) đều thương lượng sẵn một đường video. Bật camera giữa cuộc gọi thoại
// (= chuyển sang gọi video) hay chia sẻ màn hình chỉ cần đổi track đang gửi (replaceTrack), không phải kết nối lại.
// Tắt camera thì tắt hẳn (đèn camera tắt), bên kia hiện ảnh đại diện.
// senders(): các RTCRtpSender video đang có; notify(media): báo bên kia { video, screen } để đổi giao diện ngay.
const canShareScreen = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;

function useLocalVideo(call, { senders, notify }) {
  const initial = call.type === "video" ? call.stream.getVideoTracks()[0] || null : null;
  const camTrack = useRef(initial);
  const screenTrack = useRef(null);
  const current = useRef(initial); // track đang gửi đi (camera hoặc màn hình)
  const [preview, setPreview] = useState(() => new MediaStream(initial ? [initial] : []));
  const [camOn, setCamOn] = useState(!!initial);
  const [sharing, setSharing] = useState(false);
  const [error, setError] = useState("");

  const media = () => ({ video: !!current.current, screen: !!current.current && current.current === screenTrack.current });
  const apply = async (track) => {
    current.current = track;
    setPreview(new MediaStream(track ? [track] : []));
    await Promise.all(senders().map((s) => s.replaceTrack(track).catch(() => {})));
    notify(media());
  };

  const toggleCam = async () => {
    setError("");
    if (camOn) {
      camTrack.current?.stop();
      camTrack.current = null;
      setCamOn(false);
      if (!screenTrack.current) await apply(null);
      return;
    }
    try {
      const track = (await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0];
      camTrack.current = track;
      setCamOn(true);
      if (!screenTrack.current) await apply(track); // đang chia sẻ màn hình → dùng camera khi dừng chia sẻ
    } catch {
      setError(translate("Không mở được camera. Kiểm tra quyền camera của trình duyệt."));
    }
  };

  const stopShare = async () => {
    screenTrack.current?.stop();
    screenTrack.current = null;
    setSharing(false);
    await apply(camTrack.current);
  };

  const toggleShare = async () => {
    setError("");
    if (screenTrack.current) return stopShare();
    try {
      const track = (await navigator.mediaDevices.getDisplayMedia({ video: true })).getVideoTracks()[0];
      screenTrack.current = track;
      track.onended = () => screenTrack.current === track && stopShare(); // bấm "Dừng chia sẻ" của trình duyệt
      setSharing(true);
      await apply(track);
    } catch {
      // người dùng huỷ hộp thoại chọn màn hình
    }
  };

  const stopAll = () => {
    camTrack.current?.stop();
    screenTrack.current?.stop();
  };

  return { current, preview, camOn, sharing, toggleCam, toggleShare, stopAll, media, error };
}

// ---------- Thu nhỏ cửa sổ gọi ----------
// Thẻ nổi góc dưới phải, chừa chỗ nút Trợ lý AI (giống cửa sổ live thu nhỏ); điện thoại thì nằm trên thanh menu dưới
const MINI_BOX = "fixed z-[60] right-3 md:right-[88px] bottom-20 md:bottom-4 w-[min(320px,calc(100vw-24px))] rounded-2xl overflow-hidden flex flex-col";
const MINI_SHADOW = "0 12px 32px rgba(0,0,0,0.45)";

function MinimizeButton({ onClick }) {
  return (
    <button
      onClick={onClick}
      title={translate("Thu nhỏ (vẫn tiếp tục gọi)")}
      className="absolute top-4 right-4 z-20 flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full hover:opacity-85"
      style={{ ...font, background: "rgba(0,0,0,0.45)", color: "#fff" }}
    >
      <Minimize2 size={15} /> {translate("Thu nhỏ")}
    </button>
  );
}

const MiniBtn = ({ onClick, title, bg = "rgba(255,255,255,0.15)", children, disabled }) => (
  <button onClick={onClick} disabled={disabled} title={title} className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center hover:opacity-85 disabled:opacity-40" style={{ background: bg, color: "#fff" }}>
    {children}
  </button>
);

// Hàng điều khiển của cửa sổ thu nhỏ: ảnh · tên · trạng thái · mic · camera · phóng to · kết thúc
function MiniBar({ avatar, title, subtitle, ended, muted, onMic, camOff, onCam, sharing, onShare, onExpand, onHangUp, hangUpTitle = translate("Kết thúc") }) {
  return (
    <div className="flex items-center gap-2 px-2.5 py-2">
      {avatar}
      <button onClick={onExpand} className="flex-1 min-w-0 text-left" title={translate("Mở lại toàn màn hình")}>
        <div className="text-sm font-semibold truncate" style={{ ...font, color: "#fff" }}>{title}</div>
        <div className="text-[11px] truncate" style={{ ...mono, color: "rgba(255,255,255,0.7)" }}>{ended || subtitle}</div>
      </button>
      {!ended && (
        <>
          <MiniBtn onClick={onMic} disabled={!onMic} title={muted ? translate("Bật micro") : translate("Tắt micro")} bg={muted ? C.coral : undefined}>
            {muted ? <MicOff size={16} /> : <Mic size={16} />}
          </MiniBtn>
          {camOff !== null && (
            <MiniBtn onClick={onCam} disabled={!onCam} title={camOff ? translate("Bật camera") : translate("Tắt camera")} bg={camOff ? C.coral : undefined}>
              {camOff ? <VideoOff size={16} /> : <Video size={16} />}
            </MiniBtn>
          )}
          {onShare && (
            <MiniBtn onClick={onShare} title={sharing ? translate("Dừng chia sẻ màn hình") : translate("Chia sẻ màn hình")} bg={sharing ? C.green : undefined}>
              {sharing ? <MonitorX size={16} /> : <MonitorUp size={16} />}
            </MiniBtn>
          )}
        </>
      )}
      <MiniBtn onClick={onExpand} title={translate("Phóng to")}>
        <Maximize2 size={15} />
      </MiniBtn>
      {!ended && (
        <MiniBtn onClick={onHangUp} title={hangUpTitle} bg="#E5484D">
          <PhoneOff size={16} />
        </MiniBtn>
      )}
    </div>
  );
}

function CallWindow({ call, onClose }) {
  const isCaller = call.role === "caller";
  const peer = call.peer || {};

  const [status, setStatus] = useState(call.status);
  const [answeredAt, setAnsweredAt] = useState(call.answeredAt);
  const [connected, setConnected] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ended, setEnded] = useState(null); // lý do kết thúc → hiện 2 giây rồi đóng
  const [muted, setMuted] = useState(false);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [remoteScreen, setRemoteScreen] = useState(false); // bên kia đang chia sẻ màn hình

  const pc = useRef(null);
  const session = useRef(null);
  const pendingIce = useRef([]);
  const cursor = useRef(null);
  const offered = useRef(false);
  const remoteStream = useRef(new MediaStream());
  const remoteVideoEl = useRef(null);
  const localVideoEl = useRef(null);
  const finished = useRef(false);

  const elapsed = useElapsed(connected ? answeredAt : null);
  const signal = (type, data) => api.sendCallSignal(call._id, { type, data }).catch(() => {});

  // Tiếng và hình bên kia đều phát qua một thẻ <video> (gọi thoại thì thẻ này ẩn nhưng vẫn phát tiếng)
  const attachRemote = () => {
    const el = remoteVideoEl.current;
    if (el && el.srcObject !== remoteStream.current) el.srcObject = remoteStream.current;
  };

  const local = useLocalVideo(call, {
    senders: () => (pc.current ? pc.current.getTransceivers().filter((t) => t.receiver.track.kind === "video").map((t) => t.sender) : []),
    notify: (media) => session.current && signal("media", { ...media }),
  });

  useEffect(() => {
    if (localVideoEl.current && localVideoEl.current.srcObject !== local.preview) localVideoEl.current.srcObject = local.preview;
    attachRemote();
  });

  // ICE sinh ra ngay khi setLocalDescription, có thể tới bên kia trước offer/answer → giữ lại, gửi sau
  const iceSender = (sess) => {
    let ready = false;
    const queue = [];
    const send = (c) => signal("ice", { session: sess, candidate: c.toJSON() });
    return {
      onCandidate: (e) => e.candidate && (ready ? send(e.candidate) : queue.push(e.candidate)),
      flush: () => {
        ready = true;
        queue.splice(0).forEach(send);
      },
    };
  };

  const createPc = (sess) => {
    pc.current?.close();
    const p = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    pc.current = p;
    session.current = sess;
    pendingIce.current = [];
    remoteStream.current = new MediaStream();
    attachRemote();
    p.ontrack = (e) => {
      remoteStream.current.addTrack(e.track);
      attachRemote();
      if (e.track.kind === "video") {
        // Bên kia không có / tắt camera thì track video bị "mute" → hiện ảnh đại diện thay vì màn đen
        setRemoteVideo(!e.track.muted);
        e.track.onunmute = () => setRemoteVideo(true);
        e.track.onmute = () => setRemoteVideo(false);
      }
    };
    p.onconnectionstatechange = () => {
      if (p !== pc.current) return;
      if (p.connectionState === "connected") {
        setConnected(true);
        setFailed(false);
      }
      if (p.connectionState === "failed") setFailed(true);
    };
    return p;
  };

  const flushIce = async () => {
    for (const c of pendingIce.current.splice(0)) await pc.current?.addIceCandidate(c).catch(() => {});
  };

  // Người gọi: tạo offer khi người kia vừa bắt máy
  const makeOffer = async () => {
    const sess = Math.random().toString(36).slice(2);
    const p = createPc(sess);
    const ice = iceSender(sess);
    p.onicecandidate = ice.onCandidate;
    // Luôn có đường video (kể cả gọi thoại) để bật camera / chia sẻ màn hình giữa chừng
    p.addTransceiver(call.stream.getAudioTracks()[0] || "audio", { direction: "sendrecv", streams: [call.stream] });
    p.addTransceiver(local.current.current || "video", { direction: "sendrecv", streams: [call.stream] });
    await p.setLocalDescription(await p.createOffer());
    await signal("offer", { session: sess, sdp: p.localDescription.toJSON() });
    ice.flush();
  };

  // Người nghe: trả lời offer (offer mới hơn thì thay kết nối cũ)
  const answerOffer = async ({ session: sess, sdp }) => {
    const p = createPc(sess);
    const ice = iceSender(sess);
    p.onicecandidate = ice.onCandidate;
    await p.setRemoteDescription(sdp);
    for (const tr of p.getTransceivers()) {
      const kind = tr.receiver.track.kind;
      const track = kind === "video" ? local.current.current : call.stream.getAudioTracks()[0];
      if (track) await tr.sender.replaceTrack(track);
      tr.direction = "sendrecv";
    }
    await p.setLocalDescription(await p.createAnswer());
    await signal("answer", { session: sess, sdp: p.localDescription.toJSON() });
    ice.flush();
    await flushIce();
  };

  const handleSignal = async ({ type, data }) => {
    if (!data) return;
    if (type === "media") {
      setRemoteVideo(!!data.video);
      setRemoteScreen(!!data.screen);
      return;
    }
    if (type === "offer" && !isCaller) return answerOffer(data);
    if (data.session !== session.current) return; // tín hiệu của kết nối cũ
    if (type === "answer" && isCaller && pc.current && !pc.current.remoteDescription) {
      await pc.current.setRemoteDescription(data.sdp);
      await flushIce();
    }
    if (type === "ice") {
      if (pc.current?.remoteDescription) await pc.current.addIceCandidate(data.candidate).catch(() => {});
      else pendingIce.current.push(data.candidate);
    }
  };

  const finish = (reason) => {
    if (finished.current) return;
    finished.current = true;
    setEnded(END_TEXT[reason] || END_TEXT.ended);
    setStatus(reason);
    pc.current?.close();
    pc.current = null;
    stopStream(call.stream);
    local.stopAll();
    setTimeout(onClose, 1800);
  };

  // Vòng poll: giữ cuộc gọi sống, nhận trạng thái + tín hiệu
  useEffect(() => {
    let active = true;
    let timer;
    const tick = async () => {
      if (!active || finished.current) return;
      try {
        const r = await api.pollCall(call._id, { signalAfter: cursor.current });
        if (!active) return;
        if (r.signals.length) cursor.current = r.signals[r.signals.length - 1]._id;
        setStatus(r.status);
        setAnsweredAt(r.answeredAt);
        if (!LIVE.includes(r.status)) return finish(r.status);
        if (r.status === "active" && isCaller && !offered.current) {
          offered.current = true;
          await makeOffer();
        }
        for (const s of r.signals) await handleSignal(s);
      } catch (err) {
        if (err.status === 404 || err.status === 410) return finish("ended");
      }
      if (active) timer = setTimeout(tick, CALL_POLL_MS);
    };
    timer = setTimeout(tick, 0);
    return () => {
      // Không gác máy ở đây: StrictMode chạy lại effect, gác máy chỉ khi bấm nút
      active = false;
      clearTimeout(timer);
      pc.current?.close();
      pc.current = null;
      offered.current = false;
    };
  }, []);

  // Chuông chờ cho người gọi
  useEffect(() => {
    if (!(isCaller && status === "ringing")) return;
    return startTone("outgoing");
  }, [isCaller, status]);

  const hangUp = async () => {
    const r = await api.endCall(call._id).catch(() => ({ status: "ended" }));
    finish(r.status === "canceled" ? "canceled" : "ended");
  };

  const toggleMic = () => {
    call.stream.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  };
  const statusText = ended
    ? ended
    : status === "ringing"
    ? isCaller
      ? translate("Đang đổ chuông…")
      : translate("Đang kết nối…")
    : failed
    ? translate("Mất kết nối, đang thử lại…")
    : connected
    ? elapsed
    : translate("Đang kết nối…");

  const showRemoteVideo = connected && remoteVideo && !ended;
  const myVideo = local.camOn || local.sharing;
  const videoMode = myVideo || showRemoteVideo; // một trong hai bên đang có hình → coi là gọi video
  const warnings = [
    call.noMic && translate("Máy bạn không có micro nên bên kia sẽ không nghe thấy bạn."),
    call.noCam && !myVideo && translate("Không mở được camera, bên kia chỉ nghe tiếng."),
    local.error,
  ].filter(Boolean);

  // Thu nhỏ: cửa sổ gọi thành thẻ nổi ở góc để đọc chat / dùng app. Chỉ đổi class, không gỡ thẻ
  // <video>/<audio> nên hình và tiếng không bị ngắt.
  const [mini, setMini] = useState(false);
  if (mini) {
    return (
      <div className={MINI_BOX} style={{ background: "#141B2D", boxShadow: MINI_SHADOW }}>
        {/* Ẩn (display: none) vẫn phát tiếng */}
        <video
          ref={remoteVideoEl}
          autoPlay
          playsInline
          className={showRemoteVideo ? `w-full aspect-video bg-black ${remoteScreen ? "object-contain" : "object-cover"}` : "hidden"}
        />
        <video ref={localVideoEl} autoPlay playsInline muted className="hidden" />
        <MiniBar
          avatar={<Avatar label={peer.name || "?"} size={34} color={peer.avatarColor || C.mustard} src={peer.avatarUrl} />}
          title={peer.name}
          subtitle={`${local.sharing ? translate("Đang chia sẻ màn hình") : videoMode ? "Video" : translate("Thoại")} · ${statusText}`}
          ended={ended}
          muted={muted || call.noMic}
          onMic={call.noMic ? null : toggleMic}
          camOff={!local.camOn}
          onCam={local.toggleCam}
          sharing={local.sharing}
          onShare={canShareScreen() ? local.toggleShare : null}
          onExpand={() => setMini(false)}
          onHangUp={hangUp}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col" style={{ background: "#141B2D" }}>
      <MinimizeButton onClick={() => setMini(true)} />
      {/* Hình bên kia (gọi thoại: trong suốt nhưng vẫn phát tiếng) */}
      <video ref={remoteVideoEl} autoPlay playsInline className="absolute inset-0 w-full h-full object-contain" style={{ opacity: showRemoteVideo ? 1 : 0 }} />

      {/* Ảnh đại diện khi chưa có hình */}
      {!showRemoteVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 px-6 text-center">
          <div className={`rounded-full p-1.5 ${status === "ringing" && !ended ? "animate-pulse" : ""}`} style={{ boxShadow: `0 0 0 6px rgba(255,255,255,0.06)` }}>
            <Avatar label={peer.name || "?"} size={112} color={peer.avatarColor || C.mustard} src={peer.avatarUrl} />
          </div>
          <div className="text-2xl font-semibold" style={{ fontFamily: "'Fraunces', serif", color: "#fff" }}>{peer.name}</div>
          <div className="text-sm" style={{ ...mono, color: "rgba(255,255,255,0.7)" }}>
            {videoMode ? translate("Cuộc gọi video") : translate("Cuộc gọi thoại")} · {statusText}
          </div>
        </div>
      )}

      {/* Thanh trên khi đang xem video */}
      {showRemoteVideo && (
        <div className="relative z-10 px-5 pt-4 flex items-center gap-3" style={{ background: "linear-gradient(rgba(0,0,0,0.55), transparent)" }}>
          <Avatar label={peer.name || "?"} size={36} color={peer.avatarColor || C.mustard} src={peer.avatarUrl} />
          <div>
            <div className="text-sm font-semibold" style={{ ...font, color: "#fff" }}>{peer.name}</div>
            <div className="text-xs" style={{ ...mono, color: "rgba(255,255,255,0.75)" }}>
              {remoteScreen ? translate("Đang chia sẻ màn hình · ") : ""}
              {statusText}
            </div>
          </div>
        </div>
      )}

      {/* Hình của mình (góc dưới) */}
      <video
        ref={localVideoEl}
        autoPlay
        playsInline
        muted
        className={myVideo && !ended ? `absolute right-4 bottom-28 w-32 sm:w-44 aspect-[3/4] sm:aspect-video rounded-xl z-10 ${local.sharing ? "object-contain" : "object-cover"}` : "hidden"}
        style={{ transform: local.sharing ? "none" : "scaleX(-1)", border: "2px solid rgba(255,255,255,0.2)", background: "#000" }}
      />

      <div className="relative z-10 mt-auto pb-8 pt-6 flex flex-col items-center gap-3" style={{ background: "linear-gradient(transparent, rgba(0,0,0,0.55))" }}>
        {warnings.length > 0 && !ended && (
          <div className="text-xs px-3 py-1.5 rounded-full text-center mx-4" style={{ ...font, background: "rgba(229,111,90,0.2)", color: "#FFD3C9" }}>
            {warnings.join(" ")}
          </div>
        )}
        {!ended && (
          <div className="flex items-center gap-4">
            <RoundButton onClick={toggleMic} disabled={call.noMic} title={muted ? translate("Bật micro") : translate("Tắt micro")} bg={muted ? C.coral : "rgba(255,255,255,0.15)"}>
              {muted || call.noMic ? <MicOff size={22} /> : <Mic size={22} />}
            </RoundButton>
            <RoundButton onClick={local.toggleCam} title={local.camOn ? translate("Tắt camera") : videoMode ? translate("Bật camera") : translate("Bật camera (chuyển sang gọi video)")} bg={local.camOn ? "rgba(255,255,255,0.15)" : C.coral}>
              {local.camOn ? <Video size={22} /> : <VideoOff size={22} />}
            </RoundButton>
            {canShareScreen() && (
              <RoundButton onClick={local.toggleShare} title={local.sharing ? translate("Dừng chia sẻ màn hình") : translate("Chia sẻ màn hình")} bg={local.sharing ? C.green : "rgba(255,255,255,0.15)"}>
                {local.sharing ? <MonitorX size={22} /> : <MonitorUp size={22} />}
              </RoundButton>
            )}
            <RoundButton onClick={hangUp} title={status === "ringing" ? translate("Huỷ cuộc gọi") : translate("Kết thúc")} bg="#E5484D" size={60}>
              <PhoneOff size={24} />
            </RoundButton>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Cuộc gọi nhóm ----------

const newSession = () => Math.random().toString(36).slice(2, 14);

// Ô của một người trong lưới gọi nhóm: hình nếu có, không thì ảnh đại diện
function Tile({ user, stream, showVideo, isMe, muted, status, screen = false, compact = false }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current && stream && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  });
  return (
    <div className="relative rounded-2xl overflow-hidden flex items-center justify-center min-h-0" style={{ background: "#1F2840" }}>
      {stream && (
        <video
          ref={ref}
          autoPlay
          playsInline
          muted={isMe}
          className={`absolute inset-0 w-full h-full ${screen ? "object-contain bg-black" : "object-cover"}`}
          style={{ opacity: showVideo ? 1 : 0, transform: isMe && !screen ? "scaleX(-1)" : "none" }}
        />
      )}
      {!showVideo && <Avatar label={user?.name || "?"} size={compact ? 30 : 72} color={user?.avatarColor || C.mustard} src={user?.avatarUrl} />}
      <div
        className={`absolute flex items-center gap-1 rounded-lg max-w-[calc(100%-8px)] truncate ${compact ? "left-1 bottom-1 text-[10px] px-1.5 py-0.5" : "left-2 bottom-2 text-xs px-2 py-1"}`}
        style={{ ...font, background: "rgba(0,0,0,0.5)", color: "#fff" }}
      >
        {muted && <MicOff size={compact ? 10 : 12} />}
        {isMe ? translate("Bạn") : user?.name}
        {status && !compact && <span style={{ color: "rgba(255,255,255,0.65)" }}>· {status}</span>}
      </div>
    </div>
  );
}

function GroupCallWindow({ call, currentUserId, onClose }) {
  const mySession = call.session;

  const [participants, setParticipants] = useState(call.participants || []);
  const [, setVersion] = useState(0); // vẽ lại khi kết nối / track của ai đó thay đổi
  const [ended, setEnded] = useState(null);
  const [muted, setMuted] = useState(false);

  // userId → { pc, pair, remoteSession, stream, pendingIce, connected, hasVideo, screen, createdAt }
  const peers = useRef(new Map());
  const cursor = useRef(null);
  const finished = useRef(false);
  const rerender = () => setVersion((v) => v + 1);

  const elapsed = useElapsed(call.startedAt);
  const signal = (to, type, data) => api.sendGroupCallSignal(call._id, { to, type, data }).catch(() => {});

  const local = useLocalVideo(call, {
    senders: () => [...peers.current.values()].flatMap((p) => p.pc.getTransceivers().filter((t) => t.receiver.track.kind === "video").map((t) => t.sender)),
    notify: (media) => {
      for (const [userId, p] of peers.current) signal(userId, "media", { pair: p.pair, ...media });
    },
  });

  const closePeer = (userId) => {
    peers.current.get(userId)?.pc.close();
    peers.current.delete(userId);
  };

  // Một RTCPeerConnection cho mỗi người khác. pair = "<phiên người offer>.<phiên người answer>"
  const createPeer = (userId, pair, remoteSession) => {
    closePeer(userId);
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer = { pc, pair, remoteSession, stream: new MediaStream(), pendingIce: [], connected: false, hasVideo: false, screen: false, createdAt: Date.now() };
    peers.current.set(userId, peer);

    let ready = false;
    const queue = [];
    const sendIce = (c) => signal(userId, "ice", { pair, candidate: c.toJSON() });
    pc.onicecandidate = (e) => e.candidate && (ready ? sendIce(e.candidate) : queue.push(e.candidate));
    peer.flushIce = () => {
      ready = true;
      queue.splice(0).forEach(sendIce);
    };

    pc.ontrack = (e) => {
      peer.stream.addTrack(e.track);
      if (e.track.kind === "video") {
        peer.hasVideo = !e.track.muted;
        e.track.onunmute = () => ((peer.hasVideo = true), rerender());
        e.track.onmute = () => ((peer.hasVideo = false), rerender());
      }
      rerender();
    };
    pc.onconnectionstatechange = () => {
      if (peers.current.get(userId) !== peer) return;
      peer.connected = pc.connectionState === "connected";
      rerender();
    };
    return peer;
  };

  const addRemoteIce = async (peer) => {
    for (const c of peer.pendingIce.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
  };

  const offerTo = async (p) => {
    const userId = p.user._id;
    const pair = `${mySession}.${p.session}`;
    const peer = createPeer(userId, pair, p.session);
    // Luôn có đường video (kể cả gọi thoại) để bật camera / chia sẻ màn hình giữa chừng
    peer.pc.addTransceiver(call.stream.getAudioTracks()[0] || "audio", { direction: "sendrecv", streams: [call.stream] });
    peer.pc.addTransceiver(local.current.current || "video", { direction: "sendrecv", streams: [call.stream] });
    await peer.pc.setLocalDescription(await peer.pc.createOffer());
    await signal(userId, "offer", { pair, sdp: peer.pc.localDescription.toJSON() });
    peer.flushIce();
  };

  const handleSignal = async ({ from, type, data }) => {
    if (!data?.pair) return;
    if (type === "media") {
      const peer = peers.current.get(from);
      if (peer && peer.pair === data.pair) {
        peer.hasVideo = !!data.video;
        peer.screen = !!data.screen;
        rerender();
      }
      return;
    }
    const [offerSession, answerSession] = data.pair.split(".");
    if (type === "offer") {
      if (answerSession !== mySession) return; // offer gửi cho phiên cũ của mình
      const peer = createPeer(from, data.pair, offerSession);
      await peer.pc.setRemoteDescription(data.sdp);
      for (const tr of peer.pc.getTransceivers()) {
        const kind = tr.receiver.track.kind;
        const track = kind === "video" ? local.current.current : call.stream.getAudioTracks()[0];
        if (track) await tr.sender.replaceTrack(track);
        tr.direction = "sendrecv";
      }
      await peer.pc.setLocalDescription(await peer.pc.createAnswer());
      await signal(from, "answer", { pair: data.pair, sdp: peer.pc.localDescription.toJSON() });
      peer.flushIce();
      await addRemoteIce(peer);
      return;
    }
    const peer = peers.current.get(from);
    if (!peer || peer.pair !== data.pair) return; // tín hiệu của kết nối cũ
    if (type === "answer" && !peer.pc.remoteDescription) {
      await peer.pc.setRemoteDescription(data.sdp);
      await addRemoteIce(peer);
    }
    if (type === "ice") {
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(data.candidate).catch(() => {});
      else peer.pendingIce.push(data.candidate);
    }
  };

  // Đồng bộ kết nối với danh sách người đang trong cuộc gọi
  const reconcile = async (list) => {
    const me = list.find((p) => p.user._id === currentUserId);
    if (!me) return;
    const others = list.filter((p) => p.user._id !== currentUserId);
    const ids = new Set(others.map((p) => p.user._id));
    for (const [userId, peer] of peers.current) {
      // Người đã rời. Chờ vài giây cho kết nối vừa tạo kẻo danh sách chưa kịp cập nhật
      if (!ids.has(userId) && Date.now() - peer.createdAt > 3000) closePeer(userId);
    }
    for (const p of others) {
      const peer = peers.current.get(p.user._id);
      if (peer && peer.remoteSession !== p.session) closePeer(p.user._id); // họ vừa vào lại
      // Người vào sau chủ động gửi offer cho người vào trước
      const meLater = new Date(me.joinedAt) > new Date(p.joinedAt) || (+new Date(me.joinedAt) === +new Date(p.joinedAt) && currentUserId > p.user._id);
      if (!peers.current.get(p.user._id) && meLater) await offerTo(p);
    }
    rerender();
  };

  const finish = (text) => {
    if (finished.current) return;
    finished.current = true;
    setEnded(text);
    for (const id of [...peers.current.keys()]) closePeer(id);
    stopStream(call.stream);
    local.stopAll();
    setTimeout(onClose, 1500);
  };

  useEffect(() => {
    let active = true;
    let timer;
    const tick = async () => {
      if (!active || finished.current) return;
      try {
        const r = await api.pollGroupCall(call._id, { signalAfter: cursor.current });
        if (!active) return;
        if (r.signals.length) cursor.current = r.signals[r.signals.length - 1]._id;
        if (r.status !== "active") return finish(translate("Cuộc gọi nhóm đã kết thúc"));
        if (!r.inCall) return finish(translate("Bạn đã rời cuộc gọi"));
        setParticipants(r.participants);
        for (const s of r.signals) await handleSignal(s);
        await reconcile(r.participants);
      } catch (err) {
        if (err.status === 404 || err.status === 410) return finish(translate("Cuộc gọi nhóm đã kết thúc"));
      }
      if (active) timer = setTimeout(tick, CALL_POLL_MS);
    };
    timer = setTimeout(tick, 0);
    return () => {
      // Không rời cuộc gọi ở đây (StrictMode chạy lại effect); rời khi bấm nút
      active = false;
      clearTimeout(timer);
      for (const id of [...peers.current.keys()]) closePeer(id);
    };
  }, []);

  const leave = async () => {
    await api.leaveGroupCall(call._id).catch(() => {});
    finish(translate("Bạn đã rời cuộc gọi"));
  };

  const toggleMic = () => {
    call.stream.getAudioTracks().forEach((t) => (t.enabled = muted));
    setMuted((m) => !m);
  };

  const others = participants.filter((p) => p.user._id !== currentUserId);
  const meUser = participants.find((p) => p.user._id === currentUserId)?.user;
  const count = others.length + 1;
  const cols = count <= 1 ? 1 : count <= 4 ? 2 : 3;
  const myVideo = local.camOn || local.sharing;
  const anyVideo = myVideo || others.some((p) => peers.current.get(p.user._id)?.hasVideo);
  const warnings = [call.noMic && translate("Máy bạn không có micro nên mọi người sẽ không nghe thấy bạn."), call.noCam && !myVideo && translate("Không mở được camera."), local.error].filter(Boolean);
  const subtitle = translate("{v} · {count} người · {elapsed}", { v: local.sharing ? translate("Bạn đang chia sẻ màn hình") : anyVideo ? translate("Gọi video nhóm") : translate("Gọi nhóm"), count, elapsed });

  // Lưới ô người tham gia (dùng cho cả toàn màn hình lẫn thu nhỏ)
  const tiles = (compact) => (
    <>
      <Tile user={meUser} isMe compact={compact} stream={local.preview} showVideo={myVideo} screen={local.sharing} muted={muted || call.noMic} />
      {others.map((p) => {
        const peer = peers.current.get(p.user._id);
        return (
          <React.Fragment key={p.user._id}>
            {/* Thẻ video của mỗi người phát cả tiếng (ẩn hình khi họ không bật camera) */}
            <Tile
              user={p.user}
              compact={compact}
              stream={peer?.stream || null}
              showVideo={!!peer?.connected && !!peer?.hasVideo}
              screen={!!peer?.screen}
              status={peer?.connected ? "" : translate("đang kết nối…")}
            />
          </React.Fragment>
        );
      })}
    </>
  );

  // Thu nhỏ thành thẻ nổi ở góc (cuộc gọi vẫn tiếp tục): gọi video thì còn lưới hình nhỏ
  const [mini, setMini] = useState(false);
  if (mini) {
    return (
      <div className={MINI_BOX} style={{ background: "#141B2D", boxShadow: MINI_SHADOW }}>
        <div
          className={anyVideo ? "grid gap-1 p-1 h-40" : "hidden"}
          style={{ gridTemplateColumns: `repeat(${Math.min(cols, 3)}, minmax(0, 1fr))`, gridAutoRows: "1fr" }}
        >
          {tiles(true)}
        </div>
        <MiniBar
          avatar={null}
          title={call.group?.name || translate("Cuộc gọi nhóm")}
          subtitle={subtitle}
          ended={ended}
          muted={muted || call.noMic}
          onMic={call.noMic ? null : toggleMic}
          camOff={!local.camOn}
          onCam={local.toggleCam}
          sharing={local.sharing}
          onShare={canShareScreen() ? local.toggleShare : null}
          onExpand={() => setMini(false)}
          onHangUp={leave}
          hangUpTitle={translate("Rời cuộc gọi")}
        />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[60] flex flex-col" style={{ background: "#141B2D" }}>
      <div className="px-5 pt-4 pb-3 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <div className="text-base font-semibold truncate" style={{ fontFamily: "'Fraunces', serif", color: "#fff" }}>
            {call.group?.name || translate("Cuộc gọi nhóm")}
          </div>
          <div className="text-xs" style={{ ...mono, color: "rgba(255,255,255,0.7)" }}>
            {ended || subtitle}
          </div>
        </div>
        <button
          onClick={() => setMini(true)}
          title={translate("Thu nhỏ (vẫn tiếp tục gọi)")}
          className="flex items-center gap-1.5 text-xs font-semibold px-3 py-2 rounded-full hover:opacity-85"
          style={{ ...font, background: "rgba(255,255,255,0.12)", color: "#fff" }}
        >
          <Minimize2 size={15} /> {translate("Thu nhỏ")}
        </button>
      </div>

      <div className="flex-1 min-h-0 px-4 grid gap-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: "1fr" }}>
        {tiles(false)}
        {others.length === 0 && !ended && (
          <div className="rounded-2xl flex items-center justify-center text-sm text-center px-6" style={{ ...font, color: "rgba(255,255,255,0.6)", border: "1px dashed rgba(255,255,255,0.2)" }}>
            {translate("Đang chờ mọi người tham gia…")}
          </div>
        )}
      </div>

      <div className="pb-8 pt-5 flex flex-col items-center gap-3">
        {warnings.length > 0 && !ended && (
          <div className="text-xs px-3 py-1.5 rounded-full text-center mx-4" style={{ ...font, background: "rgba(229,111,90,0.2)", color: "#FFD3C9" }}>
            {warnings.join(" ")}
          </div>
        )}
        {!ended && (
          <div className="flex items-center gap-4">
            <RoundButton onClick={toggleMic} disabled={call.noMic} title={muted ? translate("Bật micro") : translate("Tắt micro")} bg={muted ? C.coral : "rgba(255,255,255,0.15)"}>
              {muted || call.noMic ? <MicOff size={22} /> : <Mic size={22} />}
            </RoundButton>
            <RoundButton onClick={local.toggleCam} title={local.camOn ? translate("Tắt camera") : translate("Bật camera")} bg={local.camOn ? "rgba(255,255,255,0.15)" : C.coral}>
              {local.camOn ? <Video size={22} /> : <VideoOff size={22} />}
            </RoundButton>
            {canShareScreen() && (
              <RoundButton onClick={local.toggleShare} title={local.sharing ? translate("Dừng chia sẻ màn hình") : translate("Chia sẻ màn hình")} bg={local.sharing ? C.green : "rgba(255,255,255,0.15)"}>
                {local.sharing ? <MonitorX size={22} /> : <MonitorUp size={22} />}
              </RoundButton>
            )}
            <RoundButton onClick={leave} title={translate("Rời cuộc gọi")} bg="#E5484D" size={60}>
              <PhoneOff size={24} />
            </RoundButton>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------- Thẻ cuộc gọi đến ----------

function IncomingCall({ call, onAccept, onDecline, accepting }) {
  useEffect(() => startTone("incoming"), []);
  const peer = call.peer || {};
  const isGroup = call.kind === "group";
  return (
    <div className="fixed z-[60] left-1/2 -translate-x-1/2 top-4 sm:left-auto sm:translate-x-0 sm:right-6 sm:top-auto sm:bottom-6 w-[min(360px,calc(100vw-32px))]">
      <div className="rounded-2xl p-4 flex items-center gap-3" style={{ background: BRAND.navy, boxShadow: "0 16px 48px rgba(28,37,65,0.35)" }}>
        <div className="animate-pulse rounded-full">
          <Avatar label={peer.name || "?"} size={52} color={peer.avatarColor || C.mustard} src={peer.avatarUrl} />
        </div>
        <div className="flex-1 min-w-0">
          <div className="text-[11px] flex items-center gap-1" style={{ ...mono, color: C.mustard }}>
            {call.type === "video" ? <Video size={12} /> : <Phone size={12} />}
            {isGroup ? (call.type === "video" ? translate("Gọi video nhóm") : translate("Gọi nhóm")) : call.type === "video" ? translate("Cuộc gọi video đến") : translate("Cuộc gọi thoại đến")}
          </div>
          <div className="text-base font-semibold truncate" style={{ ...font, color: BRAND.cream }}>{isGroup ? call.group?.name : peer.name}</div>
          {isGroup && (
            <div className="text-xs truncate" style={{ ...font, color: "rgba(239,234,216,0.7)" }}>
              {peer.name} {translate("đang gọi ·")} {call.participants?.length || 1} {translate("người trong cuộc gọi")}
            </div>
          )}
        </div>
        <RoundButton onClick={onDecline} title={translate("Từ chối")} bg="#E5484D" size={44}>
          <PhoneOff size={19} />
        </RoundButton>
        <RoundButton onClick={onAccept} title={translate("Trả lời")} bg={C.green} size={44} disabled={accepting}>
          {accepting ? <Loader2 size={19} className="animate-spin" /> : call.type === "video" ? <Video size={19} /> : <Phone size={19} />}
        </RoundButton>
      </div>
    </div>
  );
}

// ---------- Provider ----------

export function CallProvider({ currentUserId, children }) {
  const [call, setCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [accepting, setAccepting] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");

  // Hỏi cuộc gọi đến (kể cả khi tab đang ẩn, để vẫn đổ chuông)
  useEffect(() => {
    if (call) return;
    let active = true;
    const check = () =>
      api
        .getIncomingCall()
        .then((c) => active && setIncoming((prev) => (c ? (prev?._id === c._id ? prev : c) : null)))
        .catch(() => {});
    check();
    const id = setInterval(check, INCOMING_POLL_MS);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [!!call]);

  useEffect(() => {
    if (!error) return;
    const t = setTimeout(() => setError(""), 6000);
    return () => clearTimeout(t);
  }, [error]);

  const startCall = async (peer, type) => {
    if (call || starting) return;
    setError("");
    setStarting(true);
    let media;
    try {
      media = await getCallMedia(type);
      const c = await api.startCall(peer._id, type);
      setCall({ ...c, peer: c.peer || peer, ...media });
    } catch (err) {
      stopStream(media?.stream);
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };

  // Bị chặn quyền thì vẫn vào cuộc gọi để nghe / xem người khác
  const mediaOrEmpty = async (type) => {
    try {
      return await getCallMedia(type);
    } catch (err) {
      setError(err.message);
      return { stream: new MediaStream(), noMic: true, noCam: type === "video" };
    }
  };

  // Gọi nhóm: nhóm đang có cuộc gọi thì BE cho vào luôn cuộc gọi đó
  const enterGroupCall = async (request, type) => {
    if (call || starting) return;
    setError("");
    setStarting(true);
    let media;
    try {
      media = await getCallMedia(type);
      const session = newSession();
      const c = await request(session);
      // Cuộc gọi đang có có thể khác loại (vd. bấm gọi thoại khi nhóm đang gọi video)
      setCall({ ...c, session, ...media, noCam: c.type === "video" && !media.stream.getVideoTracks().length });
    } catch (err) {
      stopStream(media?.stream);
      setError(err.message);
    } finally {
      setStarting(false);
    }
  };
  const startGroupCall = (group, type) => enterGroupCall((session) => api.startGroupCall(group._id, type, session), type);
  const joinGroupCall = (info) => enterGroupCall((session) => api.joinGroupCall(info._id, session), info.type);

  const accept = async () => {
    const inc = incoming;
    setAccepting(true);
    const media = await mediaOrEmpty(inc.type);
    try {
      if (inc.kind === "group") {
        const session = newSession();
        const c = await api.joinGroupCall(inc._id, session);
        setCall({ ...c, session, ...media });
      } else {
        const c = await api.acceptCall(inc._id);
        setCall({ ...c, ...media });
      }
    } catch (err) {
      stopStream(media.stream);
      setError(err.message);
    } finally {
      setIncoming(null);
      setAccepting(false);
    }
  };

  const decline = () => {
    (incoming.kind === "group" ? api.declineGroupCall : api.declineCall)(incoming._id).catch(() => {});
    setIncoming(null);
  };

  return (
    <CallContext.Provider value={{ startCall, startGroupCall, joinGroupCall, inCall: !!call || starting }}>
      {children}
      {incoming && !call && <IncomingCall call={incoming} onAccept={accept} onDecline={decline} accepting={accepting} />}
      {call &&
        (call.kind === "group" ? (
          <GroupCallWindow key={call._id + call.session} call={call} currentUserId={currentUserId} onClose={() => setCall(null)} />
        ) : (
          <CallWindow key={call._id} call={call} onClose={() => setCall(null)} />
        ))}
      {error && (
        <div className="fixed z-[70] bottom-20 sm:bottom-6 left-1/2 -translate-x-1/2 w-[min(420px,calc(100vw-32px))]">
          <div className="flex items-start gap-2 text-sm px-4 py-3 rounded-xl" style={{ ...font, background: C.ink, color: C.paper, boxShadow: "0 8px 24px rgba(28,37,65,0.3)" }}>
            <span className="flex-1">{error}</span>
            <button onClick={() => setError("")} className="hover:opacity-70 shrink-0">
              <X size={16} />
            </button>
          </div>
        </div>
      )}
    </CallContext.Provider>
  );
}
