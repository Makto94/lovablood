# Lovablood

The command and a small library for [Lovablood](https://lovablood.dev), the open-source AI app builder that runs on your own computer. The builder itself isn't in this package: its installer downloads and builds it.

    npx lovablood install    # once. A Mac needs Docker Desktop
    npx lovablood            # starts it on http://localhost:4600
    npx lovablood doctor     # finds what is wrong

After that, every command on [lovablood.dev/cli](https://lovablood.dev/cli) works through `npx lovablood` too. macOS and Linux only.

## From a program

Lovablood has to be running.

```js
import { tools, use } from 'lovablood'

console.log(await tools())
console.log(await use('create_app', { name: 'Tip splitter' }))
```

`use` gives the tool's answer as text, and rejects with Lovablood's own words when the tool failed. The tools are the ones that agents get over MCP: [what each does](https://lovablood.dev/docs/agents#tools).
