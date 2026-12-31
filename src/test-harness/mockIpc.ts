// Beads Station — R12 live-verify harness
// Browser-mode Tauri IPC shim. Lets the React app boot in plain Chrome
// (vite dev @ localhost:1420, no Tauri runtime) so Playwright can drive real
// focus/keydown/render — the frontend behavior headless vitest cannot reach.
//
// mockIPC() patches window.__TAURI_INTERNALS__.invoke, which BOTH the scattered
// direct `invoke` calls AND safeInvoke's dynamic import('@tauri-apps/api/core')
// read through — one install covers the whole IPC surface. shouldMockEvents:true
// routes plugin:event|listen/emit through the mock's own listener map, so
// emit(channel, payload) delivers to the app's listen() handlers.
//
// Dev-only: dynamically imported from main.tsx behind VITE_LIVE_MOCK. Never
// bundled into a production build.

import { mockIPC } from '@tauri-apps/api/mocks'
import { emit } from '@tauri-apps/api/event'
import { PROJECTS, SNAPSHOT } from './fixtures'
import { noteHeadlessAgents, type HeadlessAgentInfo } from '../state/headlessWatch'

declare global {
  interface Window {
    /** Test hook: fire a Tauri event into the app (e.g. a claude_event frame). */
    __bsMockEmit?: (channel: string, payload: unknown) => Promise<void>
    /** Set once the mock IPC layer is installed — Playwright waits on this. */
    __bsMockReady?: boolean
    /** Ordered log of every invoke the app made — tests assert against it
     *  (e.g. that pressing 'a' fired claude_approve with the right requestId). */
    __bsInvokeLog?: Array<{ cmd: string; args: Record<string, unknown> | undefined }>
    /** Per-cmd response override, seeded by a spec BEFORE boot (via
     *  page.addInitScript) to exercise empty/error conditions the static
     *  fixtures can't. A value replaces the routed return; the sentinel
     *  string '__bsThrow' (optionally '__bsThrow:<message>') makes that cmd
     *  reject, so a test can drive the ERROR path of any surface. */
    __bsMockOverride?: Record<string, unknown>
    __bsHeadlessNote?: (paneId: string, agents: unknown[]) => void
  }
}

const THROW_SENTINEL = '__bsThrow'

/** Router for every `invoke(cmd, args)` the app makes. Unknown commands
 *  resolve to null (void) so a new call site never crashes the harness;
 *  add a case here when a test needs a specific return shape. */
function route(cmd: string, args: Record<string, unknown> | undefined): unknown {
  switch (cmd) {
    // --- reads the app makes on mount (must all succeed, else InvokeErrorBoundary toasts) ---
    case 'projects_list':
      return { projects: PROJECTS, roots: ['/tmp'], warnings: [] }
    case 'projects_set_roots':
      return { projects: PROJECTS, roots: args?.roots ?? [], warnings: [] }
    case 'projects_browse':
      return null
    case 'projects_cancel_discovery':
      return null
    case 'projects_discover_under_folder':
      return { projects: PROJECTS, roots: [args?.root ?? '/tmp'], warnings: [], truncated: false }
    case 'projects_open': {
      const path = args?.path as string
      return PROJECTS.find(p => p.path === path) ?? { id: path, name: path.split('/').pop(), path, hasGit: false, hasBeads: false, claudeSessionId: 'opened-session' }
    }
    case 'projects_get':
      return PROJECTS.find(p => p.id === (args?.id as string)) ?? PROJECTS[0]
    case 'bd_snapshot':
      return SNAPSHOT
    case 'bd_ready':
      return SNAPSHOT.ready
    case 'bd_list':
      return SNAPSHOT.all
    case 'bd_show': {
      // A spec that seeds its own snapshot (README screenshots) gets its own tickets back.
      const seeded = (window.__bsMockOverride?.bd_snapshot as { all?: typeof SNAPSHOT.all } | undefined)?.all
      const pool = Array.isArray(seeded) ? seeded : SNAPSHOT.all
      return pool.find(i => i.id === (args?.id as string)) ?? pool[0]
    }
    case 'bd_git_branch':
      return 'main'
    case 'bd_prime':
      return ''
    case 'bd_initialize':
      return {
        outcome: 'initialized',
        target: (args?.repoPath as string) ?? '/tmp/beads-station',
        command: 'bd init --role maintainer',
        message: 'Beads initialized in the selected workspace.',
      }

    // Code-9d8 — optional gateway spend aggregate. A live value so the
    // CostMeter's right-aligned `day/mo` row renders in the harness. The real
    // command reads a cached Bearer token and calls BS_GATEWAY_SPEND_URL.
    case 'gateway_spending':
      return {
        available: true,
        dailyEur: 4.79,
        monthlyEur: 114.91,
        dailyLimitEur: 50,
        monthlyLimitEur: 500,
        plan: 'Pro',
      }

    // --- PTY: hand back a fake id so Terminal panes mount without a real pty ---
    case 'pty_spawn':
      return 1

    // Release check: a spec sets window.__bsMockUpdate to describe the
    // "latest release"; without it the check reports no result.
    case 'app_check_update':
      return (window as unknown as { __bsMockUpdate?: unknown }).__bsMockUpdate ?? null
    case 'app_download_update':
      return { path: '~/Downloads/Beads.Station_9.9.9_aarch64.dmg', checksumVerified: true }

    // --- RV3-B file-nav (Code-8ro): a small deterministic tree + file preview
    //     so a filenav pane renders real rows instead of an empty pane. ---
    case 'list_dir': {
      const path = (args?.path as string) ?? '/tmp/beads-station'
      return {
        entries: [
          { path: `${path}/src`, name: 'src', isDir: true },
          { path: `${path}/README.md`, name: 'README.md', isDir: false },
          { path: `${path}/package.json`, name: 'package.json', isDir: false },
        ],
        truncated: false,
      }
    }
    case 'read_file': {
      const path = (args?.path as string) ?? '/tmp/beads-station/README.md'
      return {
        path,
        content: `# ${path.split('/').pop()}\n\nMock preview body for live-verify.\n`,
        truncated: false,
        binary: false,
        totalBytes: 64,
      }
    }

    // --- RV5.0 (Code-ew0): cockpit gate view. bd_gate_list returns one open
    //     human gate so a test can assert the card + approve/reject render;
    //     bd_gate_resolve is fire-and-forget void. ---
    case 'bd_gate_list':
      return [
        {
          id: 'Code-mol-gate1',
          title: 'Gate: human',
          description: 'Async gate for step human-gate',
          status: 'open',
          await_type: 'human',
          is_template: false,
          created_at: '2026-08-12T16:00:00Z',
        },
      ]

    // --- RV5.1 (Code-qqa): sensors panel. sense_scan reports how many wisps it
    //     minted; sense_list returns one open wisp so a test can assert the card
    //     + promote/dismiss render. sense_promote/dismiss/watch_* are void. ---
    case 'sense_scan':
      return 0
    case 'sense_list':
      return [
        {
          id: 'Code-wisp-abc',
          title: 'rv51-smoke',
          description: 'Sensed from Implementation Prompts/rv51-smoke.md',
          status: 'open',
          created_at: '2026-08-12T16:30:00Z',
          source: 'Implementation Prompts/rv51-smoke.md',
        },
      ]

    // --- Phase 7 (Code-ky4.7): daily writer returns a DailyWrite shape so a
    //     "Save Update" call in a test gets a real path/date/created back. ---
    case 'daily_append': {
      const title = (args?.title as string) ?? ''
      return { path: `/tmp/beads-daily/2026-08-12.md`, date: '2026-08-12', created: title === 'first' }
    }

    // --- Phase 9 (Code-ky4.9): command palette. bd_create returns the new
    //     issue id (string); bd_claim + daily_append already covered (claim
    //     falls through to void, daily_append has a case above). ---
    case 'code_notes':
      return []
    case 'bd_create':
      return 'Code-new1'

    // --- Code-9ud: Intelligent Conductor. conductor_start/stop are
    //     fire-and-forget void; live status is pushed via __bsMockEmit
    //     ('conductor_status', …) in the spec, flowing to the app's listen()
    //     handlers (shouldMockEvents:true). ---
    case 'conductor_start':
    case 'conductor_stop':
      return null

    // --- Code-1bw: claude bridge commands. claude_start/send/kill/kill_all/
    //     reconcile/set_permission_mode are fire-and-forget void (the test
    //     controls frame delivery via __bsMockEmit). claude_get_scrollback
    //     and claude_get_session_id return empty/null so the app doesn't crash
    //     on mount; tests push frames directly via __bsMockEmit. ---
    case 'claude_start':
    case 'claude_send':
    case 'claude_kill':
    case 'claude_kill_all':
    case 'claude_reconcile':
    case 'claude_set_permission_mode':
    case 'claude_approve':
    case 'claude_deny':
      return null
    case 'claude_get_scrollback':
      return []
    case 'claude_get_session_id':
      return null
    case 'native_provider_status':
      return [
        { provider: 'claude', available: true, executable: '/mock/claude', detail: 'Installed; login is managed by the native CLI' },
        { provider: 'codex', available: true, executable: '/mock/codex', detail: 'Installed; login is managed by the native CLI' },
        { provider: 'codex-orchestrator', available: true, executable: '/mock/codex', detail: 'Sol plans, Luna workers implement; skill at /mock/.codex/skills/adaptive-orchestrator/SKILL.md' },
        { provider: 'opus-conductor', available: false, executable: null, detail: 'Install the adaptive-orchestrator skill and agents from https://github.com/Erscheinung/opus-sonnet-conductor' },
      ]
    case 'codex_chat_start':
    case 'codex_chat_send':
    case 'codex_chat_kill':
    case 'codex_chat_reconcile':
      return null
    case 'codex_chat_get_scrollback':
      return []
    case 'codex_chat_get_session_id':
      return null
    case 'native_run_snapshot':
      return []
    // Session review: echo the caller's identity, as the backend does.
    case 'native_session_submit':
      return { runId: `${args?.workspaceId}:${args?.ticketId}:${args?.attemptId}`, ...args, provider: 'session', status: 'needs_review', events: [] }
    case 'artifact_review':
      return { revision: null, approval: null }
    case 'artifact_capture': {
      const identity = (args?.args ?? {}) as Record<string, unknown>
      return {
        schemaVersion: 1, revisionId: 'rev-session', capturedAt: 1, workspaceId: identity.workspaceId, ticketId: identity.ticketId, runId: identity.runId, attemptId: identity.attemptId,
        workspacePath: identity.workspacePath, revisionHash: 'hash-session-0001', validation: [], diff: null,
        files: [{ path: 'src/app.ts', status: 'M', size: 10, contentHash: 'a', content: null, binary: false, truncated: false }],
      }
    }
    case 'artifact_verify':
      return true
    case 'artifact_approve': {
      const revision = ((args?.args as Record<string, unknown> | undefined)?.revision ?? {}) as Record<string, unknown>
      return { ...revision, approvedAt: 2 }
    }
    // 0.2.9 Phone settings: at the Mac, a current Claude Code, and Reminders that allow us.
    case 'presence_configure':
      return { supported: true, away: false }
    case 'remote_control_probe':
      return { verdict: 'ready', version: '2.1.358', expansion: null }
    case 'reminders_prepare':
    case 'reminders_complete':
      return null
    case 'reminders_create':
      return 'x-apple-reminder://00000000-0000-4000-8000-000000000001'
    case 'app_prepare_update':
      return { version: String(args?.tag ?? ''), bundle: '/Applications/Beads Station.app' }
    case 'agent_hooks_status':
    case 'agent_hooks_set_installed':
      return {
        installed: args?.provider !== 'gemini' && args?.installed === true,
        sessionSettings: '/tmp/beads-station/agent-hooks/claude-settings.json',
        geminiInstalled: args?.provider === 'gemini' && args?.installed === true,
        geminiSessionSettings: '/tmp/beads-station/agent-hooks/gemini-settings.json',
      }
    // No native views in the browser harness: panes fall back to the iframe
    // unless a test overrides this command.
    case 'snapshot_list':
      return [
        { id: 'aaaaaaa1', label: 'Make the header sticky', at: Date.now() - 600_000, folded: false, safety: false },
        { id: 'bbbbbbb2', label: 'Now add a footer', at: Date.now() - 60_000, folded: false, safety: false },
      ]
    case 'snapshot_changes':
      return args?.from === 'bbbbbbb2' ? [] : [{ path: 'src/Header.tsx', status: 'M', added: 3, removed: 1 }]
    case 'snapshot_erase':
      return { safety: 'ccccccc3', restored: 1, removed: 0 }
    case 'worktree_list':
      return [{ path: '/tmp/beads-station', branch: 'main' }]
    case 'worktree_create':
      return { path: '/tmp/beads-station-worktrees/' + String(args?.ticket ?? '').toLowerCase(), branch: 'bead/' + String(args?.ticket ?? '').toLowerCase() }
    case 'transcripts_search':
      return { hits: String(args?.query ?? '').toLowerCase().includes('header') ? [
        { provider: 'claude', id: 'aaaa1111-0000-4000-8000-000000000001', cwd: '/tmp/beads-station', title: 'Fix the header spacing', snippet: 'Please fix the header spacing on mobile', role: 'user', matches: 2, modifiedMs: Date.now() - 60_000 },
      ] : [], filesSearched: 12, partial: false }
    case 'agent_config_list':
      return [
        { root: 'global', rel: '.claude/settings.json', group: 'Settings', display: '~/.claude/settings.json', path: '/tmp/home/.claude/settings.json' },
        { root: 'global', rel: '.claude/skills/deploy/SKILL.md', group: 'Skills', display: '~/.claude/skills/deploy/SKILL.md', path: '/tmp/home/.claude/skills/deploy/SKILL.md' },
        { root: 'project', rel: 'CLAUDE.md', group: 'Instructions', display: '/tmp/sample-project/CLAUDE.md', path: '/tmp/sample-project/CLAUDE.md' },
      ].filter(() => (args?.provider ?? 'claude') === 'claude')
    case 'agent_config_settings':
      return args?.provider === 'claude' ? { model: 'opus', effortLevel: 'high' } : args?.provider === 'codex' ? { sandbox_mode: 'danger-full-access' } : {}
    case 'agent_config_set':
      return null
    case 'agent_config_save':
      return 'r2'
    case 'agent_config_read':
      if (String(args?.rel).endsWith('.md')) return { display: '~/' + String(args?.rel), path: '/tmp/home/' + String(args?.rel), text: '# House rules\n\nKeep changes small.\n', truncated: false, masked: 0, revision: 'r1' }
      return { display: '~/' + String(args?.rel ?? ''), path: '/tmp/home/' + String(args?.rel ?? ''), text: '{\n  "model": "opus",\n  "env": { "ANTHROPIC_API_KEY": "••••" }\n}\n', truncated: false, masked: 1 }
    case 'browser_view_open':
      throw new Error('no native browser views in the test harness')
    case 'browser_probe':
      // Port 9 (discard) stands for a dev server that is not running.
      return { reachable: !String(args?.url ?? '').includes(':9/') && !String(args?.url ?? '').endsWith(':9'), refusesFraming: String(args?.url ?? '').includes('refuses') }
    // Peek (Code-3fv.5): no asset protocol in Chromium, so a 2x1 PNG data URL stands in for the file.
    case 'media_peek_allow': {
      const path = String(args?.path ?? '')
      const video = /\.(mp4|mov|m4v|webm)$/i.test(path)
      return { path, bytes: 68, kind: video ? 'video' : 'image', src: video ? '' : 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4z8Dwn+E/AA0CAv/pdYQ1AAAAAElFTkSuQmCC' }
    }
    case 'media_open':
      return null
    // 0.2.7: three shots in the folder; HEAD differs for demo.png only.
    case 'media_siblings': {
      const dir = String(args?.path ?? '').replace(/[^/]*$/, '')
      return ['a-before.png', 'demo.png', 'z-after.png'].map(name => dir + name)
    }
    // 0.2.7: History shows one commit made during any conversation.
    case 'conversation_commits':
      return [{ hash: 'abcdef0123456789abcdef0123456789abcdef01', short: 'abcdef0', atMs: Number(args?.toMs ?? 0) - 1000, subject: 'Tighten the header spacing' }]
    case 'conversation_commit_diff':
      return 'diff --git a/src/header.css b/src/header.css\n--- a/src/header.css\n+++ b/src/header.css\n@@ -1 +1 @@\n-gap: 12px\n+gap: 8px'
    case 'media_head_version': {
      const path = String(args?.path ?? '')
      if (!/demo\.png$/.test(path)) return null
      return { unchanged: false, info: { path: path + '.head', bytes: 68, kind: 'image', src: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAD0lEQVR4nGP4z8Dwn+E/AA0CAv/pdYQ1AAAAAElFTkSuQmCC' } }
    }
    case 'pty_persisted':
      return []
    case 'pty_foreground':
      return { cli: null, sessionId: null }
    case 'headless_agents_for_pty':
      return []
    case 'headless_agent_tail':
      return { alive: false, offset: Number(args?.offset ?? 0), events: [], logPath: args?.logPath ?? null }
    // Outside agents (Code-7xc.4): none unless a spec seeds `external_agents`.
    case 'external_agents':
      return []
    case 'external_agent_stop':
      return { exited: true }
    case 'external_path_is_dir':
      return String(args?.path ?? '').endsWith('/')
    case 'external_option_held':
      return false
    case 'meter_summary': {
      const now = Date.now()
      const day = (back: number, out: number) => ({ day: new Date(now - back * 86_400_000).toISOString().slice(0, 10), input: out / 100, output: out, cacheRead: out * 90, cacheCreate: out / 10 })
      return {
        incomplete: false,
        codex: { plan: 'plus', observedAt: new Date(now).toISOString(),
          primary: { usedPercent: 85, windowMinutes: 300, resetsAt: Math.floor(now / 1000) + 90 * 60 },
          secondary: { usedPercent: 20, windowMinutes: 10080, resetsAt: Math.floor(now / 1000) + 4 * 86_400 } },
        claudeDays: [6, 5, 4, 3, 2, 1, 0].map((back, i) => day(back, [0, 120_000, 60_000, 310_000, 20_000, 90_000, 140_000][i])),
        codexDays: [6, 5, 4, 3, 2, 1, 0].map((back, i) => day(back, [10_000, 0, 0, 45_000, 80_000, 0, 30_000][i])),
      }
    }
    // Live usage of a pane's agent session (session_usage.rs). Plausible
    // numbers per provider; a spec overrides it through __bsMockOverride.
    case 'session_usage': {
      const now = Math.floor(Date.now() / 1000)
      if (args?.provider === 'claude') return {
        provider: 'claude', sessionId: args?.sessionId ?? null, truncated: false,
        usage: { input: 1_200, output: 24_000, cacheRead: 1_500_000, cacheCreate: 38_000 },
        subagents: 2, subagentUsage: { input: 300, output: 6_000, cacheRead: 200_000, cacheCreate: 9_000 },
        contextTokens: 84_000, contextWindow: null, limits: null,
      }
      if (args?.provider === 'codex') return {
        provider: 'codex', sessionId: args?.sessionId ?? null, truncated: false,
        usage: { input: 20_000, output: 3_000, cacheRead: 100_000, cacheCreate: 0 },
        subagents: 0, subagentUsage: null, contextTokens: 96_000, contextWindow: 475_000,
        limits: { plan: 'plus', observedAt: new Date().toISOString(),
          primary: { usedPercent: 81, windowMinutes: 300, resetsAt: now + 90 * 60 },
          secondary: { usedPercent: 69, windowMinutes: 10080, resetsAt: now + 3 * 86_400 } },
      }
      return null
    }
    case 'transcripts_list':
      return [
        { id: 'aaaa1111-0000-4000-8000-000000000001', provider: 'claude', title: 'Fix the header spacing', firstPrompt: 'Work on tickets Code-aaa and Code-bbb: Fix the header spacing. Read them with bd show first.', modifiedMs: Date.now() - 3 * 3_600_000, bytes: 1200 },
        { id: 'bbbb2222-0000-4000-8000-000000000002', provider: 'codex', title: 'Add a dark mode toggle', firstPrompt: 'Add a dark mode toggle', modifiedMs: Date.now() - 2 * 86_400_000, bytes: 900 },
      ]
    case 'transcript_stamp':
      return { modifiedMs: Date.now() - 3_600_000, bytes: 1200 }
    case 'transcript_read':
      return {
        id: String(args?.sessionId), provider: String(args?.provider), truncated: false,
        usage: args?.provider === 'claude' ? { input: 120, output: 2400, cacheRead: 1_500_000, cacheCreate: 800 } : null,
        turns: [
          { role: 'user', at: null, blocks: [{ kind: 'text', text: 'Fix the header spacing' }], files: [], thinking: 0 },
          { role: 'assistant', at: null, thinking: 2, files: ['src/Header.tsx'], blocks: [
            { kind: 'text', text: 'I tightened the **header** padding.' },
            { kind: 'tool', name: 'Edit', summary: 'src/Header.tsx', result: 'updated' },
          ] },
        ],
      }
    case 'artifact_preview':
      return {
        schemaVersion: 1, revisionId: 'preview', capturedAt: 1, workspaceId: 'preview', ticketId: 'preview', runId: 'preview', attemptId: 'preview',
        workspacePath: String(args?.workspacePath ?? ''), revisionHash: 'preview', validation: [],
        files: [
          { path: 'src/app.ts', status: 'M', size: 10, contentHash: 'a', content: null, binary: false, truncated: false },
          { path: 'docs/images/shot.png', status: '??', size: 20480, contentHash: 'c', content: null, binary: true, truncated: false },
          { path: 'notes.md', status: '??', size: 8, contentHash: 'b', content: 'one\ntwo\n', binary: false, truncated: false },
        ],
        diff: 'diff --git a/src/app.ts b/src/app.ts\n--- a/src/app.ts\n+++ b/src/app.ts\n@@ -1 +1,2 @@\n-old\n+new\n+more',
      }
    // Offline handoff note + prompt journal (handoff.rs).
    case 'handoff_collect':
      return { firstPrompt: 'Build the settings page', recentPrompts: ['Add tests', 'Now the empty state'], todos: [{ text: 'Wire the form', status: 'completed' }, { text: 'Add tests', status: 'in_progress' }], truncated: false }
    case 'handoff_write':
      return `/tmp/mock-notes/Handoffs/2026-01-01-0900-${String(args?.workspace ?? 'workspace').split('/').pop()}-${args?.provider}.md`
    case 'journal_append':
      return null
    case 'journal_path':
      return '/tmp/mock-journal/workspace-12345678.md'
    case 'pin_kinds':
      return ((args?.paths as string[]) ?? []).map(path => (path.endsWith('/') || !path.includes('.')) ? 'dir' : 'file')
    case 'pin_open':
      return null
    case 'clipboard_read_text':
      return (window.__bsMockOverride?.clipboard_read_text as string | undefined) ?? null
    case 'vault_list':
      return { truncated: false, notes: [
        { rel: 'Daily/Monday.md', name: 'Monday', modifiedMs: Date.now() - 3_600_000, size: 120 },
        { rel: 'Ideas.md', name: 'Ideas', modifiedMs: Date.now() - 86_400_000, size: 80 },
      ] }
    case 'vault_read':
      return { rel: String(args?.rel ?? ''), truncated: false, content: '---\ntags: [x]\n---\n# Plan\n\n- [x] done item\n- [ ] open item\n\nSee [[Ideas]] and [site](https://example.com).\n\n| a | b |\n| - | - |\n| 1 | 2 |\n\n```ts\nconst a = 1\n```\n' }
    case 'app_close_scope':
      return { ptyCount: 1, providerCount: 1, runCount: 0 }
    case 'app_request_close':
    case 'app_resolve_close':
    case 'app_recover_stale_sessions':
      return null

    // --- everything else is fire-and-forget void (watcher_start,
    //     bd mutations, pty_write/resize/kill, set_status, etc.) ---
    default:
      return null
  }
}

export function installMockIpc(): void {
  window.__bsInvokeLog = []
  mockIPC((cmd, args) => {
    window.__bsInvokeLog!.push({ cmd, args: args as Record<string, unknown> | undefined })
    // A spec-seeded override wins over the static fixture, and can force a
    // rejection via the throw sentinel to drive a surface's ERROR branch.
    const override = window.__bsMockOverride
    if (override && Object.prototype.hasOwnProperty.call(override, cmd)) {
      const val = override[cmd]
      if (typeof val === 'string' && val.startsWith(THROW_SENTINEL)) {
        const msg = val.slice(THROW_SENTINEL.length).replace(/^:/, '') || `mock ${cmd} rejected`
        throw new Error(msg)
      }
      // A function lets a spec answer from live state (e.g. a scripted headless event feed).
      if (typeof val === 'function') return (val as (a: unknown) => unknown)(args)
      return cmd === 'projects_list' && Array.isArray(val) ? { projects: val, roots: [], warnings: [] } : val
    }
    return route(cmd, args as Record<string, unknown> | undefined)
  }, {
    shouldMockEvents: true,
  })

  // emit() now flows through the mock's listener map to the app's listen()
  // handlers. Expose it so Playwright can push frames (approval requests,
  // status changes) at the exact moment a test needs them.
  window.__bsMockEmit = (channel: string, payload: unknown) => emit(channel, payload)
  // Lets a spec register a headless child agent without waiting for the foreground poll.
  window.__bsHeadlessNote = (paneId, agents) => noteHeadlessAgents(paneId, agents as HeadlessAgentInfo[])
  window.__bsMockReady = true
}
