import { Check, X } from 'lucide-react'

interface AnswerButtonProps {
  label: 'A' | 'B' | 'C' | 'D' | 'E'
  text: string
  state: 'default' | 'selected' | 'correct' | 'wrong' | 'missed' | 'disabled'
  onClick?: () => void
  disabled?: boolean
  compact?: boolean
}

/**
 * Answer option row (DSv6): mirrors the ExamMockup chrome that sells the
 * product on the marketing pages — 12px radius, hairline border, mono option
 * letter, state carried by border + tint. Hover changes border/surface only;
 * press gives the 80ms scale answer (motion budget, DESIGN_SYSTEM_v6 §6).
 */
export function AnswerButton({ label, text, state, onClick, disabled, compact }: AnswerButtonProps) {
  const stateStyles = {
    default: 'border-text-muted/25 bg-bg-card hover:border-text-muted/50 hover:bg-bg-card-hover',
    selected: 'border-brand bg-brand/10',
    correct: 'border-success bg-success/10',
    wrong: 'border-danger bg-danger/10',
    missed: 'border-success bg-bg-card',
    disabled: 'border-border-hairline bg-bg-card opacity-50 cursor-not-allowed',
  }

  const labelStyles = {
    default: 'text-text-muted',
    selected: 'text-brand',
    correct: 'text-success',
    wrong: 'text-danger',
    missed: 'text-success',
    disabled: 'text-text-muted',
  }

  // Only emit aria-pressed for actual toggle states. Once feedback resolves
  // (correct / wrong / missed / disabled), the button is no longer a live toggle, so
  // SR users would otherwise hear "not pressed" on a question they answered.
  const isToggleState = state === 'default' || state === 'selected'

  const graded =
    state === 'correct' ? { words: 'Your answer, correct', icon: 'check', tone: 'text-success' }
    : state === 'wrong' ? { words: 'Your answer, wrong', icon: 'x', tone: 'text-danger' }
    : state === 'missed' ? { words: 'Correct answer, not picked', icon: 'check', tone: 'text-success' }
    : null

  return (
    <button
      onClick={onClick}
      disabled={disabled || state === 'disabled'}
      {...(isToggleState ? { 'aria-pressed': state === 'selected' } : {})}
      className={`w-full border rounded-xl transition-[border-color,background-color,transform] duration-gentle ease-press active:scale-[0.99] active:duration-press disabled:active:scale-100 text-left flex items-start focus:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg-dark ${compact ? 'p-2.5 md:p-3 gap-2.5 text-xs md:text-sm' : 'min-h-[44px] p-3 md:p-4 gap-3 md:gap-3.5 text-sm md:text-base'} ${stateStyles[state]}`}
    >
      {/* Not aria-hidden: the feedback says "Correct answer: C", so a screen
          reader must read the letter too (#22). */}
      <span
        className={`flex-shrink-0 font-mono font-semibold ${compact ? 'text-[11px] pt-[3px]' : 'text-[12px] md:text-[13px] pt-[3px] md:pt-1'} ${labelStyles[state]}`}
      >
        {label}
      </span>
      <div className={`flex-1 text-text-primary ${compact ? 'pt-0' : 'pt-0 md:pt-0.5'}`}>
        <span>{text}</span>
        {/* Graded states say what they mean in words (color alone fails
            colorblind users; #204: a missed correct option must not read as
            a pick). The words are part of the button's accessible name. */}
        {graded && (
          <span className={`mt-1 flex items-center gap-1 font-semibold ${graded.tone}`}>
            {graded.icon === 'check'
              ? <Check aria-hidden="true" className="w-4 h-4 flex-shrink-0" />
              : <X aria-hidden="true" className="w-4 h-4 flex-shrink-0" />}
            <span>{graded.words}</span>
          </span>
        )}
      </div>
    </button>
  )
}
