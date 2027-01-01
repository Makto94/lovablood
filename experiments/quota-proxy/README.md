# Unbypassable Per-App Spending-Cap Proxy (`experiments/quota-proxy/`)

A minimal, 100% pure-Blood (`0.0.30`) reverse proxy and GCP Cloud Run deployment setup that puts **per-app spending caps** in front of a single private Lovablood app so **nobody can bypass the proxy** and directly wake the app container.

## Why nobody can bypass the proxy

1. **Private Cloud Run app (`--no-allow-unauthenticated`):** Google's frontend rejects any direct hit to the app's `.run.app` URL with HTTP `403 Forbidden` *before* the container wakes up (zero cold starts, zero billable CPU/RAM on the app).
2. **Authoritative scoped IAM invoker:** `deploy-gcp.sh` uses `gcloud run services set-iam-policy` (authoritative, stripping stale bindings) so **only** the proxy's dedicated Service Account holds `roles/run.invoker`. The proxy fetches short-lived Google OIDC identity tokens from the GCP metadata server, caches them on real UTC wall-clock time (`std.sys.Clock.wall()`) until `exp - 60 s`, and attaches them via `curl -K -` stdin (zero secrets in CLI args, `--max-redirs 0`, `--path-as-is`, `--noproxy '*'`).
3. **Hard container caps:**
   - Private app: `min-instances=0`, `max-instances=1`, `1 vCPU`, `256 MiB`, `--no-cpu-boost`, `15 s` timeout, request-only CPU (`--cpu-throttling`).
   - Proxy: `min-instances=0`, `max-instances=1`, `1 vCPU`, `512 MiB`, `--no-cpu-boost`, `30 s` timeout (`UPSTREAM_TIMEOUT_S=15`), `concurrency=16`, request-only CPU.
4. **Hard per-app caps enforced BEFORE waking upstream:**
   - `MAX_REQUESTS_PER_DAY` (default `10,000`) -> HTTP `429` + `Retry-After`
   - `MAX_EGRESS_BYTES_PER_DAY` (default `500 MiB`, counting body + response headers + GFE overhead + in-flight reservation so concurrent bursts cannot overshoot) -> HTTP `429` + `Retry-After`
   - `RATE_LIMIT_PER_IP_PER_MIN` (default `120`, reading the rightmost IP of the **last** `X-Forwarded-For` header, aggregating IPv6 to `/64`, and capping tracked IPs with a dedicated overflow counter) -> HTTP `429`
   - `MAX_REQ_BODY_BYTES` (default `1 MiB`; raise to `10000000` if your app needs 10 MB uploads) -> HTTP `413`
5. **Last-resort project budget alert:** `setup-budget-killswitch.sh` creates a `$250` (of `$300` credits) GCP Billing Budget with `--credit-types-treatment=exclude-all-credits` (so promotional credits count toward the gross-spend threshold) publishing to a Pub/Sub topic for an optional billing-unlink Cloud Function.

## Reproducible local check (zero GCP account, zero Python)

```sh
./experiments/quota-proxy/check.sh
```

Runs `blood check --all-errors`, `blood lint` (`0` findings), all Blood unit tests (`--release`), builds `dist/quota-proxy`, and runs live loopback E2E checks against `--mock-upstream` proving:
- Direct upstream access without proxy auth returns **`403`** (`0` upstream hits).
- Daily request cap (`429`), daily egress cap (`429`), and oversized body (`413`) all block **before** waking upstream.
- `HEAD`, empty `POST`, `304 Not Modified` (no bogus `Content-Type`), `303` redirect (not followed, upstream `Location` rewritten to relative path), multiple `Set-Cookie` headers (preserved with `Domain=` stripped), `Authorization` header stripping, and duplicate `X-Forwarded-For` spoofing resistance all pass.

## Deploy one Lovablood app on GCP Cloud Run

```sh
./experiments/quota-proxy/deploy-gcp.sh <gcp-project> us-central1 ../../examples/notes notes-demo
```

## Honest limits & next steps for multi-app hosting

- **In-memory counters reset on idle scale-to-zero / deploys:** Because the proxy runs with `--min-instances=0` to stay free when idle, daily counters reset whenever Cloud Run scales the proxy instance to zero (~15 min idle) or deploys a new revision. That makes them strict **per-instance-lifetime** caps; for true 24-hour persistence across restarts (and multi-app hosting), move counters to a Cloudflare Worker + Durable Object or Firestore/Redis, and put per-app subdomains under a Public Suffix List domain (`*.apps.lovablood.dev`).
- **Public proxy layer traffic:** Direct hits to the private app are blocked free at Google's edge, while floods against the public proxy URL still incur Cloud Run request/egress/logging fees for `429`/`413` responses unless fronted by Cloudflare WAF / Cloud Armor.
- **Canonical URLs:** `quota-proxy` forwards `X-Forwarded-Host` and `X-Forwarded-For`; Lovablood's `starter/server/main.blood` currently builds canonical/OG links from `Host` (which is the private upstream host on Cloud Run) unless updated to honor `X-Forwarded-Host` behind a trusted proxy.
