import { ExternalLink } from 'lucide-react'

/** Only shown with an explanation, never during a mock exam. */
export function LearnMoreLink({ href, vendorName, className = '' }: { href: string; vendorName: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-1 text-xs md:text-sm font-medium text-text-primary underline underline-offset-2 hover:text-text-primary/70 ${className}`}
    >
      <span>{`Learn more at ${vendorName}`}</span>
      <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" aria-hidden="true" />
    </a>
  )
}
