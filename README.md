# Workspace permission sync

A permission switch in DSH belongs to one conversation: the composer chip and
`/permission <preset>` write `permission/preset` and the changing sandbox and
approval events into that conversation's log only. This plugin turns that into
one mode per workspace.

> ⚠️ **This plugin spreads an approval mode across a workspace.** Switching one
> conversation to Auto review (or Full access) also switches the other open
> conversations of that workspace to the same mode, which widens what they may
> run without asking. Leave the **Sync** switch off if you want modes to stay
> per conversation.

## Install

```sh
dsh plugin --profile <profile> add dsh-permission-workspace-sync
```

On DSH Desktop install it from **Plugins** instead, which owns the app's profile.
The bundle inserts one Host row (`permission-workspace-sync`) and one composer
switch; nothing else is configured.

## What it does

- **Open conversations follow a switch immediately.** When a live session
  records a `permission/preset` event, the plugin applies the same preset to
  every other live session whose `SessionHeader.cwd` is the same directory. Set
  one conversation to **Auto review** and the other open conversations of that
  workspace switch with it; the same holds for Read only, Workspace write, and
  Full access.
- **A new conversation copies the workspace, it does not reset it.** Creating a
  conversation in a workspace that already has other open conversations gives
  the new one their mode, and leaves them untouched. A new conversation that is
  alone in its workspace keeps the configured default from Settings → General.
- **Reopening an old conversation applies the workspace's remembered mode.**
  The last preset per workspace is stored in
  `<DSH home>/storages/permission-workspace-sync/state.json`.
- Conversations in a different workspace keep their own mode.
- Subagent sessions (`origin: 'subagent'`) are never touched: they pin their
  own approval policy.
- A session that already has the preset is left alone, so a synced workspace
  produces no further writes.
- Conflicts: the last switch wins; every session follows it.

The default preset that DSH pins into a fresh session during creation is not a
user switch, so it is ignored instead of being spread across the workspace.

## The Sync switch

A **Sync** switch sits in the composer tool row, immediately to the right of the
permission control: a hollow dot means off, a filled dot means on.

- **On** — a mode switch fans out to the workspace, and a new conversation
  adopts the mode of the ones already open there.
- **Off** — every conversation keeps its own mode; the plugin changes nothing.
  The setting is remembered.
- The same field (`workspaceSync`) appears in Settings → Plugins for this
  bundle, and its value is stored in the profile's `cordis.patch.yml`.

The Host declares `workspaceSync` as a volatile config field, so flipping the
switch takes effect in the running plugin without a restart. The schema comes
from `@deepseek-ai/schemastery`, resolved through
`node_modules/@deepseek-ai/schemastery`, a junction into the desktop profile's
copy; recreate that junction if the profile is reinstalled.

## What it does not do

- It does not change the Settings → General default.
- It does not bypass the existing risk confirmation dialog for Full access and
  Auto review; confirming there signs the switch for the whole workspace.
- It cannot rewrite conversations that are not open. Such a conversation adopts
  the workspace mode when it is opened and its agent starts.

## Turning it off

Disable or remove the bundle in **Plugins**. Session logs keep the presets they
already recorded, and later switches stay inside the conversation you change.
The state file above is only read by this plugin; deleting it forgets the
remembered modes.
