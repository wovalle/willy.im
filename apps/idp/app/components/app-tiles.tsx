import { GuachiMark } from "~/components/guachi-mark"

const TILE = "flex size-10 items-center justify-center rounded-lg"

/** The app and Guachi side by side, or Guachi alone when no app is known. The heading names both. */
export function AppTiles({ app }: { app: { name: string; icon: string | null } | null }) {
  return (
    <div aria-hidden="true" className="mb-2 flex items-center gap-2">
      {app ? (
        <>
          {app.icon ? (
            <img src={app.icon} alt="" referrerPolicy="no-referrer" className="size-10 rounded-lg object-contain" />
          ) : (
            <span className={`${TILE} bg-secondary text-secondary-foreground text-lg font-semibold`}>
              {app.name[0].toUpperCase()}
            </span>
          )}
          <span className="text-muted-foreground">+</span>
        </>
      ) : null}
      <span className={`${TILE} bg-primary/10 text-primary`}>
        <GuachiMark className="size-7" />
      </span>
    </div>
  )
}
