/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import type { AgentUsagePool, AgentUsageSnapshot, AgentUsageWindow } from '@/common/types/agent/agentUsage';

export type CodexBarProviderSpec = {
  provider: string;
  args: string[];
};

type RawRateWindow = {
  usedPercent?: unknown;
  windowMinutes?: unknown;
  resetsAt?: unknown;
  resetDescription?: unknown;
};

type RawExtraRateWindow = {
  id?: unknown;
  title?: unknown;
  window?: RawRateWindow;
};

type RawCodexBarEntry = {
  provider?: unknown;
  source?: unknown;
  error?: { message?: unknown } | unknown;
  usage?: {
    accountEmail?: unknown;
    loginMethod?: unknown;
    identity?: {
      accountEmail?: unknown;
      loginMethod?: unknown;
    };
    primary?: RawRateWindow;
    secondary?: RawRateWindow;
    extraRateWindows?: RawExtraRateWindow[];
  };
};

const FIVE_HOUR_MAX_MINUTES = 480;
const WEEKLY_MIN_MINUTES = 1440;

/**
 * Map an AionUi agent backend identifier to the corresponding CodexBar CLI provider and flags.
 */
export function mapBackendToCodexBarProvider(backend: string): CodexBarProviderSpec | null {
  switch (backend.trim().toLowerCase()) {
    case 'codex':
      return {
        provider: 'codex',
        args: ['usage', '--format', 'json', '--provider', 'codex', '--source', 'oauth', '--web-timeout', '5'],
      };
    case 'antigravity':
      return {
        provider: 'antigravity',
        args: ['usage', '--format', 'json', '--provider', 'antigravity', '--web-timeout', '5'],
      };
    case 'claude':
      return {
        provider: 'claude',
        args: ['usage', '--format', 'json', '--provider', 'claude', '--source', 'oauth', '--web-timeout', '5'],
      };
    case 'gemini':
      return {
        provider: 'gemini',
        args: ['usage', '--format', 'json', '--provider', 'gemini', '--web-timeout', '5'],
      };
    default:
      return null;
  }
}

function clampPercent(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }
  return Math.max(0, Math.min(100, value));
}

function asNonEmptyString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseWindow(id: string, raw: RawRateWindow | undefined, label?: string): AgentUsageWindow | undefined {
  if (!raw || typeof raw !== 'object') {
    return undefined;
  }
  const usedPercent = clampPercent(raw.usedPercent);
  if (usedPercent === null) {
    return undefined;
  }
  const windowMinutes =
    typeof raw.windowMinutes === 'number' && Number.isFinite(raw.windowMinutes) ? raw.windowMinutes : 0;

  return {
    id,
    label,
    windowMinutes,
    usedPercent,
    resetsAt: asNonEmptyString(raw.resetsAt),
    resetDescription: asNonEmptyString(raw.resetDescription),
  };
}

function parseAntigravityPools(extraRateWindows: RawExtraRateWindow[]): AgentUsagePool[] {
  const findWindow = (id: string): AgentUsageWindow | undefined => {
    const match = extraRateWindows.find((item) => item.id === id);
    if (!match) {
      return undefined;
    }
    return parseWindow(id, match.window, asNonEmptyString(match.title));
  };

  const pools: AgentUsagePool[] = [];

  const gemini5h = findWindow('antigravity-quota-summary-gemini-5h');
  const geminiWeekly = findWindow('antigravity-quota-summary-gemini-weekly');
  if (gemini5h || geminiWeekly) {
    pools.push({
      id: 'gemini',
      labelKey: 'gemini',
      session5h: gemini5h,
      weekly: geminiWeekly,
    });
  }

  const thirdParty5h = findWindow('antigravity-quota-summary-3p-5h');
  const thirdPartyWeekly = findWindow('antigravity-quota-summary-3p-weekly');
  if (thirdParty5h || thirdPartyWeekly) {
    pools.push({
      id: '3p',
      labelKey: 'thirdParty',
      session5h: thirdParty5h,
      weekly: thirdPartyWeekly,
    });
  }

  return pools;
}

function parseStandardPool(primary?: RawRateWindow, secondary?: RawRateWindow): AgentUsagePool[] {
  const candidates = [parseWindow('primary', primary), parseWindow('secondary', secondary)].filter(
    (win): win is AgentUsageWindow => Boolean(win)
  );

  if (candidates.length === 0) {
    return [];
  }

  let session5h: AgentUsageWindow | undefined;
  let weekly: AgentUsageWindow | undefined;

  for (const win of candidates) {
    if (win.windowMinutes > 0 && win.windowMinutes <= FIVE_HOUR_MAX_MINUTES && !session5h) {
      session5h = win;
    } else if (win.windowMinutes >= WEEKLY_MIN_MINUTES && !weekly) {
      weekly = win;
    }
  }

  if (!session5h && !weekly) {
    session5h = candidates[0];
    weekly = candidates[1];
  } else {
    if (!session5h) {
      const remaining = candidates.find((win) => win !== weekly);
      if (remaining && remaining.windowMinutes <= FIVE_HOUR_MAX_MINUTES) {
        session5h = remaining;
      }
    }
    if (!weekly) {
      const remaining = candidates.find((win) => win !== session5h);
      if (remaining && (remaining.windowMinutes === 0 || remaining.windowMinutes >= WEEKLY_MIN_MINUTES)) {
        weekly = remaining;
      }
    }
  }

  if (!session5h && !weekly) {
    return [];
  }

  return [
    {
      id: 'default',
      labelKey: 'default',
      session5h,
      weekly,
    },
  ];
}

/**
 * Parse raw JSON stdout from `codexbar usage --format json` into a normalized usage snapshot.
 */
export function parseCodexBarUsageJson(
  backend: string,
  provider: string,
  rawJson: string,
  nowMs = Date.now()
): AgentUsageSnapshot {
  const emptySnapshot = (error?: string): AgentUsageSnapshot => ({
    backend,
    provider,
    available: false,
    pools: [],
    updatedAt: nowMs,
    error,
  });

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return emptySnapshot('Invalid codexbar JSON output');
  }

  const entries: RawCodexBarEntry[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object'
      ? [parsed as RawCodexBarEntry]
      : [];

  const entry =
    entries.find((item) => asNonEmptyString(item.provider)?.toLowerCase() === provider.toLowerCase()) ?? entries[0];

  if (!entry) {
    return emptySnapshot('No provider entry returned');
  }

  if (entry.error && typeof entry.error === 'object') {
    const message = asNonEmptyString((entry.error as { message?: unknown }).message) ?? 'Provider error';
    return emptySnapshot(message);
  }

  const usage = entry.usage;
  if (!usage || typeof usage !== 'object') {
    return emptySnapshot('No usage payload returned');
  }

  const extraWindows = Array.isArray(usage.extraRateWindows) ? usage.extraRateWindows : [];
  const pools =
    provider.toLowerCase() === 'antigravity' && extraWindows.length > 0
      ? parseAntigravityPools(extraWindows)
      : parseStandardPool(usage.primary, usage.secondary);

  const available = pools.some((pool) => Boolean(pool.session5h || pool.weekly));

  return {
    backend,
    provider,
    available,
    source: asNonEmptyString(entry.source),
    accountEmail: asNonEmptyString(usage.accountEmail) ?? asNonEmptyString(usage.identity?.accountEmail),
    plan: asNonEmptyString(usage.loginMethod) ?? asNonEmptyString(usage.identity?.loginMethod),
    pools,
    updatedAt: nowMs,
  };
}
