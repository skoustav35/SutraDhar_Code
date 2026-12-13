import { Icon } from "@sutradhar/ui/v2/icon"
import { SutradharHandDrawnLogo } from "@/components/sutradhar-logo"
import "./session-empty-state.css"

/**
 * Clean, poised welcome state for a new session.
 */
export function SessionEmptyState(props: { project: string; onPick?: (prompt: string) => void }) {
  return (
    <div data-component="session-empty-state">
      <div data-slot="empty-inner">
        {/* Bespoke Hand-Drawn Sutradhar Emblem inside porcelain aura */}
        <div data-slot="empty-insignia-aura" aria-hidden="true">
          <div data-slot="empty-insignia">
            <SutradharHandDrawnLogo size={76} animated tone="cobalt" />
          </div>
        </div>

        <h2 data-slot="empty-title">
          What should we weave in{" "}
          <span data-slot="project-name">{props.project}</span>?
        </h2>

        <p data-slot="empty-subline">
          Ask questions, orchestrate features, inspect live apps, or start with a curated thread.
        </p>

        {/* Scaled suggestion pills: sleek, comfortable click targets */}
        <div data-slot="empty-pills">
          <button
            type="button"
            data-slot="empty-pill"
            onClick={() => props.onPick?.("Give me an overview of this project, its architecture, and key entry points.")}
          >
            <Icon name="magnifying-glass" size="small" />
            <span>Explore codebase</span>
          </button>
          <span data-slot="pill-divider" aria-hidden="true" />
          <button
            type="button"
            data-slot="empty-pill"
            onClick={() => props.onPick?.("Review my recent changes and suggest any improvements or catch potential issues.")}
          >
            <Icon name="branch" size="small" />
            <span>Review changes</span>
          </button>
          <span data-slot="pill-divider" aria-hidden="true" />
          <button
            type="button"
            data-slot="empty-pill"
            onClick={() => props.onPick?.("Help me plan and implement the next feature for this project.")}
          >
            <Icon name="edit" size="small" />
            <span>Plan a feature</span>
          </button>
        </div>
      </div>
    </div>
  )
}
