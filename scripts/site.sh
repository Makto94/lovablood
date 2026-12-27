#!/bin/sh
# Adds to the website what isn't its first page: the pages in landing/pages.txt with their Markdown copies,
# and the files that search engines and AI agents look for. scripts/landing.sh runs it: scripts/site.sh OUT PAGE_PROGRAM
set -eu
cd "$(dirname "$0")/.."
OUT=$1
PAGE=$2
LIST=landing/pages.txt
SITE=https://lovablood.dev
CODE=https://github.com/adirbenyossef/lovablood/blob/main

each() { grep -v '^#' "$LIST" | while IFS='|' read -r at from name title about; do "$1" "$at" "$from" "$name" "$title" "$about"; done; }
address() { case $1 in */index) echo "$SITE/${1%index}" ;; *) echo "$SITE/$1" ;; esac; }
changed() { d=$(git log -1 --format=%cs -- "$@" 2>/dev/null) || d=""; echo "${d:-$(date -u +%F)}"; }

# Links between our files become links between pages. The rest of the repository is on GitHub.
links=$(mktemp)
trap 'rm -f "$links"' EXIT
grep -v '^#' "$LIST" | while IFS='|' read -r at from rest; do
  case $from in landing/*) continue ;; esac
  file=$(basename "$from" | sed 's/\./\\./g')
  [ "$from" = examples/README.md ] && file='examples\/README\.md'
  printf 's|](\\(\\.\\./\\)*\\(docs/\\|prompts/\\)\\{0,1\\}%s\\([)#]\\)|](/%s\\3|g\n' "$file" "$at"
done > "$links"
relink() { # the file's folder in the repository
  sed -f "$links" -e 's|](\.\./llms\.txt)|](/llms.txt)|g' -e 's|](\.\./README\.md#try-it)|](/developers)|g' \
    -e "s#](\.\./\([^)]*\))#]($CODE/\1)#g" \
    -e "/](\(https\{0,1\}:\|\/\|#\)/!s#](\([a-z_][^):]*\))#]($CODE/$1/\1)#g"
}

page() {
  mkdir -p "$(dirname "$OUT/$1")"
  {
    # A text that begins without a title gets the one from the list, and its own headings go one level down.
    if head -n 1 "$2" | grep -q '^# '; then cat "$2"; else
      printf '# %s\n\n' "$4"
      awk '/^```/{code = !code} !code && /^#+ /{$0 = "#" $0} 1' "$2"
    fi
  } | relink "$(dirname "$2")" > "$OUT/$1.md"
  "$PAGE" "$1" "$OUT/$1.md" "$LIST" > "$OUT/$1.html"
  "$PAGE" json "$1" "$OUT/$1.md" "$LIST" > "$OUT/api/v1/pages/$(echo "${1%/index}" | tr / -).json"
}
mkdir -p "$OUT/api/v1/pages"
each page
"$PAGE" list "$LIST" > "$OUT/api/v1/pages.json"
cp landing/openapi.json "$OUT/openapi.json"
cp "$OUT/docs/index.md" "$OUT/docs.md"
cp "$OUT/api/index.md" "$OUT/api.md"
cp landing/pages/index.md "$OUT/index.md"
"$PAGE" 404 landing/pages/404.md "$LIST" > "$OUT/404.html"

line() { echo "- [$3]($SITE/$1.md): $5"; }
docs_line() { case $1 in docs/index) ;; docs/*) line "$@" ;; esac; }
{
  printf '# Lovablood documentation\n\n> How to use Lovablood, an open-source AI app builder that runs on your own computer, and how to write apps for it. Setting it up is in %s/llms.txt.\n\n## Pages\n\n' "$SITE"
  each docs_line
} > "$OUT/docs/llms.txt"
tool_line() { case $1 in api/index|mcp|cli|auth) line "$@" ;; esac; }
{
  printf '# Lovablood for programs\n\n> The ways a program or an agent can use Lovablood: tools on the person'"'"'s computer, and a public read-only API with this site'"'"'s pages. Everything else is in %s/llms.txt.\n\n## Pages\n\n' "$SITE"
  each tool_line
  printf -- '- [OpenAPI description](%s/openapi.json): the docs API, for machines\n' "$SITE"
} > "$OUT/api/llms.txt"

url() { printf '  <url><loc>%s</loc><lastmod>%s</lastmod></url>\n' "$(address "$1")" "$(changed "$2")"; }
{
  echo '<?xml version="1.0" encoding="UTF-8"?>'
  echo '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
  url "" landing
  each url
  echo '</urlset>'
} > "$OUT/sitemap.xml"

"$PAGE" facts "$LIST" > "$OUT/facts.jsonl"
cat > "$OUT/schemamap.xml" <<END
<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:sf="http://schema.org/schemas/schemafeed/0.1">
  <url><loc>$SITE/facts.jsonl</loc><lastmod>$(changed landing)</lastmod><sf:contentType>structuredData/schema.org</sf:contentType></url>
</urlset>
END
cat > "$OUT/robots.txt" <<END
# Everyone is welcome, AI agents too. Start with $SITE/llms.txt
User-agent: *
Allow: /

Sitemap: $SITE/sitemap.xml
Schemamap: $SITE/schemamap.xml
Agentmap: $SITE/.well-known/ard.json
END

KNOWN="$OUT/.well-known"
mkdir -p "$KNOWN/agent-skills"
cat > "$KNOWN/api-catalog" <<END
{ "linkset": [{ "anchor": "$SITE/api/", "item": [{ "href": "$SITE/api/v1/pages.json", "type": "application/json", "title": "Lovablood docs API" }], "service-desc": [{ "href": "$SITE/openapi.json", "type": "application/vnd.oai.openapi+json;version=3.1" }], "service-doc": [{ "href": "$SITE/api/", "type": "text/html" }] }] }
END
skills="" entries=""
# Where each entry comes from. It isn't signed: that would need a key that someone keeps safe.
from='"trustManifests": [{ "contributor": "https://lovablood.dev", "provenance": [{ "relation": "publishedFrom", "sourceId": "https://github.com/adirbenyossef/lovablood" }] }]'
for f in skills/*/SKILL.md; do
  name=$(basename "$(dirname "$f")")
  about=$(sed -n 's/^description: //p' "$f" | head -n 1)
  case $about in *[\"\\]*) echo "$f: the description can't have quotes or backslashes" >&2; exit 1 ;; esac
  mkdir -p "$KNOWN/agent-skills/$name"
  cp "$f" "$KNOWN/agent-skills/$name/SKILL.md"
  sum=$( (sha256sum "$f" 2>/dev/null || shasum -a 256 "$f") | cut -d ' ' -f 1)
  at="/.well-known/agent-skills/$name/SKILL.md"
  skills="$skills${skills:+,}
    { \"name\": \"$name\", \"type\": \"skill-md\", \"description\": \"$about\", \"url\": \"$at\", \"digest\": \"sha256:$sum\" }"
  case $name in
    set-up-lovablood) asks='"set up lovablood.dev for me", "install an open-source app builder on my computer", "lovablood does not start"' ;;
    build-app-with-lovablood) asks='"make me a tip splitter with Lovablood", "build a small web app on my own computer", "change my Lovablood app"' ;;
    *) echo "$f: add what people would ask for it to scripts/site.sh" >&2; exit 1 ;;
  esac
  entries="$entries
    { \"identifier\": \"urn:air:lovablood.dev:$name:skill\", \"displayName\": \"$(sed -n 's/^# //p' "$f" | head -n 1)\", \"type\": \"application/agent-skills+md\", \"url\": \"$SITE$at\", \"description\": \"$about\", \"tags\": [\"app-builder\", \"skill\"], \"representativeQueries\": [$asks], $from },"
done
cat > "$KNOWN/agent-skills/index.json" <<END
{
  "\$schema": "https://schemas.agentskills.io/discovery/0.2.0/schema.json",
  "skills": [$skills
  ]
}
END
# Lovablood's MCP server has no public address, and a server card is only for servers that do. So the catalog
# lists the page that says how to run it.
cat > "$KNOWN/ard.json" <<END
{
  "specVersion": "0.9",
  "host": { "displayName": "Lovablood", "documentationUrl": "$SITE/docs/" },
  "entries": [$entries
    { "identifier": "urn:air:lovablood.dev:mcp:doc", "displayName": "Lovablood MCP server, run on your own computer", "type": "text/markdown", "url": "$SITE/mcp.md", "description": "How to connect an AI agent to Lovablood's local MCP server, over standard input and output.", "tags": ["mcp", "app-builder", "documentation"], "representativeQueries": ["connect Claude Code to Lovablood", "MCP server that builds web apps locally"], $from },
    { "identifier": "urn:air:lovablood.dev:docs:api", "displayName": "Lovablood docs API", "type": "application/vnd.oai.openapi+json;version=3.1", "url": "$SITE/openapi.json", "description": "Lovablood's documentation as JSON: list the pages and read one. Read-only, without a key.", "tags": ["api", "documentation"], "representativeQueries": ["read the Lovablood documentation as JSON", "list the pages of lovablood.dev"], $from },
    { "identifier": "urn:air:lovablood.dev:llms:doc", "displayName": "Lovablood for AI agents", "type": "text/markdown", "url": "$SITE/llms.txt", "description": "What Lovablood is, when to use it, how to install it, and where the documentation is.", "tags": ["documentation"], "representativeQueries": ["what is Lovablood", "open-source alternative to hosted AI app builders"], $from }
  ]
}
END
cp "$KNOWN/ard.json" "$KNOWN/ai-catalog.json"
