/**
 * Workspace-wide permission sync.
 *
 * A permission switch is normally scoped to one Session: `/permission <preset>`
 * appends `permission/preset` plus the changed knob events to that Session's
 * log only. This plugin gives one workspace one mode:
 *
 * 1. It watches the post-commit `session/event` feed. For every
 *    `permission/preset` a Session records after it is up, it applies the same
 *    preset to the other live Sessions whose `SessionHeader.cwd` is the same
 *    workspace, and remembers the preset for that workspace.
 * 2. It adopts a mode for a Session that starts (`agent/created`):
 *    - a resumed Session takes the workspace's remembered mode;
 *    - a brand-new Session takes the mode of the workspace's other live
 *      Sessions, and keeps the configured default when it is alone.
 *
 * Creation-time pinning is not a user switch: `dsh-permission-presets` appends
 * the configured default to every fresh Session inside `agent/created`, and
 * spreading that default would reset a workspace whose mode is something else
 * (for example Auto review) every time the user opens a new conversation. A
 * Session announced by `session/created` is therefore marked as initializing,
 * and its events are ignored until `agent/created` has run.
 *
 * Subagent Sessions (`origin: 'subagent'`) are left alone: they pin their own
 * approval policy, and copying a review preset into them would change delegated
 * work the user did not select.
 *
 * @module dsh-permission-workspace-sync
 */

import fs from 'node:fs'
import path from 'node:path'
import { homedir } from 'node:os'
import z from '@deepseek-ai/schemastery'

/** Preset name reserved for "matches no configured preset"; never copied. */
const CUSTOM_PRESET = 'custom'

/** On-disk state format version. */
const STATE_VERSION = 1

/** Loader entry name of this plugin. */
export const name = 'permission-workspace-sync'

/**
 * The sync switch. It is volatile so Settings, or the composer button that
 * writes the same field, changes the running plugin in place instead of
 * restarting it; `application` in the profile patch keeps the value across
 * restarts.
 */
export const Config = z.object({
  workspaceSync: z.boolean().default(true)
    .description('Keep the permission mode in sync across the workspace. Turn it off to let every conversation keep its own mode.')
    .volatile(),
})

/** Required services: the live Session store and the preset write path. */
export const inject = ['sessions', 'permissionPresets']


/** Start sources of a Session that already carry a chosen mode. */
const RESUMED_SOURCES = new Set(['resume', 'compact'])

/**
 * Normalize a Session's working directory into one workspace identity.
 * Windows paths are case-insensitive and may mix separators; a missing
 * directory has no identity at all, because it cannot be compared.
 * @param cwd - the immutable `SessionHeader.cwd` value.
 * @returns a comparable key, or undefined without a working directory.
 */
function workspaceKey(cwd) {
  if (typeof cwd !== 'string') return undefined
  const trimmed = cwd.replace(/[\\/]+$/, '').replace(/\\/g, '/')
  return trimmed === '' ? undefined : trimmed.toLowerCase()
}

/**
 * Resolve this plugin's state file inside the DSH home or profile directory.
 * @returns the absolute path of the JSON state file.
 */
function stateFile() {
  const base = process.env.DSH_HOME
    ?? process.env.DSH_PROFILE_DIR
    ?? path.join(homedir(), '.dsh')
  return path.join(base, 'storages', 'permission-workspace-sync', 'state.json')
}

/**
 * Read the remembered workspace presets.
 * @param file - the state file path.
 * @param logger - the plugin's logger, for an unreadable state file.
 * @returns workspace key → preset name; empty when nothing is stored.
 */
function readState(file, logger) {
  let parsed
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch (error) {
    if (error?.code !== 'ENOENT') {
      logger.warn(`permission-workspace-sync: ignoring unreadable state ${file}: ${error instanceof Error ? error.message : String(error)}`)
    }
    return new Map()
  }
  const presets = new Map()
  if (parsed?.version !== STATE_VERSION || typeof parsed.workspaces !== 'object' || parsed.workspaces === null) {
    logger.warn(`permission-workspace-sync: ignoring state ${file} written by another version`)
    return presets
  }
  for (const [key, value] of Object.entries(parsed.workspaces)) {
    if (typeof value?.preset === 'string') presets.set(key, value.preset)
  }
  return presets
}

/**
 * In-memory workspace presets with a serialized write-through to disk.
 * @param file - the state file path.
 * @param logger - the plugin's logger.
 * @returns get/set access to the remembered presets.
 */
function openState(file, logger) {
  const presets = readState(file, logger)
  let pending = Promise.resolve()
  return {
    get: key => presets.get(key),
    set(key, preset) {
      if (presets.get(key) === preset) return
      presets.set(key, preset)
      const body = JSON.stringify({
        version: STATE_VERSION,
        workspaces: Object.fromEntries([...presets].map(([name, value]) => [name, { preset: value }])),
      }, null, 2)
      pending = pending
        .then(() => fs.promises.mkdir(path.dirname(file), { recursive: true }))
        .then(() => fs.promises.writeFile(file, body))
        .catch((error) => {
          logger.warn(`permission-workspace-sync: could not save state ${file}: ${error instanceof Error ? error.message : String(error)}`)
        })
    },
  }
}

/**
 * Install the sync listener, the creation guard, and the start hook.
 * @param ctx - the plugin context, carrying `sessions` and `permissionPresets`.
 * @param config - the plugin's volatile `workspaceSync` switch.
 */
export function apply(ctx, config) {
  // Volatile getter: the composer button or Settings flips this in place.
  const enabled = () => config?.workspaceSync?.get?.() ?? true
  const state = openState(stateFile(), ctx.logger)
  // One pass covers every peer; the appends it makes re-enter the feed, so a
  // pass in progress ignores the events it caused.
  let applying = false
  // Sessions announced but not yet created as an Agent: their pinned default
  // is initialization, not a user switch.
  const initializing = new Set()

  /**
   * Live non-subagent Sessions of one workspace other than the given one.
   * @param session - the Session being created or compared.
   * @param key - that Session's workspace key.
   * @returns the peers, newest first.
   */
  const peersOf = (session, key) => ctx.sessions.list()
    .filter((peer) => peer.id !== session.id
      && peer.header.origin !== 'subagent'
      && workspaceKey(peer.header.cwd) === key)
    .sort((left, right) => (right.header.createdAt ?? 0) - (left.header.createdAt ?? 0))

  /**
   * Read one Session's effective preset without letting a projection failure
   * break Session creation.
   * @param session - the Session to read.
   * @returns its preset name, or undefined when it cannot be resolved.
   */
  const presetOf = (session) => {
    try {
      return ctx.permissionPresets.current(session)
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`permission-workspace-sync: could not read the preset of ${session.id}: ${message}`)
      return undefined
    }
  }

  /**
   * Apply one preset to a Session unless it already has it.
   * @param session - the Session to switch.
   * @param preset - the preset name to apply.
   * @returns whether a switch was appended.
   */
  const applyTo = (session, preset) => {
    try {
      if (ctx.permissionPresets.current(session) === preset) return false
      ctx.permissionPresets.set(session, preset)
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      ctx.logger.warn(`permission-workspace-sync: could not apply "${preset}" to ${session.id}: ${message}`)
      return false
    }
  }

  /** Copyable preset from a list of candidates, ignoring derived and failing values. */
  const usable = (...candidates) => candidates.find(value =>
    typeof value === 'string' && value !== '' && value !== CUSTOM_PRESET)

  ctx.on('session/created', (session) => {
    initializing.add(session.id)
  })

  ctx.on('session/disposed', (session) => {
    initializing.delete(session.id)
  })

  ctx.on('session/event', (session, event) => {
    if (!enabled() || applying || initializing.has(session.id) || event.type !== 'permission/preset') return
    const preset = event.data.preset
    if (typeof preset !== 'string' || preset === '' || preset === CUSTOM_PRESET) return
    const key = workspaceKey(session.header.cwd)
    if (key === undefined) return
    state.set(key, preset)
    applying = true
    try {
      for (const peer of peersOf(session, key)) applyTo(peer, preset)
    } finally {
      applying = false
    }
  })

  ctx.on('agent/created', ({ agent, source }) => {
    const session = agent.session
    // Creation pinning already ran (the preset listener is prepended); from
    // here on this Session's switches are user intent.
    initializing.delete(session.id)
    if (!enabled() || session.header.origin === 'subagent') return
    const key = workspaceKey(session.header.cwd)
    if (key === undefined) return
    const peers = peersOf(session, key)
    const peerMode = peers.length === 0 ? undefined : presetOf(peers[0])
    // A resumed Session belongs to this workspace and takes its remembered
    // mode. A new Session copies the mode of the other Sessions already open
    // here, and keeps the configured default when it is the only one.
    let preset
    if (RESUMED_SOURCES.has(source)) {
      preset = usable(state.get(key), peerMode)
    } else {
      preset = peers.length === 0 ? undefined : usable(peerMode, state.get(key))
    }
    if (preset === undefined) return
    applying = true
    try {
      applyTo(session, preset)
    } finally {
      applying = false
    }
  })
}
