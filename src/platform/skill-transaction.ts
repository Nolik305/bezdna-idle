export interface PendingSkillAttempt {
  event_id: string;
  skill_id: string;
  baseRevision: number;
}

export const skillAttemptKey = (account: number) => `bezdna-skill-attempt:${account}`;

export function readSkillAttempt(storage: Pick<Storage, "getItem">, account: number): PendingSkillAttempt | null {
  const text = storage.getItem(skillAttemptKey(account));
  if (!text) return null;
  const raw = JSON.parse(text) as Partial<PendingSkillAttempt>;
  if (typeof raw.event_id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw.event_id)
    || typeof raw.skill_id !== "string" || !Number.isSafeInteger(raw.baseRevision) || Number(raw.baseRevision) < 0) {
    throw new Error("invalid_pending_attempt");
  }
  return { event_id: raw.event_id, skill_id: raw.skill_id, baseRevision: Number(raw.baseRevision) };
}

export class SkillMutationBarrier {
  locked = false;
  private active = new Set<Promise<unknown>>();
  private ordinary = 0;
  get otherMutationRunning() { return this.ordinary > 0; }

  async run<T>(work: () => Promise<T>, privileged = false): Promise<T> {
    if (this.locked && !privileged) throw new Error("skill_transaction_pending");
    if (!privileged) this.ordinary++;
    let task: Promise<T> | undefined;
    try {
      task = work();
      this.active.add(task);
      return await task;
    } finally {
      if (task) this.active.delete(task);
      if (!privileged) this.ordinary--;
    }
  }

  async drain(): Promise<void> {
    while (this.active.size) await Promise.allSettled([...this.active]);
  }
}
