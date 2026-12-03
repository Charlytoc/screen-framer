"use client";
/**
 * VideoStream
 * Shows the remote screen (live video or the latest still picture). In "draw" mode the user adjusts 4 edge handles
 * (iOS-style crop UI) to define a frame region, then taps "Save region".
 *
 * On a phone, one finger taps and scrolls the remote desktop. Two fingers
 * pinch-zoom and drag the main view only. Click and scroll math follow that
 * zoom, so a tap still lands on the pixel under the finger.
 */
import { useEffect, useRef, useState } from "react";
import type { MonitorInfo } from "@/lib/types";
import { useRemoteKeyboard } from "@/lib/useRemoteKeyboard";
import type { Screen } from "@/lib/useSignaling";
import { RefreshIcon, ScreenMedia } from "./ScreenMedia";

type Edge = "top" | "bottom" | "left" | "right";
interface Crop { x1: number; y1: number; x2: number; y2: number }

interface Props {
  screen:      Screen;
  monitor:     MonitorInfo | null;
  drawMode:    boolean;
  onFrameDraw: (rect: { x: number; y: number; width: number; height: number }) => void;
  sendAction?: (action: Record<string, unknown>) => void;
  /** Forward physical keys to the agent. Off while a FrameModal is open. */
  remoteKeyboard?: boolean;
  /** Manual mode: show a refresh button that asks for a new picture. */
  onRefresh?: () => void;
  refreshing?: boolean;
}

const HANDLE = 36; // px — touch target size for each edge handle
const MIN_SCALE = 1;
const MAX_SCALE = 4;

interface View { scale: number; panX: number; panY: number }

/** Keep the scaled picture covering the container, between 1× and 4×. */
function clampView(scale: number, panX: number, panY: number, w: number, h: number): View {
  const s = Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
  const maxX = ((s - 1) * w) / 2;
  const maxY = ((s - 1) * h) / 2;
  return {
    scale: s,
    panX: Math.min(maxX, Math.max(-maxX, panX)),
    panY: Math.min(maxY, Math.max(-maxY, panY)),
  };
}

export function VideoStream({ screen, monitor, drawMode, onFrameDraw, sendAction, remoteKeyboard = true, onRefresh, refreshing = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const activeEdge   = useRef<Edge | null>(null);
  const [crop, setCrop] = useState<Crop>({ x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.9 });

  const { flushKeyboard } = useRemoteKeyboard({
    enabled: Boolean(sendAction) && remoteKeyboard && !drawMode,
    sendAction: sendAction ?? (() => {}),
  });
  const suppressClickRef = useRef(false);
  const touchScrollRef   = useRef<{ y: number } | null>(null);
  const viewRef          = useRef<View>({ scale: 1, panX: 0, panY: 0 });
  const [view, setView]  = useState<View>({ scale: 1, panX: 0, panY: 0 });
  const scrollApiRef     = useRef({
    drawMode: false,
    sendScroll: (_x: number, _y: number, _dy: number) => {},
    moveEdge:   (_x: number, _y: number) => {},
    emitClick:  (_x: number, _y: number) => {},
  });

  // Reset crop to a centered default whenever draw mode is entered.
  // Zoom is for watching only — the crop handles sit on the unscaled picture.
  useEffect(() => {
    if (!drawMode) return;
    setCrop({ x1: 0.1, y1: 0.1, x2: 0.9, y2: 0.9 });
    if (viewRef.current.scale === 1 && viewRef.current.panX === 0 && viewRef.current.panY === 0) return;
    const next = { scale: 1, panX: 0, panY: 0 };
    viewRef.current = next;
    setView(next);
  }, [drawMode]);

  function clientFrac(clientX: number, clientY: number) {
    const r = containerRef.current!.getBoundingClientRect();
    return {
      rx: Math.max(0, Math.min(1, (clientX - r.left) / r.width)),
      ry: Math.max(0, Math.min(1, (clientY - r.top)  / r.height)),
    };
  }

  /**
   * Map a screen point → monitor-relative [0,1].
   * Undo pinch pan/scale first (transform is translate then scale around the
   * center), then account for object-fit letterboxing.
   */
  function clientToMonitorRel(clientX: number, clientY: number) {
    if (!monitor) return { rel_x: 0.5, rel_y: 0.5 };
    const rect = containerRef.current!.getBoundingClientRect();
    const { scale, panX, panY } = viewRef.current;
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const localX = (clientX - rect.left - panX - cx) / scale + cx;
    const localY = (clientY - rect.top  - panY - cy) / scale + cy;
    const monAspect = monitor.width / monitor.height;
    const conAspect = rect.width / rect.height;
    let lx = 0, ly = 0, lw = 1, lh = 1;
    if (conAspect > monAspect) { lw = monAspect / conAspect; lx = (1 - lw) / 2; }
    else                       { lh = conAspect / monAspect; ly = (1 - lh) / 2; }
    return {
      rel_x: Math.max(0, Math.min(1, (localX / rect.width  - lx) / lw)),
      rel_y: Math.max(0, Math.min(1, (localY / rect.height - ly) / lh)),
    };
  }

  function sendScroll(clientX: number, clientY: number, delta_y: number) {
    if (!sendAction || !monitor || !delta_y || !remoteKeyboard) return;
    flushKeyboard();
    const { rel_x, rel_y } = clientToMonitorRel(clientX, clientY);
    sendAction({
      type: "scroll", delta_y, rel_x, rel_y,
      monitor_width: monitor.width, monitor_height: monitor.height,
    });
  }

  function moveEdge(clientX: number, clientY: number) {
    const edge = activeEdge.current;
    if (!edge) return;
    const { rx, ry } = clientFrac(clientX, clientY);
    const MIN = 0.05;
    setCrop(prev => {
      switch (edge) {
        case "top":    return { ...prev, y1: Math.min(prev.y2 - MIN, Math.max(0, ry)) };
        case "bottom": return { ...prev, y2: Math.max(prev.y1 + MIN, Math.min(1, ry)) };
        case "left":   return { ...prev, x1: Math.min(prev.x2 - MIN, Math.max(0, rx)) };
        case "right":  return { ...prev, x2: Math.max(prev.x1 + MIN, Math.min(1, rx)) };
      }
    });
  }

  function emitClick(clientX: number, clientY: number) {
    if (drawMode || !sendAction || !monitor) return;
    flushKeyboard();
    const { rel_x, rel_y } = clientToMonitorRel(clientX, clientY);
    sendAction({
      type: "mouse_click", rel_x, rel_y, button: "left", clicks: 1,
      monitor_width: monitor.width, monitor_height: monitor.height,
    });
  }

  scrollApiRef.current = { drawMode, sendScroll, moveEdge, emitClick };

  function confirmCrop() {
    if (!monitor) return;
    const { width: cw, height: ch } = containerRef.current!.getBoundingClientRect();
    const monAspect = monitor.width / monitor.height;
    const conAspect = cw / ch;
    let lx = 0, ly = 0, lw = 1, lh = 1;
    if (conAspect > monAspect) { lw = monAspect / conAspect; lx = (1 - lw) / 2; }
    else                       { lh = conAspect / monAspect; ly = (1 - lh) / 2; }

    const toMon = (rx: number, ry: number) => ({
      mx: Math.max(0, Math.min(1, (rx - lx) / lw)),
      my: Math.max(0, Math.min(1, (ry - ly) / lh)),
    });
    const { mx: mx1, my: my1 } = toMon(crop.x1, crop.y1);
    const { mx: mx2, my: my2 } = toMon(crop.x2, crop.y2);

    onFrameDraw({
      x:      Math.round(mx1 * monitor.width),
      y:      Math.round(my1 * monitor.height),
      width:  Math.round((mx2 - mx1) * monitor.width),
      height: Math.round((my2 - my1) * monitor.height),
    });
  }

  // ── Tap-to-click (normal mode) ──────────────────────────────────────────────

  function handleTap(e: React.MouseEvent<HTMLDivElement>) {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    emitClick(e.clientX, e.clientY);
  }

  function resetView() {
    const next = { scale: 1, panX: 0, panY: 0 };
    viewRef.current = next;
    setView(next);
  }

  // Native non-passive listeners (React onWheel/onTouchMove are passive).
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    let pending = 0;
    let pendingXY = { x: 0, y: 0 };
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    let clickTimer: ReturnType<typeof setTimeout> | null = null;
    let gesture: "none" | "tap" | "scroll" | "pinch" = "none";
    let lastTap: { x: number; y: number; t: number } | null = null;
    let pinch: {
      startDist: number;
      startMidX: number;
      startMidY: number;
      startScale: number;
      startPanX: number;
      startPanY: number;
    } | null = null;

    const flushScroll = () => {
      flushTimer = null;
      if (!pending) return;
      const dy = pending;
      pending = 0;
      scrollApiRef.current.sendScroll(pendingXY.x, pendingXY.y, dy);
    };

    const cancelPendingClick = () => {
      if (!clickTimer) return;
      clearTimeout(clickTimer);
      clickTimer = null;
    };

    const onWheel = (e: WheelEvent) => {
      if (scrollApiRef.current.drawMode) return;
      e.preventDefault();
      pendingXY = { x: e.clientX, y: e.clientY };
      const steps = Math.max(1, Math.min(6, Math.round(Math.abs(e.deltaY) / 80) || 1));
      pending += e.deltaY > 0 ? -steps : steps;
      if (!flushTimer) flushTimer = setTimeout(flushScroll, 50);
    };

    const beginPinch = (e: TouchEvent) => {
      if (e.touches.length < 2) return;
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      pending = 0;
      gesture = "pinch";
      suppressClickRef.current = true;
      touchScrollRef.current = null;
      cancelPendingClick();
      lastTap = null;
      const rect = el.getBoundingClientRect();
      const a = e.touches[0];
      const b = e.touches[1];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const v = viewRef.current;
      pinch = {
        startDist: Math.max(dist, 1),
        startMidX: (a.clientX + b.clientX) / 2 - rect.left,
        startMidY: (a.clientY + b.clientY) / 2 - rect.top,
        startScale: v.scale,
        startPanX: v.panX,
        startPanY: v.panY,
      };
    };

    // Zoom around the midpoint between the two fingers, and follow that
    // midpoint so a two-finger drag pans the zoomed picture.
    const movePinch = (e: TouchEvent) => {
      if (!pinch || e.touches.length < 2) return;
      const rect = el.getBoundingClientRect();
      const a = e.touches[0];
      const b = e.touches[1];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      const midX = (a.clientX + b.clientX) / 2 - rect.left;
      const midY = (a.clientY + b.clientY) / 2 - rect.top;
      const scale = pinch.startScale * (dist / pinch.startDist);
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const localDx = (pinch.startMidX - pinch.startPanX - cx) / pinch.startScale;
      const localDy = (pinch.startMidY - pinch.startPanY - cy) / pinch.startScale;
      const next = clampView(
        scale,
        midX - cx - localDx * scale,
        midY - cy - localDy * scale,
        rect.width,
        rect.height,
      );
      viewRef.current = next;
      setView(next);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (scrollApiRef.current.drawMode) return;
      const node = e.target as Node | null;
      const target = node instanceof Element ? node : node?.parentElement ?? null;
      if (target?.closest("[data-overlay]")) {
        cancelPendingClick();
        lastTap = null;
        return;
      }
      if (e.touches.length >= 2) {
        beginPinch(e);
        return;
      }
      if (gesture === "pinch") return;
      cancelPendingClick();
      gesture = "tap";
      touchScrollRef.current = { y: e.touches[0].clientY };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (scrollApiRef.current.drawMode) {
        if (activeEdge.current && e.touches.length >= 1) {
          e.preventDefault();
          scrollApiRef.current.moveEdge(e.touches[0].clientX, e.touches[0].clientY);
        }
        return;
      }
      if (e.touches.length >= 2) {
        if (gesture !== "pinch") beginPinch(e);
        e.preventDefault();
        movePinch(e);
        return;
      }
      if (gesture === "pinch") {
        e.preventDefault();
        return;
      }
      const state = touchScrollRef.current;
      if (!state || e.touches.length !== 1) return;
      const y = e.touches[0].clientY;
      const dy = state.y - y;
      if (Math.abs(dy) < 18) return;
      e.preventDefault();
      gesture = "scroll";
      lastTap = null;
      suppressClickRef.current = true;
      pendingXY = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      const steps = Math.max(1, Math.min(4, Math.round(Math.abs(dy) / 28)));
      pending += dy > 0 ? steps : -steps;
      state.y = y;
      if (!flushTimer) flushTimer = setTimeout(flushScroll, 50);
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (scrollApiRef.current.drawMode) {
        touchScrollRef.current = null;
        activeEdge.current = null;
        return;
      }
      if (e.touches.length >= 2) return;
      if (e.touches.length === 1) {
        pinch = null;
        return;
      }

      const finished = gesture;
      gesture = "none";
      pinch = null;
      touchScrollRef.current = null;
      activeEdge.current = null;
      if (flushTimer) { clearTimeout(flushTimer); flushScroll(); }

      if (finished === "scroll" || finished === "pinch") {
        suppressClickRef.current = true;
        lastTap = null;
        return;
      }
      if (finished !== "tap") return;

      const t = e.changedTouches[0];
      if (!t || viewRef.current.scale <= 1.02) {
        lastTap = null;
        return;
      }

      // While zoomed, hold the click briefly so a second tap can fit the
      // picture instead of clicking the remote desktop.
      suppressClickRef.current = true;
      const now = performance.now();
      if (
        lastTap &&
        now - lastTap.t < 320 &&
        Math.hypot(t.clientX - lastTap.x, t.clientY - lastTap.y) < 36
      ) {
        lastTap = null;
        const next = { scale: 1, panX: 0, panY: 0 };
        viewRef.current = next;
        setView(next);
        return;
      }
      lastTap = { x: t.clientX, y: t.clientY, t: now };
      const x = t.clientX;
      const y = t.clientY;
      clickTimer = setTimeout(() => {
        clickTimer = null;
        scrollApiRef.current.emitClick(x, y);
      }, 280);
    };

    const onTouchCancel = () => {
      gesture = "none";
      pinch = null;
      touchScrollRef.current = null;
      activeEdge.current = null;
      lastTap = null;
      cancelPendingClick();
      if (flushTimer) { clearTimeout(flushTimer); flushTimer = null; }
      pending = 0;
      suppressClickRef.current = true;
    };

    const preventGesture = (e: Event) => e.preventDefault();

    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd);
    el.addEventListener("touchcancel", onTouchCancel);
    el.addEventListener("gesturestart", preventGesture, { passive: false });
    el.addEventListener("gesturechange", preventGesture, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchCancel);
      el.removeEventListener("gesturestart", preventGesture);
      el.removeEventListener("gesturechange", preventGesture);
      if (flushTimer) clearTimeout(flushTimer);
      cancelPendingClick();
    };
  }, []);

  // ── Edge handle helpers ─────────────────────────────────────────────────────

  function edgeHandleProps(edge: Edge) {
    return {
      onMouseDown: (e: React.MouseEvent)  => { e.preventDefault(); e.stopPropagation(); activeEdge.current = edge; },
      onTouchStart:(e: React.TouchEvent)  => { e.preventDefault(); e.stopPropagation(); activeEdge.current = edge; },
    };
  }

  const { x1, y1, x2, y2 } = crop;
  const cw = `${(x2 - x1) * 100}%`;
  const ch = `${(y2 - y1) * 100}%`;

  return (
    <div
      ref={containerRef}
      onClick={handleTap}
      onMouseMove={(e) => { if (drawMode && activeEdge.current) moveEdge(e.clientX, e.clientY); }}
      onMouseUp={() => { activeEdge.current = null; }}
      onMouseLeave={() => { activeEdge.current = null; }}
      style={{
        position: "relative", width: "100%", height: "100%",
        background: "#000", overflow: "hidden",
        userSelect: "none", WebkitUserSelect: "none",
        touchAction: "none",
      }}
    >
      <ScreenMedia
        screen={screen}
        style={{
          width: "100%", height: "100%", objectFit: "contain", display: "block",
          // translate then scale, both around the center. clientToMonitorRel inverts this.
          transform: drawMode || (view.scale === 1 && view.panX === 0 && view.panY === 0)
            ? undefined
            : `translate(${view.panX}px, ${view.panY}px) scale(${view.scale})`,
          transformOrigin: "center center",
        }}
      />

      {!drawMode && view.scale > 1.02 && (
        <button
          type="button"
          data-overlay=""
          title="Fit"
          onClick={(e) => { e.stopPropagation(); resetView(); }}
          style={{
            position: "absolute", top: 10, right: 10, zIndex: 5,
            padding: "6px 12px", borderRadius: 14,
            border: "1px solid rgba(255,255,255,0.2)",
            background: "rgba(0,0,0,0.55)", color: "#fff",
            fontSize: 12, fontWeight: 600, cursor: "pointer",
          }}
        >
          Fit
        </button>
      )}

      {onRefresh && !drawMode && (
        <button
          type="button"
          data-overlay=""
          title="Refresh screen"
          onClick={(e) => { e.stopPropagation(); onRefresh(); }}
          style={{
            position: "absolute", right: 12, bottom: 12, zIndex: 5,
            width: 44, height: 44, borderRadius: "50%",
            display: "flex", alignItems: "center", justifyContent: "center",
            border: "1px solid rgba(255,255,255,0.2)",
            background: "rgba(0,0,0,0.6)", color: "#fff", cursor: "pointer",
          }}
        >
          <RefreshIcon spinning={refreshing} />
        </button>
      )}

      {!screen.stream && !screen.snapshot && (
        <div style={{
          position: "absolute", inset: 0,
          display: "flex", alignItems: "center", justifyContent: "center",
          color: "#666", fontSize: 14,
        }}>
          Waiting for screen…
        </div>
      )}

      {drawMode && (
        <>
          {/* ── Darkened overlay outside the crop ─────────────────────────── */}
          {/* top */}
          <div style={{ position: "absolute", inset: 0, bottom: `${(1 - y1) * 100}%`, background: "rgba(0,0,0,0.55)", pointerEvents: "none" }} />
          {/* bottom */}
          <div style={{ position: "absolute", inset: 0, top: `${y2 * 100}%`, background: "rgba(0,0,0,0.55)", pointerEvents: "none" }} />
          {/* left */}
          <div style={{ position: "absolute", top: `${y1 * 100}%`, bottom: `${(1 - y2) * 100}%`, left: 0, width: `${x1 * 100}%`, background: "rgba(0,0,0,0.55)", pointerEvents: "none" }} />
          {/* right */}
          <div style={{ position: "absolute", top: `${y1 * 100}%`, bottom: `${(1 - y2) * 100}%`, right: 0, width: `${(1 - x2) * 100}%`, background: "rgba(0,0,0,0.55)", pointerEvents: "none" }} />

          {/* ── Crop border ─────────────────────────────────────────────────── */}
          <div style={{
            position: "absolute",
            left: `${x1 * 100}%`, top: `${y1 * 100}%`,
            width: cw, height: ch,
            border: "1.5px solid rgba(255,255,255,0.85)",
            boxSizing: "border-box", pointerEvents: "none",
          }} />

          {/* ── Rule-of-thirds grid (subtle) ─────────────────────────────── */}
          {[1, 2].map(i => (
            <div key={`gv${i}`} style={{
              position: "absolute",
              left: `${(x1 + (x2 - x1) * i / 3) * 100}%`,
              top: `${y1 * 100}%`, width: 1, height: ch,
              background: "rgba(255,255,255,0.15)", pointerEvents: "none",
            }} />
          ))}
          {[1, 2].map(i => (
            <div key={`gh${i}`} style={{
              position: "absolute",
              top: `${(y1 + (y2 - y1) * i / 3) * 100}%`,
              left: `${x1 * 100}%`, height: 1, width: cw,
              background: "rgba(255,255,255,0.15)", pointerEvents: "none",
            }} />
          ))}

          {/* ── Edge handles ────────────────────────────────────────────────── */}

          {/* Top */}
          <div {...edgeHandleProps("top")} style={{
            position: "absolute", cursor: "ns-resize",
            left: `${x1 * 100}%`, top: `${y1 * 100}%`,
            width: cw, height: HANDLE,
            transform: "translateY(-50%)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{ width: 44, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.9)" }} />
          </div>

          {/* Bottom */}
          <div {...edgeHandleProps("bottom")} style={{
            position: "absolute", cursor: "ns-resize",
            left: `${x1 * 100}%`, top: `${y2 * 100}%`,
            width: cw, height: HANDLE,
            transform: "translateY(-50%)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{ width: 44, height: 4, borderRadius: 2, background: "rgba(255,255,255,0.9)" }} />
          </div>

          {/* Left */}
          <div {...edgeHandleProps("left")} style={{
            position: "absolute", cursor: "ew-resize",
            left: `${x1 * 100}%`, top: `${y1 * 100}%`,
            width: HANDLE, height: ch,
            transform: "translateX(-50%)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{ width: 4, height: 44, borderRadius: 2, background: "rgba(255,255,255,0.9)" }} />
          </div>

          {/* Right */}
          <div {...edgeHandleProps("right")} style={{
            position: "absolute", cursor: "ew-resize",
            left: `${x2 * 100}%`, top: `${y1 * 100}%`,
            width: HANDLE, height: ch,
            transform: "translateX(-50%)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{ width: 4, height: 44, borderRadius: 2, background: "rgba(255,255,255,0.9)" }} />
          </div>

          {/* ── Confirm button ───────────────────────────────────────────────── */}
          <button
            onClick={confirmCrop}
            style={{
              position: "absolute", bottom: 20, left: "50%",
              transform: "translateX(-50%)",
              padding: "10px 28px", borderRadius: 24,
              border: "none", background: "#3b82f6", color: "#fff",
              fontSize: 15, fontWeight: 600, cursor: "pointer",
              boxShadow: "0 2px 12px rgba(0,0,0,0.5)",
              zIndex: 10,
            }}
          >
            Save region
          </button>
        </>
      )}
    </div>
  );
}
