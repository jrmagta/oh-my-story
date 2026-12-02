# API tokens and webhooks

Oh My Story has a REST API for scripts and other tools. Everything the web app
does goes through it.

- **API documentation in the app:** every server has its own at `/docs/api`
  (for example `https://story.example.com/docs/api`). It is linked from
  **Settings → API tokens**. Signed in, its **Try it out** calls your server as
  you.
- **On this site:** the [API reference](../api/index.html), for the version
  of Oh My Story this guide was built from.
- **The description itself:** `/api/openapi.yaml` on your server, for code
  generators and API tools.

![The API documentation page in the app](../images/api-docs.png)

## API tokens

A script signs in with a token rather than a password. Admins make tokens in
**Settings**, under **API tokens**:

1. Give the token a **Name** that says what uses it.
2. Choose its **Access**. **Read** acts like a viewer; **Write** acts like an
   editor.
3. Choose when it **Expires**: 30, 90 or 365 days, or never.
4. Choose **Make a token**, and copy it straight away. It is shown only once.

![API tokens in Settings](../images/api-tokens.png)

The script sends it in a header:

```sh
curl -H "Authorization: Bearer oms_..." https://story.example.com/api/workspaces/acme/maps
```

A token only works in the workspace it was made in. History names the token
for each change it makes. The list shows when each token was last used;
**Revoke** stops one working.

## Webhooks

A webhook sends the workspace's changes to another system as they happen.
Admins add one in **Settings**, under **Webhooks**:

1. Enter the **Payload URL** that should receive the changes.
2. Under **Events**, choose **Everything** or **Only these**, and tick the
   changes you want: steps, comments, attachments, dependencies, the backbone,
   releases, maps, labels and personas, and workflows.
3. Choose **Add webhook**, and copy the **Signing secret**. It is shown only
   once.

![Webhooks in Settings](../images/webhooks.png)

Each change arrives as a JSON `POST`. Check that it came from your server: the
`X-OMS-Signature` header is `sha256=` followed by the HMAC-SHA256 of the body,
using the signing secret.

A delivery that doesn't get a `2xx` answer within 15 seconds is tried again
after 1 minute, 5 minutes, 30 minutes, 2 hours and 12 hours.

For each webhook:

- **Active** pauses and resumes it.
- **Deliveries** lists recent deliveries and their results.
- **Send test** sends a test delivery now.
- **Delete webhook** removes it.

The [API reference](../api/index.html) describes each event.
