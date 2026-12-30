import { useState } from "react"
import { Check, Copy } from "lucide-react"

import { Button } from "~/components/ui/button"

/** Copies `value`, and says so with a checkmark for a moment. */
export function CopyButton({ value, label, show }: { value: string; label: string; /** The label in sight, too. */ show?: boolean }) {
  const [copied, setCopied] = useState(false)
  return (
    <Button
      type="button"
      variant={show ? "outline" : "ghost"}
      className="h-11 shrink-0 sm:h-9"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setCopied(true)
          setTimeout(() => setCopied(false), 1500)
        } catch {
          // clipboard unavailable; no-op
        }
      }}
    >
      {copied ? (
        <Check className="size-4" aria-hidden="true" />
      ) : (
        <Copy className="size-4" aria-hidden="true" />
      )}
      <span className={show ? undefined : "sr-only"}>{label}</span>
    </Button>
  )
}
