import { For, Show, createMemo, createSignal, onCleanup, onMount, type Component } from "solid-js"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import { SutradharThreeScene } from "./sutradhar-three-scene"
import {
  WELCOME_WORLDS,
  pickNextWelcomeWorld,
  type WelcomeWorldMeta,
} from "./sutradhar-handdrawn-worlds"
import "./sutradhar-welcome-screen.css"

const WELCOME_SESSION_KEY = "sutradhar:welcome:seen:v3"
const REPLAY_EVENT = "sutradhar:replay-welcome"
const DURATION_MS = 12_000

export function triggerSutradharWelcomeReplay() {
  if (typeof window === "undefined") return
  window.dispatchEvent(new CustomEvent(REPLAY_EVENT))
}

/**
 * 12-second Shuffling 3D Hand-Drawn Sketchbook World Welcome Screen.
 * Automatically shuffles across 4 distinct hand-drawn 3D worlds & deep philosophical
 * 4-Act stories every time the user is welcomed again or clicks "Next World".
 */
export const SutradharWelcomeScreen: Component = () => {
  const shouldPlayInitially = () => {
    try {
      if (typeof window === "undefined") return false
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return false
      return window.sessionStorage.getItem(WELCOME_SESSION_KEY) !== "1"
    } catch {
      return false
    }
  }

  const [visible, setVisible] = createSignal(shouldPlayInitially())
  const [exiting, setExiting] = createSignal(false)
  const [paused, setPaused] = createSignal(false)
  const [elapsedMs, setElapsedMs] = createSignal(0)
  const [world, setWorld] = createSignal<WelcomeWorldMeta>(
    visible() ? pickNextWelcomeWorld() : WELCOME_WORLDS[0]!,
  )

  let rafId = 0
  let exitTimer = 0
  let lastTickAt = 0

  const stopTimers = () => {
    if (rafId) {
      window.cancelAnimationFrame(rafId)
      rafId = 0
    }
    if (exitTimer) {
      window.clearTimeout(exitTimer)
      exitTimer = 0
    }
  }

  const dismiss = () => {
    if (!visible() || exiting()) return
    stopTimers()
    try {
      window.sessionStorage.setItem(WELCOME_SESSION_KEY, "1")
    } catch {
      // ignore storage errors
    }
    setExiting(true)
    exitTimer = window.setTimeout(() => {
      setVisible(false)
      setExiting(false)
      setPaused(false)
    }, 480)
  }

  const runLoop = () => {
    lastTickAt = performance.now()
    const step = (now: number) => {
      const dt = Math.min(80, Math.max(0, now - lastTickAt))
      lastTickAt = now
      if (!paused()) {
        const next = Math.min(DURATION_MS, elapsedMs() + dt)
        setElapsedMs(next)
        if (next >= DURATION_MS) {
          rafId = 0
          dismiss()
          return
        }
      }
      rafId = window.requestAnimationFrame(step)
    }
    rafId = window.requestAnimationFrame(step)
  }

  const startSequence = (shuffleWorld = false) => {
    stopTimers()
    if (shuffleWorld) {
      setWorld(pickNextWelcomeWorld(world().id))
    }
    setExiting(false)
    setPaused(false)
    setElapsedMs(0)
    setVisible(true)
    runLoop()
  }

  const jumpToAct = (atMs: number) => {
    setElapsedMs(atMs)
    lastTickAt = performance.now()
    if (!rafId && visible() && !exiting()) {
      runLoop()
    }
  }

  onMount(() => {
    if (visible()) {
      startSequence(false)
    }

    const onReplay = () => startSequence(true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (!visible()) return
      if (event.key === "Escape" || event.key === "Enter") {
        event.preventDefault()
        dismiss()
      } else if (event.key === " ") {
        event.preventDefault()
        setPaused((v) => !v)
      } else if (event.key === "ArrowRight") {
        event.preventDefault()
        startSequence(true)
      }
    }

    window.addEventListener(REPLAY_EVENT, onReplay)
    window.addEventListener("keydown", onKeyDown)
    onCleanup(() => {
      stopTimers()
      window.removeEventListener(REPLAY_EVENT, onReplay)
      window.removeEventListener("keydown", onKeyDown)
    })
  })

  const progress = createMemo(() => Math.min(1, elapsedMs() / DURATION_MS))
  const secondsLabel = createMemo(() => (elapsedMs() / 1000).toFixed(1))
  const worldIndex = createMemo(() => WELCOME_WORLDS.findIndex((w) => w.id === world().id) + 1)
  const activeActIndex = createMemo(() => {
    const ms = elapsedMs()
    const acts = world().acts
    let idx = 0
    for (let i = 0; i < acts.length; i++) {
      if (ms >= acts[i]!.atMs) idx = i
    }
    return idx
  })
  const activeAct = createMemo(() => world().acts[activeActIndex()] ?? world().acts[0]!)

  return (
    <Show when={visible()}>
      <div
        data-component="sutradhar-welcome-screen"
        data-exiting={exiting() ? "true" : "false"}
        data-world={world().id}
        data-act={activeActIndex() + 1}
        role="dialog"
        aria-modal="true"
        aria-label={`Welcome to Sutradhar — ${world().name}`}
      >
        {/* Keyed Three.js Hand-Drawn World so shuffling cleanly disposes & builds the next universe */}
        <Show when={world()} keyed>
          {(currentWorld) => (
            <SutradharThreeScene
              variant="welcome"
              worldId={currentWorld.id}
              cycleSeconds={12}
              progress={progress}
            />
          )}
        </Show>

        {/* Artisan vellum paper-wash vignette & hand-drawn corner folio frame */}
        <div class="sws-paper-grain" aria-hidden="true" />
        <div class="sws-vignette" aria-hidden="true" />
        <svg class="sws-folio-frame" viewBox="0 0 1200 760" preserveAspectRatio="none" aria-hidden="true">
          <path
            class="sws-folio-stroke"
            d="M 28 72 L 28 28 L 88 28 M 1112 28 L 1172 28 L 1172 72 M 28 688 L 28 732 L 88 732 M 1112 732 L 1172 732 L 1172 688"
            fill="none"
            stroke="currentColor"
            stroke-width="1.4"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>

        {/* Top editorial chrome bar */}
        <header class="sws-topbar">
          <div class="sws-badge">
            <span class="sws-badge__dot" />
            <span>{world().badge}</span>
          </div>
          <div class="sws-topbar-right">
            <button
              type="button"
              class="sws-pause-btn"
              onClick={() => startSequence(true)}
              title="Shuffle to the next hand-drawn 3D world (Right Arrow)"
            >
              ↻ Shuffle World ({worldIndex()}/{WELCOME_WORLDS.length})
            </button>
            <button
              type="button"
              class="sws-pause-btn"
              onClick={() => setPaused((v) => !v)}
              title={paused() ? "Resume story (Space)" : "Pause story to explore the 3D world (Space)"}
            >
              {paused() ? "▶ Resume" : "❚❚ Pause"}
            </button>
            <span class="sws-timer" aria-live="off">
              {secondsLabel()}s / 12.0s
            </span>
            <button type="button" class="sws-skip-btn" onClick={dismiss}>
              <span>Begin Building</span>
              <span aria-hidden="true">→</span>
            </button>
          </div>
        </header>

        {/* Upper Crest: Bespoke Hand-Drawn Emblem + Calligraphic Name */}
        <section class="sws-crest-block">
          <div class="sws-logo-halo">
            <SutradharHandDrawnLogo size={78} animated tone="cobalt" />
          </div>
          <div class="sws-brand-row">
            <h1 class="sws-wordmark">Sutradhar</h1>
            <span class="sws-devanagari" lang="hi">
              {world().sanskrit}
            </span>
          </div>
          <svg class="sws-quill-rule" viewBox="0 0 320 14" fill="none" aria-hidden="true">
            <path
              class="sws-quill-rule__path"
              d="M 8 8 C 72 3, 128 12, 160 7 C 192 2, 248 11, 312 6"
              stroke="url(#sws-quill-grad)"
              stroke-width="1.6"
              stroke-linecap="round"
            />
            <circle cx="160" cy="7" r="2.8" fill="#d97706" />
            <defs>
              <linearGradient id="sws-quill-grad" x1="8" y1="7" x2="312" y2="7" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stop-color="#2563eb" stop-opacity="0" />
                <stop offset="30%" stop-color="#1d4ed8" stop-opacity="0.72" />
                <stop offset="50%" stop-color="#d97706" stop-opacity="0.95" />
                <stop offset="70%" stop-color="#0284c7" stop-opacity="0.72" />
                <stop offset="100%" stop-color="#0284c7" stop-opacity="0" />
              </linearGradient>
            </defs>
          </svg>
        </section>

        {/* Bottom Poetic Story Card — leaves the central 3D Hand-Drawn World panoramic */}
        <section class="sws-story-dock">
          <div class="sws-stage-card" aria-live="polite">
            <div class="sws-stage-kicker">
              <span class="sws-stage-num">{activeAct().kicker}</span>
            </div>

            <Show when={activeAct()} keyed>
              {(act) => (
                <div class="sws-act-copy">
                  <h2 class="sws-act-headline">{act.headline}</h2>
                  <p class="sws-act-message">{act.message}</p>
                </div>
              )}
            </Show>

            {/* Hairline ink-and-gold 12-second timeline */}
            <div class="sws-progress-track" aria-hidden="true">
              <div
                class="sws-progress-fill"
                style={{ transform: `scaleX(${progress()})` }}
              />
            </div>

            {/* Interactive clickable chapter pills */}
            <div class="sws-stage-pills">
              <For each={world().acts}>
                {(act, idx) => (
                  <button
                    type="button"
                    class="sws-stage-pill"
                    data-active={idx() === activeActIndex() ? "true" : "false"}
                    data-done={idx() < activeActIndex() ? "true" : "false"}
                    onClick={() => jumpToAct(act.atMs)}
                  >
                    <span class="sws-stage-pill__idx">{act.index}</span>
                    <span>{act.chapter}</span>
                  </button>
                )}
              </For>
            </div>
          </div>

          <footer class="sws-footer">
            <span>
              {world().name} · Move cursor to orbit · Space to pause · → Shuffle World · Esc to enter
            </span>
          </footer>
        </section>
      </div>
    </Show>
  )
}
