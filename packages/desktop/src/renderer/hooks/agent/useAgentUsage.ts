/**
 * @license
 * Copyright 2025 AionUi (aionui.com)
 * SPDX-License-Identifier: Apache-2.0
 */

import { ipcBridge } from '@/common';
import type { AgentUsageSnapshot } from '@/common/types/agent/agentUsage';
import { useCallback, useEffect, useRef } from 'react';
import useSWR from 'swr';

const SUPPORTED_USAGE_BACKENDS = new Set(['codex', 'antigravity', 'claude', 'gemini']);

function normalizeUsageBackend(backend?: string): string | null {
  if (!backend) {
    return null;
  }
  const normalized = backend.trim().toLowerCase();
  return SUPPORTED_USAGE_BACKENDS.has(normalized) ? normalized : null;
}

export type UseAgentUsageResult = {
  usage: AgentUsageSnapshot | null;
  isLoading: boolean;
  refresh: () => Promise<void>;
};

/**
 * Subscribe to 5h / weekly quota data for a specific agent backend.
 * Refreshes every 60s and shortly after an ACP conversation turn completes.
 */
export function useAgentUsage(backend?: string, conversationId?: string): UseAgentUsageResult {
  const normalizedBackend = normalizeUsageBackend(backend);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data, isLoading, mutate } = useSWR<AgentUsageSnapshot | null>(
    normalizedBackend ? ['agent-usage', normalizedBackend] : null,
    async ([, targetBackend]: [string, string]) => {
      try {
        return await ipcBridge.agentUsage.getUsage.invoke({ backend: targetBackend });
      } catch {
        return null;
      }
    },
    {
      refreshInterval: 60_000,
      revalidateOnFocus: true,
      dedupingInterval: 15_000,
      shouldRetryOnError: false,
    }
  );

  const refresh = useCallback(async () => {
    if (!normalizedBackend) {
      return;
    }
    try {
      const fresh = await ipcBridge.agentUsage.getUsage.invoke({
        backend: normalizedBackend,
        forceRefresh: true,
      });
      await mutate(fresh, { revalidate: false });
    } catch {
      // Ignore refresh failures in environments without desktop IPC (e.g. WebUI).
    }
  }, [normalizedBackend, mutate]);

  useEffect(() => {
    if (!normalizedBackend || !conversationId) {
      return;
    }

    const unsubscribe = ipcBridge.acpConversation.responseStream.on((message) => {
      if (message.conversation_id !== conversationId || message.type !== 'finish') {
        return;
      }
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        void refresh();
      }, 2_000);
    });

    return () => {
      unsubscribe();
      if (refreshTimerRef.current) {
        clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [normalizedBackend, conversationId, refresh]);

  return {
    usage: data ?? null,
    isLoading,
    refresh,
  };
}
