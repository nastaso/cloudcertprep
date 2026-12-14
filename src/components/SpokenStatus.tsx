import { useEffect, useState } from 'react'

/**
 * A line only screen readers get. It must stay on the page, and its text comes
 * half a second late on purpose: when an answer changes many things at once,
 * Orca drops the status change as part of the burst (#22).
 */
export function SpokenStatus({ text }: { text: string }) {
  const [spoken, setSpoken] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSpoken(text), 500)
    return () => clearTimeout(timer)
  }, [text])
  return <p role="status" className="sr-only">{spoken}</p>
}
