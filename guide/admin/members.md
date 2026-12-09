# Members and roles

**Members** lists everyone in the workspace, the invites still open, and ways
to add people. Admins and owners manage it; everyone else can see who is there.

![The Members page](../images/members.png)

## Roles

| Role | Can |
|---|---|
| Viewer | Read everything in the workspace |
| Commenter | Also comment, and attach files to comments |
| Editor | Also edit maps, share views and maps, add labels and manage personas |
| Admin | Also manage members, workflows, settings, API tokens and webhooks, and rename or delete labels |
| Owner | Also delete the workspace and make other owners |

Change someone's role with the menu on their row.

- Only an owner can make someone an owner, or change or remove an owner.
- A workspace always keeps at least one owner.
- Anyone can **Leave** a workspace. **Remove** takes someone else out.
- When someone has uploaded a picture as their avatar, admins see
  **Remove picture** on their row. It deletes the picture and puts their
  initials back, for example when a picture isn't suitable. A drawn avatar
  can't be removed this way.

## Adding people

There are two ways in:

- **Add from Keycloak:** when your server uses Keycloak for sign-in, find
  people by name or email, pick their role, and add them. They become members
  straight away and sign in with Keycloak. No email is sent.
- **Invite someone:** enter an email address and a role, and choose
  **Send invite**. The email's link works for seven days. Open invites are
  listed with their expiry; **Revoke** cancels one.

Invites can't make someone an owner. Add them with another role first, then
change it.
