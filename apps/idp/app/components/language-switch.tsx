import { useFetcher } from "react-router"

import type { Lang } from "~/lib/lang"
import { Button } from "~/components/ui/button"

/** To the other language, on any sign-in page: /login's action remembers it and the page reads it again. */
export function LanguageSwitch({ lang }: { lang: Lang }) {
  const language = useFetcher()
  const other = lang === "es" ? "en" : "es"
  return (
    <language.Form method="post" action="/login">
      <Button
        type="submit"
        variant="link"
        name="lang"
        value={other}
        lang={other}
        className="text-muted-foreground h-11 underline decoration-foreground/30"
      >
        {other === "es" ? "Español" : "English"}
      </Button>
    </language.Form>
  )
}
