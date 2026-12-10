export function defaultInnerRating(contestId: string) {
    const match = /^(abc|arc|agc)(\d{3,})$/i.exec(contestId);
    if (!match) return 800;
    const number = Number(match[2]);
    switch (match[1].toLowerCase()) {
        case 'abc': return number >= 430 ? 1200 : 800;
        case 'arc': return number >= 104 ? 1000 : 1600;
        default: return number >= 34 ? 1200 : 1600;
    }
}

export function predictDifficulty(ratings: readonly number[], accepted: number) {
    if (accepted < 50 || accepted > ratings.length) return null;
    let low = -10000;
    let high = 10000;
    if (accepted < ratings.length) {
        while (high - low > 1) {
            const mid = Math.floor((low + high) / 2);
            const expected = ratings.reduce((sum, r) => sum + 1 / (1 + 6 ** ((mid - r) / 400)), 0);
            if (expected < accepted) high = mid;
            else low = mid;
        }
    }
    const display = accepted === ratings.length ? 0 : Math.round(low >= 400 ? low : 400 * Math.exp(low / 400 - 1));
    return {inner: low, display};
}
