import { useState } from "react"

import { Input } from "~/components/ui/input"
import { PLAIN_DOOR } from "~/components/doorway"

/** A color as `#2447c4`, picked or typed. Empty is fine: the app gets Guachi's own. */
export function ColorField({ id, defaultValue = "", disabled }: { id: string; defaultValue?: string; disabled?: boolean }) {
  const [color, setColor] = useState(defaultValue)
  return (
    <div className="flex gap-2">
      <input
        type="color"
        aria-label="Pick the color"
        value={/^#[0-9a-f]{6}$/i.test(color) ? color : PLAIN_DOOR}
        onChange={(e) => setColor(e.target.value)}
        disabled={disabled}
        className="border-input h-11 w-14 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1 sm:h-9"
      />
      <Input
        id={id}
        name="color"
        placeholder={PLAIN_DOOR}
        value={color}
        onChange={(e) => setColor(e.target.value)}
        disabled={disabled}
        className="h-11 font-mono sm:h-9"
      />
    </div>
  )
}
