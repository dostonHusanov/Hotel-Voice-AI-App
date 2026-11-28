"use client";

import React, { useEffect, useState } from "react";
import Script from "next/script";
import {
  AlertCircle,
  Headphones,
  LoaderCircle,
  Mic,
  RefreshCw,
} from "lucide-react";

export default function ElevenLabsWidget({ agentId }: { agentId?: string }) {
  const cleanedAgentId = agentId?.trim() || "";
  const configured = Boolean(
    cleanedAgentId && !cleanedAgentId.startsWith("your_"),
  );
  const [scriptState, setScriptState] = useState<
    "loading" | "loaded" | "error"
  >("loading");

  useEffect(() => {
    if (!configured) return;
    let active = true;
    // Registration confirms the embed loaded; it does not imply a connected call.
    void customElements.whenDefined("elevenlabs-convai").then(() => {
      if (active) setScriptState("loaded");
    });
    const timer = setTimeout(() => {
      if (!customElements.get("elevenlabs-convai")) setScriptState("error");
    }, 15000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [configured]);

  return (
    <section
      id="voice"
      className="voice-card section-anchor"
      aria-labelledby="voice-title"
    >
      <div className="voice-card-heading">
        <span className="concierge-icon">
          <Headphones size={24} strokeWidth={1.5} />
        </span>
        <div>
          <span className="eyebrow">YOUR AI DINING ASSISTANT</span>
          <h2 id="voice-title">Call Room Service</h2>
        </div>
      </div>
      <p className="voice-intro">
        Speak with James. Order naturally, share your room number, and confirm
        your total.
      </p>
      {!configured || scriptState === "error" ? (
        <div className="voice-unavailable" role="alert">
          <AlertCircle size={26} />
          <h3>Voice ordering is unavailable</h3>
          <p>
            {configured
              ? "The call controls couldn’t load. Please check your connection and try again."
              : "Please contact hotel reception to place your order."}
          </p>
          {configured && (
            <button
              className="button secondary"
              onClick={() => window.location.reload()}
            >
              <RefreshCw size={16} />
              Try again
            </button>
          )}
        </div>
      ) : (
        <>
          <div
            className="voice-embed"
            aria-label="ElevenLabs room service call controls"
          >
            {scriptState === "loading" && (
              <div className="widget-loading" role="status">
                <LoaderCircle className="spin" size={22} />
                <span>Loading call controls…</span>
              </div>
            )}
            <div className="voice-welcome" aria-hidden="true">
              <span>
                <Headphones size={31} strokeWidth={1.25} />
              </span>
              <p>A familiar voice, at your service.</p>
            </div>
            {React.createElement("elevenlabs-convai", {
              "agent-id": cleanedAgentId,
              variant: "full",
              placement: "bottom",
              "text-contents": JSON.stringify({
                main_label: "Speak with James",
                start_call: "Call Room Service",
                end_call: "End call",
              }),
              "start-call-text": "Call Room Service",
              "action-text": "Speak with James",
              "end-call-text": "End call",
              "listening-text": "James is listening…",
              "speaking-text": "James is speaking…",
              "mobile-fullscreen": "false",
              style: {
                position: "relative",
                display: "block",
                width: "100%",
                height: "100%",
                zIndex: 1,
                visibility: scriptState === "loaded" ? "visible" : "hidden",
              },
            })}
          </div>
          <Script
            src="https://unpkg.com/@elevenlabs/convai-widget-embed"
            strategy="afterInteractive"
            onError={() => setScriptState("error")}
          />
        </>
      )}
      <div className="microphone-note">
        <Mic size={17} aria-hidden="true" />
        <p>
          Allow microphone access when prompted. Your call starts only when you
          choose to begin.
        </p>
      </div>
      <details className="mic-help">
        <summary>Having trouble with your microphone?</summary>
        <p>
          Open your browser&apos;s site settings and allow microphone access,
          then try again. Check that your microphone is connected and isn&apos;t
          muted. If you still can&apos;t connect, contact reception.
        </p>
      </details>
    </section>
  );
}
