"use client";
/**
 * Forwards physical keyboard events to the remote agent (like tap-to-click).
 *
 * Printable characters are buffered and flushed as one type_text after idle
 * debounce (or on click / special key / unmount). Skips when focus is in an
 * input/textarea so the command box still works.
 */
import { useCallback, useEffect, useRef } from "react";

const SPECIAL: Record<string, string> = {
  Enter: "enter",
  Backspace: "backspace",
  Tab: "tab",
  Escape: "esc",
  Delete: "delete",
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
  Home: "home",
  End: "end",
  PageUp: "pageup",
  PageDown: "pagedown",
  Insert: "insert",
};

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
  if (target.isContentEditable) return true;
  return Boolean(target.closest("input, textarea, select, [contenteditable='true']"));
}

function mapSpecialKey(key: string): string | null {
  if (SPECIAL[key]) return SPECIAL[key];
  if (/^F\d{1,2}$/.test(key)) return key.toLowerCase();
  if (key.length === 1) return key.toLowerCase();
  return null;
}

interface Options {
  enabled?: boolean;
  frameId?: string;
  /** Idle ms before flushing buffered text. Default 1000. */
  debounceMs?: number;
  sendAction: (action: Record<string, unknown>) => void;
}

export function useRemoteKeyboard({
  enabled = true,
  frameId,
  debounceMs = 1000,
  sendAction,
}: Options) {
  const bufferRef = useRef("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sendActionRef = useRef(sendAction);
  const frameIdRef = useRef(frameId);

  sendActionRef.current = sendAction;
  frameIdRef.current = frameId;

  const flush = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const text = bufferRef.current;
    if (!text) return;
    bufferRef.current = "";
    sendActionRef.current({
      type: "type_text",
      text,
      ...(frameIdRef.current ? { frame_id: frameIdRef.current } : {}),
    });
  }, []);

  const scheduleFlush = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, debounceMs);
  }, [debounceMs, flush]);

  useEffect(() => {
    if (!enabled) {
      flush();
      return;
    }

    function onKeyDown(e: KeyboardEvent) {
      if (e.isComposing || e.key === "Process") return;
      if (isEditableTarget(e.target)) return;
      if (["Control", "Shift", "Alt", "Meta"].includes(e.key)) return;

      const hasMod = e.ctrlKey || e.altKey || e.metaKey;
      const isPrintable = e.key.length === 1 && !hasMod;

      // Buffer plain characters; send as one type_text after idle.
      if (isPrintable) {
        e.preventDefault();
        bufferRef.current += e.key;
        scheduleFlush();
        return;
      }

      // Backspace while buffering: edit locally, don't hit the wire yet.
      if (e.key === "Backspace" && !hasMod && !e.shiftKey && bufferRef.current.length > 0) {
        e.preventDefault();
        bufferRef.current = bufferRef.current.slice(0, -1);
        if (bufferRef.current.length > 0) scheduleFlush();
        else if (timerRef.current) {
          clearTimeout(timerRef.current);
          timerRef.current = null;
        }
        return;
      }

      const mapped = mapSpecialKey(e.key);
      if (!mapped) return;

      e.preventDefault();
      flush(); // commit pending text before Enter / Ctrl+C / arrows, etc.

      const keys: string[] = [];
      if (e.ctrlKey) keys.push("ctrl");
      if (e.altKey) keys.push("alt");
      if (e.metaKey) keys.push("win");
      if (e.shiftKey) keys.push("shift");
      keys.push(mapped);

      sendActionRef.current({
        type: "key_combo",
        keys,
        ...(frameIdRef.current ? { frame_id: frameIdRef.current } : {}),
      });
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      flush();
    };
  }, [enabled, scheduleFlush, flush]);

  return { flushKeyboard: flush };
}
