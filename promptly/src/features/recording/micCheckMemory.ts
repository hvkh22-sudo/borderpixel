/**
 * The last mic-check result for each kind of input (built-in, Bluetooth, wired,
 * USB, other), kept in the kv store so the setup screen can show it on the next
 * visit. Only the input kind is stored, never the device name (which often
 * contains the owner's name). Pure; malformed stored data is dropped, never thrown.
 */
import type { MicInputKind, MicVerdict } from './micCheck';

export const MIC_MEMORY_KEY = 'micCheck.lastByInput.v1';

export interface MicResult {
  verdict: MicVerdict;
  /** Epoch ms of the check. */
  at: number;
}

export interface MicMemory {
  version: 1;
  byInput: Partial<Record<MicInputKind, MicResult>>;
}

export const EMPTY_MIC_MEMORY: MicMemory = { version: 1, byInput: {} };

const KINDS: readonly MicInputKind[] = ['builtIn', 'bluetooth', 'wired', 'usb', 'other'];
const VERDICTS: readonly MicVerdict[] = ['good', 'quiet', 'clipping', 'silent'];

export function rememberMicResult(memory: MicMemory, input: MicInputKind, verdict: MicVerdict, at: number): MicMemory {
  return { version: 1, byInput: { ...memory.byInput, [input]: { verdict, at } } };
}

export function micResultsByRecency(memory: MicMemory): ({ input: MicInputKind } & MicResult)[] {
  return KINDS.flatMap((input) => {
    const r = memory.byInput[input];
    return r ? [{ input, ...r }] : [];
  }).sort((a, b) => b.at - a.at);
}

export function latestMicResult(memory: MicMemory): ({ input: MicInputKind } & MicResult) | null {
  return micResultsByRecency(memory)[0] ?? null;
}

export function parseMicMemory(raw: unknown): MicMemory {
  if (!raw || typeof raw !== 'object') return EMPTY_MIC_MEMORY;
  const byInput = (raw as { byInput?: unknown }).byInput;
  if (!byInput || typeof byInput !== 'object' || Array.isArray(byInput)) return EMPTY_MIC_MEMORY;
  const out: MicMemory['byInput'] = {};
  for (const kind of KINDS) {
    const r = (byInput as Record<string, unknown>)[kind];
    if (!r || typeof r !== 'object') continue;
    const { verdict, at } = r as { verdict?: unknown; at?: unknown };
    if (typeof verdict === 'string' && (VERDICTS as readonly string[]).includes(verdict) && typeof at === 'number' && Number.isFinite(at)) {
      out[kind] = { verdict: verdict as MicVerdict, at };
    }
  }
  return { version: 1, byInput: out };
}
