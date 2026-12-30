import { chromium } from "@playwright/test"
const b = await chromium.launch()
for (const [n, width] of [["wide", 1280], ["mid", 720], ["phone", 400]]) {
  const p = await b.newPage({ viewport: { width, height: 900 } })
  p.on("console", (m) => console.log(n, m.type(), m.text().slice(0, 100))); p.on("pageerror", (e) => console.log(n, "ERR", e.message))
  await p.goto("file://" + process.cwd() + "/page/index.html"); await p.waitForTimeout(1500)
  console.log(n, "overflow", await p.evaluate(() => document.documentElement.scrollWidth - innerWidth))
  await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 40)) } scrollTo(0, 0) })
  await p.screenshot({ path: `apps/idp/e2e/screenshots/page/${n}.png`, clip: { x: 0, y: 0, width, height: 5200 }, fullPage: true })
  await p.evaluate(() => scrollTo(0, document.body.scrollHeight)); await p.waitForTimeout(300)
  await p.screenshot({ path: `apps/idp/e2e/screenshots/page/${n}-end.png` })
}
await b.close()
