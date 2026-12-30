import { describe, expect, it } from "vitest"

import { permissionGroups, permissionName } from "../app/lib/permission-name"

describe("permissionName", () => {
  it("reads a key out for a person", () => {
    expect(permissionName("invoices:write")).toBe("Change invoices")
    expect(permissionName("bank_accounts:read")).toBe("See bank accounts")
    expect(permissionName("crm:deal:delete")).toBe("Delete crm deal")
  })

  it("keeps the app's words when it doesn't know the verb", () => {
    expect(permissionName("tool:remember")).toBe("Tool: remember")
    expect(permissionName("chat")).toBe("Chat")
  })
})

describe("permissionGroups", () => {
  it("groups by what they are about, with the loose ones last", () => {
    expect(permissionGroups(["chat", "invoices:read", "invoices:write"])).toEqual([
      { name: "Invoices", keys: ["invoices:read", "invoices:write"] },
      { name: "Other", keys: ["chat"] },
    ])
  })

  it("is one plain list when there is nothing to sort", () => {
    for (const keys of [["a:read", "b:read"], ["a:read", "a:write"], []])
      expect(permissionGroups(keys)).toEqual([{ name: "", keys }])
  })
})
