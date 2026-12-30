const DEVICES: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Macintosh/, "Mac"],
  [/Windows/, "Windows"],
  [/CrOS/, "Chromebook"],
  [/Linux/, "Linux"],
]

/** What to call this device in someone's list of them, so nobody has to type it. */
export const deviceName = (userAgent: string) => DEVICES.find(([re]) => re.test(userAgent))?.[1] ?? null
