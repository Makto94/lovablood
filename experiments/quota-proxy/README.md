# Per-Run Spending-Cap Proxy for a Private Cloud Run App (`experiments/quota-proxy/`)

A small, pure-Blood (`0.0.30`) reverse proxy and Cloud Run deployment script that puts **per-run request, egress, and rate limits** in front of a single private Lovablood app so direct public calls to the app are refused at Google's edge.

## How it works

1. **Private Cloud Run app (`--no-allow-unauthenticated`):** Google's frontend rejects direct public hits to the app's `.run.app` URL with HTTP `403 Forbidden` before the container wakes up.
2. **Authoritative scoped IAM invoker:** `deploy-gcp.sh` uses `gcloud run services set-iam-policy` so only the proxy's dedicated Service Account holds `roles/run.invoker`. The proxy fetches Google OIDC identity tokens from the GCP metadata server, caches them on UTC wall-clock time (`std.sys.Clock.wall()`) until `exp - 60 s`, and passes them to `curl -K -` via stdin (zero secrets in CLI args, `--max-redirs 0`, `--path-as-is`, `--noproxy '*'`).
3. **Cloud Run container limits:**
   - Private app: `min-instances=0`, `max-instances=1`, `1 vCPU`, `256 MiB`, `--no-cpu-boost`, `15 s` timeout, request-only CPU (`--cpu-throttling`).
   - Proxy: `min-instances=0`, `max-instances=1`, `1 vCPU`, `512 MiB`, `--no-cpu-boost`, `30 s` timeout (`UPSTREAM_TIMEOUT_S=15`), `concurrency=16`, request-only CPU.
4. **Per-run limits enforced BEFORE waking upstream:**
   - `MAX_REQUESTS_PER_DAY` (default `10,000`) -> HTTP `429` + `Retry-After`
   - `MAX_EGRESS_BYTES_PER_DAY` (default `500 MiB`): each in-flight request reserves the full worst-case reply size (`MAX_RESPONSE_BYTES` + header overhead) before calling upstream and refunds unused bytes on completion, so concurrent bursts cannot overshoot the cap -> HTTP `429` + `Retry-After`
   - `RATE_LIMIT_PER_IP_PER_MIN` (default `120`, reading the rightmost IP of the **last** `X-Forwarded-For` header, aggregating IPv6 to `/64`, and capping tracked IPs with a dedicated overflow counter) -> HTTP `429`
   - `MAX_REQ_BODY_BYTES` (default `1 MiB`) -> HTTP `413`
5. **Project budget alert (`setup-budget-killswitch.sh`):** creates a `$250` (of `$300` credits) GCP Billing Budget with `--credit-types-treatment=exclude-all-credits` (so promotional credits count toward gross spend) publishing to a Pub/Sub topic for an optional billing-unlink Cloud Function.

## Reproducible local check (zero GCP account, zero Python)

```sh
./experiments/quota-proxy/check.sh
```

Runs `blood check --all-errors`, `blood lint` (`0` findings), all Blood unit tests (`--release`), builds `dist/quota-proxy`, and runs live loopback E2E checks against `--mock-upstream` proving:
- Direct upstream access without proxy auth returns **`403`** (`0` upstream hits).
- Per-run request limit (`429`), 20-way concurrent egress burst limit (`429`, zero overshoot), and oversized body (`413`) all block **before** waking upstream.
- `HEAD`, empty `POST`, `304 Not Modified`, `303` redirect (not followed, upstream `Location` rewritten to relative path), multiple `Set-Cookie` headers (preserved with `Domain=` stripped), `Authorization` stripping, and duplicate `X-Forwarded-For` spoofing resistance all pass.

## Deploy one exported stateless Lovablood app on Cloud Run

```sh
./experiments/quota-proxy/deploy-gcp.sh <gcp-project> us-central1 ./my-exported-app notes-demo
```

Pass an **exported** Lovablood app folder (which contains a `Dockerfile`; unexported `examples/*` folders do not).

## Known limits (next steps in `#139`)

- **Per-run counts reset on restart / scale-to-zero:** Because the proxy runs with `--min-instances=0`, in-memory counters reset whenever Cloud Run scales the proxy instance to zero after a quiet period or deploys a new revision. They are **per-run limits**, not true 24-hour persistent caps yet (persisting counters across restarts is tracked in `#139`).
- **All visitors look like one IP to the app on Cloud Run:** Cloud Run's front door appends the *proxy's* IP as the last entry of `X-Forwarded-For`. Lovablood's app server (`starter/server/main.blood`) reads that last entry for its own sign-up (10) and sign-in (50 / 15 min) limits, so all visitors behind the proxy share one bucket until app-side trusted-proxy handling is added in `#139`.
- **Stateless apps only in `deploy-gcp.sh`:** `deploy-gcp.sh` creates no GCS bucket, so an app that writes data inside the container loses it when the container stops.
- **Live-list polling traffic:** A Lovablood page with a live list polls every 3 s while active and every 30 s while idle (~2,900 requests/day per visible idle tab), so four open idle tabs will exhaust the default `10,000`-request limit.
- **4 MiB default response limit vs 10 MB app files:** Replies larger than `MAX_RESPONSE_BYTES` (`4 MiB` default) return `502` (and `MAX_REQ_BODY_BYTES` defaults to `1 MiB`), whereas Lovablood apps accept files up to `10 MB`. Raise both env vars to `10485760` if your app serves 10 MB files (keeping in mind that each in-flight request reserves `MAX_RESPONSE_BYTES` against the egress budget).
- **Public proxy layer traffic:** Direct hits to the private app are rejected at Google's edge without waking it, while floods against the public proxy URL still incur Cloud Run request/egress/logging fees for `429`/`413` replies unless fronted by Cloudflare WAF or Cloud Armor.
- **Canonical URLs:** `quota-proxy` forwards `X-Forwarded-Host`, which `starter/server/main.blood` does not yet read when building canonical/OG links.
