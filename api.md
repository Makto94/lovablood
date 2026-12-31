# Lovablood docs API

A small read-only API with this site's pages as JSON, for agents and scripts that would rather not read HTML. It needs no account and no key, and it can't change anything.

It is not an API for building apps. That happens on your own computer, through the [MCP server](/mcp) or the [CLI](/cli). The functions that an app can call are in the [API reference](/docs/reference).

## List the pages

    curl https://lovablood.dev/api/v1/pages.json

```json
{ "pages": [{ "id": "docs-agents", "title": "Lovablood for AI agents", "description": "...", "url": "https://lovablood.dev/docs/agents", "json": "https://lovablood.dev/api/v1/pages/docs-agents.json" }] }
```

The list is always complete, so there is nothing to page through.

## Read one page

    curl https://lovablood.dev/api/v1/pages/docs-agents.json

The answer has the same fields, and `markdown` with the whole text.

An `id` that doesn't exist answers with status 404. Take the ids from the list.

## Description for machines

[/openapi.json](/openapi.json) describes both requests in OpenAPI 3.1, and [/.well-known/api-catalog](/.well-known/api-catalog) points to it.

## Versions and deprecation policy

The version is in the address. New fields can appear in `v1`, and the ones that are there keep their name and meaning. A change that would break a reader gets a new address, such as `/api/v2/`.

When that happens, the old version is deprecated: this page and `/openapi.json` say so, with its sunset date, which is at least 90 days after the announcement. It keeps working until then. Nothing is deprecated now.
