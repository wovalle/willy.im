import type { ReactNode } from "react"

import type { Look } from "~/lib/consent.server"
import type { MyApp } from "~/lib/my-apps.server"
import { cn } from "~/lib/utils"
import { GuardFace, PLAIN_DOOR, Says } from "~/components/doorway"

/** The guard, small, next to what he says: the top of a page that isn't an app's door. */
export function Greeting({ children }: { children: string }) {
  return (
    <div className="flex items-center gap-4">
      <GuardFace className="size-14 shrink-0 rounded-full sm:size-16" />
      <Says className="min-w-0 before:top-1/2 before:-left-1.5 before:size-4 before:-translate-y-1/2">{children}</Says>
    </div>
  )
}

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
