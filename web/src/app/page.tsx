"use client";
import { useEffect, useState } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Group,
  Modal,
  NativeSelect,
  ScrollArea,
  Stack,
  Text,
  TextInput,
} from "@mantine/core";
import { getMonitors, getFrames, saveFrame, deleteFrame } from "@/lib/api";
import { useSignaling } from "@/lib/useSignaling";
import { VideoStream }  from "@/components/VideoStream";
import { FrameCard }    from "@/components/FrameCard";
import { FrameModal }   from "@/components/FrameModal";
import type { MonitorInfo, ObservationFrame } from "@/lib/types";

export default function Home() {
  const { screen, status, sendAction, mode, setMode, refresh, refreshing } = useSignaling();
  const onRefresh = mode === "manual" ? () => refresh() : undefined;

  const [monitors,      setMonitors]      = useState<MonitorInfo[]>([]);
  const [activeMonitor, setActiveMonitor] = useState<MonitorInfo | null>(null);
  const [frames,        setFrames]        = useState<ObservationFrame[]>([]);
  const [expandedFrame, setExpandedFrame] = useState<ObservationFrame | null>(null);
  const [mainModalOpen, setMainModalOpen] = useState(false);
  const [drawMode,      setDrawMode]      = useState(false);
  const [namingRect,    setNamingRect]    = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  const [newFrameName,  setNewFrameName]  = useState("");
  const [framesOpen,    setFramesOpen]    = useState(true);
  const [winW,          setWinW]          = useState(0);

  useEffect(() => {
    const update = () => setWinW(window.innerWidth);
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);

  useEffect(() => {
    getMonitors().then((m) => {
      setMonitors(m);
      if (m.length > 0) setActiveMonitor(m[0]);
    });
    getFrames().then(setFrames);
  }, []);

  const isTablet = winW >= 768;

  function handleFrameDraw(rect: { x: number; y: number; width: number; height: number }) {
    setNamingRect(rect);
    setDrawMode(false);
    setNewFrameName("");
  }

  async function confirmNewFrame() {
    if (!namingRect || !activeMonitor || !newFrameName.trim()) return;
    const frame = await saveFrame({
      name:       newFrameName.trim(),
      monitor_id: activeMonitor.id,
      ...namingRect,
    });
    setFrames((prev) => [...prev, frame]);
    setNamingRect(null);
  }

  async function handleDeleteFrame(id: string) {
    await deleteFrame(id);
    setFrames((prev) => prev.filter((f) => f.id !== id));
    if (expandedFrame?.id === id) setExpandedFrame(null);
  }

  const dot: Record<string, string> = {
    idle:       "#555",
    connecting: "#f59e0b",
    connected:  "#22c55e",
    error:      "#ef4444",
  };

  return (
    <Box style={{ display: "flex", flexDirection: "column", height: "100dvh", background: "#0a0a0a", color: "#eee" }}>
      {/* Header */}
      <Group
        gap={12}
        px={16}
        py={10}
        wrap="nowrap"
        style={{ borderBottom: "1px solid #1f1f1f", flexShrink: 0 }}
      >
        <Text fw={700} fz={16} style={{ letterSpacing: "-0.5px" }}>
          screen-use
        </Text>

        <Box
          title={status}
          style={{ width: 7, height: 7, borderRadius: "50%", background: dot[status], flexShrink: 0 }}
        />

        <Box style={{ flex: 1 }} />

        <Button
          size="compact-sm"
          variant={mode === "live" ? "light" : "default"}
          color={mode === "live" ? "red" : undefined}
          onClick={() => setMode(mode === "live" ? "manual" : "live")}
          title={mode === "live" ? "Live video. Tap for manual refresh (less data)" : "Manual refresh. Tap for live video"}
        >
          {mode === "live" ? "● Live" : "Manual"}
        </Button>

        {/* Desktop switcher — Win+Ctrl+←/→ */}
        <ActionIcon
          variant="default"
          onClick={() => sendAction({ type: "key_combo", keys: ["win", "ctrl", "left"] })}
          title="Previous desktop"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M15 10l-4 4-4-4"/>
          </svg>
        </ActionIcon>
        <ActionIcon
          variant="default"
          onClick={() => sendAction({ type: "key_combo", keys: ["win", "ctrl", "right"] })}
          title="Next desktop"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/><path d="M11 10l4 4-4 4"/>
          </svg>
        </ActionIcon>

        <ActionIcon
          variant="filled"
          onClick={() => setMainModalOpen(true)}
          title="Interact (type / keys / click)"
          disabled={!activeMonitor}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="4" width="20" height="16" rx="2"/>
            <path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M10 13h.01M14 13h.01M18 13h.01M8 17h8"/>
          </svg>
        </ActionIcon>

        {monitors.length > 1 && (
          <NativeSelect
            value={String(activeMonitor?.id ?? "")}
            onChange={(e) => {
              const m = monitors.find((monitorItem) => monitorItem.id === Number(e.currentTarget.value));
              if (m) setActiveMonitor(m);
            }}
            data={monitors.map((m) => ({ value: String(m.id), label: m.name }))}
            size="xs"
            w={170}
          />
        )}

        <Button
          size="compact-sm"
          variant={drawMode ? "light" : "default"}
          onClick={() => {
            setDrawMode((d) => !d);
            setNamingRect(null);
          }}
        >
          {drawMode ? "✕ Cancel" : "+ Frame"}
        </Button>
      </Group>

      {/* Content: video + frames (side-by-side on tablet, stacked on mobile) */}
      <Box style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: isTablet ? "row" : "column" }}>

        {/* Video */}
        <Box style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}>
          <VideoStream
            screen={screen}
            monitor={activeMonitor}
            drawMode={drawMode}
            onFrameDraw={handleFrameDraw}
            sendAction={sendAction}
            remoteKeyboard={!mainModalOpen && !expandedFrame}
            onRefresh={onRefresh}
            refreshing={refreshing}
          />
        </Box>

        {/* Frames — sidebar on tablet, strip on mobile */}
        {frames.length > 0 && activeMonitor && (
          isTablet ? (
            /* ── TABLET: right sidebar ── */
            <Box style={{
              width:        framesOpen ? 224 : 32,
              flexShrink:   0,
              display:      "flex",
              flexDirection: "column",
              borderLeft:   "1px solid #1f1f1f",
              background:   "#0e0e0e",
              overflow:     "hidden",
              transition:   "width 0.2s ease",
            }}>
              {/* Sidebar toggle tab */}
              <Box
                title={framesOpen ? "Collapse frames" : "Expand frames"}
                onClick={() => setFramesOpen((o) => !o)}
                style={{
                  flexShrink:     0,
                  display:        "flex",
                  alignItems:     "center",
                  justifyContent: framesOpen ? "space-between" : "center",
                  padding:        framesOpen ? "6px 12px" : "10px 0",
                  borderBottom:   "1px solid #1a1a1a",
                  cursor:         "pointer",
                  userSelect:     "none",
                  whiteSpace:     "nowrap",
                }}
              >
                {framesOpen && <Text fz={11} c="#666">FRAMES ({frames.length})</Text>}
                <Text fz={11} c="#555">{framesOpen ? "›" : "‹"}</Text>
              </Box>
              {framesOpen && (
                <ScrollArea style={{ flex: 1 }} type="hover" offsetScrollbars scrollbarSize={6}>
                  <Stack gap={10} p={12}>
                    {frames.map((f) => (
                      <FrameCard
                        key={f.id}
                        frame={f}
                        monitor={activeMonitor}
                        screen={screen}
                        onSelect={() => setExpandedFrame(f)}
                        onDelete={() => handleDeleteFrame(f.id)}
                      />
                    ))}
                  </Stack>
                </ScrollArea>
              )}
            </Box>
          ) : (
            /* ── MOBILE: bottom strip ── */
            <Box style={{ flexShrink: 0, borderTop: "1px solid #1f1f1f", background: "#0e0e0e" }}>
              <Group
                px={16} py={6} gap={8}
                style={{ borderBottom: framesOpen ? "1px solid #1a1a1a" : undefined, cursor: "pointer" }}
                onClick={() => setFramesOpen((o) => !o)}
              >
                <Text fz={11} c="#666" style={{ userSelect: "none" }}>FRAMES ({frames.length})</Text>
                <Box style={{ flex: 1 }} />
                <Text fz={11} c="#555" style={{ userSelect: "none" }}>{framesOpen ? "▼" : "▲"}</Text>
              </Group>
              {framesOpen && (
                <ScrollArea type="hover" offsetScrollbars scrollbarSize={8}>
                  <Group gap={12} wrap="nowrap" px={16} py={12}>
                    {frames.map((f) => (
                      <FrameCard
                        key={f.id}
                        frame={f}
                        monitor={activeMonitor}
                        screen={screen}
                        onSelect={() => setExpandedFrame(f)}
                        onDelete={() => handleDeleteFrame(f.id)}
                      />
                    ))}
                  </Group>
                </ScrollArea>
              )}
            </Box>
          )
        )}
      </Box>

      {/* Name-frame dialog */}
      <Modal
        opened={Boolean(namingRect)}
        onClose={() => setNamingRect(null)}
        title="Name this frame"
        centered
      >
        {namingRect && (
          <Stack gap={12}>
            <Badge variant="light" color="blue" style={{ width: "fit-content" }}>
              {namingRect.width} × {namingRect.height} px at ({namingRect.x}, {namingRect.y})
            </Badge>
            <TextInput
              autoFocus
              placeholder="e.g. Terminal"
              value={newFrameName}
              onChange={(e) => setNewFrameName(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmNewFrame();
                if (e.key === "Escape") setNamingRect(null);
              }}
            />
            <Group justify="flex-end">
              <Button variant="default" onClick={() => setNamingRect(null)}>
                Cancel
              </Button>
              <Button onClick={confirmNewFrame}>Save</Button>
            </Group>
          </Stack>
        )}
      </Modal>

      {/* Expanded frame modal */}
      {expandedFrame && activeMonitor && (
        <FrameModal
          frame={expandedFrame}
          allFrames={frames}
          monitor={activeMonitor}
          screen={screen}
          sendAction={sendAction}
          onRefresh={onRefresh}
          refreshing={refreshing}
          onSwitch={setExpandedFrame}
          onDelete={handleDeleteFrame}
          onClose={() => setExpandedFrame(null)}
        />
      )}

      {/* Main / full-monitor modal */}
      {mainModalOpen && activeMonitor && (() => {
        const mainFrame = {
          id: "__main__",
          name: activeMonitor.name,
          monitor_id: activeMonitor.id,
          x: 0,
          y: 0,
          width: activeMonitor.width,
          height: activeMonitor.height,
        };
        return (
          <FrameModal
            frame={mainFrame}
            allFrames={frames}
            monitor={activeMonitor}
            screen={screen}
            sendAction={sendAction}
            onRefresh={onRefresh}
            refreshing={refreshing}
            onSwitch={(f) => { setMainModalOpen(false); setExpandedFrame(f); }}
            onDelete={() => setMainModalOpen(false)}
            onClose={() => setMainModalOpen(false)}
          />
        );
      })()}
    </Box>
  );
}
