import { NextResponse } from "next/server";
import { createFtmAuthClient, createFtmServiceClient } from "@/app/(ftm)/lib/server/ftmSupabase";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const AVATAR_BUCKET = "ftm-avatars";
const MAX_AVATAR_BYTES = 700 * 1024;

function parseEmbeddedAvatar(value: unknown) {
  if (typeof value !== "string") return null;
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(value);
  if (!match) return null;
  const kind = match[1] as "jpeg" | "jpg" | "png" | "webp";
  const bytes = Buffer.from(match[2], "base64");
  if (!bytes.length || bytes.length > MAX_AVATAR_BYTES) return null;
  const valid = kind === "png"
    ? bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    : kind === "webp"
      ? bytes.length > 12 && bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP"
      : bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (!valid) return null;
  const extension = kind === "jpeg" ? "jpg" : kind;
  const contentType = kind === "jpeg" || kind === "jpg" ? "image/jpeg" : `image/${kind}`;
  return { bytes, extension, contentType };
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { accessToken?: unknown; refreshToken?: unknown } | null;
  const accessToken = typeof body?.accessToken === "string" ? body.accessToken : "";
  const refreshToken = typeof body?.refreshToken === "string" ? body.refreshToken : "";
  if (!accessToken || accessToken.length > 2_000_000 || !refreshToken || refreshToken.length > 20_000) {
    return NextResponse.json({ error: "A valid FTM session is required to refresh this connection." }, { status: 400 });
  }

  const authClient = createFtmAuthClient();
  const { data: identity, error: identityError } = await authClient.auth.getUser(accessToken);
  if (identityError || !identity.user || !identity.user.email_confirmed_at) {
    return NextResponse.json({ error: "Your session is no longer valid. Sign in again." }, { status: 401 });
  }

  const service = createFtmServiceClient();
  if (!service) return NextResponse.json({ error: "FTM authentication is unavailable." }, { status: 503 });

  const profileResult = await service.from("users").select("avatar_url").eq("id", identity.user.id).maybeSingle();
  const embeddedAvatar = parseEmbeddedAvatar(profileResult.data?.avatar_url)
    ? profileResult.data?.avatar_url
    : identity.user.user_metadata?.avatar_url;
  const avatar = parseEmbeddedAvatar(embeddedAvatar);
  if (!avatar) {
    return NextResponse.json({ error: "This session is too large for the request headers, and no embedded profile image could be compacted. Sign in again or contact an administrator." }, { status: 422 });
  }

  try {
    const { data: bucket, error: bucketError } = await service.storage.getBucket(AVATAR_BUCKET);
    if (bucketError || !bucket) {
      const { error: createError } = await service.storage.createBucket(AVATAR_BUCKET, {
        public: true,
        fileSizeLimit: String(MAX_AVATAR_BYTES),
        allowedMimeTypes: ["image/jpeg", "image/png", "image/webp"],
      });
      if (createError && !/already exists|duplicate/i.test(createError.message || "")) throw createError;
    }

    const path = `${identity.user.id}/avatar.${avatar.extension}`;
    const { error: uploadError } = await service.storage.from(AVATAR_BUCKET).upload(path, avatar.bytes, {
      contentType: avatar.contentType,
      upsert: true,
    });
    if (uploadError) throw uploadError;
    const { data: publicUrl } = service.storage.from(AVATAR_BUCKET).getPublicUrl(path);
    if (!publicUrl.publicUrl) throw new Error("The avatar storage URL could not be created.");
    const avatarUrl = `${publicUrl.publicUrl}?v=${Date.now()}`;

    const metadata = { ...(identity.user.user_metadata || {}), avatar_url: avatarUrl };
    const { error: authUpdateError } = await service.auth.admin.updateUserById(identity.user.id, { user_metadata: metadata });
    if (authUpdateError) throw authUpdateError;
    const { error: profileUpdateError } = await service.from("users").update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() }).eq("id", identity.user.id);
    if (profileUpdateError) throw profileUpdateError;

    const { data: refreshed, error: refreshError } = await authClient.auth.refreshSession({ refresh_token: refreshToken });
    if (refreshError || !refreshed.session?.access_token || !refreshed.session.refresh_token) {
      return NextResponse.json({ error: "Your profile was preserved, but the smaller session could not be issued. Sign in again." }, { status: 502 });
    }
    return NextResponse.json({ session: refreshed.session }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    return NextResponse.json({ error: "Unable to compact this session without losing profile data.", details: error instanceof Error ? error.message : "Unknown error" }, { status: 500 });
  }
}
