import { useCountUp } from '../hooks/useCountUp'
import { benchmarkLabel } from '../lib/scoring'

interface PassFailBannerProps {
  passed: boolean
  scaledScore: number
  percent: number
  /**
   * Set for certs whose pass mark is only a practice benchmark (AZ-900):
   * the badge reads ABOVE, AT or BELOW the number instead of
   * PASSED/FAILED and the percent counts points instead of questions.
   */
  benchmark?: number
}

/**
 * Result summary shown after submitting a Mock Exam.
 *
 * Design language matches the rest of the app: a plain `bg-bg-card` card
 * with a small uppercase status badge (same pattern as the ACTIVE/COMING SOON
 * badges in `Stats.tsx`) and a large neutral score (same treatment as the
 * Stats page metrics).
 *
 * No coloured accent strip, no full-bleed solid colour, no tinted icon
 * circle. Status colour is communicated entirely through the small badge,
 * keeping visual weight balanced and consistent across the app.
 *
 * Domain Practice's instant per-question red/green flash is intentionally
 * untouched: that is a micro-interaction, this is a persistent summary.
 */
export function PassFailBanner({ passed, scaledScore, percent, benchmark }: PassFailBannerProps) {
  const animatedScore = useCountUp(scaledScore)
  const badgeClasses = passed
    ? 'bg-success/15 text-success'
    : 'bg-danger/15 text-danger'
  const badgeLabel = benchmark !== undefined
    ? benchmarkLabel(scaledScore, benchmark).toUpperCase()
    : passed ? 'PASSED' : 'FAILED'
  const subtitle = benchmark !== undefined
    ? `${benchmark} is a practice benchmark, not a pass prediction.`
    : passed
      ? 'Congratulations! You passed the exam.'
      : 'Keep practicing. You can do this!'

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      className="w-full bg-bg-card rounded-2xl border border-border-hairline shadow-card p-4 md:p-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <span
            className={`inline-block px-2.5 py-0.5 rounded-full font-mono text-[11px] font-semibold uppercase tracking-wide ${badgeClasses}`}
          >
            {badgeLabel}
          </span>
          <p className="text-sm text-text-muted mt-2">{subtitle}</p>
        </div>
        <div className="sm:text-right">
          <div className="font-mono text-3xl md:text-4xl font-semibold text-text-primary leading-none tabular-nums">
            {animatedScore}
            <span className="text-base md:text-lg text-text-muted font-medium ml-1">
              /1000
            </span>
          </div>
          {benchmark !== undefined ? (
            <div className="text-sm text-text-muted mt-1">
              <span>{`${Math.round(percent)}% of points`}</span>
            </div>
          ) : (
            <div className="text-sm text-text-muted mt-1">
              {Math.round(percent)}% correct
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
