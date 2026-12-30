import { chromium } from "playwright"
const b = await chromium.launch()
for (const [n, w] of [["phone", 390], ["computer", 1280]]) {
  const p = await b.newPage({ viewport: { width: w, height: 900 } })
  await p.goto("file://" + process.cwd() + "/page/index.html")
  await p.evaluate(async () => { document.querySelectorAll("img").forEach((i) => (i.loading = "eager")); for (let y = 0; y < document.body.scrollHeight; y += 700) { scrollTo(0, y); await new Promise((r) => setTimeout(r, 30)) } scrollTo(0, 0) })
  console.log(n, await p.evaluate(() => [document.documentElement.scrollWidth, innerWidth, document.body.scrollHeight]))
  await p.waitForTimeout(500)
  await p.screenshot({ path: `page-${n}.png`, clip: { x: 0, y: 0, width: w, height: 6000 }, fullPage: true })
}
await b.close()
