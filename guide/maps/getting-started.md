# Getting started

## Signing in

You join Oh My Story by invitation. An admin either emails you an invite or
adds you straight from your organisation's single sign-on (Keycloak).

- **Invited by email:** open the link in the email and choose a password. The
  link works for seven days.
- **Single sign-on:** on the sign-in page, choose **Sign in with Keycloak**.
  Your name comes from Keycloak.

If you forget a password, use **Forgot your password?** on the sign-in page.

## Workspaces

A workspace holds a team's maps, members, workflows, personas and labels. You
can belong to several. The logo in the top bar goes back to the list of your
workspaces.

![The workspace list](../images/workspaces.png)

The top bar has the workspace's name, then its pages: **Maps**, **Members**,
**Workflows**, **Personas**, **Labels** and **Settings**. On a map it shows the
map's name after the workspace's instead, and the map's views (see
[The map](the-map.md)); the workspace's name takes you back to its pages. On the
right are **Search** (see [Filter, views and search](finding.md#search)), help
(**?**), the light and dark theme toggle, and your avatar, whose menu has
**Avatar…** and **Sign out**.

## Your avatar

Until you choose one, your avatar is your initials on a colour. To change it,
open the menu on your avatar in the top bar and choose **Avatar…**:

- **A drawn avatar:** pick a style along the top (Notionists, Notionists
  Neutral, Open Peeps, Pixel Art, Shapes or Rings), then one of the nine
  options. **Shuffle** draws nine more. Choosing one saves it.
- **Your own picture:** choose **Upload image** and pick a PNG, JPEG or WebP of
  up to 2 MB. It is cropped to a square from the middle, and anything stored in
  the file besides the picture, such as where a photo was taken, is dropped.
- **Use initials** goes back to your initials.

![Choosing an avatar](../images/avatar-chooser.png)

Your avatar shows in the top bar, beside comments you write, on cards assigned
to you, in **Members**, and in the list of who is on a map. The drawn avatars
are made in your browser, so choosing one sends nothing to another site.
Anyone signed in to Oh My Story can see a picture you upload. Workspace admins
can remove an uploaded picture (see [Members and roles](../admin/members.md)).

## Maps

**Maps** lists the workspace's story maps. To make one, an editor types a name
under **New map** and chooses **Create map**.

![The list of story maps](../images/maps.png)

## What you can do

What you can change depends on your role in the workspace:

| Role | Can |
|---|---|
| Viewer | Read maps, steps, comments and history |
| Commenter | Also comment and attach files to comments |
| Editor | Also change maps (the backbone, releases, steps, colours and dependencies), share views and maps, add labels and manage personas |
| Admin | Also manage members, workflows, settings, API tokens and webhooks, and rename or delete labels |
| Owner | Also delete the workspace and make other owners |

[Members and roles](../admin/members.md) covers how roles are given.
