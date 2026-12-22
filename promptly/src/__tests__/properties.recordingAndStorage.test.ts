/**
 * @jest-environment node
 */
/* Randomized (property-based) tests for the recording state machine and the local database.
 * Each property must hold for any sequence of events or operations. A failure prints the smallest
 * sequence that breaks it; fix the code, then keep that sequence as a plain example test. */
import fc from "fast-check";

import {
  INITIAL_RECORDING_STATE,
  isBusy,
  recordingReducer,
  type RecordingErrorCode,
  type RecordingEvent,
  type RecordingState,
} from "../features/recording/recordingMachine";
import { migrate } from "../storage/migrations";
import {
  RecordingRepository,
  ScriptRepository,
  TAKE_NOTE_MAX,
} from "../storage/repositories";
import { createTestDb } from "../storage/__tests__/nodeSqlite";

const RUNS = { numRuns: 300 };

const ERRORS: RecordingErrorCode[] = [
  "permission_denied",
  "camera_unavailable",
  "microphone_unavailable",
  "low_storage",
  "write_failed",
  "interrupted",
  "unknown",
];

const eventArb: fc.Arbitrary<RecordingEvent> = fc.oneof(
  fc.constant<RecordingEvent>({ type: "PREPARE" }),
  fc.constant<RecordingEvent>({ type: "CAMERA_READY" }),
  fc.constant<RecordingEvent>({ type: "START_COUNTDOWN" }),
  fc.constant<RecordingEvent>({ type: "CANCEL_COUNTDOWN" }),
  fc.constant<RecordingEvent>({ type: "START_REQUESTED" }),
  fc.constant<RecordingEvent>({ type: "START_ABORTED" }),
  fc.constant<RecordingEvent>({ type: "STOP_ABORTED" }),
  fc
    .integer({ min: 0, max: 1e7 })
    .map<RecordingEvent>((at) => ({ type: "RECORDING_STARTED", at })),
  fc.constant<RecordingEvent>({ type: "STOP" }),
  fc
    .record({
      n: fc.integer({ min: 0, max: 99 }),
      at: fc.integer({ min: 0, max: 1e7 }),
    })
    .map<RecordingEvent>(({ n, at }) => ({
      type: "RECORDING_FINISHED",
      filePath: `file:///take_${n}.mp4`,
      at,
    })),
  fc.constant<RecordingEvent>({ type: "FINALIZED" }),
  fc
    .record({
      error: fc.constantFrom(...ERRORS),
      partial: fc.option(fc.constant("file:///partial.mp4"), {
        nil: undefined,
      }),
    })
    .map<RecordingEvent>(({ error, partial }) => ({
      type: "FAILED",
      error,
      partialFilePath: partial,
    })),
  fc.constant<RecordingEvent>({ type: "RETRY" }),
  fc.constant<RecordingEvent>({ type: "DISCARD" }),
);

const FAILURES = new Set(["recoverableFailure", "unrecoverableFailure"]);

describe("recording state machine (properties)", () => {
  it("never throws, and the take id only grows by one when a recording starts", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 60 }), (events) => {
        let s: RecordingState = INITIAL_RECORDING_STATE;
        for (const e of events) {
          const next = recordingReducer(s, e);
          const started =
            e.type === "RECORDING_STARTED" &&
            next.status === "recording" &&
            s.status !== "recording";
          expect(next.takeId).toBe(started ? s.takeId + 1 : s.takeId);
          expect(next.durationMs).toBeGreaterThanOrEqual(0);
          s = next;
        }
      }),
      RUNS,
    );
  });

  it("an error is set exactly while the machine is in a failure state", () => {
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 60 }), (events) => {
        let s: RecordingState = INITIAL_RECORDING_STATE;
        for (const e of events) {
          s = recordingReducer(s, e);
          expect(s.error !== null).toBe(FAILURES.has(s.status));
          if (s.status === "unrecoverableFailure")
            expect(["permission_denied", "camera_unavailable"]).toContain(
              s.error,
            );
        }
      }),
      RUNS,
    );
  });

  it("a finished take keeps its file until the user retries, discards or prepares again", () => {
    // Losing filePath between RECORDING_FINISHED and the save would lose the take. Start from a
    // finished take (random events rarely get there), then throw anything at it.
    const finished: RecordingEvent[] = [
      { type: "PREPARE" },
      { type: "CAMERA_READY" },
      { type: "START_REQUESTED" },
      { type: "RECORDING_STARTED", at: 1000 },
      { type: "STOP" },
      { type: "RECORDING_FINISHED", filePath: "file:///take.mp4", at: 5000 },
    ];
    const start = finished.reduce(recordingReducer, INITIAL_RECORDING_STATE);
    expect(start).toMatchObject({
      status: "finalizing",
      filePath: "file:///take.mp4",
      durationMs: 4000,
    });
    fc.assert(
      fc.property(fc.array(eventArb, { maxLength: 60 }), (events) => {
        let s = start;
        for (const e of events) {
          const prev = s;
          s = recordingReducer(s, e);
          const resets =
            e.type === "DISCARD" || e.type === "RETRY" || e.type === "PREPARE";
          if (resets) break;
          // A later take (the machine allows none without a reset) must not overwrite this one.
          expect(s.filePath).toBe(prev.filePath);
          if (prev.partialFilePath)
            expect(s.partialFilePath).toBe(prev.partialFilePath);
        }
      }),
      RUNS,
    );
  });

  it("repeated taps are harmless: any control event twice equals once", () => {
    fc.assert(
      fc.property(
        fc.array(eventArb, { maxLength: 40 }),
        eventArb,
        (prefix, e) => {
          fc.pre(
            e.type !== "RECORDING_STARTED" &&
              e.type !== "RECORDING_FINISHED" &&
              e.type !== "FAILED",
          );
          const s = prefix.reduce(recordingReducer, INITIAL_RECORDING_STATE);
          const once = recordingReducer(s, e);
          // e.g. PREPARE/RETRY lead to 'preparing', where a second one is ignored.
          expect(recordingReducer(once, e)).toEqual(once);
        },
      ),
      RUNS,
    );
  });

  it("PREPARE never interrupts a busy take", () => {
    // Every busy state along the sequence is checked, not only the last one: events that end a take
    // (STOP_ABORTED, FAILED, ...) make a busy final state rare, and filtering on it alone made
    // fast-check give up on some seeds (too many rejected values).
    fc.assert(
      fc.property(fc.array(eventArb, { minLength: 1, maxLength: 60 }), (events) => {
        let s = INITIAL_RECORDING_STATE;
        const busy: (typeof s)[] = [];
        for (const e of events) {
          s = recordingReducer(s, e);
          if (isBusy(s.status)) busy.push(s);
        }
        fc.pre(busy.length > 0);
        for (const b of busy) expect(recordingReducer(b, { type: "PREPARE" })).toBe(b);
      }),
      { numRuns: 1000 },
    );
  });
});

type Op =
  | { op: "createScript" }
  | { op: "removeScript"; i: number }
  | { op: "restoreScript"; i: number }
  | { op: "purge" }
  | { op: "addTake"; i: number; withScript: boolean }
  | { op: "setBest"; i: number; best: boolean }
  | { op: "setNote"; i: number; note: string }
  | { op: "removeTake"; i: number };

const idx = fc.integer({ min: 0, max: 7 });
const opArb: fc.Arbitrary<Op> = fc.oneof(
  { weight: 3, arbitrary: fc.constant<Op>({ op: "createScript" }) },
  { weight: 1, arbitrary: idx.map<Op>((i) => ({ op: "removeScript", i })) },
  { weight: 1, arbitrary: idx.map<Op>((i) => ({ op: "restoreScript", i })) },
  { weight: 1, arbitrary: fc.constant<Op>({ op: "purge" }) },
  {
    weight: 4,
    arbitrary: fc
      .record({ i: idx, withScript: fc.boolean() })
      .map<Op>((r) => ({ op: "addTake", ...r })),
  },
  {
    weight: 3,
    arbitrary: fc
      .record({ i: idx, best: fc.boolean() })
      .map<Op>((r) => ({ op: "setBest", ...r })),
  },
  {
    weight: 2,
    arbitrary: fc
      .record({ i: idx, note: fc.string({ maxLength: 400 }) })
      .map<Op>((r) => ({ op: "setNote", ...r })),
  },
  { weight: 1, arbitrary: idx.map<Op>((i) => ({ op: "removeTake", i })) },
);

describe("local database (properties)", () => {
  it("script deletes and purges never drop a take; one best take per script; notes stay bounded", async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(opArb, { maxLength: 40 }), async (ops) => {
        const db = createTestDb();
        await migrate(db);
        let t = 1000;
        let n = 0;
        const deps = { db, now: () => (t += 10), newId: () => `id${++n}` };
        const scripts = new ScriptRepository(deps);
        const recordings = new RecordingRepository(deps);
        const scriptIds: string[] = [];
        const deleted = new Set<string>();
        const takes = new Map<string, string | null>(); // take id -> script id (the model)
        const pick = <T>(list: T[], i: number): T | undefined =>
          list.length ? list[i % list.length] : undefined;

        for (const o of ops) {
          switch (o.op) {
            case "createScript":
              scriptIds.push(
                (await scripts.create({ title: "T", body: "b" })).id,
              );
              break;
            case "removeScript": {
              const id = pick(scriptIds, o.i);
              if (id) {
                await scripts.remove(id);
                deleted.add(id);
              }
              break;
            }
            case "restoreScript": {
              const id = pick(scriptIds, o.i);
              if (id) {
                await scripts.restore(id);
                deleted.delete(id);
              }
              break;
            }
            case "purge":
              await scripts.purgeDeleted(t + 1);
              for (const id of deleted)
                scriptIds.splice(scriptIds.indexOf(id), 1);
              deleted.clear();
              break;
            case "addTake": {
              const scriptId = o.withScript
                ? (pick(scriptIds, o.i) ?? null)
                : null;
              const r = await recordings.add({
                scriptId,
                fileName: `take_${n}.mp4`,
                durationMs: 1000,
                width: 1080,
                height: 1920,
                status: "ready",
              });
              takes.set(r.id, scriptId);
              break;
            }
            case "setBest": {
              const id = pick([...takes.keys()], o.i);
              if (id) await recordings.setBest(id, o.best);
              break;
            }
            case "setNote": {
              const id = pick([...takes.keys()], o.i);
              if (id) await recordings.setNote(id, o.note);
              break;
            }
            case "removeTake": {
              const id = pick([...takes.keys()], o.i);
              if (id) {
                await recordings.remove(id);
                takes.delete(id);
              }
              break;
            }
          }

          // Invariants after every operation.
          const rows = await recordings.listSummaries();
          expect(rows.map((r) => r.id).sort()).toEqual(
            [...takes.keys()].sort(),
          );
          const bestPerScript = new Map<string, number>();
          for (const r of rows) {
            if (r.isBest && r.scriptId)
              bestPerScript.set(
                r.scriptId,
                (bestPerScript.get(r.scriptId) ?? 0) + 1,
              );
            if (r.note !== null) {
              expect(r.note.length).toBeGreaterThan(0);
              expect(r.note.length).toBeLessThanOrEqual(TAKE_NOTE_MAX);
            }
          }
          for (const count of bestPerScript.values()) expect(count).toBe(1);
          const visible = (await scripts.list()).map((s) => s.id).sort();
          expect(visible).toEqual(
            scriptIds.filter((id) => !deleted.has(id)).sort(),
          );
        }
      }),
      { numRuns: 60 },
    );
  });
});
