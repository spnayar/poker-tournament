import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@poker/db";
import { ZOOM_MIRROR_PARTICIPANT_NAME } from "@/lib/zoomDisplayName";
import {
  readZoomMeetingSdkCredentials,
  signZoomMeetingSdkJwt,
} from "@/lib/zoomMeetingSdkJwt";
import { assertZoomFacesPublisher } from "@/lib/zoomFacesPublisherLock";

/**
 * Issues a short-lived Meeting SDK JWT for the night's sole video-mirror publisher.
 * Secrets stay server-side. Client must join with in-app audio disabled.
 * Only the Redis-claimed publisher may mint — prevents N SDK joins as
 * "The Poker Table Club".
 */
export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const creds = readZoomMeetingSdkCredentials();
  if (!creds) {
    return NextResponse.json(
      {
        error:
          "Meeting SDK is not configured. Set ZOOM_MEETING_SDK_CLIENT_ID and ZOOM_MEETING_SDK_CLIENT_SECRET on the web service.",
        code: "ZOOM_SDK_NOT_CONFIGURED",
      },
      { status: 503 }
    );
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      players: {
        where: { userId: session.user.id },
        select: { userId: true },
      },
    },
  });

  if (!tournament) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isHost = tournament.hostUserId === session.user.id;
  const isMember = tournament.players.length > 0;
  if (!isHost && !isMember) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (!tournament.zoomMeetingNumber) {
    return NextResponse.json(
      { error: "This night has no Zoom meeting number yet", code: "ZOOM_NOT_LINKED" },
      { status: 400 }
    );
  }

  const password = tournament.zoomPasscodePlain?.trim() ?? "";
  if (!password) {
    return NextResponse.json(
      {
        error:
          "Host must save the plain Zoom passcode for in-app faces (the link’s pwd= token is encrypted and is not the SDK password).",
        code: "ZOOM_PASSCODE_REQUIRED",
      },
      { status: 400 }
    );
  }

  const claim = await assertZoomFacesPublisher(id, session.user.id);
  if (!claim.ok) {
    return NextResponse.json(
      { error: claim.error, code: claim.code },
      { status: claim.status }
    );
  }

  const signature = signZoomMeetingSdkJwt({
    clientId: creds.clientId,
    clientSecret: creds.clientSecret,
    meetingNumber: tournament.zoomMeetingNumber,
    role: 0,
  });

  return NextResponse.json({
    signature,
    meetingNumber: String(tournament.zoomMeetingNumber),
    password,
    /** In-table faces session — brand name, not the signed-in user. */
    userName: ZOOM_MIRROR_PARTICIPANT_NAME,
    /** Client must keep SDK audio off — Zoom app owns the call. */
    audioPolicy: "mirror_video_only",
    /** Architecture: one Meeting SDK join; others view via WS relay. */
    joinMode: "shared_publisher",
  });
}
