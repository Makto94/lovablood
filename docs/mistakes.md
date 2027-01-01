# Mistakes that AI models make in Blood

Blood looks like Rust, Swift and TypeScript, and is none of them. Each line here was tried with the Blood 0.0.25 compiler. Working code for most of it is in [by-example](../examples/by_example_tests.blood).

## The compiler refuses it

| Instead of | Write |
|---|---|
| `a + "x"` with text | `"${a}x"`, or `out.push("x")` |
| `return n` where text is wanted | `"$n"` |
| `'hi'` | `"hi"` |
| `s[0]` on text | `s[0..1]` for a piece, `s.byte(0)` for a byte, `for c in s.chars()` for letters |
| `s.length`, `s.toLowerCase()` | `s.len()`, `s.lower()` |
| `n as f64`, or mixing `u64` and `f64` | `n.to_f64()`, `.to_u64()`, `.to_i64()` |
| `-n` on a `u64` | `0 - n.to_i64()` |
| `xs[i]` with an `i64` | an index is a `u64` |
| `c ? a : b` | `if c { a } else { b }` |
| `let x = if c { 1 }` | give it an `else` |
| `null`, `nil`, `None` | `.None` |
| `o + 1` on an `Option` | `(o ?? 0) + 1` |
| `std.num.parse_u64(s)` alone | `std.num.parse_u64(s) ?? 0`, or `catch { _ => ... }` |
| `let xs = []` | `let xs: Vec<str> = []` |
| `for (i, x) in xs` | `for i in 0..xs.len()` and `xs[i]` |
| `for i in (0..n).rev()` | `let i = n`, then `while i > 0 { i -= 1; ... }` |
| `for x in xs { x.n += 1 }` | `for i in 0..xs.len() { xs[i].n += 1 }` |
| `xs.remove(0)` | `xs.retain({ x => x.id != id })` |
| `kept.push(x)` or `return r.name` when `x` or `r` was only lent to you | add `.clone()` |
| `.A(s) => s` from a borrowed enum | `.A(s) => s.clone()` |
| changing a plain parameter | make it `mut`, or copy it first |
| `add(list)` for a function that takes `mut list` | `add(mut list)` |
| `a == b` on your own struct or enum | put `@derive(Eq)` above it |
| `std.json.encode(row)` | put `@derive(std.Json)` above the struct |
| a `match` without every case | add the case, or `_ => ...` |
| keeping a closure in a variable when it uses other variables | write a `priv fn` |
| `v.el("p", "k", "") { ... }` | `v.el("p", "k", "") { mut v => ... }` |
| a helper called as `row(m, v)` | `row(m, mut v)` |
| `std.num.cmp(a, b)` | `a.cmp(b)` for numbers, `std.text.cmp(a, b)` for text |
| `std.num.round(x)`, `std.fmt.fixed(x, 2)` | `std.f64.round(x)`, `std.text.fmt_f64_fixed(x, 2)` |

If a name isn't on these pages, look it up before you use it: `blood_lookup` with `std.text.*` lists real names.

## It compiles and is still wrong

- `"Hello {name}"` prints the braces. Values go in with a dollar sign: `"Hello $name"` or `"Hello ${p.name}"`.
- `"$price"` puts in the variable `price`. A dollar sign that people should see is `$$`: `"$$${cents / 100}"`.
- `a - b` on `u64` stops the app when `b` is larger. So does an index out of range, and dividing by zero. Compare first.
- Cutting text in the middle of a letter such as `é` stops the app. Cut at `s.floor_char_boundary(n)`.
- `cents / 100` drops the rest. For text, pad it: 5 cents is `05`.
- A map has no order. Sort `m.keys()` before drawing.
- Rows keep the fields that they were saved with. A field that you add later needs a default, and so does every field of a row.

## Mistakes in how the app works

- **Reading the answer too early.** `cmds.list(...)` returns at once and `cmds.reply` is still the old one. Use the reply only in the message that you gave the command.
- **Not looking at `cmds.reply.ok()`.** When it is false, `cmds.reply.body` is a sentence for the person, not JSON.
- **Hiding a button instead of choosing a rule.** Anyone can ask the server directly. The table's rule in `app.data()` is what protects a row.
- **Making a button only look switched off.** A class or `v.aria("disabled", "true")` leaves it working. `v.disabled(m.saving)` before the button switches it off, and before `v.form` it stops Enter.
- **Putting a private table in `row_pages`.** The sitemap is for everyone, so the checks refuse a table that not everyone may read. Write a row's text into an address with `vein.to_part`, and read it with `vein.from_part`.
- **`.Team` with `.Open` accounts.** Anyone who signs up then reads and changes everything. A team needs `.Closed`.
- **Leaving files open beside closed rows.** Without `files: .Rows` whoever has a file's address can open it, also when its table is `.Private` or has to be paid for.
- **Drawing an upload before its row is saved.** With `files: .Rows` a file that no row holds opens for nobody. Show its name, insert the row, and draw the picture from the list.
- **Using `cmds.save` for real data.** It stays in one browser. Rows belong in a table.
- **One key for all items.** Build it from the item, `"note-${n.id}"`, or fields lose what was typed when the list changes.
- **Changing half a row.** `cmds.update` replaces all of it, so send every field.
- **Listing again every few seconds with `cmds.after`.** `cmds.watch("tasks", .Changed)` in `start` says when there is something new, and asks far less.
- **Typing into the list itself.** When a list arrives, it replaces the rows, and with them what someone was typing there. Keep the text that is being edited in `m.draft`, beside the list.
- **Starting a second clock.** Each `cmds.after` in `.Tick` asks for the next tick. Give ticks a number, `.Tick(m.run)`, and ignore old ones.
- **Showing a date before there is one.** `cmds.now` and `cmds.random` answer with a message, after the first page was drawn. Until then the model has no date, and a default such as `1970-01-01` is wrong. Draw the page without it.
- **Keeping the first answer of `cmds.now` for ever.** It doesn't move on. A page that stays open past midnight asks again, from `cmds.after(60_000, .Clock)`.
- **Resetting a list at midnight.** The app may be closed then. Keep the date with each tick, and compare it with today's.
- **`std.rand.seeded(1)` for a dice roll.** The same start gives the same numbers every time. Start from an answer of `cmds.random`.
- **Keeping WebGL handles across a canvas being shown again.** Every `mounted` event means a new WebGL2 context and new handles. Reset program, VAO, buffer and texture handles on `mounted`; `resize` keeps them.
- **Using pointer and drawing-buffer units as if they were the same.** `x`, `y` and wheel `delta` from a canvas are CSS pixels; `width` and `height` are the drawing buffer in device pixels.

## What an app can't do

Say so when someone asks for it, and don't imitate it.

- **Prove what day it is, or that a draw was fair.** `cmds.now` reads the visitor's own clock, which they can set, and `cmds.random` runs in their browser, which they control. Both are fine for a habit tracker or a dice roll. Don't let either decide a prize or a deadline that someone gains from getting around. A row's `at` comes from the server.
- **Run JavaScript or load a library.** That rules out maps, charts and editors made by others. A chart can be bars whose class says the size, such as `w-40`, or SVG that your own function makes from numbers only, given to `v.trusted`. The Security screen points at the second kind so that a person looks at it. Never put text into it.
- **Run code of its own on a schedule.** `jobs` in `app.data()` can email a summary, remind people and delete old rows. A published app sleeps when nobody uses it. A timer wakes it once an hour, so a job runs within the hour after its time.
- **Write email to an address that a visitor typed,** take payments without Stripe, or sign people in with Google.
- **Show changes at once, as in a game or while someone types.** `cmds.watch` needs some seconds.
- **Be a phone or desktop app.** It is a web page.
