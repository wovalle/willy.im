import { SparklesIcon } from "lucide-react"
import { lazy, Suspense, useState } from "react"
import { Button } from "@/components/ui/button"
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet"
import type { AssistantPanelProps } from "./assistant-panel"

// The chat (AI SDK, markdown) loads on first open, not with every page.
const AssistantPanel = lazy(() => import("./assistant-panel"))

export type AssistantSheetProps = AssistantPanelProps & {
  /** The button's label. */
  open?: string
}

/** A top-bar button that opens the assistant in a sheet on the right. */
export function AssistantSheet({ open: label = "Ask", ...panel }: AssistantSheetProps) {
  const [open, setOpen] = useState(false)

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="sm" className="ms-auto gap-1.5" onClick={() => setOpen(true)}>
        <SparklesIcon className="size-4" />
        <span className="hidden sm:inline">{label}</span>
      </Button>
      <SheetContent side="right" className="gap-0 p-0 sm:max-w-md">
        <SheetTitle className="sr-only">{panel.labels?.title ?? "Assistant"}</SheetTitle>
        {open && (
          <Suspense fallback={null}>
            {/* A new threadKey (another project) remounts the panel on its own thread. */}
            <AssistantPanel key={panel.threadKey} {...panel} />
          </Suspense>
        )}
      </SheetContent>
    </Sheet>
  )
}
