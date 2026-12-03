"use client";
/**
 * Manages the WebSocket to the server and how the screen reaches the browser.
 *
 * Two view modes:
 *   - "manual": the agent sends a still JPEG when asked (refresh button) and
 *     twice after each action. No video stream, so it uses little data.
 *   - "live": a WebRTC video stream. ICE strategy: "gather-complete before send".
 *
 * Auto-reconnects: when the WebSocket closes, retries after RECONNECT_DELAY ms.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { WS } from "./api";

export type ConnState = "idle" | "connecting" | "connected" | "error";
export type ViewMode = "manual" | "live";

export interface Screen {
  stream:   MediaStream | null;
  snapshot: string | null;
}

const RECONNECT_DELAY = 3000;
const REFRESH_TIMEOUT = 10000;

export function useSignaling() {
  const wsRef      = useRef<WebSocket | null>(null);
  const pcRef      = useRef<RTCPeerConnection | null>(null);
  const cancelRef  = useRef(false);
  const timerRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const modeRef    = useRef<ViewMode>("manual");

  const [stream,     setStream]     = useState<MediaStream | null>(null);
  const [snapshot,   setSnapshot]   = useState<string | null>(null);
  const [status,     setStatus]     = useState<ConnState>("idle");
  const [mode,       setModeState]  = useState<ViewMode>("manual");
  const [refreshing, setRefreshing] = useState(false);
  const [connId,     setConnId]     = useState(0);

  const sendWs = useCallback((msg: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(msg));
    }
  }, []);

  const markRefreshing = useCallback(() => {
    setRefreshing(true);
    if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
    refreshTimerRef.current = setTimeout(() => setRefreshing(false), REFRESH_TIMEOUT);
  }, []);

  /** Ask the agent for a new still picture of the screen. */
  const refresh = useCallback((force = false) => {
    markRefreshing();
    sendWs({ type: "snapshot", force });
  }, [markRefreshing, sendWs]);

  /** Send an action to the agent (type_text, key_combo, mouse_click, scroll). */
  const sendAction = useCallback(
    ({ type: action, ...rest }: Record<string, unknown>) => {
      const manual = modeRef.current === "manual";
      if (manual) markRefreshing();
      sendWs({ type: "action", action, ...rest, refresh: manual });
    },
    [markRefreshing, sendWs]
  );

  const setMode = useCallback((next: ViewMode) => {
    modeRef.current = next;
    setModeState(next);
  }, []);

  useEffect(() => {
    cancelRef.current = false;

    function connect() {
      if (cancelRef.current) return;
      setStatus("connecting");

      const ws = new WebSocket(WS);
      wsRef.current = ws;

      ws.onopen = () => {
        if (cancelRef.current) { ws.close(); return; }
        setConnId((n) => n + 1);
      };

      ws.onmessage = async (ev) => {
        const msg = JSON.parse(ev.data as string);
        if (msg.type === "answer" && pcRef.current) {
          await pcRef.current.setRemoteDescription(
            new RTCSessionDescription({ type: "answer", sdp: msg.sdp })
          );
        } else if (msg.type === "snapshot") {
          if (msg.data) setSnapshot(`data:image/jpeg;base64,${msg.data}`);
          setRefreshing(false);
          setStatus("connected");
        }
      };

      ws.onerror = () => { if (!cancelRef.current) setStatus("error"); };

      ws.onclose = () => {
        if (cancelRef.current) return;
        pcRef.current?.close();
        pcRef.current = null;
        setStatus("idle");
        setStream(null);
        setRefreshing(false);
        timerRef.current = setTimeout(connect, RECONNECT_DELAY);
      };
    }

    connect();

    return () => {
      cancelRef.current = true;
      if (timerRef.current) clearTimeout(timerRef.current);
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      wsRef.current?.close();
      pcRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (connId === 0) return;

    if (mode === "manual") {
      sendWs({ type: "snapshot", force: true });
      return;
    }

    let cancelled = false;
    const pc = new RTCPeerConnection();
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      if (ev.streams[0] && !cancelled) {
        setStream(ev.streams[0]);
        setStatus("connected");
      }
    };

    pc.addTransceiver("video", { direction: "recvonly" });

    (async () => {
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await gatherComplete(pc);
      if (!cancelled) {
        sendWs({ type: pc.localDescription!.type, sdp: pc.localDescription!.sdp });
      }
    })();

    return () => {
      cancelled = true;
      pc.close();
      if (pcRef.current === pc) pcRef.current = null;
      setStream(null);
      sendWs({ type: "stop_stream" });
    };
  }, [mode, connId, sendWs]);

  const screen: Screen = { stream, snapshot };

  return { screen, status, sendAction, mode, setMode, refresh, refreshing };
}

function gatherComplete(pc: RTCPeerConnection, timeout = 5000): Promise<void> {
  return new Promise((resolve) => {
    if (pc.iceGatheringState === "complete") { resolve(); return; }
    const t = setTimeout(resolve, timeout);
    const check = () => {
      if (pc.iceGatheringState === "complete") {
        clearTimeout(t);
        pc.removeEventListener("icegatheringstatechange", check);
        resolve();
      }
    };
    pc.addEventListener("icegatheringstatechange", check);
  });
}
