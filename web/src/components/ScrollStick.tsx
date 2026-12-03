"use client";
/**
 * On-screen stick for a frame view. Push it to scroll the computer:
 * up, down, left, and right. The picture itself stays free for taps and pinch-zoom.
 */
import { useEffect, useRef, useState } from "react";

const BASE = 92;
const THUMB = 36;
const TRAVEL = 26;
const DEAD = 8;

interface Props {
  onScroll: (deltaX: number, deltaY: number) => void;
}

export function ScrollStick({ onScroll }: Props) {
  const baseRef = useRef<HTMLDivElement>(null);
  const thumbRef = useRef({ x: 0, y: 0 });
  const dragging = useRef(false);
  const onScrollRef = useRef(onScroll);
  const [thumb, setThumb] = useState({ x: 0, y: 0 });
  onScrollRef.current = onScroll;

  useEffect(() => {
    const id = setInterval(() => {
      if (!dragging.current) return;
      const { x, y } = thumbRef.current;
      const mag = Math.hypot(x, y);
      if (mag < DEAD) return;
      const power = Math.min(1, (mag - DEAD) / (TRAVEL - DEAD));
      const steps = power > 0.65 ? 3 : power > 0.3 ? 2 : 1;
      const deltaX = Math.round((x / mag) * steps);
      const deltaY = Math.round((-y / mag) * steps);
      if (!deltaX && !deltaY) return;
      onScrollRef.current(deltaX, deltaY);
    }, 80);
    return () => clearInterval(id);
  }, []);

  function place(clientX: number, clientY: number) {
    const rect = baseRef.current!.getBoundingClientRect();
    let x = clientX - (rect.left + rect.width / 2);
    let y = clientY - (rect.top + rect.height / 2);
    const mag = Math.hypot(x, y);
    if (mag > TRAVEL) {
      x = (x / mag) * TRAVEL;
      y = (y / mag) * TRAVEL;
    }
    const next = { x, y };
    thumbRef.current = next;
    setThumb(next);
  }

  function release() {
    dragging.current = false;
    const next = { x: 0, y: 0 };
    thumbRef.current = next;
    setThumb(next);
  }

  return (
    <div
      ref={baseRef}
      data-overlay=""
      title="Scroll"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragging.current = true;
        place(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (!dragging.current) return;
        e.preventDefault();
        e.stopPropagation();
        place(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        e.stopPropagation();
        release();
      }}
      onPointerCancel={release}
      onClick={(e) => e.stopPropagation()}
      style={{
        position: "absolute",
        right: 12,
        bottom: 12,
        zIndex: 6,
        width: BASE,
        height: BASE,
        borderRadius: "50%",
        background: "rgba(0,0,0,0.45)",
        border: "1px solid rgba(255,255,255,0.2)",
        touchAction: "none",
        userSelect: "none",
      }}
    >
      {[
        { top: 7, left: "50%", width: 2, height: 8, transform: "translateX(-50%)" },
        { bottom: 7, left: "50%", width: 2, height: 8, transform: "translateX(-50%)" },
        { left: 7, top: "50%", width: 8, height: 2, transform: "translateY(-50%)" },
        { right: 7, top: "50%", width: 8, height: 2, transform: "translateY(-50%)" },
      ].map((mark, i) => (
        <div
          key={i}
          style={{
            position: "absolute",
            background: "rgba(255,255,255,0.4)",
            borderRadius: 1,
            pointerEvents: "none",
            ...mark,
          }}
        />
      ))}
      <div
        style={{
          position: "absolute",
          left: "50%",
          top: "50%",
          width: THUMB,
          height: THUMB,
          borderRadius: "50%",
          background: "rgba(255,255,255,0.92)",
          transform: `translate(calc(-50% + ${thumb.x}px), calc(-50% + ${thumb.y}px))`,
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
