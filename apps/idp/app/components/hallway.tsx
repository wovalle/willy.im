import type { ReactNode } from "react"

import type { MyApp } from "~/lib/my-apps.server"
import { PLAIN_DOOR, Says, Scene } from "~/components/doorway"

/**
 * Where someone lands who came to no app: the guard, and a door for each app
 * they can enter. The same place for everyone; an admin gets more under each
 * door (routes/app/applications.tsx).
 */
export function Hallway({ says, doors, children }: { says: string; doors: ReactNode; children?: ReactNode }) {
  return (
    <section className="bg-card overflow-hidden rounded-2xl ring-1 ring-foreground/10 lg:grid lg:grid-cols-[21rem_1fr]">
      <div className="lg:border-r">
        <Scene app={null} pose="open" />
        <div className="p-5">
          <Says>{says}</Says>
        </div>
      </div>
      <div className="flex flex-col gap-8 p-5 pt-2 lg:justify-between lg:p-7">
        <ul className="grid grid-cols-3 gap-x-3 gap-y-6 sm:grid-cols-4 lg:grid-cols-3 lg:gap-x-5">{doors}</ul>
        {children}
      </div>
    </section>
  )
}

/** One app's door: its color, its logo and its name. It opens a little under the pointer. */
export function Door({ app, children }: { app: MyApp; children?: ReactNode }) {
  return (
    <li className="flex min-w-0 flex-col gap-4">
      <a href={app.href} className="door">
        <span className="door-way">
          <span
            className="door-leaf relative flex h-full flex-col items-center gap-[6%] pt-[17%] text-white"
            style={{ backgroundColor: app.color ?? PLAIN_DOOR }}
          >
            {app.logo ? (
              <img src={app.logo} alt="" referrerPolicy="no-referrer" className="aspect-square w-[42%] object-contain" />
            ) : (
              <span aria-hidden="true" className="flex aspect-square w-[42%] items-center justify-center text-4xl font-semibold">
                {app.name[0].toUpperCase()}
              </span>
            )}
            <span className="line-clamp-2 w-full px-2 text-center text-sm leading-tight font-semibold break-words sm:text-[0.95rem]">
              {app.name}
            </span>
            <span aria-hidden="true" className="absolute inset-x-[13%] bottom-[7%] h-[22%] rounded-xs border-2 border-white/30" />
            <span aria-hidden="true" className="absolute top-[60%] left-[5%] size-2 rounded-full bg-[#ffd66b]" />
          </span>
        </span>
      </a>
      {children}
    </li>
  )
}
