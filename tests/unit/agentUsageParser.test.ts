/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { getRemainingPercent, selectAgentUsagePool } from '@/common/types/agent/agentUsage';
import { mapBackendToCodexBarProvider, parseCodexBarUsageJson } from '@/process/services/agentUsage/parseCodexBarUsage';

describe('mapBackendToCodexBarProvider', () => {
  it('maps supported backends with expected CLI arguments', () => {
    expect(mapBackendToCodexBarProvider('codex')).toEqual({
      provider: 'codex',
      args: ['usage', '--format', 'json', '--provider', 'codex', '--source', 'oauth', '--web-timeout', '5'],
    });
    expect(mapBackendToCodexBarProvider('Antigravity')).toEqual({
      provider: 'antigravity',
      args: ['usage', '--format', 'json', '--provider', 'antigravity', '--web-timeout', '5'],
    });
    expect(mapBackendToCodexBarProvider('claude')).toEqual({
      provider: 'claude',
      args: ['usage', '--format', 'json', '--provider', 'claude', '--source', 'oauth', '--web-timeout', '5'],
    });
    expect(mapBackendToCodexBarProvider('gemini')).toEqual({
      provider: 'gemini',
      args: ['usage', '--format', 'json', '--provider', 'gemini', '--web-timeout', '5'],
    });
  });

  it('returns null for unsupported backends', () => {
    expect(mapBackendToCodexBarProvider('deepseek-harness')).toBeNull();
    expect(mapBackendToCodexBarProvider('')).toBeNull();
  });
});

describe('parseCodexBarUsageJson', () => {
  it('parses Codex 5h and weekly rate windows with identity metadata', () => {
    const raw = JSON.stringify([
      {
        provider: 'codex',
        source: 'oauth',
        usage: {
          accountEmail: 'user@example.com',
          loginMethod: 'plus',
          primary: {
            usedPercent: 100,
            windowMinutes: 300,
            resetsAt: '2026-12-13T19:58:04Z',
          },
          secondary: {
            usedPercent: 35,
            windowMinutes: 10080,
            resetsAt: '2026-12-19T09:20:30Z',
          },
        },
      },
    ]);

    const snapshot = parseCodexBarUsageJson('codex', 'codex', raw, 1700000000000);

    expect(snapshot).toEqual({
      backend: 'codex',
      provider: 'codex',
      available: true,
      source: 'oauth',
      accountEmail: 'user@example.com',
      plan: 'plus',
      updatedAt: 1700000000000,
      pools: [
        {
          id: 'default',
          labelKey: 'default',
          session5h: {
            id: 'primary',
            label: undefined,
            windowMinutes: 300,
            usedPercent: 100,
            resetsAt: '2026-12-13T19:58:04Z',
            resetDescription: undefined,
          },
          weekly: {
            id: 'secondary',
            label: undefined,
            windowMinutes: 10080,
            usedPercent: 35,
            resetsAt: '2026-12-19T09:20:30Z',
            resetDescription: undefined,
          },
        },
      ],
    });
  });

  it('parses Antigravity Gemini and 3p quota pools from extraRateWindows', () => {
    const raw = JSON.stringify([
      {
        provider: 'antigravity',
        source: 'cli',
        usage: {
          extraRateWindows: [
            {
              id: 'antigravity-quota-summary-gemini-5h',
              title: 'Gemini 5-hour',
              window: {
                usedPercent: 37.02,
                windowMinutes: 300,
                resetsAt: '2026-12-13T21:00:00Z',
              },
            },
            {
              id: 'antigravity-quota-summary-gemini-weekly',
              title: 'Gemini weekly',
              window: {
                usedPercent: 86.34,
                windowMinutes: 10080,
                resetsAt: '2026-12-18T00:00:00Z',
              },
            },
            {
              id: 'antigravity-quota-summary-3p-5h',
              title: 'Claude/GPT 5-hour',
              window: {
                usedPercent: 0,
                windowMinutes: 300,
              },
            },
            {
              id: 'antigravity-quota-summary-3p-weekly',
              title: 'Claude/GPT weekly',
              window: {
                usedPercent: 60.09,
                windowMinutes: 10080,
                resetsAt: '2026-12-18T00:00:00Z',
              },
            },
          ],
        },
      },
    ]);

    const snapshot = parseCodexBarUsageJson('antigravity', 'antigravity', raw, 1700000000001);

    expect(snapshot.available).toBe(true);
    expect(snapshot.pools).toHaveLength(2);
    expect(snapshot.pools[0]).toMatchObject({
      id: 'gemini',
      labelKey: 'gemini',
      session5h: { usedPercent: 37.02, windowMinutes: 300 },
      weekly: { usedPercent: 86.34, windowMinutes: 10080 },
    });
    expect(snapshot.pools[1]).toMatchObject({
      id: '3p',
      labelKey: 'thirdParty',
      session5h: { usedPercent: 0, windowMinutes: 300 },
      weekly: { usedPercent: 60.09, windowMinutes: 10080 },
    });

    expect(selectAgentUsagePool(snapshot, 'claude-sonnet-4-5')?.id).toBe('3p');
    expect(selectAgentUsagePool(snapshot, 'gpt-5')?.id).toBe('3p');
    expect(selectAgentUsagePool(snapshot, 'gemini-2.5-pro')?.id).toBe('gemini');
    expect(selectAgentUsagePool(snapshot)?.id).toBe('gemini');
  });

  it('returns unavailable snapshot with error when provider reports an error object', () => {
    const raw = JSON.stringify([
      {
        error: {
          code: 1,
          kind: 'provider',
          message: 'Claude OAuth credentials not found. Run `claude` to authenticate.',
        },
        provider: 'claude',
        source: 'oauth',
      },
    ]);

    const snapshot = parseCodexBarUsageJson('claude', 'claude', raw, 1700000000002);

    expect(snapshot).toEqual({
      backend: 'claude',
      provider: 'claude',
      available: false,
      pools: [],
      updatedAt: 1700000000002,
      error: 'Claude OAuth credentials not found. Run `claude` to authenticate.',
    });
  });

  it('handles malformed JSON gracefully without throwing', () => {
    const snapshot = parseCodexBarUsageJson('codex', 'codex', 'not valid json', 1700000000003);

    expect(snapshot).toEqual({
      backend: 'codex',
      provider: 'codex',
      available: false,
      pools: [],
      updatedAt: 1700000000003,
      error: 'Invalid codexbar JSON output',
    });
  });
});

describe('getRemainingPercent', () => {
  it('converts used percentages into clamped remaining percentages', () => {
    expect(getRemainingPercent(0)).toBe(100);
    expect(getRemainingPercent(37.02)).toBeCloseTo(62.98);
    expect(getRemainingPercent(100)).toBe(0);
    expect(getRemainingPercent(-5)).toBe(100);
    expect(getRemainingPercent(120)).toBe(0);
    expect(getRemainingPercent(Number.NaN)).toBe(0);
  });
});
