// ── StartActions ──────────────────────────────────────────────────────────────
//
// The three ways to start a study (Example, New, Open), rendered on StartPage.

import styles from './WelcomeDialog.module.css'

export interface StartHandlers {
  onExample: () => void
  onNew:     () => void
  onOpen:    () => void
}

/** Visible labels for the start buttons; each also becomes the button's name. */
interface StartLabels { example: string; new: string; open: string }

/** Example, New and Open: the ways to start a study. */
export function StartActions({ className, labels, onExample, onNew, onOpen }: StartHandlers & {
  className: string
  labels?: StartLabels
}): React.JSX.Element {
  return (
    <div className={className} role="group" aria-label="Start a workspace">
      <button
        type="button"
        className={styles.action}
        aria-label={labels ? undefined : 'Open example data'}
        onClick={onExample}
      >
        <span className={styles.actionCircle} aria-hidden="true">
          <svg className={styles.actionIcon} viewBox="0 0 36 24">
            <path d="M8 1V21H31" />
            <circle cx="19" cy="7" r="2.5" />
            <circle cx="25" cy="1" r="2.5" />
            <circle cx="30" cy="11" r="2.5" />
          </svg>
        </span>
        <span className={styles.actionLabel}>{labels?.example ?? 'Example'}</span>
      </button>

      <button
        type="button"
        className={styles.action}
        aria-label={labels ? undefined : 'Create a new file'}
        onClick={onNew}
      >
        <span className={styles.actionCircle} aria-hidden="true">
          <svg className={styles.actionIcon} viewBox="0 0 36 24">
            <path d="M7 12H29M18 1V23" />
          </svg>
        </span>
        <span className={styles.actionLabel}>{labels?.new ?? 'New'}</span>
      </button>

      <button
        type="button"
        className={styles.action}
        aria-label={labels ? undefined : 'Open an existing file'}
        onClick={onOpen}
      >
        <span className={styles.actionCircle} aria-hidden="true">
          <svg className={styles.actionIcon} viewBox="0 0 36 24">
            <path d="M4 12H30M21 4L30 12L21 20" />
          </svg>
        </span>
        <span className={styles.actionLabel}>{labels?.open ?? 'Existing'}</span>
      </button>
    </div>
  )
}
