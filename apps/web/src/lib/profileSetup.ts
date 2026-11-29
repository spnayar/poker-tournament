export type ProfileSetupUser = {
  displayNameSet: boolean;
  avatarUrl: string | null | undefined;
  /** Optional — prompted on first login but not required to finish setup. */
  settleUpMethods?: unknown[] | null;
};

/** True until the player confirms a display name and picks an avatar. */
export function needsProfileSetup(user: ProfileSetupUser): boolean {
  return !user.displayNameSet || !user.avatarUrl;
}

/** Settle-up is optional; still surface it on the first-login prompt. */
export function needsSettleUpPrompt(user: ProfileSetupUser): boolean {
  const methods = user.settleUpMethods;
  return !Array.isArray(methods) || methods.length === 0;
}

export const PROFILE_PROMPT_DISMISS_KEY = "poker-profile-prompt-dismissed";
/** One-shot redirect to /profile?welcome=1 after first authenticated dashboard hit. */
export const PROFILE_WELCOME_REDIRECT_KEY = "poker-profile-welcome-redirect";
