import { Link } from "react-router"

import type { Lang } from "~/lib/lang"
import { loginCopy } from "~/lib/login-copy"
import { Doorway } from "~/components/doorway"
import { Button } from "~/components/ui/button"

/** A page that isn't there, or that broke. */
export function DeadEnd({ lang, missing, detail }: { lang: Lang; missing: boolean; detail?: string }) {
  const t = loginCopy[lang]
  return (
    <Doorway lang={lang} app={null} pose="stop" aside says={missing ? t.notFound : t.broken}>
      {missing ? <p className="text-muted-foreground text-sm">{t.notFoundHint}</p> : null}
      {detail ? <p className="text-muted-foreground text-sm break-words">{detail}</p> : null}
      {missing ? (
        <Button className="h-11 text-base" nativeButton={false} render={<Link to="/">{t.toApps}</Link>} />
      ) : (
        <Button className="h-11 text-base" onClick={() => window.location.reload()}>
          {t.signInAgain}
        </Button>
      )}
    </Doorway>
  )
}
