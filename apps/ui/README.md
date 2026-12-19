# ui

`ui.willy.im`: a [shadcn registry](https://ui.shadcn.com/docs/registry) of the
components willy.im apps share. An app installs an item by URL, and the code
lands in its own tree, ours to edit:

```sh
npx shadcn@latest add https://ui.willy.im/assistant.json
```

## Items

| Item | What |
| --- | --- |
| `assistant` | The chat for a kit app's assistant (`assistantHandler` from `@willyim/kit/assistant`): streaming replies, tool calls, Approve / Deny cards, a server-kept thread per `threadKey`. `AssistantSheet` opens it from a top-bar button. Needs `button` and `sheet`. |

## Layout

```
registry.json        the items: files, npm dependencies, shadcn dependencies
registry/<item>/     the sources, as they land in the app
components/ui/, lib/ shadcn's button, sheet and cn: only to typecheck the sources
public/index.html    the landing page; `shadcn build` writes <item>.json and registry.json next to it
wrangler.jsonc       an assets-only Worker on ui.willy.im
```

The sources import shadcn primitives as `@/components/ui/*` and `cn` from
`@/lib/utils`; the CLI rewrites them to the consumer's aliases. Item
dependencies on primitives go in `registryDependencies`, npm packages in
`dependencies` by name only (a range there rewrites the consumer's own range).
No `target` on files: without one they land under the consumer's components
alias.

A consumer's `components.json` needs `ui` and `lib` aliases, and the alias
prefix (`~/*`, `@/*`) in its root `tsconfig.json` `paths`, or the CLI writes to
a literal `~/` directory and re-adds primitives it already has. When it asks to
overwrite `button.tsx` or `sheet.tsx`, answer no.

## Develop

```sh
npm run typecheck --workspace=ui
npm run build --workspace=ui     # public/<item>.json
```

Adding an item: put the files under `registry/<item>/`, list it in
`registry.json`, link it from `public/index.html`, and add a row above.

## Deploy

Every push to `main` touching `apps/ui` deploys it
(`.github/workflows/deploy-ui.yml`: typecheck, build, `wrangler deploy`).
