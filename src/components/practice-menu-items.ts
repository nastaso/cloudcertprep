import { FileText, Target, Gauge } from 'lucide-react'
import { hasPublishedLength, partTitle, providerOf, savesAttempts, type Certification } from '../data/certifications'

type MenuItem = { href: string; label: string; desc: string; Icon: typeof FileText }

export function itemsFor(cert: Certification, isAuthed: boolean): MenuItem[] {
  const path = `/${cert.provider}/${cert.code}`
  const modes: MenuItem[] = [
    {
      href: `${path}/practice-exam`,
      label: 'Practice exam',
      desc: hasPublishedLength(cert) ? 'Full-length, timed, scored' : `${cert.examQuestionCount} questions, timed, scored`,
      Icon: FileText,
    },
    {
      href: `${path}/domain-practice`,
      label: `${partTitle(cert)} practice`,
      desc: `One ${providerOf(cert).partName} at a time`,
      Icon: Target,
    },
  ]
  return isAuthed && savesAttempts(cert)
    ? [{ href: path, label: 'Dashboard', desc: 'Your progress and mastery', Icon: Gauge }, ...modes]
    : modes
}
