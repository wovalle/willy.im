import type { ReactNode } from "react"

import { PLAIN_DOOR } from "~/lib/app-icon"
import type { Look } from "~/lib/consent.server"
import type { Lang } from "~/lib/lang"
import { cn } from "~/lib/utils"
import { LanguageSwitch } from "~/components/language-switch"
import { AppIcon } from "~/components/mosaic"

/**
 * What the guard is doing: stopping them, checking his list, or showing them
 * the open door.
 */
export type Pose = "stop" | "list" | "open"

/**
 * Every sign-in page: the app's door, the guard in front of it, what he says
 * (the page's heading), and what they answer with. On an invitation's pages the
 * app says it, with no guard (`own`).
 */
export function Doorway(props: {
  lang: Lang
  /** The app behind the door; null when they aren't on the way to one. */
  app: Look | null
  pose: Pose
  says: string
  /** What stands out in it. The app's name, unless something else matters more. */
  bold?: string | null
  /** No door, only his face: a page that isn't on the way into anything. */
  aside?: boolean
  /** The app speaks, not the guard, and he isn't drawn: an invitation is the app's own, like its email. */
  own?: boolean
  /** They aren't getting in. */
  refuses?: boolean
  children?: ReactNode
}) {
  const { lang, app, pose, says, bold = app?.name, aside, own, refuses, children } = props
  // With no app to speak, it's the guard after all.
  const speaker = own ? app : null
  return (
    <main id="main" lang={lang} className="flex min-h-svh flex-col items-center sm:justify-center sm:p-6">
      <div className="sm:bg-card flex w-full max-w-md flex-col overflow-hidden sm:max-w-sm sm:rounded-2xl sm:ring-1 sm:ring-foreground/10">
        {aside ? null : speaker ? <Door app={speaker} /> : <Scene app={app} pose={pose} />}
        <div className="flex flex-col gap-4 p-5">
          {aside ? (
            <Greeting bold={bold} app={speaker}>
              {says}
            </Greeting>
          ) : (
            <Says refuses={refuses} bold={bold} className={speaker ? "before:left-1/2 before:-translate-x-1/2" : undefined}>
              {says}
            </Says>
          )}
          {children}
        </div>
      </div>
      <LanguageSwitch lang={lang} />
    </main>
  )
}

const LETTER = /[\p{L}\p{N}]/u

/** `text` with the first `name` that stands on its own in bold. */
function withBold(text: string, name: string): ReactNode {
  for (let at = text.indexOf(name); at >= 0; at = text.indexOf(name, at + 1)) {
    const end = at + name.length
    if (LETTER.test(text.charAt(at - 1)) || LETTER.test(text.charAt(end))) continue
    return (
      <>
        {text.slice(0, at)}
        {/* An email moves to the next line whole, unless it wouldn't fit there either. */}
        <strong className={cn("font-bold", name.length <= 26 && "whitespace-nowrap")}>{name}</strong>
        {text.slice(end)}
      </>
    )
  }
  return text
}

/** What the guard says: the page's heading, with the app's name in bold. A new line pops in. */
export function Says(props: { refuses?: boolean; bold?: string | null; className?: string; children: string }) {
  const { refuses, bold, className, children } = props
  return (
    <div
      key={children}
      role={refuses ? "alert" : undefined}
      className={cn(
        "says relative rounded-2xl px-4 py-3.5 text-neutral-950",
        "before:absolute before:-top-2 before:left-[6.5rem] before:size-5 before:rotate-45 before:rounded-sm before:bg-inherit",
        refuses ? "bg-red-200" : "bg-neutral-50",
        className,
      )}
    >
      <h1 className="relative text-lg leading-snug font-normal break-words">
        {bold ? withBold(children, bold) : children}
      </h1>
    </div>
  )
}

/** The guard, small, or the app that speaks, next to what they say: the top of a page that isn't an app's door. */
export function Greeting({ bold, app, children }: { bold?: string | null; app?: Look | null; children: string }) {
  return (
    <div className="flex items-center gap-4">
      {app ? (
        <AppIcon app={app} className="size-14 text-2xl sm:size-16" />
      ) : (
        <GuardFace className="size-14 shrink-0 rounded-full sm:size-16" />
      )}
      <Says bold={bold} className="min-w-0 before:top-1/2 before:-left-1.5 before:size-4 before:-translate-y-1/2">
        {children}
      </Says>
    </div>
  )
}

const SKIN = "#a9693f"
const UNIFORM = "#23315e"
const DARK = "#101830"
const GOLD = "#ffd66b"
const LIGHT = "#ffe9b0"

const STAR = "M72 180l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z"

/** The wall, a pale version of the door's color, so the door stands out. */
function Wall({ app, color }: { app: Look | null; color: string }) {
  return (
    <>
      <rect x="-60" width="480" height="214" fill={color} />
      <rect x="-60" width="480" height="214" fill="#fff" opacity=".6" />
      {app ? <path d="M-60 0h260L90 214H-60z" fill="#fff" opacity=".1" /> : null}
      <rect x="-60" y="190" width="480" height="24" fill={color} opacity=".5" />
    </>
  )
}

/** The door in its frame, with the app's sign on it. */
function Leaf({ app, color, open }: { app: Look | null; color: string; open?: boolean }) {
  return (
    <>
      <rect x="204" y="14" width="122" height="176" rx="4" fill="#fff" opacity=".9" />
      <rect x="212" y="22" width="106" height="168" fill={LIGHT} />
      {open ? <path d="M212 190h70l10 24H176z" fill={LIGHT} opacity=".55" /> : null}
      <g transform={open ? "matrix(.7 0 0 1.05 95.4 -5.3)" : undefined}>
        <rect x="212" y="22" width="106" height="168" fill={color} />
        <rect x="226" y="134" width="78" height="44" rx="3" fill="none" stroke="#fff" strokeWidth="2" opacity=".3" />
        <circle cx="222" cy="126" r="4" fill={GOLD} />
        {app ? <Sign app={app} /> : <path d={STAR} transform="translate(92 -379) scale(2.4)" fill={GOLD} />}
      </g>
    </>
  )
}

/** The app's door in the middle, with nobody in front of it. */
function Door({ app }: { app: Look }) {
  const color = app.color ?? PLAIN_DOOR
  return (
    <svg viewBox="-60 0 480 214" aria-hidden="true" data-door className="block w-full">
      <Wall app={app} color={color} />
      <g transform="translate(-85)">
        <Leaf app={app} color={color} />
      </g>
    </svg>
  )
}

/** The guard's movement is in app.css (`guard-*`), and off for people who ask for less of it. */
export function Scene({ app, pose, className }: { app: Look | null; pose: Pose; className?: string }) {
  const color = app?.color ?? PLAIN_DOOR
  return (
    <svg viewBox="-60 0 480 214" aria-hidden="true" data-pose={pose} className={cn("block w-full", className)}>
      <Wall app={app} color={color} />
      <Leaf app={app} color={color} open={pose === "open"} />

      <g className="guard-sway">
        <g className="guard-bob">
          <path d="M42 214c0-46 22-62 58-62s58 16 58 62v12H42z" fill={UNIFORM} />
          <rect x="87" y="122" width="26" height="36" rx="11" fill="#8f5732" />
          <path d="M80 154l20 20 20-20-8-6-12 11-12-11z" fill="#e9edf7" />
          <path d="M96 172h8l4 42v12H92v-12z" fill={DARK} />
          <path d={STAR} fill={GOLD} />
          <g className="guard-head">
            <Head />
          </g>
          <g className="guard-arm">
            <Arm pose={pose} />
          </g>
        </g>
      </g>
    </svg>
  )
}

/** Only his face and collar, for where there is no door. */
export function GuardFace({ className }: { className?: string }) {
  return (
    <svg viewBox="46 40 108 108" aria-hidden="true" className={cn("block", className)}>
      <rect x="46" y="40" width="108" height="108" fill="#abb1c7" />
      <path d="M42 214c0-46 22-62 58-62s58 16 58 62v12H42z" fill={UNIFORM} transform="translate(0 -20)" />
      <rect x="87" y="110" width="26" height="30" rx="11" fill="#8f5732" />
      <path d="M80 136l20 18 20-18-8-6-12 9-12-9z" fill="#e9edf7" />
      <g className="guard-head">
        <Head />
      </g>
    </svg>
  )
}

/** The app's logo and name, painted in white on its door. */
function Sign({ app }: { app: Look }) {
  const name = app.name.length > 18 ? `${app.name.slice(0, 17)}…` : app.name
  return (
    <g fill="#fff" fontWeight="600" textAnchor="middle">
      {app.logo ? (
        <image href={app.logo} x="237" y="36" width="56" height="56" />
      ) : (
        <text x="265" y="84" fontSize="56">
          {app.name[0].toUpperCase()}
        </text>
      )}
      <text x="265" y="117" fontSize={Math.min(20, 150 / name.length)}>
        {name}
      </text>
    </g>
  )
}

/** The face of GuachiMark, in color, and with eyelids. */
function Head() {
  return (
    <g transform="translate(44 34) scale(3.5)">
      <rect x="9" y="16" width="14" height="7" fill="#141414" />
      <path fill={SKIN} fillRule="evenodd" d="M7.300 15.300C10.100 14.700 13 14.400 16 14.400s5.900.3 8.700.9C24.500 22.800 21.300 27 16 27s-8.500-4.200-8.700-11.700Zm5.450 1.700a1.050 1.050 0 0 0-1.050 1.050v2.100a1.050 1.050 0 0 0 2.100 0v-2.100A1.050 1.050 0 0 0 12.750 17Zm6.500 0a1.050 1.050 0 0 0-1.050 1.050v2.100a1.050 1.050 0 0 0 2.100 0v-2.100A1.050 1.050 0 0 0 19.250 17Z" />
      <g className="guard-lids" opacity="0">
        <path d="M11.5 16.8H14v4.6h-2.5zM18 16.8h2.5v4.6H18z" fill={SKIN} />
        <path d="M11.6 19.8h2.3M18.1 19.8h2.3" stroke="#141414" strokeWidth=".8" strokeLinecap="round" />
      </g>
      <path d="M13.6 23.3q2.4 1.5 4.8 0" fill="none" stroke="#141414" strokeWidth=".9" strokeLinecap="round" />
      <rect x="13" y="6" width="6" height="5" fill={GOLD} />
      <path fill="#1a2547" fillRule="evenodd" d="M6.2 8.7C9 6 12.3 4.800 16 4.800s7 1.200 9.800 3.900c.6.6.5 1.500-.2 1.900-.6.4-1 .8-1.200 1.600H7.600c-.2-.8-.6-1.200-1.200-1.600-.7-.4-.8-1.300-.2-1.900ZM16 6.600l-.75 1.500-1.650.25 1.200 1.150-.3 1.650 1.500-.8 1.500.8-.3-1.650 1.200-1.150-1.650-.25Z" />
      <path fill={DARK} d="M5 12.500c3.400-.9 7.200-1.300 11-1.300s7.600.4 11 1.300a1 1 0 0 1-.5 1.950c-3.200-.85-6.800-1.250-10.500-1.250s-7.300.4-10.500 1.250A1 1 0 0 1 5 12.500Z" />
    </g>
  )
}

function Arm({ pose }: { pose: Pose }) {
  switch (pose) {
    case "stop":
      return (
        <>
          <path d="M142 206l30-34" stroke={UNIFORM} strokeWidth="20" strokeLinecap="round" />
          <path
            d="M168 146v-16M175 144v-19M182 145v-17M189 149v-12M164 158l-7-8"
            stroke={SKIN}
            strokeWidth="6.5"
            strokeLinecap="round"
          />
          <rect x="163" y="142" width="29" height="27" rx="11" fill={SKIN} />
        </>
      )
    case "list":
      return (
        <>
          <path d="M146 214l-6-26" stroke={UNIFORM} strokeWidth="20" strokeLinecap="round" />
          <g transform="rotate(8 146 182)">
            <rect x="124" y="156" width="44" height="54" rx="4" fill="#c99b63" />
            <rect x="128" y="163" width="36" height="43" rx="2" fill="#fff" />
            <path d="M134 173h24M134 182h24M134 191h15" stroke="#9aa0ad" strokeWidth="3" strokeLinecap="round" />
          </g>
          <circle cx="128" cy="196" r="9" fill={SKIN} />
        </>
      )
    case "open":
      return (
        <>
          <path d="M140 196l44-22" stroke={UNIFORM} strokeWidth="20" strokeLinecap="round" />
          <path d="M190 171l18-7" stroke={SKIN} strokeWidth="7" strokeLinecap="round" />
          <circle cx="190" cy="171" r="11" fill={SKIN} />
        </>
      )
  }
}
