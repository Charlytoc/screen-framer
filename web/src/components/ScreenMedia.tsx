"use client";
/**
 * Shows the remote screen: the live video in live mode, or the latest still
 * picture in manual mode. Callers size and crop it with `style`.
 */
import { useEffect, useRef, type CSSProperties } from "react";
import type { Screen } from "@/lib/useSignaling";

interface Props {
  screen: Screen;
  style:  CSSProperties;
}

export function ScreenMedia({ screen, style }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = screen.stream;
  }, [screen.stream]);

  if (screen.stream) {
    return <video ref={videoRef} autoPlay playsInline muted style={style} />;
  }
  if (screen.snapshot) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={screen.snapshot} alt="" draggable={false} style={style} />;
  }
  return null;
}

export function RefreshIcon({ spinning }: { spinning: boolean }) {
  return (
    <svg
      width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"
      style={spinning ? { animation: "screen-use-spin 0.9s linear infinite" } : undefined}
    >
      <path d="M21 12a9 9 0 1 1-2.64-6.36" />
      <path d="M21 3v6h-6" />
    </svg>
  );
}
