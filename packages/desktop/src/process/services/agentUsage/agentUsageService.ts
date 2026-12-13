/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import type { AgentUsageSnapshot } from '@/common/types/agent/agentUsage';
import { mapBackendToCodexBarProvider, parseCodexBarUsageJson } from './parseCodexBarUsage';

const execFileAsync = promisify(execFile);

const USAGE_CACHE_TTL_MS = 60_000;
const CODEXBAR_TIMEOUT_MS = 8_000;
const CODEXBAR_MAX_BUFFER = 1024 * 1024;

const cache = new Map<string, AgentUsageSnapshot>();
const inFlight = new Map<string, Promise<AgentUsageSnapshot | null>>();

function buildAugmentedPath(): string {
  const home = homedir();
  const extraPaths = [
    '/opt/homebrew/bin',
    '/usr/local/bin',
    join(home, '.local', 'bin'),
    join(home, '.cargo', 'bin'),
    '/usr/bin',
    '/bin',
  ];
  const current = process.env.PATH ? process.env.PATH.split(':') : [];
  const merged = Array.from(new Set([...extraPaths, ...current].filter(Boolean)));
  return merged.join(':');
}

function resolveCodexBarBinary(): string | null {
  const candidates = ['/opt/homebrew/bin/codexbar', '/usr/local/bin/codexbar', 'codexbar'];
  for (const candidate of candidates) {
    if (candidate.startsWith('/') && existsSync(candidate)) {
      return candidate;
    }
  }
  return 'codexbar';
}

async function fetchBackendUsage(backend: string): Promise<AgentUsageSnapshot | null> {
  const spec = mapBackendToCodexBarProvider(backend);
  if (!spec) {
    return null;
  }

  const binary = resolveCodexBarBinary();
  if (!binary) {
    return null;
  }

  try {
    const { stdout } = await execFileAsync(binary, spec.args, {
      timeout: CODEXBAR_TIMEOUT_MS,
      maxBuffer: CODEXBAR_MAX_BUFFER,
      env: {
        ...process.env,
        PATH: buildAugmentedPath(),
      },
    });
    const snapshot = parseCodexBarUsageJson(backend, spec.provider, stdout);
    cache.set(backend, snapshot);
    return snapshot;
  } catch (error) {
    const execError = error as { code?: string; stdout?: string; message?: string };
    if (execError.code === 'ENOENT') {
      return null;
    }
    if (typeof execError.stdout === 'string' && execError.stdout.trim().startsWith('[')) {
      const snapshot = parseCodexBarUsageJson(backend, spec.provider, execError.stdout);
      cache.set(backend, snapshot);
      return snapshot;
    }
    const unavailable: AgentUsageSnapshot = {
      backend,
      provider: spec.provider,
      available: false,
      pools: [],
      updatedAt: Date.now(),
      error: execError.message || 'Failed to read usage',
    };
    cache.set(backend, unavailable);
    return unavailable;
  }
}

/**
 * Fetch 5h / weekly quota snapshot for a single agent backend with 60s TTL caching.
 */
export async function getAgentUsage(backend: string, forceRefresh = false): Promise<AgentUsageSnapshot | null> {
  const normalized = backend.trim().toLowerCase();
  if (!normalized || !mapBackendToCodexBarProvider(normalized)) {
    return null;
  }

  const now = Date.now();
  if (!forceRefresh) {
    const cached = cache.get(normalized);
    if (cached && now - cached.updatedAt < USAGE_CACHE_TTL_MS) {
      return cached;
    }
  }

  const existing = inFlight.get(normalized);
  if (existing) {
    return existing;
  }

  const task = fetchBackendUsage(normalized).finally(() => {
    inFlight.delete(normalized);
  });
  inFlight.set(normalized, task);
  return task;
}

/**
 * Fetch 5h / weekly quota snapshots for multiple agent backends in parallel.
 */
export async function getAllAgentUsage(
  backends: string[],
  forceRefresh = false
): Promise<Record<string, AgentUsageSnapshot | null>> {
  const unique = Array.from(new Set(backends.map((b) => b.trim().toLowerCase()).filter(Boolean)));
  const entries = await Promise.all(
    unique.map(async (backend) => [backend, await getAgentUsage(backend, forceRefresh)] as const)
  );
  return Object.fromEntries(entries);
}
