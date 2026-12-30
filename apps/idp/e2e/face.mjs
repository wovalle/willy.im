import { readFileSync } from "node:fs"
import { chromium } from "@playwright/test"
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 144, height: 144 } })
await p.setContent(`<style>body{margin:0}svg{display:block;width:144px;height:144px}</style>${readFileSync("docs/guachi/face.svg","utf8")}`)
await p.screenshot({ path: "public/email/guachi.png" })
for (const n of ["stop","list","open"]) { await p.setViewportSize({width:720,height:428}); await p.setContent(`<style>body{margin:0}svg{display:block;width:720px}</style>${readFileSync(`docs/guachi/${n}.svg`,"utf8")}`); await p.screenshot({ path: `e2e/screenshots/docs/x/${n}.png` }) }
await b.close()
