export type InvitationTiming = {
  status: string;
  expires_at: string;
  sent_at?: string | null;
  revoked_at?: string | null;
};

export function invitationTiming(invite: InvitationTiming, now = Date.now()) {
  return {
    invitationStatus: invite.status === "revoked" || invite.revoked_at ? "revoked"
      : invite.status === "registered" ? "registered"
      : invite.status === "expired" || new Date(invite.expires_at).getTime() <= now ? "expired"
      : invite.status,
    invitationExpiresAt: invite.expires_at,
    invitationSentAt: invite.sent_at ?? null,
    invitationRevokedAt: invite.revoked_at ?? null,
    serverNow: new Date(now).toISOString(),
  };
}

export function invitationUnavailable(invite: InvitationTiming, enabled: boolean, current: boolean, now = Date.now()) {
  const timing = invitationTiming(invite, now);
  if (timing.invitationStatus === "revoked") return { ...timing, code: "invitation_revoked", error: "This invitation was revoked by an administrator. Ask for a new invitation." };
  if (timing.invitationStatus === "registered") return { ...timing, code: "invitation_used", error: "This invitation has already been used to register a passkey." };
  if (timing.invitationStatus === "expired") return { ...timing, code: "invitation_expired", error: "This invitation has expired. Ask your administrator to resend it." };
  if (!current) return { ...timing, code: "invitation_replaced", error: "A newer invitation replaced this link. Open the latest invitation email." };
  if (!enabled) return { ...timing, code: "enrollment_disabled", error: "Passkey enrollment was disabled by an administrator." };
  if (!["sent", "pending_registration"].includes(invite.status)) return { ...timing, code: "invitation_unavailable", error: "This invitation is no longer available. Ask for a new invitation." };
  return null;
}
