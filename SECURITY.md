# Security

Lovablood runs code that a model wrote, and keeps keys. If you find a way around its protections, please say so in private first.

## Report it privately

[Open a private report on GitHub](https://github.com/adirbenyossef/lovablood/security/advisories/new). Don't put the details in a public issue. If GitHub doesn't offer you the form, open an issue that only asks for a private way to reach us.

Say what someone could do with it, the steps, and what `lob version` prints. Leave out real keys, tokens and other people's data.

## What counts

Anything that breaks what [How Lovablood works](docs/architecture.md#security) promises. For example:

- App code that gets out of the sandbox while it is compiled or tested, or reaches the network, your home folder or your keys from there.
- A preview that reads Lovablood's own page or API.
- Another website that makes Lovablood on your computer do something.
- A key, a secret or a connector's token that ends up in a prompt, a log, an export, a version, or at an address it wasn't meant for.
- An app that sends someone rows its rules don't let them read, or their files when it declares `files: .Rows`, or that reaches its own `/_manage` or another app's data.
- A model or an outside agent that publishes, sends a project to GitHub, or changes a published app's data, without a person's yes.

## What is known already

[Known limits](docs/support.md#known-limits) has the full list. These are not new findings:

- Keys saved in the app are in a file that only you can read. They are not encrypted.
- A preview can reach the internet, as any web page can.
- Text from a connector can try to mislead a model.
- Whoever has the address of an uploaded file can open it, unless the app declares `files: .Rows`. The address can't be guessed.
- Passwords are hashed with Blood's own Argon2id, which nobody has audited.
- The Security screen runs fixed checks. It can't prove that an app is safe.

A way to make one of these worse than described does count.
