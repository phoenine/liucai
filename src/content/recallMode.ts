import type { RecallMaskProgress, RecallMode } from "../shared/types";

export function reconcileMode(mode: RecallMode, ids: string[]): RecallMode {
  return {
    enabled: true,
    progressById: new Map(ids.map((id) => [
      id, (mode.enabled && mode.progressById.get(id)) || { state: "hidden" },
    ])),
  };
}

export function toggleMask(mode: RecallMode, id: string): RecallMode {
  if (!mode.enabled) return mode;
  const current = mode.progressById.get(id);
  if (!current) return mode;
  const next: RecallMaskProgress = current.state === "hidden"
    ? { state: "revealed" }
    : { state: "hidden" };
  return { enabled: true, progressById: new Map(mode.progressById).set(id, next) };
}
