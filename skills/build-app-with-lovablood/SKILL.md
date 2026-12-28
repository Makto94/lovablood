---
name: build-app-with-lovablood
description: Builds, changes and publishes small web apps with Lovablood on the person's own computer, with accounts, saved data, uploads, email or payments if the app needs them. Use when someone wants an app made with Lovablood or in the Blood language, wants to change one of their Lovablood apps, or asks for a working web app and Lovablood is installed.
license: MIT
---

# Build an app with Lovablood

Lovablood checks, tests, builds and versions a web app that you write in Blood. Use its MCP tools. Without them, every tool is also a command: `~/.local/bin/lovablood use TOOL 'JSON'`. If neither is there, set Lovablood up first: https://lovablood.dev/llms.txt.

It isn't for native or mobile apps, for code in other languages, or for apps with large amounts of data.

1. Call `blood_guide` once, and again with `{"topic":"mistakes"}`. Blood is a new language that you probably don't know. Look names up with `blood_lookup` instead of guessing.
2. Call `blood_guide` with `{"topic":"examples"}` and read the example closest to the request, such as `notes` for accounts and private rows.
3. For a new app, `create_app` with `{"name":"Tip splitter"}`. For one that exists, `list_apps` and `read_app`. `copy_app` makes a second one, and `open_git` asks the person to open a Lovablood project from a public git address.
4. Send all your files to `change_app` in one call. It checks, tests, builds and records them. If it answers with errors, send only the fix. The last working version stays until a change passes.
5. Give the person the preview link from the answer. If you tried the app yourself, remove what you typed with `app_data`.

What waits for the person: publishing, taking an app offline, sending it to GitHub, changing a published app's data, and automations. `publish_app` and the others only ask. Tell the person to answer in the studio at http://localhost:4600.

Never ask for a key or a password in the conversation. An app names its secrets, and the person types them in the studio under More, Secrets.

Publishing goes to the person's own Google Cloud, which may charge them. It has not been tried with the real Google Cloud yet, so say so.
