---
"@willyim/idp": minor
---

Delegating keys: an agent acts for the app's members. `user_keys.mint` takes `delegate: true`, and `user_keys.list` reports `delegate`. `user_keys.validate` takes `onBehalfOf` (an IdP user id): a delegating key then answers as that member, with `userId` theirs, `scopes` the ones both the key and the member hold, and `actor: { keyId, name, ownerId }` naming the key; any other credential reads `valid: false, reason: "not_delegating"`, a non-member `"target_not_member"`. Every `kind: "user"` verdict carries `delegate`. `createUserKeys().authenticate(request)` reads the `On-Behalf-Of` header (`ON_BEHALF_OF_HEADER`, `readOnBehalfOf`) and sends it; `validate(token, { onBehalfOf })` does the same by hand, and each member's verdict is cached apart (`forget(token)` drops them all). `createResourceServer` verdicts carry `actor`, the RFC 8693 `act` claim (an impersonating admin), or null.
