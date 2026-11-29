import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma, recomputeUserStats } from "@poker/db";
import {
  computeNightLedger,
  computeSettleTransfers,
  normalizeGamePayouts,
  parseSettleUpMethods,
  resolveActionTimerSeconds,
} from "@poker/protocol";
import {
  buildNightRecapPayload,
  sendNightRecapEmail,
} from "@/lib/nightRecap";
import { gameServerControlHeaders } from "@/lib/gameServerControl";
import {
  NIGHT_SETTINGS_IMMUTABLE_KEYS,
  nightSettingsEditability,
  normalizeNightName,
} from "@/lib/tournament";
import {
  adjustPayoutsForHeadcount,
  payoutPercentsChanged,
} from "@/lib/rosterPayouts";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: {
      host: { select: { id: true, displayName: true, avatarUrl: true } },
      players: {
        include: {
          user: {
            select: {
              id: true,
              displayName: true,
              avatarUrl: true,
              settleUpMethods: true,
            },
          },
        },
      },
      games: {
        orderBy: { gameNumber: "desc" },
        include: {
          results: {
            include: {
              user: { select: { id: true, displayName: true, avatarUrl: true } },
            },
            orderBy: { finishPosition: "asc" },
          },
        },
      },
    },
  });

  if (!tournament) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const isMember = tournament.players.some(
    (p) => p.userId === session.user!.id
  );
  const isHost = tournament.hostUserId === session.user!.id;

  if (!isMember && !isHost) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const runningGame = tournament.games.find((g) => g.status === "RUNNING") ?? null;
  const playerCount = tournament.players.length;
  // Before the next tournament starts (lobby or between games): show adjusted payouts.
  const { payoutPercents, payouts: nextPayouts } = adjustPayoutsForHeadcount({
    buyInCents: tournament.buyInCents,
    playerCount,
    storedPercents: tournament.payoutPercents as number[],
  });
  const payouts =
    tournament.status !== "FINISHED" && !runningGame ? nextPayouts : null;

  const roster = tournament.players.map((p) => ({
    userId: p.userId,
    displayName: p.user.displayName,
  }));
  const rosterUserIds = roster.map((p) => p.userId);

  const ledger = computeNightLedger(
    tournament.buyInCents,
    roster,
    tournament.games
      .filter((g) => g.status === "FINISHED")
      .map((g) =>
        normalizeGamePayouts(
          g.prizePoolCents,
          g.results.map((r) => ({
            userId: r.userId,
            finishPosition: r.finishPosition,
            payoutCents: r.payoutCents,
          })),
          rosterUserIds
        )
      )
  );

  const settleTransfers = computeSettleTransfers(ledger);
  const settleUpByUserId: Record<
    string,
    ReturnType<typeof parseSettleUpMethods>
  > = {};
  for (const p of tournament.players) {
    settleUpByUserId[p.userId] = parseSettleUpMethods(p.user.settleUpMethods);
  }

  // Same night-highlight stats as the recap email (hands won, flop %, etc.).
  const hasFinishedGames = tournament.games.some((g) => g.status === "FINISHED");
  const nightHighlights = hasFinishedGames
    ? ((await buildNightRecapPayload(id))?.stats ?? null)
    : null;

  const tournamentJson = {
    ...tournament,
    players: tournament.players.map((p) => ({
      ...p,
      user: {
        id: p.user.id,
        displayName: p.user.displayName,
        avatarUrl: p.user.avatarUrl,
        settleUpMethods: settleUpByUserId[p.userId] ?? [],
      },
    })),
  };

  return NextResponse.json({
    tournament: tournamentJson,
    runningGame,
    payouts,
    ledger,
    settleTransfers,
    settleUpByUserId,
    payoutPercents,
    nightHighlights,
  });
}

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tournament = await prisma.tournament.findUnique({
    where: { id },
    include: { players: true, games: { where: { status: "RUNNING" } } },
  });

  if (!tournament) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const body = await req.json();
  const { action } = body;

  if (action === "join") {
    return NextResponse.json(
      { error: "Use POST /api/tournaments/join with a join code" },
      { status: 400 }
    );
  }

  if (action === "open" || action === "start") {
    if (tournament.hostUserId !== session.user.id) {
      return NextResponse.json({ error: "Only host can start" }, { status: 403 });
    }
    if (tournament.status === "FINISHED") {
      return NextResponse.json({ error: "Game night is closed" }, { status: 400 });
    }

    const running = tournament.games.find((g) => g.status === "RUNNING");
    const randomizeSeats = action === "start";

    if (randomizeSeats && tournament.players.length < 2 && !running) {
      return NextResponse.json(
        { error: "Need at least 2 players to randomize seats" },
        { status: 400 }
      );
    }
    if (!randomizeSeats && tournament.players.length < 1) {
      return NextResponse.json(
        { error: "Need at least one player" },
        { status: 400 }
      );
    }

    const control = gameServerControlHeaders();
    if (!control.ok) {
      return NextResponse.json({ error: control.error }, { status: 500 });
    }

    const gameServerUrl =
      process.env.GAME_SERVER_URL ?? "http://localhost:3001";

    // Table already open: host Start only randomizes seats + dealer (no deal).
    if (running) {
      if (!randomizeSeats) {
        return NextResponse.json({
          ok: true,
          gameId: running.id,
          gameNumber: running.gameNumber,
          alreadyOpen: true,
        });
      }
      if (tournament.players.length < 2) {
        return NextResponse.json(
          { error: "Need at least 2 players to randomize seats" },
          { status: 400 }
        );
      }
      try {
        const readyRes = await fetch(
          `${gameServerUrl}/tournaments/${id}/ready`,
          { method: "POST", headers: control.headers }
        );
        if (!readyRes.ok) {
          const text = await readyRes.text();
          console.error("Game server failed to ready seating:", text);
          return NextResponse.json(
            { error: "Could not randomize seats on server" },
            { status: 500 }
          );
        }
      } catch (err) {
        console.error("Could not reach game server:", err);
        return NextResponse.json(
          { error: "Game server unreachable" },
          { status: 500 }
        );
      }
      return NextResponse.json({
        ok: true,
        gameId: running.id,
        gameNumber: running.gameNumber,
        seatingReady: true,
      });
    }

    const lastGame = await prisma.game.findFirst({
      where: { tournamentId: id },
      orderBy: { gameNumber: "desc" },
    });
    const gameNumber = (lastGame?.gameNumber ?? 0) + 1;

    const game = await prisma.game.create({
      data: {
        tournamentId: id,
        gameNumber,
        status: "RUNNING",
      },
    });

    await prisma.tournament.update({
      where: { id },
      data: { status: "RUNNING" },
    });

    try {
      // open = sit (even alone). start = open + randomize when 2+.
      const path = randomizeSeats ? "begin" : "open";
      const beginRes = await fetch(`${gameServerUrl}/tournaments/${id}/${path}`, {
        method: "POST",
        headers: control.headers,
      });
      if (!beginRes.ok) {
        await prisma.game.delete({ where: { id: game.id } });
        if (gameNumber === 1) {
          await prisma.tournament.update({
            where: { id },
            data: { status: "LOBBY" },
          });
        }
        console.error("Game server failed to open/start:", await beginRes.text());
        return NextResponse.json(
          { error: "Could not start tournament on server" },
          { status: 500 }
        );
      }
    } catch (err) {
      await prisma.game.delete({ where: { id: game.id } });
      if (gameNumber === 1) {
        await prisma.tournament.update({
          where: { id },
          data: { status: "LOBBY" },
        });
      }
      console.error("Could not reach game server:", err);
      return NextResponse.json(
        { error: "Game server unreachable" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      ok: true,
      gameId: game.id,
      gameNumber,
      seatingReady: randomizeSeats && tournament.players.length >= 2,
    });
  }

  if (action === "updateSettings") {
    if (tournament.hostUserId !== session.user.id) {
      return NextResponse.json(
        { error: "Only the host can update settings" },
        { status: 403 }
      );
    }

    const editability = nightSettingsEditability(tournament.status);
    if (!editability.canOpen) {
      return NextResponse.json(
        { error: "Settings are not available for this game night" },
        { status: 400 }
      );
    }

    for (const key of NIGHT_SETTINGS_IMMUTABLE_KEYS) {
      if (key in body) {
        return NextResponse.json(
          {
            error: `${key} is locked after the night is created`,
          },
          { status: 400 }
        );
      }
    }

    const data: {
      name?: string;
      actionTimerSeconds?: number;
    } = {};

    if ("name" in body) {
      if (!editability.canEditName) {
        return NextResponse.json(
          { error: "Name cannot be edited for this game night" },
          { status: 400 }
        );
      }
      const normalized = normalizeNightName(body.name);
      if (!normalized.ok) {
        return NextResponse.json({ error: normalized.error }, { status: 400 });
      }
      data.name = normalized.name;
    }

    if ("actionTimerSeconds" in body) {
      if (!editability.canEditActionTimer) {
        return NextResponse.json(
          { error: "Action timer is locked after the night ends" },
          { status: 400 }
        );
      }
      data.actionTimerSeconds = resolveActionTimerSeconds(
        body.actionTimerSeconds
      );
    }

    if (Object.keys(data).length === 0) {
      return NextResponse.json(
        { error: "No settings to update" },
        { status: 400 }
      );
    }

    const updated = await prisma.tournament.update({
      where: { id },
      data,
    });

    if (data.actionTimerSeconds !== undefined) {
      const control = gameServerControlHeaders();
      if (control.ok) {
        const gameServerUrl =
          process.env.GAME_SERVER_URL ?? "http://localhost:3001";
        try {
          await fetch(`${gameServerUrl}/tournaments/${id}/settings`, {
            method: "POST",
            headers: {
              ...control.headers,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              actionTimerSeconds: data.actionTimerSeconds,
            }),
          });
        } catch (err) {
          console.error(
            "Could not sync action timer to game server (DB updated):",
            err
          );
        }
      }
    }

    return NextResponse.json({
      ok: true,
      name: updated.name,
      actionTimerSeconds: updated.actionTimerSeconds,
    });
  }

  if (action === "removePlayer") {
    if (tournament.hostUserId !== session.user.id) {
      return NextResponse.json(
        { error: "Only the host can remove a player" },
        { status: 403 }
      );
    }
    const removeUserId =
      typeof body.userId === "string" ? body.userId : null;
    if (!removeUserId) {
      return NextResponse.json({ error: "userId required" }, { status: 400 });
    }
    if (removeUserId === tournament.hostUserId) {
      return NextResponse.json(
        { error: "Cannot remove the host" },
        { status: 400 }
      );
    }
    if (!tournament.players.some((p) => p.userId === removeUserId)) {
      return NextResponse.json({ error: "Player not in this night" }, { status: 404 });
    }

    const running = tournament.games.find((g) => g.status === "RUNNING");
    const control = gameServerControlHeaders();
    const gameServerUrl =
      process.env.GAME_SERVER_URL ?? "http://localhost:3001";

    if (running) {
      if (!control.ok) {
        return NextResponse.json({ error: control.error }, { status: 500 });
      }
      try {
        const unseatRes = await fetch(
          `${gameServerUrl}/tournaments/${id}/unseat`,
          {
            method: "POST",
            headers: {
              ...control.headers,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({ userId: removeUserId }),
          }
        );
        if (!unseatRes.ok) {
          const data = (await unseatRes.json().catch(() => null)) as {
            error?: string;
          } | null;
          return NextResponse.json(
            {
              error:
                data?.error ??
                "Cannot remove a player after this tournament has started",
            },
            { status: unseatRes.status }
          );
        }
      } catch (err) {
        console.error("Could not unseat player on game server:", err);
        return NextResponse.json(
          { error: "Game server unreachable" },
          { status: 500 }
        );
      }
    }

    await prisma.tournamentPlayer.delete({
      where: {
        tournamentId_userId: {
          tournamentId: id,
          userId: removeUserId,
        },
      },
    });

    const nextCount = tournament.players.length - 1;
    const stored = tournament.payoutPercents as number[];
    const { payoutPercents, payouts } = adjustPayoutsForHeadcount({
      buyInCents: tournament.buyInCents,
      playerCount: nextCount,
      storedPercents: stored,
    });
    if (payoutPercentsChanged(stored, payoutPercents)) {
      await prisma.tournament.update({
        where: { id },
        data: { payoutPercents },
      });
    }

    return NextResponse.json({
      ok: true,
      removedUserId: removeUserId,
      playerCount: nextCount,
      payoutPercents,
      payouts,
    });
  }

  if (action === "close") {
    if (tournament.hostUserId !== session.user.id) {
      return NextResponse.json({ error: "Only host can close" }, { status: 403 });
    }
    if (tournament.games.some((g) => g.status === "RUNNING")) {
      return NextResponse.json(
        { error: "Finish the current tournament before closing" },
        { status: 400 }
      );
    }

    await prisma.tournament.update({
      where: { id },
      data: { status: "FINISHED", closedAt: new Date() },
    });

    // End-of-night recap: settlement-first email to participants + host.
    let recap: Awaited<ReturnType<typeof sendNightRecapEmail>> = null;
    try {
      recap = await sendNightRecapEmail(id);
    } catch (err) {
      console.error("[night-recap] Failed to send after close", err);
    }

    return NextResponse.json({
      ok: true,
      status: "FINISHED",
      recap: recap
        ? {
            recipients: recap.recipients,
            results: recap.results,
            previewHtml: recap.previewHtml,
          }
        : null,
    });
  }

  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const tournament = await prisma.tournament.findUnique({ where: { id } });
  if (!tournament) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  if (tournament.hostUserId !== session.user.id) {
    return NextResponse.json({ error: "Only the host can delete" }, { status: 403 });
  }

  const control = gameServerControlHeaders();
  if (!control.ok) {
    return NextResponse.json({ error: control.error }, { status: 500 });
  }

  const gameServerUrl = process.env.GAME_SERVER_URL ?? "http://localhost:3001";
  try {
    await fetch(`${gameServerUrl}/tournaments/${id}`, {
      method: "DELETE",
      headers: control.headers,
    });
  } catch (err) {
    console.error("Could not reach game server to teardown tournament:", err);
  }

  const affectedUsers = await prisma.gameResult.findMany({
    where: { game: { tournamentId: id } },
    select: { userId: true },
    distinct: ["userId"],
  });
  const userIds = affectedUsers.map((u) => u.userId);

  await prisma.$transaction(async (tx) => {
    await tx.tournament.delete({ where: { id } });
    for (const userId of userIds) {
      await recomputeUserStats(userId, tx);
    }
  });

  return NextResponse.json({ ok: true });
}
