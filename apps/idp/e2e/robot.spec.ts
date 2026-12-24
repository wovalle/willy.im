import { COLMADO, onPage, test } from "./fixtures"

test.use({ launchOptions: { args: ["--force-prefers-reduced-motion"] } })

for (const [size, viewport] of Object.entries({ phone: { width: 390, height: 780 }, computer: { width: 1280, height: 800 } }))
  for (const reducedMotion of ["reduce", null] as const)
    test(`robot ${size} ${reducedMotion ?? "forced"}`, async ({ page, t, lang }) => {
      test.setTimeout(60_000)
      await page.setViewportSize(viewport)
      await page.emulateMedia({ reducedMotion })
      await page.goto(`${COLMADO}/auth/login`)
      await onPage(page, t.hold("Colmado"))
      await page.evaluate(() => {
        const svg = document.querySelector("svg[data-pose]")!
        const from = svg.querySelector("rect")!.getAttribute("fill")!
        for (const el of svg.querySelectorAll(`[fill="${from}"]`)) el.setAttribute("fill", "#31405f")
        svg.querySelector("image")!.setAttribute("href", "https://idp.willy.im/icons/bender.svg")
        const text = svg.querySelector("text")!
        const h1 = document.querySelector("h1")!
        h1.textContent = h1.textContent!.replace(text.textContent!, "Bender")
        text.textContent = "Bender"
        text.setAttribute("font-size", "20")
      })
      await page.waitForTimeout(500)
      const dir = `${import.meta.dirname}/screenshots/${lang}`
      await page.screenshot({ path: `${dir}/robot-${size}-${reducedMotion ?? "forced"}.png` })
      if (size === "phone" && lang === "en")
        for (let i = 0; i < 36; i++) {
          await page.screenshot({ path: `${dir}/frame-${reducedMotion ?? "forced"}-${String(i).padStart(2, "0")}.png`, clip: { x: 215, y: 0, width: 150, height: 150 } })
          await page.waitForTimeout(100)
        }
    })
