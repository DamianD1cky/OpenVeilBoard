import type { DeviceClass } from "../lib/mobile/deviceEnvironment.ts";

export type EffectiveRoomRole = "gm" | "player" | "observer";
export type TopBarHost = "3d" | "dom";

export interface InteractionPolicyInput {
  effectiveRole: EffectiveRoomRole;
  deviceClass: DeviceClass;
  temporaryUnlock?: boolean;
}

export interface InteractionPolicy {
  effectiveRole: EffectiveRoomRole;
  deviceClass: DeviceClass;
  temporaryUnlock: boolean;
  canTemporaryUnlock: boolean;
  canDragNotes: boolean;
  canCreateNotes: boolean;
  canLinkRedString: boolean;
  canAuthorMap: boolean;
  canRunDosWrite: boolean;
  canRollDice: boolean;
  canEditOwnSheet: boolean;
  canMoveOwnToken: boolean;
  canMoveAnyToken: boolean;
  topBarHost: TopBarHost;
}

export function resolveInteractionPolicy(
  input: InteractionPolicyInput,
): InteractionPolicy {
  const { effectiveRole, deviceClass } = input;
  const canTemporaryUnlock =
    deviceClass === "mobile" && effectiveRole !== "observer";
  const temporaryUnlock = canTemporaryUnlock && Boolean(input.temporaryUnlock);
  const topBarHost: TopBarHost = deviceClass === "mobile" ? "dom" : "3d";

  if (effectiveRole === "observer") {
    return {
      effectiveRole,
      deviceClass,
      temporaryUnlock: false,
      canTemporaryUnlock: false,
      canDragNotes: false,
      canCreateNotes: false,
      canLinkRedString: false,
      canAuthorMap: false,
      canRunDosWrite: false,
      canRollDice: false,
      canEditOwnSheet: false,
      canMoveOwnToken: false,
      canMoveAnyToken: false,
      topBarHost,
    };
  }

  const editingUnlocked = deviceClass === "desktop" || temporaryUnlock;
  const isGm = effectiveRole === "gm";

  return {
    effectiveRole,
    deviceClass,
    temporaryUnlock,
    canTemporaryUnlock,
    canDragNotes: editingUnlocked,
    canCreateNotes: editingUnlocked,
    canLinkRedString: editingUnlocked,
    canAuthorMap: isGm && editingUnlocked,
    canRunDosWrite: isGm && editingUnlocked,
    canRollDice: true,
    canEditOwnSheet: true,
    canMoveOwnToken: true,
    canMoveAnyToken: isGm,
    topBarHost,
  };
}
