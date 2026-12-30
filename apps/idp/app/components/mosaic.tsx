import type { ReactNode } from "react"

import type { Look } from "~/lib/consent.server"
import type { MyApp } from "~/lib/my-apps.server"
import { cn } from "~/lib/utils"
import { PLAIN_DOOR } from "~/components/doorway"

/** An app's icon: its logo on its color, or its initial. Decorative: its name is always next to it. */
export function AppIcon({ app, className }: { app: Look; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex aspect-square shrink-0 items-center justify-center overflow-hidden rounded-[24%] text-white ring-1 ring-white/10 ring-inset",
        className,
      )}
      style={{ backgroundColor: app.color ?? PLAIN_DOOR }}
    >
      {app.logo ? (
        <img src={app.logo} alt="" referrerPolicy="no-referrer" className="size-[56%] object-contain" />
      ) : (
        <span className="font-semibold">{app.name[0].toUpperCase()}</span>
      )}
    </span>
  )
}

/** The apps someone can enter, as the home screen of a phone shows them. */
export function Mosaic({ children }: { children: ReactNode }) {
  return <ul className="grid grid-cols-3 gap-x-3 gap-y-5 sm:grid-cols-5 sm:gap-x-5">{children}</ul>
}

/** One app of the mosaic; `children` go under it. */
export function MosaicApp({ app, children }: { app: MyApp; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col items-center">
      <a
        href={app.href}
        className="group focus-visible:ring-ring flex w-full flex-col items-center gap-2 rounded-xl outline-none focus-visible:ring-3 focus-visible:ring-offset-4 focus-visible:ring-offset-background"
      >
        <AppIcon app={app} className="w-full max-w-24 text-4xl transition-transform group-hover:scale-105 group-active:scale-95" />
        <span className="line-clamp-2 w-full text-center text-sm leading-tight font-medium break-words">{app.name}</span>
      </a>
      {children}
    </li>
  )
}
