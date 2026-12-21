import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Pool, PoolClient, QueryResult } from 'pg';
import { createApiApp } from '../app.ts';
import { PROD_SESSION_COOKIE_NAME } from '../auth/cookies.ts';
import { hashPin } from '../auth/pin.ts';
import { getServerConfig, type ServerConfig } from '../config.ts';

/**
 * Automated Backend Business API & Security Test Suite for F06.3-B (REV01).
 *
 * Verifies F06.3-AC02 through F06.3-AC10 without mutating remote Supabase:
 *  - Default-deny 401 & CSRF 403 across all Business endpoints
 *  - Zero DELETE routes & strict mass-assignment allowlist (400 on extra fields)
 *  - GET /api/dashboard read-only snapshot + Asia/Ho_Chi_Minh serverToday
 *  - Folders CRUD + 2-level hierarchy + immutable parentId
 *  - Tasks CRUD + toggle + atomic previousStatus & completedAt (Asia/Ho_Chi_Minh)
 *  - Events CRUD + event_date <-> date mapping + all-day/timed contract
 *  - Idempotency via clientRequestId on POST for all 3 entities
 *  - In-transaction session revocation check (401 + rollback + clear cookie)
 *  - Safe 503 DB failure handling & 64 KiB payload limit (413)
 */

interface MockSessionRow {
  id: string;
  token_hash: string;
  pin_fingerprint: string;
  remember_me: boolean;
  created_at: Date;
  updated_at: Date;
  last_seen_at: Date;
  expires_at: Date;
  absolute_expires_at: Date;
  revoked_at: Date | null;
  revoke_reason: string | null;
  user_agent_summary: string;
}

interface MockRateLimitRow {
  bucket_key: string;
  scope: 'global' | 'ip';
  failed_attempts: number;
  window_started_at: Date;
  last_failed_at: Date | null;
  locked_until: Date | null;
}

interface MockFolderRow {
  id: string;
  name: string;
  parent_id: string | null;
  folder_type: 'recurring' | 'thematic';
  business_year: number | null;
  status: 'active' | 'completed';
  completed_at: string | null;
  due_date: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  client_request_id: string | null;
}

interface MockTaskRow {
  id: string;
  title: string;
  folder_id: string | null;
  status: 'not_started' | 'in_progress' | 'done' | 'cancelled';
  previous_status: 'not_started' | 'in_progress';
  priority: 'urgent' | 'high' | 'normal' | 'low';
  business_year: number;
  due_date: string | null;
  completed_at: string | null;
  completed_at_ts: string | null;
  cancelled_at: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
  client_request_id: string | null;
}

interface MockEventRow {
  id: string;
  title: string;
  event_date: string;
  is_all_day: boolean;
  start_time: string | null;
  end_time: string | null;
  location: string;
  notes: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  folder_id: string | null;
  business_year: number;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  client_request_id: string | null;
}

interface MockLifecycleRow {
  id: number;
  entity_type: string;
  entity_id: string;
  parent_entity_id: string | null;
  event_type: string;
  occurred_at: string;
  entity_created_at: string | null;
  is_legacy: boolean;
  effective_date: string | null;
  completed_at_ts: string | null;
  event_completed_at: string | null;
  business_year: number | null;
  title_snapshot: string;
  parent_title_snapshot: string | null;
  parent_status_snapshot: string | null;
  folder_id_snapshot: string | null;
  folder_name_snapshot: string | null;
  root_folder_id_snapshot: string | null;
  root_folder_name_snapshot: string | null;
  folder_type_snapshot: string | null;
  previous_status: string | null;
  next_status: string | null;
}

class InMemoryBusinessPgPool {
  sessions = new Map<string, MockSessionRow>();
  rateLimits = new Map<string, MockRateLimitRow>();
  folders = new Map<string, MockFolderRow>();
  tasks = new Map<string, MockTaskRow>();
  events = new Map<string, MockEventRow>();
  lifecycleEvents: MockLifecycleRow[] = [];

  vnToday = '2026-12-19';
  failAllQueries = false;
  failNextLifecycleInsert = false;
  revokeSessionOnNextWriteTxCheck = false;
  private seq = 0;
  private wleSeq = 0;

  private nextIsoTimestamp(): string {
    this.seq += 1;
    return new Date(Date.UTC(2026, 11, 19, 14, 0, this.seq)).toISOString();
  }

  private cloneState() {
    return {
      sessions: new Map([...this.sessions.entries()].map(([k, v]) => [k, { ...v }])),
      rateLimits: new Map([...this.rateLimits.entries()].map(([k, v]) => [k, { ...v }])),
      folders: new Map([...this.folders.entries()].map(([k, v]) => [k, { ...v }])),
      tasks: new Map([...this.tasks.entries()].map(([k, v]) => [k, { ...v }])),
      events: new Map([...this.events.entries()].map(([k, v]) => [k, { ...v }])),
      lifecycleEvents: this.lifecycleEvents.map((r) => ({ ...r })),
    };
  }

  async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
    const client = await this.connect();
    try {
      return await client.query(sql, params);
    } finally {
      client.release();
    }
  }

  async connect(): Promise<PoolClient> {
    if (this.failAllQueries) {
      throw new Error('Simulated PostgreSQL connection outage');
    }

    let inTx = false;
    let snapshot: ReturnType<InMemoryBusinessPgPool['cloneState']> | null = null;

    const client = {
      query: async (sql: string, params: unknown[] = []): Promise<QueryResult> => {
        const normalized = sql.replace(/\s+/g, ' ').trim();

        if (normalized === 'BEGIN' || normalized.startsWith('BEGIN ISOLATION LEVEL')) {
          inTx = true;
          snapshot = this.cloneState();
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (normalized === 'COMMIT') {
          inTx = false;
          snapshot = null;
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (normalized === 'ROLLBACK') {
          if (inTx && snapshot !== null) {
            this.sessions = snapshot.sessions;
            this.rateLimits = snapshot.rateLimits;
            this.folders = snapshot.folders;
            this.tasks = snapshot.tasks;
            this.events = snapshot.events;
            this.lifecycleEvents = snapshot.lifecycleEvents;
          }
          inTx = false;
          snapshot = null;
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }
        if (normalized.startsWith('SET LOCAL ')) {
          return { rows: [], rowCount: 0 } as unknown as QueryResult;
        }

        if (this.failAllQueries) {
          throw new Error('Simulated PostgreSQL query failure');
        }

        return this.executeSql(normalized, params);
      },
      release: () => {
        if (inTx && snapshot !== null) {
          this.sessions = snapshot.sessions;
          this.rateLimits = snapshot.rateLimits;
          this.folders = snapshot.folders;
          this.tasks = snapshot.tasks;
          this.events = snapshot.events;
          this.lifecycleEvents = snapshot.lifecycleEvents;
          inTx = false;
          snapshot = null;
        }
      },
    };

    return client as unknown as PoolClient;
  }

  private executeSql(sql: string, params: unknown[]): QueryResult {
    const now = new Date();

    // --- Auth tables ---
    if (sql.startsWith('INSERT INTO public.auth_rate_limits')) {
      const key = String(params[0]);
      if (!this.rateLimits.has(key)) {
        this.rateLimits.set(key, {
          bucket_key: key,
          scope: key === 'global:pin_login' ? 'global' : 'ip',
          failed_attempts: 0,
          window_started_at: now,
          last_failed_at: null,
          locked_until: null,
        });
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.auth_rate_limits') && sql.includes('FOR UPDATE')) {
      const key = String(params[0]);
      const row = this.rateLimits.get(key);
      if (!row) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      return {
        rows: [
          {
            bucket_key: row.bucket_key,
            scope: row.scope,
            failed_attempts: row.failed_attempts,
            window_started_at: row.window_started_at.toISOString(),
            last_failed_at: row.last_failed_at?.toISOString() ?? null,
            locked_until: row.locked_until?.toISOString() ?? null,
            db_now: now.toISOString(),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    if (sql === 'SELECT clock_timestamp() AS ts') {
      return { rows: [{ ts: now.toISOString() }], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.auth_rate_limits SET failed_attempts = 0')) {
      const key = String(params[0]);
      const row = this.rateLimits.get(key);
      if (row) {
        row.failed_attempts = 0;
        row.window_started_at = new Date(String(params[1]));
        row.last_failed_at = null;
        row.locked_until = null;
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.auth_rate_limits SET failed_attempts = $2')) {
      const [key, nextCount, winStart, lastFailed, lockSec] = params as [
        string,
        number,
        string,
        string,
        number,
      ];
      const row = this.rateLimits.get(key);
      if (row) {
        row.failed_attempts = nextCount;
        row.window_started_at = new Date(winStart);
        row.last_failed_at = new Date(lastFailed);
        row.locked_until =
          lockSec > 0 ? new Date(Date.parse(lastFailed) + lockSec * 1000) : null;
      }
      return { rows: [], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.includes('INSERT INTO public.app_sessions')) {
      const [tokenHash, pinFingerprint, slidingSec, absSec, uaSummary] = params as [
        string,
        string,
        number,
        number,
        string,
      ];
      const expiresAt = new Date(now.getTime() + slidingSec * 1000);
      const absAt = new Date(now.getTime() + absSec * 1000);
      const row: MockSessionRow = {
        id: crypto.randomUUID(),
        token_hash: tokenHash,
        pin_fingerprint: pinFingerprint,
        remember_me: false,
        created_at: now,
        updated_at: now,
        last_seen_at: now,
        expires_at: expiresAt,
        absolute_expires_at: absAt,
        revoked_at: null,
        revoke_reason: null,
        user_agent_summary: uaSummary,
      };
      this.sessions.set(tokenHash, row);
      return {
        rows: [
          {
            id: row.id,
            token_hash: row.token_hash,
            remember_me: row.remember_me,
            expires_at: row.expires_at.toISOString(),
            absolute_expires_at: row.absolute_expires_at.toISOString(),
            remaining_seconds: slidingSec,
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.app_sessions') && sql.includes('FOR SHARE')) {
      const [tokenHash, pinFingerprint] = params as [string, string];
      const row = this.sessions.get(tokenHash);
      if (this.revokeSessionOnNextWriteTxCheck && row) {
        this.revokeSessionOnNextWriteTxCheck = false;
        row.revoked_at = now;
        row.revoke_reason = 'logout_all';
      }
      if (
        row &&
        row.pin_fingerprint === pinFingerprint &&
        row.revoked_at === null &&
        row.expires_at.getTime() > now.getTime() &&
        row.absolute_expires_at.getTime() > now.getTime()
      ) {
        return { rows: [{ id: row.id }], rowCount: 1 } as unknown as QueryResult;
      }
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.app_sessions WHERE token_hash = $1')) {
      const tokenHash = String(params[0]);
      const row = this.sessions.get(tokenHash);
      if (!row) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      return {
        rows: [
          {
            id: row.id,
            token_hash: row.token_hash,
            pin_fingerprint: row.pin_fingerprint,
            remember_me: row.remember_me,
            last_seen_at: row.last_seen_at.toISOString(),
            expires_at: row.expires_at.toISOString(),
            absolute_expires_at: row.absolute_expires_at.toISOString(),
            revoked_at: row.revoked_at?.toISOString() ?? null,
            db_now: now.toISOString(),
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // --- Business: advisory lock & write clock ---
    if (sql.startsWith('SELECT pg_advisory_xact_lock(')) {
      return { rows: [{ pg_advisory_xact_lock: '' }], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.includes('AS occurred_at') && sql.includes('AS vn_today')) {
      return {
        rows: [{ occurred_at: this.nextIsoTimestamp(), vn_today: this.vnToday }],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // --- Business: server_today ---
    if (sql.includes('AS server_today')) {
      return {
        rows: [{ server_today: this.vnToday }],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    // --- Business: work_lifecycle_events ---
    if (sql.startsWith('INSERT INTO public.work_lifecycle_events')) {
      if (this.failNextLifecycleInsert) {
        this.failNextLifecycleInsert = false;
        throw new Error('Simulated lifecycle journal insert failure');
      }
      this.wleSeq += 1;
      const row: MockLifecycleRow = {
        id: this.wleSeq,
        entity_type: String(params[0]),
        entity_id: String(params[1]),
        parent_entity_id: (params[2] as string | null) ?? null,
        event_type: String(params[3]),
        occurred_at: String(params[4]),
        entity_created_at: (params[5] as string | null) ?? null,
        is_legacy: false,
        effective_date: (params[6] as string | null) ?? null,
        completed_at_ts: (params[7] as string | null) ?? null,
        event_completed_at: (params[8] as string | null) ?? null,
        business_year: (params[9] as number | null) ?? null,
        title_snapshot: String(params[10]),
        parent_title_snapshot: (params[11] as string | null) ?? null,
        parent_status_snapshot: (params[12] as string | null) ?? null,
        folder_id_snapshot: (params[13] as string | null) ?? null,
        folder_name_snapshot: (params[14] as string | null) ?? null,
        root_folder_id_snapshot: (params[15] as string | null) ?? null,
        root_folder_name_snapshot: (params[16] as string | null) ?? null,
        folder_type_snapshot: (params[17] as string | null) ?? null,
        previous_status: (params[18] as string | null) ?? null,
        next_status: (params[19] as string | null) ?? null,
      };
      this.lifecycleEvents.push(row);
      return { rows: [], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.includes('SELECT event_completed_at FROM public.work_lifecycle_events')) {
      const eventId = String(params[0]);
      const matching = this.lifecycleEvents
        .filter((r) => r.entity_type === 'event' && r.entity_id === eventId)
        .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id - a.id);
      return {
        rows: matching.length > 0 ? [{ event_completed_at: matching[0].event_completed_at }] : [],
        rowCount: matching.length > 0 ? 1 : 0,
      } as unknown as QueryResult;
    }

    // --- Business: task_subtasks (empty in F07.2 unit tests) ---
    if (sql.includes('FROM public.task_subtasks')) {
      return { rows: [], rowCount: 0 } as unknown as QueryResult;
    }

    // --- Business: folders ---
    if (sql.includes('FROM public.folders AS f LEFT JOIN public.folders AS pf')) {
      const id = String(params[0]);
      const f = this.folders.get(id);
      if (!f) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const pf = f.parent_id !== null ? this.folders.get(f.parent_id) : undefined;
      return {
        rows: [
          {
            id: f.id,
            name: f.name,
            folder_type: f.folder_type,
            root_id: pf?.id ?? f.id,
            root_name: pf?.name ?? f.name,
          },
        ],
        rowCount: 1,
      } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.folders ORDER BY')) {
      const rows = [...this.folders.values()].sort(
        (a, b) => a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
      );
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.folders WHERE client_request_id = $1')) {
      const reqId = String(params[0]);
      const found = [...this.folders.values()].find((f) => f.client_request_id === reqId);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.folders WHERE id = ANY($1::uuid[])')) {
      const ids = params[0] as string[];
      const idSet = new Set(ids);
      const rows = [...this.folders.values()]
        .filter((f) => idSet.has(f.id))
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes("FROM public.folders WHERE parent_id = $1 AND folder_type = 'recurring'")) {
      const parentId = String(params[0]);
      const count = [...this.folders.values()].filter(
        (f) => f.parent_id === parentId && f.folder_type === 'recurring',
      ).length;
      return { rows: [{ count: String(count) }], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.folders WHERE parent_id = $1')) {
      const parentId = String(params[0]);
      const rows = [...this.folders.values()]
        .filter((f) => f.parent_id === parentId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.folders WHERE id = $1')) {
      const id = String(params[0]);
      const found = this.folders.get(id);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.startsWith('INSERT INTO public.folders')) {
      const [name, parentId, folderType, businessYear, dueDate, notes, clientRequestId] =
        params as [
          string,
          string | null,
          'recurring' | 'thematic',
          number | null,
          string | null,
          string,
          string | null,
        ];
      if (
        clientRequestId !== null &&
        [...this.folders.values()].some((f) => f.client_request_id === clientRequestId)
      ) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const ts = this.nextIsoTimestamp();
      const row: MockFolderRow = {
        id: crypto.randomUUID(),
        name,
        parent_id: parentId,
        folder_type: folderType,
        business_year: businessYear,
        status: 'active',
        completed_at: null,
        due_date: dueDate,
        notes,
        created_at: ts,
        updated_at: ts,
        client_request_id: clientRequestId,
      };
      this.folders.set(row.id, row);
      return { rows: [row], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith("UPDATE public.folders SET status = 'completed'")) {
      const [id, completedAt] = params as [string, string];
      const existing = this.folders.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockFolderRow = {
        ...existing,
        status: 'completed',
        completed_at: completedAt,
        updated_at: this.nextIsoTimestamp(),
      };
      this.folders.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith("UPDATE public.folders SET status = 'active'")) {
      const [id] = params as [string];
      const existing = this.folders.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockFolderRow = {
        ...existing,
        status: 'active',
        completed_at: null,
        updated_at: this.nextIsoTimestamp(),
      };
      this.folders.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.folders SET name = $2')) {
      const [id, name, folderType, businessYear, dueDate, notes] = params as [
        string,
        string,
        'recurring' | 'thematic',
        number | null,
        string | null,
        string,
      ];
      const existing = this.folders.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockFolderRow = {
        ...existing,
        name,
        folder_type: folderType,
        business_year: businessYear,
        due_date: dueDate,
        notes,
        updated_at: this.nextIsoTimestamp(),
      };
      this.folders.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    // --- Business: tasks ---
    if (sql.includes('FROM public.tasks ORDER BY')) {
      const rows = [...this.tasks.values()].sort(
        (a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id),
      );
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.tasks WHERE folder_id = ANY($1::uuid[])')) {
      const idSet = new Set(params[0] as string[]);
      const rows = [...this.tasks.values()]
        .filter((t) => t.folder_id !== null && idSet.has(t.folder_id))
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.tasks WHERE folder_id = $1')) {
      const folderId = String(params[0]);
      const rows = [...this.tasks.values()]
        .filter((t) => t.folder_id === folderId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.tasks WHERE client_request_id = $1')) {
      const reqId = String(params[0]);
      const found = [...this.tasks.values()].find((t) => t.client_request_id === reqId);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.tasks WHERE id = $1')) {
      const id = String(params[0]);
      const found = this.tasks.get(id);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.startsWith('INSERT INTO public.tasks')) {
      const [title, folderId, priority, businessYear, dueDate, notes, clientRequestId] =
        params as [
          string,
          string | null,
          MockTaskRow['priority'],
          number,
          string | null,
          string,
          string | null,
        ];
      if (
        clientRequestId !== null &&
        [...this.tasks.values()].some((t) => t.client_request_id === clientRequestId)
      ) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const ts = this.nextIsoTimestamp();
      const row: MockTaskRow = {
        id: crypto.randomUUID(),
        title,
        folder_id: folderId,
        status: 'not_started',
        previous_status: 'not_started',
        priority,
        business_year: businessYear,
        due_date: dueDate,
        completed_at: null,
        completed_at_ts: null,
        cancelled_at: null,
        notes,
        created_at: ts,
        updated_at: ts,
        client_request_id: clientRequestId,
      };
      this.tasks.set(row.id, row);
      return { rows: [row], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.tasks SET title = $2')) {
      const [
        id,
        title,
        folderId,
        status,
        prevStatus,
        priority,
        businessYear,
        dueDate,
        completedAt,
        completedAtTs,
        notes,
      ] = params as [
        string,
        string,
        string | null,
        MockTaskRow['status'],
        MockTaskRow['previous_status'],
        MockTaskRow['priority'],
        number,
        string | null,
        string | null,
        string | null,
        string,
      ];
      const existing = this.tasks.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockTaskRow = {
        ...existing,
        title,
        folder_id: folderId,
        status,
        previous_status: prevStatus,
        priority,
        business_year: businessYear,
        due_date: dueDate,
        completed_at: completedAt,
        completed_at_ts: completedAtTs,
        notes,
        updated_at: this.nextIsoTimestamp(),
      };
      this.tasks.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.tasks SET status = $2')) {
      const [id, status, prevStatus, completedAt, completedAtTs] = params as [
        string,
        MockTaskRow['status'],
        MockTaskRow['previous_status'],
        string | null,
        string | null,
      ];
      const existing = this.tasks.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockTaskRow = {
        ...existing,
        status,
        previous_status: prevStatus,
        completed_at: completedAt,
        completed_at_ts: completedAtTs,
        updated_at: this.nextIsoTimestamp(),
      };
      this.tasks.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    // --- Business: events ---
    if (sql.includes('FROM public.events ORDER BY')) {
      const rows = [...this.events.values()].sort(
        (a, b) =>
          a.event_date.localeCompare(b.event_date) ||
          Number(b.is_all_day) - Number(a.is_all_day) ||
          (a.start_time ?? '').localeCompare(b.start_time ?? '') ||
          a.created_at.localeCompare(b.created_at),
      );
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.events WHERE folder_id = ANY($1::uuid[])')) {
      const idSet = new Set(params[0] as string[]);
      const rows = [...this.events.values()]
        .filter((e) => e.folder_id !== null && idSet.has(e.folder_id))
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.events WHERE folder_id = $1')) {
      const folderId = String(params[0]);
      const rows = [...this.events.values()]
        .filter((e) => e.folder_id === folderId)
        .sort((a, b) => a.id.localeCompare(b.id));
      return { rows, rowCount: rows.length } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.events WHERE client_request_id = $1')) {
      const reqId = String(params[0]);
      const found = [...this.events.values()].find((e) => e.client_request_id === reqId);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.includes('FROM public.events WHERE id = $1')) {
      const id = String(params[0]);
      const found = this.events.get(id);
      return {
        rows: found ? [found] : [],
        rowCount: found ? 1 : 0,
      } as unknown as QueryResult;
    }

    if (sql.startsWith('INSERT INTO public.events')) {
      const [
        title,
        eventDate,
        isAllDay,
        startTime,
        endTime,
        location,
        notes,
        folderId,
        businessYear,
        clientRequestId,
      ] = params as [
        string,
        string,
        boolean,
        string | null,
        string | null,
        string,
        string,
        string | null,
        number,
        string | null,
      ];
      if (
        clientRequestId !== null &&
        [...this.events.values()].some((e) => e.client_request_id === clientRequestId)
      ) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const ts = this.nextIsoTimestamp();
      const row: MockEventRow = {
        id: crypto.randomUUID(),
        title,
        event_date: eventDate,
        is_all_day: isAllDay,
        start_time: startTime,
        end_time: endTime,
        location,
        notes,
        status: 'scheduled',
        folder_id: folderId,
        business_year: businessYear,
        cancelled_at: null,
        created_at: ts,
        updated_at: ts,
        client_request_id: clientRequestId,
      };
      this.events.set(row.id, row);
      return { rows: [row], rowCount: 1 } as unknown as QueryResult;
    }

    if (sql.startsWith('UPDATE public.events SET')) {
      const [
        id,
        title,
        eventDate,
        isAllDay,
        startTime,
        endTime,
        location,
        notes,
        status,
        folderId,
        businessYear,
        cancelledAt,
      ] = params as [
        string,
        string,
        string,
        boolean,
        string | null,
        string | null,
        string,
        string,
        MockEventRow['status'],
        string | null,
        number,
        string | null,
      ];
      const existing = this.events.get(id);
      if (!existing) {
        return { rows: [], rowCount: 0 } as unknown as QueryResult;
      }
      const updated: MockEventRow = {
        ...existing,
        title,
        event_date: eventDate,
        is_all_day: isAllDay,
        start_time: startTime,
        end_time: endTime,
        location,
        notes,
        status,
        folder_id: folderId,
        business_year: businessYear,
        cancelled_at: cancelledAt,
        updated_at: this.nextIsoTimestamp(),
      };
      this.events.set(id, updated);
      return { rows: [updated], rowCount: 1 } as unknown as QueryResult;
    }

    throw new Error(`Unhandled SQL in InMemoryBusinessPgPool: ${sql}`);
  }
}

interface HttpResponse {
  status: number;
  headers: http.IncomingHttpHeaders;
  json: Record<string, unknown> | null;
}

function sendHttp(
  port: number,
  options: {
    method: string;
    path: string;
    headers?: Record<string, string>;
    body?: string;
  },
): Promise<HttpResponse> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        method: options.method,
        path: options.path,
        headers: options.headers ?? {},
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json: Record<string, unknown> | null = null;
          try {
            json = JSON.parse(text) as Record<string, unknown>;
          } catch {
            json = null;
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, json });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined) {
      req.write(options.body);
    }
    req.end();
  });
}

function extractCookiePair(
  setCookieHeaders: string[] | undefined,
  cookieName: string,
): string {
  const matched = (setCookieHeaders ?? []).find((h) =>
    h.startsWith(`${cookieName}=`),
  );
  assert.ok(matched, `Expected Set-Cookie for ${cookieName}`);
  return matched.split(';')[0];
}

async function main(): Promise<void> {
  const TRUSTED_ORIGIN = 'https://pcc-preview.vercel.app';
  const testPin = '004821';
  const testPinHash = await hashPin(testPin);

  const mockPool = new InMemoryBusinessPgPool();
  const activeConfig: ServerConfig = getServerConfig({
    NODE_ENV: 'production',
    VERCEL: '1',
    APP_PIN_HASH: testPinHash,
    APP_TRUSTED_ORIGIN: TRUSTED_ORIGIN,
  });

  const app = createApiApp({
    getConfig: () => activeConfig,
    getPool: () => mockPool as unknown as Pool,
  });

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;

  const csrfHeaders = (cookie?: string): Record<string, string> => ({
    'content-type': 'application/json',
    origin: TRUSTED_ORIGIN,
    'x-requested-with': 'XMLHttpRequest',
    'x-forwarded-proto': 'https',
    'x-vercel-forwarded-for': '203.0.113.10',
    ...(cookie ? { cookie } : {}),
  });

  try {
    // 1. Unauthenticated requests MUST return 401 + no-store (AC02)
    for (const reqSpec of [
      { method: 'GET', path: '/api/dashboard' },
      { method: 'GET', path: '/api/folders' },
      { method: 'POST', path: '/api/folders', headers: csrfHeaders(), body: '{}' },
      { method: 'GET', path: '/api/tasks' },
      { method: 'POST', path: '/api/tasks', headers: csrfHeaders(), body: '{}' },
      { method: 'GET', path: '/api/events' },
      { method: 'POST', path: '/api/events', headers: csrfHeaders(), body: '{}' },
    ]) {
      const r = await sendHttp(port, reqSpec);
      assert.equal(r.status, 401, `Expected 401 for ${reqSpec.method} ${reqSpec.path}`);
      assert.equal(r.headers['cache-control'], 'no-store');
    }

    // Authenticate session
    const loginRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/auth/login',
      headers: csrfHeaders(),
      body: JSON.stringify({ pin: testPin }),
    });
    assert.equal(loginRes.status, 200);
    const cookie = extractCookiePair(
      loginRes.headers['set-cookie'],
      PROD_SESSION_COOKIE_NAME,
    );

    // 2. CSRF enforcement on authenticated Business writes (AC02)
    const missingXrw = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: {
        'content-type': 'application/json',
        origin: TRUSTED_ORIGIN,
        'x-forwarded-proto': 'https',
        cookie,
      },
      body: JSON.stringify({ name: 'Test', parentId: null, dueDate: null, notes: '' }),
    });
    assert.equal(missingXrw.status, 403);

    const wrongOrigin = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: {
        ...csrfHeaders(cookie),
        origin: 'https://evil.example',
      },
      body: JSON.stringify({ name: 'Test', parentId: null, dueDate: null, notes: '' }),
    });
    assert.equal(wrongOrigin.status, 403);

    // 3. Initial empty snapshot (AC04)
    const emptySnap = await sendHttp(port, {
      method: 'GET',
      path: '/api/dashboard',
      headers: { 'x-forwarded-proto': 'https', cookie },
    });
    assert.equal(emptySnap.status, 200);
    assert.deepEqual(emptySnap.json, {
      ok: true,
      data: {
        folders: [],
        tasks: [],
        subtasks: [],
        events: [],
        serverToday: '2026-12-19',
      },
    });

    // 4. Folders CRUD, 2-level hierarchy, immutability & idempotency (AC03, AC05, AC08)
    const folderReqId = crypto.randomUUID();
    const createRoot = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: '  Dự án Q4  ',
        parentId: null,
        dueDate: '2026-12-31',
        notes: '  Ghi chú gốc  ',
        clientRequestId: folderReqId,
      }),
    });
    assert.equal(createRoot.status, 201);
    const rootFolder = createRoot.json?.data as Record<string, unknown>;
    assert.equal(rootFolder.name, 'Dự án Q4');
    assert.equal(rootFolder.parentId, null);
    assert.equal(rootFolder.dueDate, '2026-12-31');
    assert.equal(rootFolder.notes, 'Ghi chú gốc');

    // Idempotent replay returns 200 & exact same ID
    const replayRoot = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Dự án Q4',
        parentId: null,
        dueDate: '2026-12-31',
        notes: 'Ghi chú gốc',
        clientRequestId: folderReqId,
      }),
    });
    assert.equal(replayRoot.status, 200);
    assert.equal((replayRoot.json?.data as Record<string, unknown>).id, rootFolder.id);
    assert.equal(mockPool.folders.size, 1);

    // Child folder (level 2) allowed
    const createChild = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Hồ sơ con',
        parentId: rootFolder.id,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(createChild.status, 201);
    const childFolder = createChild.json?.data as Record<string, unknown>;

    // Grandchild folder (level 3) MUST be rejected 400
    const createGrandchild = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Cấp 3 cấm',
        parentId: childFolder.id,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(createGrandchild.status, 400);

    // PATCH folder with forbidden parentId MUST be rejected 400
    const patchImmutableParent = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/folders/${String(childFolder.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Đổi tên',
        dueDate: null,
        notes: '',
        parentId: null,
      }),
    });
    assert.equal(patchImmutableParent.status, 400);

    // Valid PATCH folder
    const patchFolder = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/folders/${String(childFolder.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Hồ sơ con (cập nhật)',
        dueDate: '2026-12-25',
        notes: 'Đã bổ sung',
      }),
    });
    assert.equal(patchFolder.status, 200);
    assert.equal((patchFolder.json?.data as Record<string, unknown>).name, 'Hồ sơ con (cập nhật)');

    // Invalid calendar date rejected 400
    const invalidDateFolder = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Ngày sai',
        parentId: null,
        dueDate: '2026-02-31',
        notes: '',
      }),
    });
    assert.equal(invalidDateFolder.status, 400);

    // 5. Tasks CRUD, toggle, Asia/Ho_Chi_Minh completedAt & idempotency (AC06, AC08)
    const taskReqId = crypto.randomUUID();
    const createTask = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện báo cáo',
        dueDate: '2026-12-20',
        priority: 'high',
        folderId: childFolder.id,
        notes: 'Kiểm tra kỹ số liệu',
        clientRequestId: taskReqId,
      }),
    });
    assert.equal(createTask.status, 201);
    const task = createTask.json?.data as Record<string, unknown>;
    assert.equal(task.status, 'not_started');
    assert.equal(task.previousStatus, 'not_started');
    assert.equal(task.completedAt, null);

    // Idempotent replay
    const replayTask = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện báo cáo',
        dueDate: '2026-12-20',
        priority: 'high',
        folderId: childFolder.id,
        notes: 'Kiểm tra kỹ số liệu',
        clientRequestId: taskReqId,
      }),
    });
    assert.equal(replayTask.status, 200);
    assert.equal((replayTask.json?.data as Record<string, unknown>).id, task.id);
    assert.equal(mockPool.tasks.size, 1);

    // Move to in_progress
    const patchInProgress = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/tasks/${String(task.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hoàn thiện báo cáo',
        status: 'in_progress',
        dueDate: '2026-12-20',
        priority: 'urgent',
        folderId: childFolder.id,
        notes: 'Đang làm',
      }),
    });
    assert.equal(patchInProgress.status, 200);
    assert.equal((patchInProgress.json?.data as Record<string, unknown>).status, 'in_progress');
    assert.equal((patchInProgress.json?.data as Record<string, unknown>).previousStatus, 'in_progress');
    assert.equal((patchInProgress.json?.data as Record<string, unknown>).completedAt, null);

    // Toggle to done -> previousStatus preserved as in_progress, completedAt = vnToday
    const toggleDone = await sendHttp(port, {
      method: 'POST',
      path: `/api/tasks/${String(task.id)}/toggle`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(toggleDone.status, 200);
    assert.equal((toggleDone.json?.data as Record<string, unknown>).status, 'done');
    assert.equal((toggleDone.json?.data as Record<string, unknown>).previousStatus, 'in_progress');
    assert.equal((toggleDone.json?.data as Record<string, unknown>).completedAt, '2026-12-19');

    // Toggle back -> restores in_progress and clears completedAt
    const toggleBack = await sendHttp(port, {
      method: 'POST',
      path: `/api/tasks/${String(task.id)}/toggle`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(toggleBack.status, 200);
    assert.equal((toggleBack.json?.data as Record<string, unknown>).status, 'in_progress');
    assert.equal((toggleBack.json?.data as Record<string, unknown>).completedAt, null);

    // Extra field on task PATCH rejected 400
    const badTaskField = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/tasks/${String(task.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Hack',
        status: 'done',
        dueDate: null,
        priority: 'normal',
        folderId: null,
        notes: '',
        completedAt: '2020-01-01',
      }),
    });
    assert.equal(badTaskField.status, 400);

    // 6. Events CRUD, time contract & idempotency (AC07, AC08)
    const badTimedEvent = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp lỗi giờ',
        date: '2026-12-20',
        isAllDay: false,
        startTime: '15:00',
        endTime: '14:00',
        location: '',
        notes: '',
      }),
    });
    assert.equal(badTimedEvent.status, 400);

    const eventReqId = crypto.randomUUID();
    const createEvent = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp giao ban tuần',
        date: '2026-12-21',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:30',
        location: 'Phòng họp A',
        notes: 'Chuẩn bị slide',
        folderId: childFolder.id,
        clientRequestId: eventReqId,
      }),
    });
    assert.equal(createEvent.status, 201);
    const createdEvent = createEvent.json?.data as Record<string, unknown>;
    assert.equal(createdEvent.date, '2026-12-21');
    assert.equal(createdEvent.status, 'scheduled');
    assert.equal(createdEvent.folderId, childFolder.id);

    // Reject non-existent folderId on event creation
    const badEventFolder = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp sai hồ sơ',
        date: '2026-12-21',
        isAllDay: true,
        startTime: null,
        endTime: null,
        location: '',
        notes: '',
        folderId: crypto.randomUUID(),
      }),
    });
    assert.equal(badEventFolder.status, 400);

    // Idempotent replay
    const replayEvent = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp giao ban tuần',
        date: '2026-12-21',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:30',
        location: 'Phòng họp A',
        notes: 'Chuẩn bị slide',
        folderId: childFolder.id,
        clientRequestId: eventReqId,
      }),
    });
    assert.equal(replayEvent.status, 200);
    assert.equal((replayEvent.json?.data as Record<string, unknown>).id, createdEvent.id);
    assert.equal(mockPool.events.size, 1);

    // Scheduled event allows editing time -> all-day (forces startTime/endTime null) + transitioning to completed
    const patchAllDay = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(createdEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Sự kiện cả ngày',
        date: '2026-12-22',
        isAllDay: true,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Trực tuyến',
        notes: '',
        status: 'scheduled',
        folderId: rootFolder.id,
      }),
    });
    assert.equal(patchAllDay.status, 200);
    const updatedEvent = patchAllDay.json?.data as Record<string, unknown>;
    assert.equal(updatedEvent.isAllDay, true);
    assert.equal(updatedEvent.startTime, null);
    assert.equal(updatedEvent.endTime, null);
    assert.equal(updatedEvent.status, 'scheduled');
    assert.equal(updatedEvent.folderId, rootFolder.id);

    // Transition scheduled -> completed preserves time unchanged
    const completeEvent = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(createdEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Sự kiện cả ngày',
        date: '2026-12-22',
        isAllDay: true,
        startTime: null,
        endTime: null,
        location: 'Trực tuyến',
        notes: '',
        status: 'completed',
        folderId: rootFolder.id,
      }),
    });
    assert.equal(completeEvent.status, 200);
    assert.equal((completeEvent.json?.data as Record<string, unknown>).status, 'completed');

    // Completed event MUST REJECT any schedule time change (400)
    const editCompletedTime = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(createdEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Sự kiện cả ngày',
        date: '2026-12-23',
        isAllDay: true,
        startTime: null,
        endTime: null,
        location: 'Trực tuyến',
        notes: '',
        status: 'completed',
        folderId: rootFolder.id,
      }),
    });
    assert.equal(editCompletedTime.status, 400);

    // Completed event allows editing non-time fields (notes/location) while keeping time unchanged
    const editCompletedNotes = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(createdEvent.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Sự kiện cả ngày',
        date: '2026-12-22',
        isAllDay: true,
        startTime: null,
        endTime: null,
        location: 'Trực tuyến',
        notes: 'Đã ghi nhận biên bản',
        status: 'completed',
        folderId: rootFolder.id,
      }),
    });
    assert.equal(editCompletedNotes.status, 200);
    assert.equal(
      (editCompletedNotes.json?.data as Record<string, unknown>).notes,
      'Đã ghi nhận biên bản',
    );

    // 7. No DELETE endpoints exist (AC03)
    for (const delPath of [
      `/api/folders/${String(rootFolder.id)}`,
      `/api/tasks/${String(task.id)}`,
      `/api/events/${String(createdEvent.id)}`,
    ]) {
      const delRes = await sendHttp(port, {
        method: 'DELETE',
        path: delPath,
        headers: csrfHeaders(cookie),
      });
      assert.equal(delRes.status, 404, `DELETE ${delPath} must return 404`);
      assert.equal(delRes.headers['cache-control'], 'no-store');
    }

    // 8. Full dashboard snapshot returns all persisted records (AC04)
    const fullSnap = await sendHttp(port, {
      method: 'GET',
      path: '/api/dashboard',
      headers: { 'x-forwarded-proto': 'https', cookie },
    });
    assert.equal(fullSnap.status, 200);
    const snapData = fullSnap.json?.data as {
      folders: unknown[];
      tasks: unknown[];
      events: unknown[];
      serverToday: string;
    };
    assert.equal(snapData.folders.length, 2);
    assert.equal(snapData.tasks.length, 1);
    assert.equal(snapData.events.length, 1);
    assert.equal(snapData.serverToday, '2026-12-19');

    // 9. Safe 503 on DB outage & 413 on >64 KiB payload (AC10)
    const oversized = await sendHttp(port, {
      method: 'POST',
      path: '/api/tasks',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Quá lớn',
        dueDate: null,
        priority: 'normal',
        folderId: null,
        notes: 'x'.repeat(70_000),
      }),
    });
    assert.equal(oversized.status, 413);

    mockPool.failAllQueries = true;
    const dbDown = await sendHttp(port, {
      method: 'GET',
      path: '/api/dashboard',
      headers: { 'x-forwarded-proto': 'https', cookie },
    });
    assert.equal(dbDown.status, 503);
    assert.ok(!JSON.stringify(dbDown.json).includes('Simulated PostgreSQL'));
    mockPool.failAllQueries = false;

    // 10. F07.2 Folder Lifecycle, Event Cancel/Restore & Journal Rollback
    const badRecurringYear = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Thường xuyên sai năm',
        parentId: null,
        folderType: 'recurring',
        businessYear: 2026,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(badRecurringYear.status, 400);

    const thematicRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Chuyên đề Tổng kết 2026',
        parentId: null,
        folderType: 'thematic',
        businessYear: 2026,
        dueDate: '2026-12-30',
        notes: '',
      }),
    });
    assert.equal(thematicRes.status, 201);
    const thematicFolder = thematicRes.json?.data as Record<string, unknown>;
    assert.equal(thematicFolder.folderType, 'thematic');
    assert.equal(thematicFolder.businessYear, 2026);
    assert.equal(thematicFolder.status, 'active');

    // Child under thematic cannot be recurring
    const badChildType = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Con sai loại',
        parentId: thematicFolder.id,
        folderType: 'recurring',
        businessYear: null,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(badChildType.status, 400);

    // Event in thematic folder blocks completion until completed/cancelled
    const themedEvReqId = crypto.randomUUID();
    const themedEvRes = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        folderId: thematicFolder.id,
        clientRequestId: themedEvReqId,
      }),
    });
    assert.equal(themedEvRes.status, 201);
    const themedEv = themedEvRes.json?.data as Record<string, unknown>;
    assert.equal(themedEv.businessYear, 2026);

    const blockedClose = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicFolder.id)}/complete`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(blockedClose.status, 409);
    assert.equal(blockedClose.json?.code, 'FOLDER_HAS_OPEN_ITEMS');
    assert.equal(
      (blockedClose.json?.details as Record<string, number>).scheduledEventsCount,
      1,
    );

    // Cancel event (R09) -> allows closing thematic folder
    const cancelEv = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(themedEv.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        status: 'cancelled',
        folderId: thematicFolder.id,
        businessYear: 2026,
      }),
    });
    assert.equal(cancelEv.status, 200);
    assert.equal((cancelEv.json?.data as Record<string, unknown>).status, 'cancelled');
    assert.ok((cancelEv.json?.data as Record<string, unknown>).cancelledAt);

    // Direct cancelled -> completed MUST be blocked (409 EVENT_CANCELLED)
    const badJump = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(themedEv.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        status: 'completed',
        folderId: thematicFolder.id,
        businessYear: 2026,
      }),
    });
    assert.equal(badJump.status, 409);
    assert.equal(badJump.json?.code, 'EVENT_CANCELLED');

    // Now close thematic folder -> 200 OK
    const closedOk = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicFolder.id)}/complete`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(closedOk.status, 200);
    assert.equal((closedOk.json?.data as Record<string, unknown>).status, 'completed');

    // Replay same POST /api/events with same clientRequestId & payload STILL returns 200 even after folder closed (§5)
    const replayAfterClose = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        folderId: thematicFolder.id,
        clientRequestId: themedEvReqId,
      }),
    });
    assert.equal(replayAfterClose.status, 200);
    assert.equal((replayAfterClose.json?.data as Record<string, unknown>).id, themedEv.id);

    // Replay with DIFFERENT payload returns 409 IDEMPOTENCY_CONFLICT (§5)
    const conflictReplay = await sendHttp(port, {
      method: 'POST',
      path: '/api/events',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Tên khác',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        folderId: thematicFolder.id,
        clientRequestId: themedEvReqId,
      }),
    });
    assert.equal(conflictReplay.status, 409);
    assert.equal(conflictReplay.json?.code, 'IDEMPOTENCY_CONFLICT');

    // Restoring event in closed folder MUST be blocked (409 FOLDER_COMPLETED)
    const blockedRestore = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(themedEv.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        status: 'scheduled',
        folderId: thematicFolder.id,
        businessYear: 2026,
      }),
    });
    assert.equal(blockedRestore.status, 409);
    assert.equal(blockedRestore.json?.code, 'FOLDER_COMPLETED');

    // Reopen folder -> then restore event succeeds
    const reopenOk = await sendHttp(port, {
      method: 'POST',
      path: `/api/folders/${String(thematicFolder.id)}/reopen`,
      headers: csrfHeaders(cookie),
    });
    assert.equal(reopenOk.status, 200);
    assert.equal((reopenOk.json?.data as Record<string, unknown>).status, 'active');

    const restoreOk = await sendHttp(port, {
      method: 'PATCH',
      path: `/api/events/${String(themedEv.id)}`,
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        title: 'Họp chuyên đề 2026',
        date: '2026-12-25',
        isAllDay: false,
        startTime: '09:00',
        endTime: '10:00',
        location: 'Phòng B',
        notes: '',
        status: 'scheduled',
        folderId: thematicFolder.id,
        businessYear: 2026,
      }),
    });
    assert.equal(restoreOk.status, 200);
    assert.equal((restoreOk.json?.data as Record<string, unknown>).status, 'scheduled');
    assert.equal((restoreOk.json?.data as Record<string, unknown>).cancelledAt, null);

    // Journal insert failure MUST rollback business write atomically (APP-01)
    const foldersBeforeFail = mockPool.folders.size;
    mockPool.failNextLifecycleInsert = true;
    const failedJournalWrite = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Phải rollback khi lỗi nhật ký',
        parentId: null,
        folderType: 'recurring',
        businessYear: null,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(failedJournalWrite.status, 503);
    assert.equal(mockPool.folders.size, foldersBeforeFail);

    // 11. In-transaction session revocation rolls back write & returns 401 + Max-Age=0 (AC09)
    const foldersBeforeRevoke = mockPool.folders.size;
    mockPool.revokeSessionOnNextWriteTxCheck = true;
    const revokedWrite = await sendHttp(port, {
      method: 'POST',
      path: '/api/folders',
      headers: csrfHeaders(cookie),
      body: JSON.stringify({
        name: 'Không được phép ghi',
        parentId: null,
        dueDate: null,
        notes: '',
      }),
    });
    assert.equal(revokedWrite.status, 401);
    assert.ok(revokedWrite.headers['set-cookie']?.[0]?.includes('Max-Age=0'));
    assert.equal(mockPool.folders.size, foldersBeforeRevoke, 'Revoked session write MUST roll back');

    console.log(
      JSON.stringify(
        {
          status: 'ALL_BUSINESS_API_TESTS_PASSED',
          verified: [
            'AC02_AUTH_AND_CSRF',
            'AC03_NO_DELETE_AND_STRICT_ALLOWLIST',
            'AC04_DASHBOARD_READ_ONLY_SNAPSHOT',
            'AC05_FOLDERS_2_LEVEL_AND_IMMUTABLE_PARENT',
            'AC06_TASKS_CRUD_TOGGLE_AND_VN_TODAY',
            'AC07_EVENTS_CONTRACT_AND_DATE_MAPPING',
            'AC08_POST_IDEMPOTENCY_CLIENT_REQUEST_ID',
            'AC09_IN_TX_SESSION_REVOCATION_ROLLBACK',
            'AC10_SAFE_503_AND_64KB_LIMIT',
            'F07_2_FOLDER_LIFECYCLE_EVENT_CANCEL_AND_JOURNAL_ATOMICITY',
          ],
        },
        null,
        2,
      ),
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

main().catch((err) => {
  console.error('[business:test] FAILED:', err);
  process.exit(1);
});
