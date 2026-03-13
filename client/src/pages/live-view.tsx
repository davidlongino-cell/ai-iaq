import { useEffect, useState, useRef } from "react";
import { useParams } from "wouter";
import { resolveUrl } from "@/lib/queryClient";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Fan,
  Airplay,
  CircuitBoard,
  CloudSun,
  Users,
  Radio,
  Video,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Smartphone,
  Mic,
  MicOff,
} from "lucide-react";
import type { TestSession, Reading, DiagnosticResult } from "@shared/schema";
import { getSatTemp, calculateSuperheat, calculateSubcooling, calcWetBulb, calcDewPoint, calcEnthalpy, calcHumidityRatio } from "@/lib/hvac-diagnostics";
import { subscribeToSession, onSessionMessage, disconnectWs, sendWsMessage } from "@/lib/websocket";

function AnalogGauge({
  value,
  satTemp,
  min,
  max,
  unit,
  label,
  color,
  size = 170,
}: {
  value: number | null | undefined;
  satTemp: number | null | undefined;
  min: number;
  max: number;
  unit: string;
  label: string;
  color: "blue" | "red";
  size?: number;
}) {
  const cx = size / 2;
  const cy = size / 2;
  const radius = size * 0.38;
  const strokeWidth = size * 0.06;
  const startAngle = 135;
  const endAngle = 405;
  const totalAngle = endAngle - startAngle;

  const clampedValue = value != null ? Math.max(min, Math.min(max, value)) : null;
  const valueAngle = clampedValue != null
    ? startAngle + ((clampedValue - min) / (max - min)) * totalAngle
    : startAngle;

  const arcPath = (start: number, end: number, r: number) => {
    const s = (start * Math.PI) / 180;
    const e = (end * Math.PI) / 180;
    const x1 = cx + r * Math.cos(s);
    const y1 = cy + r * Math.sin(s);
    const x2 = cx + r * Math.cos(e);
    const y2 = cy + r * Math.sin(e);
    const largeArc = end - start > 180 ? 1 : 0;
    return `M ${x1} ${y1} A ${r} ${r} 0 ${largeArc} 1 ${x2} ${y2}`;
  };

  const needleLength = radius * 0.85;
  const needleAngle = (valueAngle * Math.PI) / 180;
  const nx = cx + needleLength * Math.cos(needleAngle);
  const ny = cy + needleLength * Math.sin(needleAngle);

  const uid = `lv-${color}-${label.replace(/\s/g, '')}`;
  const gradientId = `gg-${uid}`;
  const glowId = `gw-${uid}`;

  const colors = color === "blue"
    ? { primary: "#3b82f6", light: "#93c5fd" }
    : { primary: "#ef4444", light: "#fca5a5" };

  const tickCount = 8;
  const ticks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const frac = i / tickCount;
    const angle = startAngle + frac * totalAngle;
    const tickVal = min + frac * (max - min);
    const innerR = radius + strokeWidth / 2 + 2;
    const outerR = radius + strokeWidth / 2 + (size * 0.04);
    const labelR = radius + strokeWidth / 2 + (size * 0.1);
    const rad = (angle * Math.PI) / 180;
    return {
      x1: cx + innerR * Math.cos(rad), y1: cy + innerR * Math.sin(rad),
      x2: cx + outerR * Math.cos(rad), y2: cy + outerR * Math.sin(rad),
      lx: cx + labelR * Math.cos(rad), ly: cy + labelR * Math.sin(rad),
      val: Math.round(tickVal),
    };
  });

  return (
    <div className="flex flex-col items-center">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <defs>
          <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor={colors.light} />
            <stop offset="100%" stopColor={colors.primary} />
          </linearGradient>
          <filter id={glowId}>
            <feGaussianBlur stdDeviation="3" result="blur" />
            <feMerge><feMergeNode in="blur" /><feMergeNode in="SourceGraphic" /></feMerge>
          </filter>
        </defs>
        <path d={arcPath(startAngle, endAngle, radius)} fill="none" stroke="currentColor" className="text-muted-foreground/15" strokeWidth={strokeWidth} strokeLinecap="round" />
        {clampedValue != null && (
          <path d={arcPath(startAngle, valueAngle, radius)} fill="none" stroke={`url(#${gradientId})`} strokeWidth={strokeWidth} strokeLinecap="round" filter={`url(#${glowId})`} />
        )}
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke="currentColor" className="text-muted-foreground/40" strokeWidth={1} />
            <text x={t.lx} y={t.ly} textAnchor="middle" dominantBaseline="middle" className="fill-muted-foreground" fontSize={size * 0.055}>{t.val}</text>
          </g>
        ))}
        {clampedValue != null && (
          <>
            <line x1={cx} y1={cy} x2={nx} y2={ny} stroke={colors.primary} strokeWidth={2.5} strokeLinecap="round" filter={`url(#${glowId})`} />
            <circle cx={cx} cy={cy} r={size * 0.035} fill={colors.primary} />
          </>
        )}
        <circle cx={cx} cy={cy} r={size * 0.02} fill="currentColor" className="text-background" />
        <text x={cx} y={cy - size * 0.06} textAnchor="middle" dominantBaseline="middle" className="fill-foreground font-bold" fontSize={size * 0.16}>
          {satTemp != null ? satTemp.toFixed(1) : "--"}
        </text>
        <text x={cx} y={cy + size * 0.06} textAnchor="middle" dominantBaseline="middle" className="fill-muted-foreground" fontSize={size * 0.065}>°F</text>
        <text x={cx} y={cy + size * 0.28} textAnchor="middle" dominantBaseline="middle" className="fill-foreground font-bold" fontSize={size * 0.13}>
          {value != null ? value.toFixed(0) : "--"}
        </text>
        <text x={cx} y={cy + size * 0.39} textAnchor="middle" dominantBaseline="middle" className="fill-muted-foreground font-semibold" fontSize={size * 0.09}>{unit}</text>
      </svg>
    </div>
  );
}

function DataRow({ label, value, unit, highlight }: { label: string; value: any; unit?: string; highlight?: boolean }) {
  return (
    <div className={`flex justify-between items-center py-1.5 ${highlight ? "font-semibold" : ""}`}>
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">
        {value != null ? `${value}${unit ? ` ${unit}` : ""}` : "--"}
      </span>
    </div>
  );
}

type TabId = "outdoor" | "indoor" | "electrical" | "environment";

export default function LiveView() {
  const params = useParams<{ token: string }>();
  const [session, setSession] = useState<TestSession | null>(null);
  const [readings, setReadings] = useState<Reading[]>([]);
  const [diagnostics, setDiagnostics] = useState<DiagnosticResult[]>([]);
  const [viewerCount, setViewerCount] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>("outdoor");
  const [cameraAvailable, setCameraAvailable] = useState(false);
  const [videoExpanded, setVideoExpanded] = useState(false);
  const [videoState, setVideoState] = useState<"waiting" | "connecting" | "connected" | "failed">("waiting");
  const [audioMuted, setAudioMuted] = useState(true);
  const [needsPlayTap, setNeedsPlayTap] = useState(false);
  const [testoLiveData, setTestoLiveData] = useState<Record<string, number>>({});
  const [wsStatus, setWsStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [talkActive, setTalkActive] = useState(false);
  const [talkMuted, setTalkMuted] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const broadcasterIdRef = useRef<string | null>(null);
  const viewerMicStreamRef = useRef<MediaStream | null>(null);
  const viewerAudioSendersRef = useRef<RTCRtpSender[]>([]);

  const iceServersRef = useRef<RTCIceServer[]>([
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun2.l.google.com:19302" },
    { urls: "stun:stun3.l.google.com:19302" },
    { urls: "stun:stun4.l.google.com:19302" },
    { urls: "turn:openrelay.metered.ca:80", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turn:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
    { urls: "turns:openrelay.metered.ca:443", username: "openrelayproject", credential: "openrelayproject" },
  ]);

  useEffect(() => {
    fetch(resolveUrl("/api/turn-credentials"))
      .then(r => r.ok ? r.json() : null)
      .then(data => {
        if (data?.iceServers?.length) {
          iceServersRef.current = [
            { urls: "stun:stun.l.google.com:19302" },
            { urls: "stun:stun1.l.google.com:19302" },
            ...data.iceServers,
          ];
        }
      })
      .catch(() => {});
  }, []);

  const startTalk = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      viewerMicStreamRef.current = stream;
      const pc = peerConnectionRef.current;
      if (pc) {
        const senders: RTCRtpSender[] = [];
        stream.getAudioTracks().forEach((track) => {
          const sender = pc.addTrack(track, stream);
          senders.push(sender);
        });
        viewerAudioSendersRef.current = senders;
      }
      setTalkActive(true);
      setTalkMuted(false);
    } catch (err) {
      console.error("[Talk] Mic access denied:", err);
    }
  };

  const stopTalk = () => {
    viewerMicStreamRef.current?.getTracks().forEach((t) => t.stop());
    viewerMicStreamRef.current = null;
    const pc = peerConnectionRef.current;
    if (pc) {
      viewerAudioSendersRef.current.forEach((sender) => {
        try { pc.removeTrack(sender); } catch {}
      });
    }
    viewerAudioSendersRef.current = [];
    setTalkActive(false);
    setTalkMuted(false);
  };

  const toggleTalkMute = () => {
    const stream = viewerMicStreamRef.current;
    if (stream) {
      stream.getAudioTracks().forEach((t) => { t.enabled = talkMuted; });
      setTalkMuted(!talkMuted);
    }
  };

  const handleWebRTCOffer = (offer: RTCSessionDescriptionInit, fromId: string) => {
    (async () => {
      try {
        if (peerConnectionRef.current) {
          peerConnectionRef.current.close();
        }
        broadcasterIdRef.current = fromId;
        setVideoState("connecting");

        const pc = new RTCPeerConnection({
          iceServers: iceServersRef.current,
          iceTransportPolicy: "all",
        });
        peerConnectionRef.current = pc;

        pc.ontrack = (event) => {
          if (videoRef.current && event.streams[0]) {
            const stream = event.streams[0];
            const vid = videoRef.current;

            vid.srcObject = stream;
            vid.muted = true;
            vid.playsInline = true;
            vid.autoplay = true;

            const markPlaying = () => {
              setNeedsPlayTap(false);
              setVideoState("connected");
            };

            vid.onplaying = markPlaying;
            vid.ontimeupdate = () => {
              if (vid.currentTime > 0) {
                markPlaying();
                vid.ontimeupdate = null;
              }
            };

            const tryPlay = () => {
              if (!vid.srcObject) return;
              vid.play().catch(() => {
                setNeedsPlayTap(true);
              });
            };

            tryPlay();
            setTimeout(tryPlay, 500);
            setTimeout(tryPlay, 1500);
            setTimeout(tryPlay, 3000);

            setTimeout(() => {
              if (vid.paused && vid.srcObject) {
                setNeedsPlayTap(true);
              }
            }, 4000);

            stream.onaddtrack = () => tryPlay();
            const videoTrack = stream.getVideoTracks()[0];
            if (videoTrack) {
              videoTrack.onunmute = () => tryPlay();
            }
          }
        };

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            sendWsMessage({ type: "webrtc_ice", candidate: e.candidate, targetId: fromId });
          }
        };

        pc.oniceconnectionstatechange = () => {
          console.log(`[WebRTC Viewer] ICE state: ${pc.iceConnectionState}`);
          if (pc.iceConnectionState === "connected" || pc.iceConnectionState === "completed") {
            setVideoState("connected");
          }
        };

        pc.onconnectionstatechange = () => {
          console.log(`[WebRTC Viewer] Connection state: ${pc.connectionState}`);
          if (pc.connectionState === "connected") {
            setVideoState("connected");
          } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
            if (videoRef.current) videoRef.current.srcObject = null;
            setVideoState("failed");
          }
        };

        pc.onnegotiationneeded = async () => {
          try {
            const renegOffer = await pc.createOffer();
            await pc.setLocalDescription(renegOffer);
            sendWsMessage({ type: "webrtc_viewer_offer", offer: renegOffer, targetId: fromId });
          } catch (err) {
            console.error("[WebRTC Viewer] Renegotiation error:", err);
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendWsMessage({ type: "webrtc_answer", answer, targetId: fromId });
      } catch (err) {
        console.error("[WebRTC Viewer] Answer error:", err);
        setVideoState("failed");
      }
    })();
  };

  useEffect(() => {
    fetch(resolveUrl(`/api/shared/${params.token}`))
      .then((r) => {
        if (!r.ok) throw new Error("Session not found or link expired");
        return r.json();
      })
      .then((data) => {
        setSession(data.session);
        setReadings(data.readings);
        setDiagnostics(data.diagnostics);

        subscribeToSession(data.session.id);
      })
      .catch((err) => setError(err.message));

    const unsub = onSessionMessage((msg) => {
      if (msg.type === "subscribed") {
        setWsStatus("connected");
      } else if (msg.type === "error") {
        setWsStatus("error");
      } else if (msg.type === "reading_update") {
        setReadings((prev) => {
          const existing = prev.findIndex((r) => r.id === msg.reading.id);
          if (existing >= 0) {
            const updated = [...prev];
            updated[existing] = msg.reading;
            return updated;
          }
          return [...prev, msg.reading];
        });
        if (msg.diagnostics) setDiagnostics(msg.diagnostics);
      } else if (msg.type === "session_update") {
        setSession(msg.session);
      } else if (msg.type === "viewers") {
        setViewerCount(msg.count);
      } else if (msg.type === "camera_available") {
        setCameraAvailable(msg.available);
        if (msg.available) {
          setVideoState("waiting");
          setNeedsPlayTap(false);
        } else {
          viewerMicStreamRef.current?.getTracks().forEach((t) => t.stop());
          viewerMicStreamRef.current = null;
          viewerAudioSendersRef.current = [];
          setTalkActive(false);
          setTalkMuted(false);
          peerConnectionRef.current?.close();
          peerConnectionRef.current = null;
          broadcasterIdRef.current = null;
          if (videoRef.current) {
            videoRef.current.srcObject = null;
            videoRef.current.onplaying = null;
            videoRef.current.ontimeupdate = null;
          }
          setVideoState("waiting");
          setNeedsPlayTap(false);
        }
      } else if (msg.type === "testo_live_update" && msg.data) {
        setTestoLiveData(msg.data);
      } else if (msg.type === "webrtc_offer" && msg.fromId) {
        handleWebRTCOffer(msg.offer, msg.fromId);
      } else if (msg.type === "webrtc_viewer_answer" && msg.fromId) {
        if (peerConnectionRef.current && msg.answer) {
          peerConnectionRef.current.setRemoteDescription(new RTCSessionDescription(msg.answer)).catch(() => {});
        }
      } else if (msg.type === "webrtc_ice" && msg.fromId) {
        if (peerConnectionRef.current && msg.candidate) {
          peerConnectionRef.current.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
        }
      }
    });

    return () => {
      unsub();
      viewerMicStreamRef.current?.getTracks().forEach((t) => t.stop());
      viewerMicStreamRef.current = null;
      peerConnectionRef.current?.close();
      peerConnectionRef.current = null;
      disconnectWs();
    };
  }, [params.token]);

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-4">
        <Card className="max-w-md w-full">
          <CardContent className="p-6 text-center">
            <Radio className="w-12 h-12 mx-auto mb-4 text-destructive" />
            <h2 className="text-lg font-semibold mb-2">Link Not Available</h2>
            <p className="text-sm text-muted-foreground">{error}</p>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="text-center">
          <Radio className="w-8 h-8 animate-pulse mx-auto mb-2 text-primary" />
          <p className="text-sm text-muted-foreground">Connecting to live session...</p>
        </div>
      </div>
    );
  }

  const latestReading = readings.length > 0 ? readings[readings.length - 1] : null;
  const hasTestoLive = Object.keys(testoLiveData).length > 0;

  const liveReading = latestReading ? {
    ...latestReading,
    ...(hasTestoLive ? Object.fromEntries(
      Object.entries(testoLiveData).filter(([, v]) => v != null).map(([k, v]) => [k, v])
    ) : {}),
  } : (hasTestoLive ? testoLiveData as any : null);

  const lowSatTemp = liveReading?.evaporatingTemp ?? (liveReading?.lowPressure != null ? getSatTemp(liveReading.lowPressure, session.refrigerantType) : null);
  const highSatTemp = liveReading?.condensingTemp ?? (liveReading?.highPressure != null ? getSatTemp(liveReading.highPressure, session.refrigerantType) : null);

  if (liveReading) {
    if (liveReading.superheat == null && liveReading.suctionLineTemp != null && lowSatTemp != null) {
      liveReading.superheat = Math.round((liveReading.suctionLineTemp - lowSatTemp) * 10) / 10;
    } else if (liveReading.superheat == null && liveReading.lowPressure != null && liveReading.suctionLineTemp != null && session) {
      const sh = calculateSuperheat(liveReading.lowPressure, liveReading.suctionLineTemp, session.refrigerantType);
      if (sh != null) liveReading.superheat = sh;
    }
    if (liveReading.subcooling == null && liveReading.liquidLineTemp != null && highSatTemp != null) {
      liveReading.subcooling = Math.round((highSatTemp - liveReading.liquidLineTemp) * 10) / 10;
    } else if (liveReading.subcooling == null && liveReading.highPressure != null && liveReading.liquidLineTemp != null && session) {
      const sc = calculateSubcooling(liveReading.highPressure, liveReading.liquidLineTemp, session.refrigerantType);
      if (sc != null) liveReading.subcooling = sc;
    }
  }

  const tabIcons: { id: TabId; icon: any; label: string }[] = [
    { id: "outdoor", icon: Fan, label: "Condenser" },
    { id: "indoor", icon: Airplay, label: "Air Handler" },
    { id: "electrical", icon: CircuitBoard, label: "Electrical" },
    { id: "environment", icon: CloudSun, label: "Weather" },
  ];

  return (
    <div className="min-h-screen bg-background">
      <div className="max-w-lg mx-auto p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg font-bold" data-testid="text-live-session-name">{session.name}</h1>
            <p className="text-xs text-muted-foreground">{session.systemType} · {session.refrigerantType}</p>
          </div>
          <div className="flex items-center gap-2">
            {cameraAvailable && (
              <Badge variant="outline" className="gap-1 text-[10px]" data-testid="badge-camera">
                <Video className="w-3 h-3 text-red-500" />
                CAM
              </Badge>
            )}
            <Badge variant="outline" className="gap-1" data-testid="badge-live">
              <span className={`w-2 h-2 rounded-full ${wsStatus === "connected" ? "bg-green-500 animate-pulse" : wsStatus === "error" ? "bg-red-500" : "bg-yellow-500 animate-pulse"}`} />
              {wsStatus === "connected" ? "LIVE" : wsStatus === "error" ? "DISCONNECTED" : "CONNECTING..."}
            </Badge>
            {hasTestoLive && (
              <Badge variant="outline" className="gap-1 text-[10px] text-blue-600" data-testid="badge-testo-live">
                <Smartphone className="w-3 h-3" />
                TESTO
              </Badge>
            )}
            {viewerCount > 0 && (
              <Badge variant="secondary" className="gap-1" data-testid="badge-viewers">
                <Users className="w-3 h-3" />
                {viewerCount}
              </Badge>
            )}
          </div>
        </div>

        {cameraAvailable && (
          <div
            className={`relative rounded-lg overflow-hidden bg-black ${videoExpanded ? "aspect-video" : "h-48"}`}
            data-testid="live-camera-feed"
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted={audioMuted}
              className="w-full h-full object-contain"
              onPlaying={() => { setVideoState("connected"); setNeedsPlayTap(false); }}
            />
            {needsPlayTap && (
              <button
                className="absolute inset-0 flex flex-col items-center justify-center bg-black/60 z-10"
                onClick={() => {
                  const vid = videoRef.current;
                  if (!vid) return;
                  setNeedsPlayTap(false);
                  setVideoState("connecting");

                  vid.muted = true;
                  vid.playsInline = true;

                  const attempt = (n: number) => {
                    if (!vid.srcObject || n <= 0) return;
                    vid.play().then(() => {
                      setVideoState("connected");
                    }).catch(() => {
                      setTimeout(() => attempt(n - 1), 500);
                    });
                  };
                  attempt(10);
                }}
                data-testid="button-tap-to-play"
              >
                <Video className="w-10 h-10 text-white mb-2" />
                <p className="text-white text-sm font-medium">Tap to Start Video</p>
                <p className="text-white/60 text-xs mt-1">Tap anywhere on the video to begin playback</p>
              </button>
            )}
            {videoState !== "connected" && !needsPlayTap && (
              <div className="absolute inset-0 flex items-center justify-center">
                <p className="text-white/70 text-xs">
                  {videoState === "waiting" ? "Waiting for camera feed..." :
                   videoState === "connecting" ? "Connecting to camera..." :
                   "Camera connection lost. Waiting for reconnect..."}
                </p>
              </div>
            )}
            <div className="absolute top-2 left-2">
              <Badge variant={videoState === "connected" ? "destructive" : "secondary"} className="gap-1 text-[10px]">
                <span className={`w-1.5 h-1.5 rounded-full ${videoState === "connected" ? "bg-white animate-pulse" : "bg-yellow-400"}`} />
                {videoState === "connected" ? "LIVE CAMERA" : videoState === "connecting" ? "CONNECTING..." : "CAMERA"}
              </Badge>
            </div>
            <div className="absolute top-1 right-1 flex items-center gap-1">
              <Button
                variant="ghost"
                size="icon"
                className={`hover:bg-white/20 h-7 w-7 ${audioMuted ? "text-white/50" : "text-white"}`}
                onClick={() => setAudioMuted(!audioMuted)}
                data-testid="button-toggle-audio"
              >
                {audioMuted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
              </Button>
              {videoState === "connected" && !talkActive && (
                <Button
                  variant="ghost"
                  size="icon"
                  className="text-white hover:bg-white/20 h-7 w-7"
                  onClick={startTalk}
                  data-testid="button-start-talk"
                >
                  <Mic className="w-3.5 h-3.5" />
                </Button>
              )}
              {talkActive && (
                <>
                  <Button
                    variant="ghost"
                    size="icon"
                    className={`hover:bg-white/20 h-7 w-7 ${talkMuted ? "text-red-400" : "text-green-400"}`}
                    onClick={toggleTalkMute}
                    data-testid="button-toggle-talk-mute"
                  >
                    {talkMuted ? <MicOff className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="text-red-400 hover:bg-white/20 h-7 w-7"
                    onClick={stopTalk}
                    data-testid="button-stop-talk"
                  >
                    <MicOff className="w-3.5 h-3.5" />
                  </Button>
                </>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="text-white hover:bg-white/20 h-7 w-7"
                onClick={() => setVideoExpanded(!videoExpanded)}
                data-testid="button-toggle-video-size"
              >
                {videoExpanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              </Button>
            </div>
            {talkActive && (
              <div className="absolute bottom-2 left-2">
                <Badge variant="secondary" className="gap-1 text-[10px] bg-green-600/80 text-white">
                  <Mic className="w-2.5 h-2.5" />
                  {talkMuted ? "MIC MUTED" : "MIC ON"}
                </Badge>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <AnalogGauge
            value={liveReading?.lowPressure}
            satTemp={lowSatTemp}
            min={0} max={300}
            unit="PSIG" label="LOW SIDE"
            color="blue"
          />
          <AnalogGauge
            value={liveReading?.highPressure}
            satTemp={highSatTemp}
            min={0} max={600}
            unit="PSIG" label="HIGH SIDE"
            color="red"
          />
        </div>

        <div className="flex justify-center gap-1 bg-muted/50 rounded-lg p-1">
          {tabIcons.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center gap-0.5 px-3 py-1.5 rounded-md text-[10px] transition-colors ${
                  isActive ? "bg-background shadow-sm text-primary" : "text-muted-foreground hover:text-foreground"
                }`}
                data-testid={`live-tab-${tab.id}`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeTab === "outdoor" && (
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Condenser / Outdoor</p>
              <DataRow label="Low Pressure" value={liveReading?.lowPressure?.toFixed(0)} unit="PSIG" />
              <DataRow label="Low Sat Temp" value={lowSatTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Suction Line Temp" value={liveReading?.suctionLineTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Superheat" value={liveReading?.superheat?.toFixed(1)} unit="°F" highlight />
              <div className="border-t my-2" />
              <DataRow label="High Pressure" value={liveReading?.highPressure?.toFixed(0)} unit="PSIG" />
              <DataRow label="High Sat Temp" value={highSatTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Liquid Line Temp" value={liveReading?.liquidLineTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Subcooling" value={liveReading?.subcooling?.toFixed(1)} unit="°F" highlight />
              <div className="border-t my-2" />
              <DataRow label="Discharge Line Temp" value={liveReading?.dischargeLineTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Compression Ratio" value={liveReading?.compressionRatio?.toFixed(2)} unit=":1" />
              <DataRow label="Outdoor Air Temp" value={liveReading?.outdoorAirTemp?.toFixed(1)} unit="°F" />
            </CardContent>
          </Card>
        )}

        {activeTab === "indoor" && (
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Air Handler / Indoor</p>
              <DataRow label="Return Air Temp" value={liveReading?.returnTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Return RH" value={liveReading?.returnRh?.toFixed(1)} unit="%" />
              <DataRow label="Return Wet Bulb" value={liveReading?.returnWetBulb?.toFixed(1)} unit="°F" />
              {liveReading?.returnTemp != null && liveReading?.returnRh != null && liveReading.returnRh > 0 && (
                <>
                  <DataRow label="Return Dew Point" value={calcDewPoint(liveReading.returnTemp, liveReading.returnRh)?.toFixed(1)} unit="°F" />
                  <DataRow label="Return Enthalpy" value={calcEnthalpy(liveReading.returnTemp, liveReading.returnRh)?.toFixed(1)} unit="BTU/lb" />
                  <DataRow label="Return Hum. Ratio" value={(() => { const w = calcHumidityRatio(liveReading.returnTemp, liveReading.returnRh); return w != null ? (w * 7000).toFixed(1) : undefined; })()} unit="gr/lb" />
                </>
              )}
              <div className="border-t my-2" />
              <DataRow label="Supply Air Temp" value={liveReading?.supplyTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Supply RH" value={liveReading?.supplyRh?.toFixed(1)} unit="%" />
              <DataRow label="Supply Wet Bulb" value={liveReading?.supplyWetBulb?.toFixed(1)} unit="°F" />
              {liveReading?.supplyTemp != null && liveReading?.supplyRh != null && liveReading.supplyRh > 0 && (
                <>
                  <DataRow label="Supply Dew Point" value={calcDewPoint(liveReading.supplyTemp, liveReading.supplyRh)?.toFixed(1)} unit="°F" />
                  <DataRow label="Supply Enthalpy" value={calcEnthalpy(liveReading.supplyTemp, liveReading.supplyRh)?.toFixed(1)} unit="BTU/lb" />
                  <DataRow label="Supply Hum. Ratio" value={(() => { const w = calcHumidityRatio(liveReading.supplyTemp, liveReading.supplyRh); return w != null ? (w * 7000).toFixed(1) : undefined; })()} unit="gr/lb" />
                </>
              )}
              <div className="border-t my-2" />
              {liveReading?.returnTemp != null && liveReading?.supplyTemp != null && (
                <DataRow label="Temperature Split" value={(liveReading.returnTemp - liveReading.supplyTemp).toFixed(1)} unit="°F" highlight />
              )}
              {liveReading?.returnTemp != null && liveReading?.returnRh != null && liveReading?.supplyTemp != null && liveReading?.supplyRh != null && liveReading.returnRh > 0 && liveReading.supplyRh > 0 && (() => {
                const rEnt = calcEnthalpy(liveReading.returnTemp!, liveReading.returnRh!);
                const sEnt = calcEnthalpy(liveReading.supplyTemp!, liveReading.supplyRh!);
                if (rEnt != null && sEnt != null) {
                  return <DataRow label="Enthalpy Diff" value={(rEnt - sEnt).toFixed(1)} unit="BTU/lb" highlight />;
                }
                return null;
              })()}
              <DataRow label="Static Pressure" value={liveReading?.totalExternalStaticPressure?.toFixed(2)} unit="inH₂O" />
              <DataRow label="Estimated Airflow" value={liveReading?.airflowEstimated?.toFixed(0)} unit="SCFM" />
            </CardContent>
          </Card>
        )}

        {activeTab === "electrical" && (
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Electrical</p>
              <DataRow label="Condenser Voltage" value={liveReading?.condenserVoltage?.toFixed(0)} unit="V" />
              <DataRow label="Condenser Amperage" value={liveReading?.condenserAmperage?.toFixed(1)} unit="A" />
              <DataRow label="Condenser Power Factor" value={liveReading?.condenserPowerFactor?.toFixed(2)} />
              <DataRow label="Condenser Power" value={liveReading?.condenserPower?.toFixed(0)} unit="W" />
              <div className="border-t my-2" />
              <DataRow label="AHU Voltage" value={liveReading?.ahuVoltage?.toFixed(0)} unit="V" />
              <DataRow label="AHU Amperage" value={liveReading?.ahuAmperage?.toFixed(1)} unit="A" />
              <DataRow label="AHU Power Factor" value={liveReading?.ahuPowerFactor?.toFixed(2)} />
              <DataRow label="AHU Power" value={liveReading?.ahuPower?.toFixed(0)} unit="W" />
            </CardContent>
          </Card>
        )}

        {activeTab === "environment" && (
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Weather Conditions</p>
              <DataRow label="Atmospheric Pressure" value={liveReading?.atmosphericPressure?.toFixed(3)} unit="PSIA" />
              <DataRow label="Elevation" value={liveReading?.elevation?.toFixed(0)} unit="ft" />
              <DataRow label="Temperature" value={liveReading?.weatherTemp?.toFixed(1)} unit="°F" />
              <DataRow label="Humidity" value={liveReading?.weatherHumidity?.toFixed(1)} unit="%" />
              <DataRow label="Dew Point" value={liveReading?.dewPoint?.toFixed(1)} unit="°F" />
            </CardContent>
          </Card>
        )}

        {diagnostics.length > 0 && (
          <Card>
            <CardContent className="p-4">
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2">Diagnostics</p>
              <div className="space-y-1">
                {diagnostics.map((d) => (
                  <div key={d.id} className="flex items-center justify-between py-1">
                    <span className="text-xs">{d.parameter}</span>
                    <Badge
                      variant={d.status === "pass" ? "default" : d.status === "fail" ? "destructive" : "secondary"}
                      className="text-[10px]"
                    >
                      {d.status === "pass" ? "✓" : d.status === "fail" ? "✗" : "⚠"} {d.value} {d.unit}
                    </Badge>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        <p className="text-[10px] text-center text-muted-foreground pt-2">
          HVAC Pro Live View · Read-only · Updates in real-time
        </p>
      </div>
    </div>
  );
}
