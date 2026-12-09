# Settings

**Settings** holds the workspace's name, project key and estimate unit. Admins
change them; everyone else can read them.

![The Settings page](../images/settings.png)

- **Workspace name** shows in the top bar and on the workspace list.
- **Project key** starts every step's key: with `SHOP`, steps are `SHOP-1`,
  `SHOP-2` and so on. Keys are unique on the server. Changing it doesn't
  rename existing steps; new steps use the new key.
- **Estimate unit** is what estimates count, such as points or days. It shows
  wherever estimates do.

Below the settings are [API tokens and webhooks](integrations.md).

## Deleting a workspace

Owners see **Delete workspace** at the bottom of Settings. It deletes the
workspace and everything in it: maps, steps, comments, files and history;
members, labels, personas and workflows; API tokens, webhooks, share links and
the Jira connection. Type the workspace's name to confirm. There's no undo.
