import { readFile } from "node:fs/promises"

import { test as base, expect, type BrowserContext, type Page } from "@playwright/test"

import type { Lang } from "~/lib/lang"
import { loginCopy, type LoginCopy } from "~/lib/login-copy"

export const COLMADO = "http://127.0.0.1:4100"
export const FINCA = "http://127.0.0.1:4101"

export type Options = { lang: Lang }

type Fixtures = {
  t: LoginCopy
  /** Keeps a picture of the page, in screenshots/<language>/. CI uploads them. */
  shot: (page: Page, name: string) => Promise<void>
}

export const test = base.extend<Options & Fixtures>({
  lang: ["en", { option: true }],
  t: async ({ lang }, use) => use(loginCopy[lang]),
  shot: async ({ lang }, use) =>
    use(async (page, name) => {
      const path = `${import.meta.dirname}/screenshots/${lang}/${name}.png`
      await page.screenshot({ path, fullPage: true, animations: "disabled" })
    }),
  context: async ({ context }, use) => {
    await offline(context)
    await use(context)
  },
})

export { expect }

/** Nothing leaves this machine: Google and Claude are a blank page, and the apps' icons are public/icons. */
export async function offline(context: BrowserContext) {
  await context.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => {
      const { hostname, pathname } = new URL(route.request().url())
      if (hostname === "idp.willy.im") return route.fulfill({ path: `${import.meta.dirname}/../public${pathname}` })
      return route.fulfill({ contentType: "text/html", body: "" })
    },
  )
}

/** Waits for a page of the IdP by its heading, and for React to answer its buttons. */
export async function onPage(page: Page, heading: string) {
  await expect(page.getByRole("heading", { name: heading, exact: true })).toBeVisible()
  await page.waitForFunction(() =>
    Object.keys(document.querySelector("main button") ?? {}).some((key) => key.startsWith("__reactProps$")),
  )
}

export const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click()

/** What the last code email to `email` carried, from the server's log. */
export async function codeMail(email: string): Promise<{ code: string; link: string }> {
  let mail = { code: "", link: "" }
  await expect(async () => {
    const log = await readFile(`${import.meta.dirname}/.state/server.log`, "utf8")
    const links = [...log.matchAll(/sign-in link: ([^"\s]+)/g)].map(([, link]) => link)
    const link = links.findLast((link) => new URL(link).searchParams.get("email") === email)
    mail = { code: new URL(link!).searchParams.get("code")!, link: link! }
  }).toPass({ timeout: 10_000 })
  return mail
}
