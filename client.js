/**
 * Composer control for the workspace permission sync.
 *
 * A compact switch in the composer tool row, immediately to the right of the
 * shipped permission control. It reads and writes the Host plugin's volatile
 * `workspaceSync` config field through the shared settings mirror
 * (`ctx.configForms`), so the switch and Settings always agree, and flipping it
 * changes the running Host plugin in place.
 *
 * The artifact uses the deployment's browser-module format: a lazy factory
 * registered under the package name.
 */
window.__ModuleLoader__.load({
  id: 'dsh-permission-workspace-sync',
  factory(require) {
    const React = require('react')

    /** Settings field owned by the Host plugin. */
    const FIELD = 'workspaceSync'

    /** Host entry ids the setting can be filed under, most likely first. */
    const NAMESPACE_CANDIDATES = ['permission-workspace-sync', 'include:permission-workspace-sync']

    /** Locale namespace owned by this plugin. */
    const NS = 'permissionWorkspaceSync'

    const EN = {
      label: 'Sync',
      on: 'Workspace permission sync: on (click to turn off)',
      off: 'Workspace permission sync: off (click to turn on)',
      unavailable: 'Workspace permission sync is unavailable: the host serves no settings',
    }

    const dictionaries = {
      en: EN,
      zh: {
        label: '同步',
        on: '权限同步：已开启（点击关闭）',
        off: '权限同步：已关闭（点击开启）',
        unavailable: '权限同步不可用：宿主没有提供设置',
      },
      ja: {
        label: '同期',
        on: 'ワークスペースの権限同期：オン（クリックでオフ）',
        off: 'ワークスペースの権限同期：オフ（クリックでオン）',
        unavailable: '権限同期を利用できません：ホストが設定を提供していません',
      },
      de: {
        label: 'Sync',
        on: 'Berechtigungssynchronisierung: an (zum Ausschalten klicken)',
        off: 'Berechtigungssynchronisierung: aus (zum Einschalten klicken)',
        unavailable: 'Berechtigungssynchronisierung nicht verfügbar: der Host bietet keine Einstellungen',
      },
      es: {
        label: 'Sinc.',
        on: 'Sincronización de permisos: activada (clic para desactivar)',
        off: 'Sincronización de permisos: desactivada (clic para activar)',
        unavailable: 'Sincronización de permisos no disponible: el host no ofrece ajustes',
      },
      fr: {
        label: 'Sync',
        on: 'Synchronisation des permissions : activée (cliquer pour désactiver)',
        off: 'Synchronisation des permissions : désactivée (cliquer pour activer)',
        unavailable: 'Synchronisation des permissions indisponible : l’hôte ne fournit pas de réglages',
      },
      pt: {
        label: 'Sinc.',
        on: 'Sincronização de permissões: ativa (clique para desativar)',
        off: 'Sincronização de permissões: inativa (clique para ativar)',
        unavailable: 'Sincronização de permissões indisponível: o host não oferece configurações',
      },
      ru: {
        label: 'Синхр.',
        on: 'Синхронизация разрешений: включена (нажмите, чтобы выключить)',
        off: 'Синхронизация разрешений: выключена (нажмите, чтобы включить)',
        unavailable: 'Синхронизация разрешений недоступна: хост не предоставляет настройки',
      },
    }

    /** Styles for the switch; rendered by the component so unmounting removes them. */
    const CSS = `
.dsh-psync{display:inline-flex;align-items:center;gap:6px;height:24px;padding:0 8px;border:0;border-radius:999px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;white-space:nowrap}
.dsh-psync:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-primary)}
.dsh-psync:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:2px}
.dsh-psync:disabled{cursor:default;opacity:.55}
.dsh-psync-track{position:relative;flex:none;box-sizing:border-box;width:28px;height:16px;border-radius:999px;border:1.5px solid var(--dsw-alias-state-idle-primary);background:transparent;transition:background-color .2s ease,border-color .2s ease}
.dsh-psync-knob{position:absolute;top:50%;left:2px;box-sizing:border-box;width:10px;height:10px;margin-top:-5px;border-radius:50%;background:var(--dsw-alias-state-idle-primary);transition:transform .2s cubic-bezier(.2,.8,.2,1),background-color .2s ease}
.dsh-psync-on{color:var(--dsw-alias-label-primary)}
.dsh-psync-on .dsh-psync-track{border-color:var(--dsw-alias-brand-primary);background:transparent;background:color-mix(in srgb, var(--dsw-alias-brand-primary) 25%, transparent)}
.dsh-psync-on .dsh-psync-knob{background:var(--dsw-alias-brand-primary);transform:translateX(11px)}
.dsh-psync-busy{opacity:.7}
@media (prefers-reduced-motion: reduce){.dsh-psync-track,.dsh-psync-knob{transition:none}}
`

    /**
     * Read our boolean out of one value bag (effective, user, or base section).
     * @param bag - any of the snapshot's plain-object sections.
     * @returns the stored value, or undefined when absent.
     */
    function fieldOf(bag) {
      return bag !== null && typeof bag === 'object' && typeof bag[FIELD] === 'boolean'
        ? bag[FIELD]
        : undefined
    }

    /**
     * Pick the settings namespace that carries the switch: one whose stored or
     * effective value exposes our field, else the first id that names us.
     * @param snapshot - describe mirror snapshot.
     * @returns the namespace key, or undefined before the mirror answers.
     */
    function namespaceOf(snapshot) {
      const view = snapshot?.view
      if (view === undefined || view === null) return undefined
      const namespaces = Array.isArray(view.namespaces) ? view.namespaces : []
      const named = namespaces.filter(entry => typeof entry?.ns === 'string'
        && entry.ns.includes('permission-workspace-sync'))
      const owner = namespaces.find(entry => fieldOf(entry?.value) !== undefined
        || fieldOf(entry?.user) !== undefined
        || fieldOf(entry?.base) !== undefined)
      if (owner !== undefined) return owner.ns
      if (named.length > 0) return named[0].ns
      return NAMESPACE_CANDIDATES.find(ns => namespaces.some(entry => entry?.ns === ns))
    }

    /**
     * Subscribe to the shared settings mirror and resolve our namespace.
     * @param describe - mirror read/fold face from `ctx.configForms.describe()`.
     * @returns the namespace key, or undefined while the mirror has no answer.
     */
    function useNamespace(describe) {
      const subscribe = React.useCallback(listener => describe.subscribe(listener), [describe])
      const read = React.useCallback(() => describe.getSnapshot(), [describe])
      const snapshot = React.useSyncExternalStore(subscribe, read, read)
      React.useEffect(() => {
        const pending = describe.ensure()
        if (pending !== undefined && pending !== null && typeof pending.catch === 'function') pending.catch(() => {})
      }, [describe])
      return namespaceOf(snapshot)
    }

    /**
     * Subscribe to one namespace's form snapshot.
     * @param form - config form controller for the namespace.
     * @returns its current snapshot.
     */
    function useFormSnapshot(form) {
      const subscribe = React.useCallback(listener => form.subscribe(listener), [form])
      const read = React.useCallback(() => form.getSnapshot(), [form])
      return React.useSyncExternalStore(subscribe, read, read)
    }

    /**
     * One namespace's switch component.
     * @param props - the form controller and the bound translator.
     */
    function Switch({ form, t }) {
      const snapshot = useFormSnapshot(form)
      const [pending, setPending] = React.useState(false)
      const enabled = fieldOf(snapshot?.value) ?? fieldOf(snapshot?.user) ?? fieldOf(snapshot?.base) ?? true
      const ready = snapshot?.status === 'ready'
      const writable = snapshot?.writable === true

      if (snapshot?.status === 'unavailable') return null

      const click = () => {
        if (!ready || !writable || pending) return
        setPending(true)
        Promise.resolve(form.set(FIELD, !enabled)).catch(() => {}).then(() => { setPending(false) })
      }

      const r = React.createElement
      return r(React.Fragment, null,
        r('style', null, CSS),
        r('button', {
          type: 'button',
          className: `dsh-psync${enabled ? ' dsh-psync-on' : ''}${pending ? ' dsh-psync-busy' : ''}`,
          role: 'switch',
          'aria-checked': enabled ? 'true' : 'false',
          'aria-label': t(enabled ? 'on' : 'off'),
          title: t(enabled ? 'on' : 'off'),
          disabled: !ready || !writable || pending,
          onClick: click,
        },
          r('span', { className: 'dsh-psync-track', 'aria-hidden': true },
            r('span', { className: 'dsh-psync-knob' }),
          ),
          r('span', { className: 'dsh-psync-label' }, t('label')),
        ),
      )
    }

    /**
     * Slot entry: resolve the namespace, then hand one form to the switch.
     * @param props - slot props; `face` carries the services and translator.
     */
    function WorkspaceSyncSwitch(props) {
      const { face } = props
      const namespace = useNamespace(face.describe)
      if (namespace === undefined) return null
      return React.createElement(Switch, { key: namespace, form: face.forms.get(namespace), t: face.t })
    }

    return {
      inject: ['slots', 'configForms', 'locale'],
      /**
       * Register the composer switch.
       * @param ctx - the client plugin context.
       */
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, dictionaries), 'permission-workspace-sync: dictionaries')
        const t = ctx.locale.bind(NS)
        const face = { forms: ctx.configForms, describe: ctx.configForms.describe(), t }
        const Entry = props => React.createElement(WorkspaceSyncSwitch, { ...props, face })
        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'permission-workspace-sync',
          order: 20,
        }, Entry))
      },
    }
  },
})
