# Serving editor-free.com from Cloudflare

Prepared in January 2027, not switched on. Until the steps below are done, GitHub Pages serves the site and
`.github/workflows/cloudflare.yml` skips itself.

The site runs as a Cloudflare Worker with static assets on the free plan. Requests for files are free and not counted.
Files above 25 MB (five today: AI models and ffmpeg) are cut into pieces when publishing and put together again by
`worker.js`. Only these use the free plan's 100,000 Worker requests a day. New large files are handled by themselves.

- `prepare.mjs`: turns the published copy of the site into the folder that is uploaded
- `worker.js`: puts the large files together (`pieces.json` is filled in by `prepare.mjs`)
- `check.mjs`: compares a running copy with that folder, file by file
- `../hosting.json`: who serves the site. The privacy policy, `/private-files/` and `llms.txt` follow from it

## Try it without an account

    # _site: the copy of the site that the workflow makes, after _src/speed.mjs
    node _src/cloudflare/prepare.mjs _site /tmp/cloudflare
    (cd /tmp/cloudflare && npx wrangler@4.177.0 dev --port 8790)
    node _src/cloudflare/check.mjs http://127.0.0.1:8790 /tmp/cloudflare

## The move

**A. Test address (the live site does not change)**

1. Create a free account at https://dash.cloudflare.com/sign-up and choose a workers.dev name when asked.
2. Create an API token from the template "Edit Cloudflare Workers", limited to this account (and, once it is there, the
   domain editor-free.com).
3. In the GitHub repository under Settings → Secrets and variables → Actions add the variable `CLOUDFLARE_ACCOUNT_ID`
   and the secret `CLOUDFLARE_API_TOKEN`.
4. Actions → "Deploy to Cloudflare" → Run workflow. From now on every release goes to both hosts.
5. Run `check.mjs` on `https://editor-free.<name>.workers.dev` and try a few editors there.

**B. The domain's name servers (still served by GitHub)**

6. Add editor-free.com to Cloudflare (free plan). Compare the records it found with the current ones, as of January 2027:
   four A records to GitHub (185.199.108.153 to 185.199.111.153) for editor-free.com and for www, and the TXT record
   `google-site-verification=…`. There is no mail (MX) and no DNSSEC. Look up AAAA and CAA records too. Set all A records to "DNS only".
7. At the company where the domain is registered (its name servers are a to d.ns14.net today), enter the two name
   servers that Cloudflare shows. Wait until Cloudflare calls the domain active. The site keeps running on GitHub.
8. Switch off what would change pages or set cookies, because the privacy policy promises neither: Email Address
   Obfuscation, Web Analytics (automatic setup) and Bot Fight Mode. Switch on "Always Use HTTPS".

**C. The switch**

9. Set `"host": "cloudflare"` in `_src/hosting.json`, run `python3 _src/build.py`, commit and merge. The workflow then
   points editor-free.com to Cloudflare, replacing its A records, and the new privacy policy goes live with it.
10. Redirect www: set its records to "Proxied" and add a redirect rule from the template "Redirect from WWW to root".
11. Run `check.mjs` on `https://editor-free.com`. It also notices if Cloudflare adds anything to a page or sets a cookie.

**Back to GitHub:** set `"host": "github"`, build and merge, remove the custom domain from the Worker and
enter the four A records again ("DNS only"). GitHub keeps getting every release, so its copy is up to date. If its
certificate has run out by then, the repository's Pages settings renew it.

The address stays the same, so visitors keep their recent files, unsaved work and settings in both directions.
