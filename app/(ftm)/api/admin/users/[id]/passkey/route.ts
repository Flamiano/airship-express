import { NextResponse } from "next/server";

/** Legacy endpoint intentionally disabled: administrators must never enroll another person's device. */
export async function POST() {
  return NextResponse.json({ error: "Direct administrator passkey registration is disabled. Send a secure invitation from User Management instead." }, { status: 410 });
}

export async function DELETE() {
  return NextResponse.json({ ok: true });
}
