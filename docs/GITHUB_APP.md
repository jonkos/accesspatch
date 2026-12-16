# GitHub App setup

AccessPatch can open pull requests with source fixes. There are two ways to
authenticate:

1. **Personal access token** — set `GITHUB_TOKEN` (classic token with `repo`
   scope, or fine-grained with Contents read/write and Pull requests
   read/write). Good for a single installation or local testing.
2. **GitHub App** — register an App, install it, and set `GITHUB_APP_ID`,
   `GITHUB_APP_PRIVATE_KEY` and `GITHUB_APP_INSTALLATION_ID`. The API exchanges
   the App JWT for short-lived installation tokens through Octokit.

## Registering the App

1. GitHub → Settings → Developer settings → GitHub Apps → New GitHub App.
2. Repository permissions: **Contents: Read and write**, **Pull requests: Read
   and write**, **Metadata: Read-only**.
3. Webhook URL: `https://<your-host>/api/github/webhook`; subscribe to **Push**.
   Set a secret and put the same value in `GITHUB_WEBHOOK_SECRET`.
4. Install the App on the repositories you want AccessPatch to fix.
5. Copy the App ID and the installation ID; generate a private key
   (`.pem`). Set:

```bash
GITHUB_APP_ID=123456
GITHUB_APP_PRIVATE_KEY="$(cat private-key.pem)"
GITHUB_APP_INSTALLATION_ID=789012
GITHUB_WEBHOOK_SECRET=...
```

## Using it

- Create a target with `repoOwner`, `repoName` and `branch` (default `main`).
- `POST /api/targets/:id/pull-request` (or the dashboard's **Open pull request**
  button) opens a branch `accesspatch/fixes-<id>`, commits fixed HTML files and
  opens a pull request. Nothing is merged automatically.
- Push webhooks re-scan the matching targets.

> The private key is a secret. In Docker Compose pass it through the
> environment or a secret store; never commit it to the repository.
