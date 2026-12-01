// ── ScoreSlider ───────────────────────────────────────────────────────────────
//
// Custom slider for a single element × dimension score. Clicking anywhere on
// the track sets the score; dragging the dot or using arrow keys adjusts it.

import { useRef, useCallback, useEffect, type KeyboardEvent } from 'react'
import { useHistoryGesture } from '../../store/historyBindings'
import styles from './AssessTab.module.css'

interface ScoreSliderProps {
  elementName: string
  poleA:       string
  poleB:       string
  score:       number | null
  onScore:     (value: number) => void
}

interface ScoreScaleProps {
  score: number | null
  onDotMouseDown?: (event: React.MouseEvent) => void
}

function ScoreScale({ score, onDotMouseDown }: ScoreScaleProps): React.JSX.Element {
  return (
    <>
      <div className={styles.sliderLine} />
      {Array.from({ length: 11 }, (_, i) => (
        <div key={i} className={styles.tick} style={{ left: `${i * 10}%` }} />
      ))}
      {score !== null && (
        <div
          className={styles.sliderDot}
          data-score-slider-dot
          style={{ left: `${score * 100}%` }}
          onMouseDown={onDotMouseDown}
        />
      )}
    </>
  )
}

/** The slider with no element to score: inactive, showing the selected dimension's poles if there is one. */
export function EmptyScoreSlider({ poleA, poleB }: { poleA?: string; poleB?: string }): React.JSX.Element {
  return (
    <div className={styles.slider} aria-hidden="true">
      <div className={styles.sliderElementName}>&nbsp;</div>
      <div className={styles.sliderPoles}>
        <span className={styles.poleLabel}>{poleA || '\u00a0'}</span>
        <span className={styles.poleLabel}>{poleB || '\u00a0'}</span>
      </div>
      <div className={`${styles.sliderTrack} ${styles.sliderTrackInactive}`}>
        <ScoreScale score={null} />
      </div>
    </div>
  )
}

export function ScoreSlider({
  elementName,
  poleA,
  poleB,
  score,
  onScore
}: ScoreSliderProps): React.JSX.Element {
  const trackRef = useRef<HTMLDivElement>(null)
  const adjustment = useHistoryGesture()
  const removeDragListenersRef = useRef<(() => void) | null>(null)
  const suppressTrackClickRef = useRef(false)

  useEffect(() => () => {
    removeDragListenersRef.current?.()
    removeDragListenersRef.current = null
  }, [])

  const getValueFromEvent = useCallback((clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return 0.5
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
  }, [])

  function handleTrackClick(e: React.MouseEvent<HTMLDivElement>): void {
    // A dot drag ends at mouseup, immediately before the browser dispatches its
    // click. Do not let that trailing click become a second score/history entry.
    if (suppressTrackClickRef.current ||
        (e.target as HTMLElement).closest('[data-score-slider-dot]')) {
      suppressTrackClickRef.current = false
      return
    }
    onScore(getValueFromEvent(e.clientX))
  }

  function handleDotMouseDown(e: React.MouseEvent): void {
    e.preventDefault()
    e.stopPropagation()

    let wroteScore = false

    function removeListeners(): void {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
      window.removeEventListener('blur', onBlur)
      if (removeDragListenersRef.current === removeListeners) {
        removeDragListenersRef.current = null
      }
    }

    function finishDrag(): void {
      removeListeners()
      if (wroteScore) {
        suppressTrackClickRef.current = true
        // If this mouseup does not generate a click, do not suppress the user's
        // next deliberate track click.
        window.setTimeout(() => { suppressTrackClickRef.current = false }, 0)
      }
      adjustment.end()
    }

    function onMove(ev: MouseEvent): void {
      // Reassert the idempotent boundary on every write. Undo, Redo, or Save
      // can finalize history while the pointer is still down; the next move
      // must then open a fresh transaction instead of recording each remaining
      // mousemove as its own action.
      adjustment.begin()
      wroteScore = true
      onScore(getValueFromEvent(ev.clientX))
    }

    function onUp(): void { finishDrag() }
    function onBlur(): void { finishDrag() }

    removeDragListenersRef.current?.()
    removeDragListenersRef.current = removeListeners
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    window.addEventListener('blur', onBlur)
  }

  function handleTrackKeyDown(e: KeyboardEvent<HTMLDivElement>): void {
    const current = score ?? 0.5
    let next: number

    switch (e.key) {
      case 'ArrowDown': next = current - 0.05; break
      case 'ArrowUp':   next = current + 0.05; break
      case 'Home':      next = 0; break
      case 'End':       next = 1; break
      default: return
    }

    e.preventDefault()
    // Key repeat is one continuous adjustment just like pointer drag, so one
    // press-and-hold remains one Undo step. Blur closes a missing keyup.
    adjustment.begin()
    onScore(Math.round(Math.max(0, Math.min(1, next)) * 100) / 100)
  }

  function handleTrackKeyUp(e: KeyboardEvent<HTMLDivElement>): void {
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      adjustment.end()
    }
  }

  return (
    <div className={styles.slider}>
      <div className={styles.sliderElementName}>{elementName || ' '}</div>
      <div className={styles.sliderPoles}>
        <span className={styles.poleLabel}>{poleA}</span>
        <span className={styles.poleLabel}>{poleB}</span>
      </div>
      <div
        ref={trackRef}
        className={styles.sliderTrack}
        role="slider"
        tabIndex={0}
        aria-label={`${elementName}: ${poleA} to ${poleB}`}
        aria-valuemin={0}
        aria-valuemax={1}
        aria-valuenow={score ?? 0.5}
        aria-valuetext={score === null
          ? 'Not scored. Use the arrow keys to set a score.'
          : `${Math.round(score * 100)} percent from ${poleA} toward ${poleB}`}
        onKeyDown={handleTrackKeyDown}
        onKeyUp={handleTrackKeyUp}
        onBlur={adjustment.end}
        onClick={handleTrackClick}
      >
        <ScoreScale score={score} onDotMouseDown={handleDotMouseDown} />
      </div>
    </div>
  )
}
