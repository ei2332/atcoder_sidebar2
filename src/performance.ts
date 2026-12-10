export function displayPerformance(performance: number) {
    return performance < 400 ? Math.round(400 * Math.exp(performance / 400 - 1)) : performance;
}

export function ratedRankOffsets(field: readonly {rank: number}[], wanted: ReadonlySet<number>) {
    const positions = new Map<number, number>();
    if (!field.length || !wanted.size) return positions;

    const counts = new Map<number, number>();
    for (const rank of wanted) counts.set(rank, 0);
    for (const {rank} of field) counts.set(rank, (counts.get(rank) ?? 0) + 1);
    let ahead = 0;
    for (const [rank, tied] of [...counts].sort(([a], [b]) => a - b)) {
        // An Unrated rank has no weight. At the edges use the first or last Rated slot.
        if (wanted.has(rank)) positions.set(rank, Math.max(.5, Math.min(field.length - .5, ahead + tied / 2)));
        ahead += tied;
    }
    return positions;
}

// Estimate uncapped algorithm performance from the Rated field at this instant.
// Only displayed users need predictions, but every eligible opponent affects them.
export function predictPerformances(field: readonly {rank: number; ability: number}[], wanted: ReadonlySet<number>) {
    const predictions = new Map<number, number>();
    const positions = ratedRankOffsets(field, wanted);
    if (!positions.size) return predictions;
    const strengths = field.map(({ability}) => 6 ** (ability / 400));
    const expectations = new Map<number, number>();
    for (const [rank, offset] of positions) {
        const target = offset + .5;
        let low = -10000, high = 10000;
        while (high - low > 0.01) {
            const mid = (low + high) / 2;
            let expected = expectations.get(mid);
            if (expected === undefined) {
                const strength = 6 ** (mid / 400);
                expected = strengths.reduce((sum, other) => sum + other / (other + strength), 0.5);
                expectations.set(mid, expected);
            }
            if (expected > target) low = mid;
            else high = mid;
        }
        predictions.set(rank, Math.round((low + high) / 2));
    }
    return predictions;
}
