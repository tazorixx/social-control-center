"use client";

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { HermesStatus } from "@/lib/hermes";

type Message = { role: "user" | "assistant"; content: string; time: string };
type Section = "Overview" | "AI Assistant" | "Content Studio" | "Publishing Calendar" | "Social Accounts" | "Media Library" | "Settings";

const nav: { section: Section; icon: string; group: string }[] = [
  { section: "Overview", icon: "⌂", group: "Workspace" },
  { section: "AI Assistant", icon: "✳", group: "Workspace" },
  { section: "Content Studio", icon: "▤", group: "Publishing" },
  { section: "Publishing Calendar", icon: "▦", group: "Publishing" },
  { section: "Social Accounts", icon: "◎", group: "Publishing" },
  { section: "Media Library", icon: "▧", group: "Assets" },
  { section: "Settings", icon: "⚙", group: "System" },
];

const starterPrompts = [
  "Give me a safe overview of your available tools and skills. Do not modify files or publish anything.",
  "Help me plan a 7-day social media campaign. Do not publish or schedule anything.",
  "Suggest 5 short-form video ideas for a small business, with hooks and captions.",
];

function timeLabel(value: string) {
  try { return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }); }
  catch { return ""; }
}

export default function Home() {
  const [active, setActive] = useState<Section>("Overview");
  const [status, setStatus] = useState<HermesStatus | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [statusError, setStatusError] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState("");
  const [mobileNav, setMobileNav] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const refreshStatus = useCallback(async () => {
    setStatusLoading(true);
    setStatusError("");
    try {
      const response = await fetch("/api/hermes/status", { cache: "no-store" });
      if (!response.ok) throw new Error(`Dashboard status request failed (${response.status}).`);
      const data = await response.json() as HermesStatus;
      setStatus(data);
    } catch (error) {
      setStatusError(error instanceof Error ? error.message : "Could not load Hermes status.");
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => { void refreshStatus(); }, [refreshStatus]);
  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [messages, sending]);

  const modelName = status?.defaultModel || "Set in Hermes CLI";
  const enabledToolsets = status?.toolsets?.filter((item) => item.enabled).length ?? 0;
  const configuredToolsets = status?.toolsets?.filter((item) => item.enabled && item.configured).length ?? 0;

  async function sendMessage(event?: FormEvent, preset?: string) {
    event?.preventDefault();
    const text = (preset ?? input).trim();
    if (!text || sending) return;
    const nextMessages: Message[] = [...messages, { role: "user", content: text, time: new Date().toISOString() }];
    setMessages(nextMessages);
    setInput("");
    setSending(true);
    setChatError("");
    try {
      const response = await fetch("/api/hermes/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages.map(({ role, content }) => ({ role, content })) }),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || `Chat failed (${response.status}).`);
      setMessages((current) => [...current, { role: "assistant", content: payload.content, time: new Date().toISOString() }]);
    } catch (error) {
      setChatError(error instanceof Error ? error.message : "Hermes could not complete the request.");
    } finally {
      setSending(false);
    }
  }

  const connected = Boolean(status?.connected);

  return (
    <main className="app-shell">
      <aside className={`sidebar ${mobileNav ? "sidebar-open" : ""}`}>
        <div className="brand-lockup">
          <div className="brand-mark">H</div>
          <div><div className="brand-name">hermes<span>social</span></div><div className="brand-caption">CONTROL CENTER</div></div>
          <button className="mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu">×</button>
        </div>
        <div className="workspace-switch"><div className="workspace-avatar">R</div><div className="workspace-copy"><strong>My workspace</strong><span>Local environment</span></div><span className="chevron">⌄</span></div>
        {(["Workspace", "Publishing", "Assets", "System"] as const).map((group) => (
          <div className="nav-group" key={group}>
            <div className="nav-label">{group}</div>
            {nav.filter((item) => item.group === group).map((item) => (
              <button key={item.section} className={`nav-item ${active === item.section ? "active" : ""}`} onClick={() => { setActive(item.section); setMobileNav(false); }}>
                <span className="nav-icon">{item.icon}</span><span>{item.section}</span>
                {item.section === "AI Assistant" && <span className="nav-live-dot" />}
                {!["Overview", "AI Assistant", "Settings"].includes(item.section) && <span className="soon-tag">SOON</span>}
              </button>
            ))}
          </div>
        ))}
        <div className="sidebar-bottom">
          <div className="connection-mini"><span className={`status-dot ${connected ? "online" : "offline"}`} /><div><strong>{connected ? "Hermes connected" : "Hermes offline"}</strong><span>{connected ? "Local agent is reachable" : "Check local configuration"}</span></div></div>
          <div className="sidebar-foot">LOCAL FIRST · PRIVATE BY DESIGN</div>
        </div>
      </aside>

      {mobileNav && <button className="mobile-scrim" onClick={() => setMobileNav(false)} aria-label="Close navigation" />}

      <section className="main-area">
        <header className="topbar">
          <div className="topbar-left"><button className="mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu">☰</button><div className="breadcrumb">Workspace <span>/</span> <strong>{active}</strong></div></div>
          <div className="topbar-right"><div className="local-pill"><span className="lock-icon">⌑</span> Running locally</div><button className="icon-button" onClick={() => void refreshStatus()} title="Refresh status">↻</button><div className="profile-avatar">R</div></div>
        </header>

        {active === "AI Assistant" ? (
          <div className="content-wrap chat-wrap">
            <div className="page-heading chat-heading"><div><div className="eyebrow">YOUR AGENT WORKSPACE</div><h1>AI Assistant</h1><p>Give Hermes an instruction. Review its response before connecting publishing actions.</p></div><div className="model-chip"><span className="spark">✳</span><span><strong>Hermes Agent</strong><small>{connected ? "Connected · server-side tools" : "Waiting for connection"}</small></span></div></div>
            <div className="chat-panel">
              <div className="chat-panel-head"><div className="chat-agent-avatar">✳</div><div><strong>Hermes</strong><span><i className={`status-dot ${connected ? "online" : "offline"}`} />{connected ? "Ready for instructions" : "Connection unavailable"}</span></div><div className="chat-model-label">Model: {modelName}</div></div>
              <div className="chat-body">
                {messages.length === 0 ? <div className="chat-empty"><div className="empty-orbit"><span>✳</span></div><h2>What should we work on?</h2><p>Start with a research, planning or content task. Publishing and file-changing actions are not enabled in this first build.</p><div className="prompt-grid">{starterPrompts.map((prompt, index) => <button key={index} onClick={() => void sendMessage(undefined, prompt)} disabled={!connected || sending}><span>{["◷", "▤", "✧"][index]}</span>{prompt}<b>↗</b></button>)}</div></div> : <div className="message-list">{messages.map((message, index) => <div key={index} className={`message-row ${message.role}`}><div className={`message-avatar ${message.role}`}>{message.role === "user" ? "R" : "✳"}</div><div className="message-content"><div className="message-meta"><strong>{message.role === "user" ? "You" : "Hermes"}</strong><span>{timeLabel(message.time)}</span></div><div className="message-bubble">{message.content}</div></div></div>)}{sending && <div className="message-row assistant"><div className="message-avatar assistant">✳</div><div className="message-content"><div className="message-meta"><strong>Hermes</strong><span>Working</span></div><div className="thinking"><span/><span/><span/> Connecting to your configured model…</div></div></div>}<div ref={bottomRef}/></div>}
                {chatError && <div className="chat-error"><strong>Request failed</strong><span>{chatError}</span><small>Check Hermes error logs and model availability. Your message remains in this chat.</small></div>}
              </div>
              <form className="chat-composer" onSubmit={(event) => void sendMessage(event)}><textarea value={input} onChange={(event) => setInput(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey) { event.preventDefault(); void sendMessage(); } }} placeholder="Ask Hermes to research, plan or draft something…" rows={2} disabled={!connected || sending}/><div className="composer-foot"><span>Enter to send · Shift + Enter for a new line</span><button type="submit" disabled={!connected || sending || !input.trim()}>{sending ? "Working…" : "Send instruction ↗"}</button></div></form>
            </div>
            <div className="safety-note"><span>⌑</span> Your Hermes API key stays on this computer's server environment. It is never sent to the browser.</div>
          </div>
        ) : active === "Overview" ? (
          <div className="content-wrap">
            <div className="welcome-row"><div><div className="eyebrow">TUESDAY · YOUR LOCAL WORKSPACE</div><h1>Good to see you<span>.</span></h1><p>Your social media operations, with Hermes as your AI assistant.</p></div><button className="primary-button" onClick={() => setActive("AI Assistant")}>✳ Open AI Assistant <span>↗</span></button></div>
            {statusError && <div className="inline-error">{statusError}</div>}
            <div className={`connection-banner ${connected ? "connected" : "disconnected"}`}><div className="connection-icon">{connected ? "✓" : "!"}</div><div className="connection-text"><strong>{connected ? "Hermes API is reachable" : "Hermes connection needs attention"}</strong><span>{connected ? `Your local agent is responding to health and capability checks. Last checked ${status?.checkedAt ? new Date(status.checkedAt).toLocaleTimeString() : "just now"}.` : status?.errors?.[0] || "Check that the Hermes Gateway is running and the local API key is configured."}</span></div><button onClick={() => void refreshStatus()}>{statusLoading ? "Checking…" : "Refresh status ↻"}</button></div>
            <div className="section-title-row"><div><h2>System overview</h2><p>Live information from your existing Hermes installation.</p></div><span className="live-label"><i/> LIVE CHECKS</span></div>
            <div className="stat-grid">
              <StatCard label="Gateway" value={connected ? "Online" : "Offline"} detail={connected ? "127.0.0.1 · Port 8642" : "Start Hermes Gateway"} icon="◉" tone={connected ? "green" : "amber"} loading={statusLoading}/>
              <StatCard label="Installed skills" value={status?.skills?.length?.toString() ?? "—"} detail="Discoverable through Hermes API" icon="✳" tone="violet" loading={statusLoading}/>
              <StatCard label="Enabled toolsets" value={status ? `${enabledToolsets}` : "—"} detail={`${configuredToolsets} enabled and configured`} icon="⌘" tone="blue" loading={statusLoading}/>
              <StatCard label="Agent API endpoint" value={status?.models?.length ? "Ready" : "—"} detail="OpenAI-compatible Hermes endpoint" icon="◈" tone="orange" loading={statusLoading}/>
            </div>
            <div className="overview-grid">
              <div className="surface-card capability-card"><div className="card-heading"><div><h3>Hermes capabilities</h3><p>What your local agent API reports as available.</p></div><span className="card-icon">⌘</span></div>
                <div className="capability-list">{[
                  ["Chat completions", status?.capabilities?.features?.chat_completions],
                  ["Agent runs", status?.capabilities?.features?.run_submission],
                  ["Live event streaming", status?.capabilities?.features?.run_events_sse],
                  ["Run approvals", status?.capabilities?.features?.run_approval_response],
                  ["Session management", status?.capabilities?.features?.session_resources],
                  ["Skills API", status?.capabilities?.features?.skills_api],
                ].map(([label, enabled]) => <div className="capability-row" key={String(label)}><span>{label}</span><strong className={enabled ? "feature-on" : "feature-off"}>{statusLoading ? "…" : enabled ? "Available" : "Unavailable"}</strong></div>)}</div>
              </div>
              <div className="surface-card quick-card"><div className="card-heading"><div><h3>Continue building</h3><p>Next parts of the workspace.</p></div><span className="card-icon">↗</span></div>
                <button className="quick-action" onClick={() => setActive("AI Assistant")}><span className="quick-action-icon violet-bg">✳</span><span><strong>Test your AI assistant</strong><small>Send a safe read-only prompt to Hermes</small></span><b>→</b></button>
                <button className="quick-action" onClick={() => setActive("Social Accounts")}><span className="quick-action-icon blue-bg">◎</span><span><strong>Connect social accounts</strong><small>Planned through the Postiz publishing engine</small></span><b>→</b></button>
                <button className="quick-action" onClick={() => setActive("Content Studio")}><span className="quick-action-icon orange-bg">▤</span><span><strong>Plan your content studio</strong><small>Drafts, campaigns and media workflows</small></span><b>→</b></button>
              </div>
            </div>
            <div className="bottom-grid">
              <div className="surface-card"><div className="card-heading"><div><h3>Enabled toolsets</h3><p>Tool groups available to the API agent.</p></div><span className="small-count">{enabledToolsets} enabled</span></div><div className="tag-cloud">{(status?.toolsets || []).filter((item) => item.enabled).slice(0, 12).map((tool) => <span className="tool-tag" key={tool.name}><i className={tool.configured ? "tag-dot on" : "tag-dot"}/>{tool.name.replaceAll("_", " ")}</span>)}{!status?.toolsets?.length && <span className="muted">{statusLoading ? "Loading toolsets…" : "No toolsets returned."}</span>}</div></div>
              <div className="surface-card model-card"><div className="card-heading"><div><h3>Active model</h3><p>Model currently configured in Hermes.</p></div><span className="card-icon">◈</span></div><div className="model-display"><div className="model-emblem">✳</div><div><strong>{modelName}</strong><span>Configured default · managed through Hermes CLI</span></div></div><div className="model-footnote">Model changes are managed through the Hermes CLI. This dashboard does not change provider settings.</div></div>
            </div>
            {status?.errors && status.errors.length > 0 && <div className="warnings-card"><strong>Some checks need attention</strong>{status.errors.map((error, index) => <p key={index}>• {error}</p>)}</div>}
          </div>
        ) : (
          <div className="content-wrap placeholder-wrap"><div className="eyebrow">WORKSPACE MODULE</div><h1>{active}<span>.</span></h1><p className="placeholder-lead">This module is part of the planned build. The first milestone is to verify the Hermes AI connection before enabling publishing actions.</p><div className="surface-card placeholder-card"><div className="placeholder-symbol">{nav.find((item) => item.section === active)?.icon}</div><h2>{active} is next in the roadmap</h2><p>{active === "Social Accounts" ? "We'll connect social profiles through Postiz and each platform's official OAuth flow. No passwords or tokens will be stored in the browser." : active === "Publishing Calendar" ? "We'll use the publishing engine's schedule and post status, then present it in this workspace calendar." : active === "Content Studio" ? "We'll add campaign briefs, caption drafts, channel-specific variations, approval and media creation." : active === "Media Library" ? "We'll add a local-first media catalogue with upload, preview, tagging and reusable assets." : "Connection settings and integration controls will appear here."}</p><button className="primary-button" onClick={() => setActive("AI Assistant")}>Go to AI Assistant <span>↗</span></button></div></div>
        )}
        <footer className="app-footer"><span>HERMES SOCIAL CONTROL CENTER <b>·</b> LOCAL DEVELOPMENT BUILD</span><span>Built around your existing Hermes Agent</span></footer>
      </section>
    </main>
  );
}

function StatCard({ label, value, detail, icon, tone, loading }: { label: string; value: string; detail: string; icon: string; tone: string; loading: boolean }) {
  return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}>{icon}</span></div><div className="stat-value">{loading ? <span className="skeleton"/> : value}</div><div className="stat-detail">{detail}</div></div>;
}
