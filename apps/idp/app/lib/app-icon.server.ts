import { initWasm, Resvg } from "@resvg/resvg-wasm"
import resvg from "@resvg/resvg-wasm/index_bg.wasm"

import { iconTile } from "./app-icon"

let ready: Promise<void> | null = null

/** An app's icon as a PNG, three times the size the emails show it. */
export async function renderIcon(look: { logo: string; color: string }): Promise<Uint8Array> {
  ready ??= initWasm(resvg)
  await ready
  return new Resvg(iconTile(look), { fitTo: { mode: "width", value: 132 } }).render().asPng()
}
