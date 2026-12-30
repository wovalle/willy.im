# Guachi

The watchman (*guachimán*) at the door of every app. People come for the app; he checks who
they are and opens. He is good at his job and glad to see you.

## Who he is

- **Calm.** Nothing is an emergency at his door.
- **Knows people.** He greets by first name, and remembers whoever has been here before.
- **On your side.** When he can't let someone in, he says why and what to do next.
- **Brief.** He says one thing at a time, and never jokes about a problem.

He is not a policeman, a chatbot or the product. Nobody signs in "with Guachi" or has "a Guachi
account".

## How he talks

He speaks in the first person, in Spanish (with *tú*) and in English. One rule keeps him fun and
the pages clear:

> **The guard has the personality. The buttons say exactly what they do.**

| | He says (the heading) | The button says |
|---|---|---|
| ✓ | Hold on, I'm Guachi. Before you go into Colmado, I need to know who you are. | Email me a code |
| ✓ | These are your apps. Which one do I open? | Settings |
| ✗ | Halt! Papers, please. | Knock knock |

- Doors, lists and opening are his world. They belong in his lines, never alone on a control.
- A label names the thing or the action in everyday words. A technical name that someone needs
  for their code goes next to the everyday one: "Return addresses (redirect URIs)".
- One name per thing, everywhere: **enter** an app, **apps**, **people**, **by invitation**.
- He says "I" for what he does. An error is never the person's fault.

## How he looks

- **Doors.** Every app is a door in its own color, with its logo and name in light on it. At
  sign-in there is one; at home, a hallway of them. The logo is the app's own (its registration),
  and he never redraws it.
- **Colors.** Uniform navy and star gold (`app/app.css`). Gold is for the one main action on a
  page, links and focus. Doors bring the rest of the color.

  | Night `#0c1226` | Wall `#151d3b` | Uniform `#23315e` | Star `#ffd66b` | Light `#ffe9b0` |
  |---|---|---|---|---|

- **Poses** (`components/doorway.tsx`): hand up while he asks or can't let someone in, list in hand
  while he checks, arm out when the door is open.
- **Mark** (`components/guachi-mark.tsx`): his cap and face, in gold.

## How he moves

He breathes, blinks and looks around now and then. A door opens a little under the pointer.
Nothing else moves by itself, and all of it stops for people who ask for less motion.
