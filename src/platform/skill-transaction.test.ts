import { describe, expect, it, vi } from "vitest";
import { readSkillAttempt, skillAttemptKey, SkillMutationBarrier } from "./skill-transaction";

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

describe("skill mutation barrier", () => {
  it("drains the actual in-flight save before permitting the authoritative transaction", async () => {
    const barrier = new SkillMutationBarrier();
    const network = deferred();
    const order: string[] = [];
    const save = barrier.run(async () => { await network.promise; order.push("save"); });
    barrier.locked = true;
    const transaction = (async () => {
      await barrier.drain();
      await barrier.run(async () => { order.push("enhance"); }, true);
    })();
    await Promise.resolve();
    expect(order).toEqual([]);
    network.resolve();
    await Promise.all([save, transaction]);
    expect(order).toEqual(["save", "enhance"]);
  });

  it("blocks unrelated mutations and keeps the lock through hydration", async () => {
    const barrier = new SkillMutationBarrier();
    barrier.locked = true;
    const work = vi.fn(async () => undefined);
    await expect(barrier.run(work)).rejects.toThrow("skill_transaction_pending");
    expect(work).not.toHaveBeenCalled();
    await barrier.run(work, true);
    expect(barrier.locked).toBe(true);
    await expect(barrier.run(work)).rejects.toThrow();
    barrier.locked = false;
    await barrier.run(work);
    expect(work).toHaveBeenCalledTimes(2);
  });

  it("reserves ordinary work before invoking it and releases synchronous failures", async () => {
    const barrier = new SkillMutationBarrier();
    await expect(barrier.run(() => {
      expect(barrier.otherMutationRunning).toBe(true);
      throw new Error("bridge_failed");
    })).rejects.toThrow("bridge_failed");
    expect(barrier.otherMutationRunning).toBe(false);
    await barrier.drain();
  });

  it("holds an ordinary reservation across deferred playback and a nested claim", async () => {
    const barrier = new SkillMutationBarrier();
    const ad = deferred();
    const claim = deferred();
    const show = barrier.run(async () => {
      await ad.promise;
      await barrier.run(() => claim.promise);
      expect(barrier.otherMutationRunning).toBe(true);
    });
    expect(barrier.otherMutationRunning).toBe(true);
    ad.resolve();
    await Promise.resolve();
    expect(barrier.otherMutationRunning).toBe(true);
    claim.resolve();
    await show;
    expect(barrier.otherMutationRunning).toBe(false);
    await barrier.drain();
  });

  it("a failed request drains but does not automatically unlock an uncertain attempt", async () => {
    const barrier = new SkillMutationBarrier();
    barrier.locked = true;
    await expect(barrier.run(async () => { throw new Error("timeout"); }, true)).rejects.toThrow("timeout");
    await barrier.drain();
    expect(barrier.locked).toBe(true);
  });
});

describe("durable skill attempt", () => {
  it("survives refresh with the original immutable payload in an account-specific key", () => {
    const pending = { event_id: "00000000-0000-4000-8000-000000000001", skill_id: "test", baseRevision: 7 };
    const data = new Map([[skillAttemptKey(1), JSON.stringify(pending)]]);
    const storage = { getItem: (key: string) => data.get(key) ?? null };
    expect(readSkillAttempt(storage, 1)).toEqual(pending);
    expect(readSkillAttempt(storage, 2)).toBeNull();
    expect(readSkillAttempt(storage, 1)).not.toBe(pending);
    expect(Object.keys(readSkillAttempt(storage, 1)!)).toEqual(["event_id", "skill_id", "baseRevision"]);
    data.delete(skillAttemptKey(1));
    expect(readSkillAttempt(storage, 1)).toBeNull();
  });

  it("does not silently replace a corrupted pending attempt with a new UUID", () => {
    const storage = { getItem: () => '{"event_id":"broken"}' };
    expect(() => readSkillAttempt(storage, 1)).toThrow("invalid_pending_attempt");
  });
});
