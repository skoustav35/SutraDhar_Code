import { Show, createUniqueId, type Component } from "solid-js"
import "./sutradhar-logo.css"

export interface SutradharLogoProps {
  size?: number
  animated?: boolean
  class?: string
  showWordmark?: boolean
  tone?: "cobalt" | "ink" | "light"
}

/**
 * Bespoke hand-drawn calligraphic Sutradhar ("Thread-Holder") emblem.
 * Features organic ink-nib curves, a double-pass artisan sketch ring,
 * and a continuous ink-weaving animation when `animated` is active
 * (e.g. while the agent is generating a response or during welcome reveals).
 */
export const SutradharHandDrawnLogo: Component<SutradharLogoProps> = (props) => {
  const uid = createUniqueId()
  const size = () => props.size ?? 44
  const animated = () => Boolean(props.animated)
  const tone = () => props.tone ?? "cobalt"
  const useInkFilter = () => size() >= 42
  const filterId = `sutradhar-ink-${uid}`
  const gradId = `sutradhar-grad-${uid}`

  return (
    <span
      data-component="sutradhar-handdrawn-logo"
      data-animated={animated() ? "true" : "false"}
      data-tone={tone()}
      class={`sutradhar-hd-logo ${props.class ?? ""}`}
    >
      <svg
        width={size()}
        height={size()}
        viewBox="0 0 80 80"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        class="sutradhar-hd-logo__svg"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={gradId} x1="10" y1="8" x2="70" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="var(--shd-stroke-start)" />
            <stop offset="52%" stop-color="var(--shd-stroke-mid)" />
            <stop offset="100%" stop-color="var(--shd-stroke-end)" />
          </linearGradient>
          <Show when={useInkFilter()}>
            <filter id={filterId} x="-8%" y="-8%" width="116%" height="116%">
              <feTurbulence type="fractalNoise" baseFrequency="0.065" numOctaves="2" seed="7" result="noise" />
              <feDisplacementMap in="SourceGraphic" in2="noise" scale="0.72" xChannelSelector="R" yChannelSelector="G" />
            </filter>
          </Show>
        </defs>

        <g filter={useInkFilter() ? `url(#${filterId})` : undefined}>
          {/* Hand-sketched outer artisan ink ring (subtle organic double pass) */}
          <g class="sutradhar-hd-logo__ring">
            <path
              d="M 41.2 6.8 C 59.8 7.4, 73.1 21.4, 72.7 40.3 C 72.3 58.6, 58.4 72.9, 39.6 73.1 C 21.1 73.3, 7.2 58.7, 7.4 39.8 C 7.6 21.3, 22.1 6.4, 41.2 6.8 Z"
              stroke={`url(#${gradId})`}
              stroke-width="1.65"
              stroke-linecap="round"
              stroke-dasharray="4.5 5.2"
              opacity="0.42"
            />
            <path
              d="M 38.6 9.5 C 56.1 8.8, 70.6 22.5, 70.3 40.2 C 70.0 57.5, 56.6 70.6, 40.2 70.4 C 23.1 70.2, 9.7 56.9, 10.1 39.9 C 10.5 23.2, 22.8 10.2, 38.6 9.5"
              stroke={`url(#${gradId})`}
              stroke-width="1.25"
              stroke-linecap="round"
              opacity="0.62"
            />
          </g>

          {/* Subtle hand-drawn diamond loom frame */}
          <path
            class="sutradhar-hd-logo__loom"
            d="M 40.2 15.6 C 48.8 24.1, 56.4 31.8, 64.3 40.1 C 56.1 48.4, 48.2 56.2, 39.8 64.5 C 31.4 56.1, 23.8 48.3, 15.7 39.9 C 23.9 31.5, 31.8 23.9, 40.2 15.6 Z"
            stroke={`url(#${gradId})`}
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            opacity="0.26"
          />

          {/* Primary hand-inked calligraphic Sutradhar "S" thread */}
          <path
            class="sutradhar-hd-logo__sutra-base"
            d="M 52.8 23.2 C 47.4 17.8, 34.6 17.6, 28.4 23.6 C 22.7 29.1, 25.1 36.4, 34.2 38.9 L 45.8 41.8 C 54.9 44.1, 57.6 51.4, 51.3 57.2 C 45.1 63.0, 32.1 62.6, 26.8 56.6"
            stroke={`url(#${gradId})`}
            stroke-width="3.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            opacity="0.22"
          />
          <path
            class="sutradhar-hd-logo__sutra-ink"
            d="M 52.8 23.2 C 47.4 17.8, 34.6 17.6, 28.4 23.6 C 22.7 29.1, 25.1 36.4, 34.2 38.9 L 45.8 41.8 C 54.9 44.1, 57.6 51.4, 51.3 57.2 C 45.1 63.0, 32.1 62.6, 26.8 56.6"
            stroke={`url(#${gradId})`}
            stroke-width="3.35"
            stroke-linecap="round"
            stroke-linejoin="round"
          />

          {/* Fine calligraphic counter-thread flourish (quill echo stroke) */}
          <path
            class="sutradhar-hd-logo__flourish"
            d="M 22.2 31.8 C 29.8 26.4, 49.6 29.8, 57.8 48.2"
            stroke={`url(#${gradId})`}
            stroke-width="1.4"
            stroke-linecap="round"
            opacity="0.68"
          />

          {/* Calligraphic nib accent & three hand-placed ink constellation beads */}
          <circle class="sutradhar-hd-logo__dot sutradhar-hd-logo__dot--1" cx="53.6" cy="23.4" r="2.55" fill={`url(#${gradId})`} />
          <circle class="sutradhar-hd-logo__dot sutradhar-hd-logo__dot--2" cx="40.0" cy="40.3" r="2.2" fill={`url(#${gradId})`} />
          <circle class="sutradhar-hd-logo__dot sutradhar-hd-logo__dot--3" cx="26.4" cy="56.5" r="2.55" fill={`url(#${gradId})`} />
        </g>
      </svg>

      <Show when={props.showWordmark}>
        <span class="sutradhar-hd-logo__wordmark">
          <span class="sutradhar-hd-logo__name">Sutradhar</span>
          <span class="sutradhar-hd-logo__tag">SŪTRADHĀRA</span>
        </span>
      </Show>
    </span>
  )
}
