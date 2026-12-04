import { NextResponse } from "next/server";

/** Legacy verification endpoint intentionally disabled for account-owner safety. */
export async function POST() {
  return NextResponse.json({ error: "Administrator passkey registration is disabled. The invited user must complete WebAuthn from their own verified session." }, { status: 410 });
}
