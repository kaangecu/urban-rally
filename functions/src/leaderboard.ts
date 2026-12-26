/**
 * A leaderboard entry is a copy of its team's score (F6). Writing the whole
 * entry from the team, never an increment, means an entry that was missed
 * (a freeze, or a race with unfreeze) is put right by the team's next score.
 */
export function leaderboardEntry(team: { teamName?: string; score?: number; completedTaskIds?: string[] }, now: Date) {
  return {
    teamName: team.teamName ?? '',
    score: team.score ?? 0,
    tasksCompleted: (team.completedTaskIds ?? []).length,
    lastUpdated: now,
  };
}
