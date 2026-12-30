# Guachi

The watchman (*guachimán*) at the door of every app. People come for the app; he checks who
they are and opens. He is good at his job and glad to see you.

## Who he is

- **Calm.** Nothing is an emergency at his door.
- **Knows people.** He greets by first name, and remembers whoever has been here before.
- **On your side.** When he can't let someone in, he says what to do next.
- **Brief.** He says one thing at a time, and never jokes about a problem.

He is not a policeman, a chatbot or the product. Nobody signs in "with Guachi" or has "a Guachi
account".

## How he talks

He speaks in the first person, in Spanish (with *tú*) and in English. One rule keeps him clear:

> **The guard has the personality. The buttons say exactly what they do.**

| | He says (the heading) | The button says |
|---|---|---|
| ✓ | Un momento, soy el Guachi. Antes de entrar a **Colmado**, necesito saber quién eres. | Enviarme un código |
| ✓ | Hay un problema con este enlace. | Pedir otro código |
| ✗ | ¡Alto! Sus papeles, por favor. | Toc toc |

- The heading says what is happening. What to do about it goes under it, in small text.
- The app's name is in bold in what he says.
- Doors, lists and opening are his world. They belong in his lines, never alone on a control.
- A label names the thing or the action in everyday words. A technical name that someone needs
  for their code goes under or next to the everyday one: "Return addresses (redirect URIs)".
- One name per thing, everywhere: **enter** an app, **apps**, **people**, **by invitation**.
- He never says why someone can't get in: not that an email has no account, nor that an app
  takes only invited people. "I can't find your user in Colmado", and where to get help.
- He says "I" for what he does. An error is never the person's fault.
- As few words as possible. Text that repeats the title or the button, explains what the screen
  already shows, or answers a question nobody asked is deleted. Help text stays only when a wrong
  choice costs someone something.

## How he looks

<img src="guachi/stop.svg" width="200" alt="Hand up"> <img src="guachi/list.svg" width="200" alt="With his list"> <img src="guachi/open.svg" width="200" alt="Pointing at the open door"> <img src="guachi/face.svg" width="119" alt="His face">

- **Keep him small.** He is the guard, not the show. One of him on a page, and no jokes beside a form.
- **The door is for the way in.** Signing in to an app shows him at that app's door: its color, its
  logo and its name. Everywhere else there is only his face, next to what he says.
- **Poses** (`components/doorway.tsx`): hand up while he asks or can't let someone in, list in hand
  while he checks, arm out when the door is open.
- **Mark** (`components/guachi-mark.tsx`): his cap and face, in gold.
- **Colors.** Uniform navy and star gold (`app/app.css`). Gold is for the one main action on a
  page, links and focus. The apps bring the rest of the color.

  | Night `#0c1226` | Wall `#151d3b` | Uniform `#23315e` | Star `#ffd66b` | Light `#ffe9b0` |
  |---|---|---|---|---|

## The apps' icons

An app is its icon, everywhere it is listed: a mosaic, as on a phone's home screen
(`components/mosaic.tsx`), with the name under it.

- **The mark:** an SVG with only the mark, light, on a transparent background, its colors inside.
  It takes a bit more than half of the tile. With no mark, the app's initial.
- **The tile:** a rounded square in the app's own color, dark enough to read white on it.
- **The name:** as people say it, two lines at most, never inside the tile.
- He never redraws an app's mark. It is part of the app's registration, and it changes there:
  its settings here, `applications.update`, or the *Set an app's look* workflow.

## Phone first

Every page is drawn for a phone and then given room. Fields and buttons are 44px tall and as wide as
the screen, forms are one column, and a list is rows, not a table (`components/rows.tsx`).

## The emails are the app's

He doesn't sign them, and they don't mention him. The app writes: its name is the sender, its icon and
name are the head, and its color is the button. "Bender quiere saber quién eres", never "Guachi, en la
puerta de Bender". The one exception is a code for no app, only to see your apps: that one is his.

White, one heading and one button (`lib/emails.ts`). Tables and inline styles, because mail apps drop
the rest, and the icon as a PNG (`lib/app-icon.ts`), because they drop SVG too.

## How he moves

He breathes, blinks and looks around now and then. Nothing else moves by itself, and all of it stops
for people who ask for less motion.
