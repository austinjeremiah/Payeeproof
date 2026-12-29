'use client';
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { demoQuery } from '@/hooks/queries';
import { apiFile } from '@/lib/api';

/** A PDF of the current demo run, as if the user had picked it. */
export const fetchSample = async (name: string) =>
  new File([await apiFile(`/demo/samples/${encodeURIComponent(name)}`)], name, { type: 'application/pdf' });

/** Loads the current run's clean invoice, for the "Use a sample invoice" buttons. */
export function useSample() {
  const qc = useQueryClient();
  return useCallback(async () => fetchSample((await qc.fetchQuery(demoQuery)).cleanFile), [qc]);
}
