---
"@willyim/idp": minor
---

OIDC Back-Channel Logout. `createAuthRoute` also serves `POST <basePath>/backchannel-logout` (and `idp.backchannelLogout(request)` answers it outside react-router): it verifies the IdP's logout token against its JWKS (`iss`, `aud` = the client id, the back-channel logout event, no `nonce`, a fresh `iat`, `typ: logout+jwt` when present), ends every session of its `sub`, and answers 200, or 400 for a bad token, never cached. Register the URI with `applications.update({ backchannelLogoutUri })`; `Application` carries `backchannelLogoutUri`. New method `users.sign_out_everywhere` (IdP level). `BACKCHANNEL_LOGOUT_EVENT` is exported. The JWT verification behind `createResourceServer` is now shared with the logout receiver; its behaviour is unchanged.
