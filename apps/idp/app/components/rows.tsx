import type { ReactNode } from "react"
import { Plus } from "lucide-react"

import { cn } from "~/lib/utils"

/** The console's lists: a table's row is a card on a phone, and one line on a wide screen. */
export function Rows({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn("divide-border divide-y rounded-lg border", className)}>{children}</ul>
}

export function Row({
  title,
  children,
  actions,
  className,
}: {
  title: ReactNode
  /** What else there is to know, under the title. */
  children?: ReactNode
  actions?: ReactNode
  className?: string
}) {
  return (
    <li className={cn("flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4", className)}>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm font-medium break-words">{title}</div>
        {children ? <div className="text-muted-foreground flex flex-col gap-0.5 text-sm break-words">{children}</div> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </li>
  )
}

/** A form to add one more, closed until someone wants it. */
export function Adder({ label, open, children }: { label: string; open?: boolean; children: ReactNode }) {
  return (
    <details open={open} className="group/adder rounded-lg border">
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <Plus className="size-4 transition-transform group-open/adder:rotate-45" aria-hidden="true" />
        {label}
      </summary>
      <div className="border-t p-3 sm:p-4">{children}</div>
    </details>
  )
}
