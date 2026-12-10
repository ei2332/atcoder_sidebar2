import model from './fieldBlendModel.json';
import {displayPerformance, ratedRankOffsets} from './performance';

type Participant = {rank: number; rating: number; competitions: number};
const ratingEdges = [.5, 2.5, 5.5, 10.5, 20.5, 35.5, 55.5, 80.5, 110.5, 150.5,
    200.5, 275.5, 350.5, 450.5, 550.5, 700.5, 850.5, 1000.5, 1200.5, 1400.5, 1600.5, 1800.5, 2000.5, Infinity];
const penalties = Array.from({length: 80}, (_, i) =>
    1200 * (Math.sqrt(1 - .81 ** (i + 1)) / (1 - .9 ** (i + 1)) - 1) / (Math.sqrt(19) - 1));
const firstSkill = -2400, skillStep = 5, skillBins = 1281;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

// Beta-binomial probability for the observed number of contests after this one.
// Evaluate in log space to keep long historical intervals numerically stable.
function logGamma(x: number) {
    const coeffs = [676.5203681218851, -1259.1392167224028, 771.3234287776531,
        -176.61502916214059, 12.507343278686905, -.13857109526572012,
        9.984369578019572e-6, 1.5056327351493116e-7];
    let sum = .99999999999980993;
    for (let i = 0; i < coeffs.length; i++) sum += coeffs[i] / (x + i + 1);
    const t = x + 7.5;
    return .5 * Math.log(2 * Math.PI) + (x + .5) * Math.log(t) - t + Math.log(sum) - Math.log(x);
}

function countWeights(bin: number, count: number, duration: number) {
    const prior = model.probability[bin];
    if (!count) return prior;
    const low = clamp(count - 1 - duration, 1, 80), high = clamp(count - 1, 1, 80);
    const weights = new Float64Array(80);
    let sum = 0;
    for (let n = low; n <= high; n++) {
        let w = prior[n - 1];
        if (duration && n < 80) {
            const s = clamp(count - 1 - n, 0, duration);
            const a = 3 * model.rate[bin][n - 1], b = 3 - a;
            w *= Math.exp(logGamma(duration + 1) - logGamma(s + 1) - logGamma(duration - s + 1)
                + logGamma(s + a) + logGamma(duration - s + b) - logGamma(duration + 3)
                - logGamma(a) - logGamma(b) + logGamma(3));
        }
        sum += w;
        weights[n - 1] = w;
    }
    for (let n = low; n <= high; n++) weights[n - 1] /= sum;
    return weights;
}

function histograms(field: readonly Participant[], fixed: boolean) {
    const plain = new Float64Array(skillBins), counted = new Float64Array(skillBins);
    const duration = fixed ? field.reduce((t, p) => p.rating === 0 ? Math.max(t, p.competitions - 1) : t, 0) : 0;
    const cache = new Map<string, ArrayLike<number>>();
    for (const {rating, competitions} of field) {
        if (rating <= 0) {
            plain[720]++;
            counted[720]++;
            continue;
        }
        const bin = ratingEdges.findIndex(edge => rating < edge);
        const inner = rating < 400 ? 400 * (1 + Math.log(rating / 400)) : rating;
        // A live count is already the number before this contest. The fixed-snapshot
        // model expects a count including this contest. Zero denotes an unknown count.
        const count = competitions && !fixed ? competitions + 1 : competitions;
        const key = bin + ':' + count;
        let weights = cache.get(key);
        if (!weights) {
            weights = countWeights(bin, count, duration);
            cache.set(key, weights);
        }
        for (let i = 0; i < penalties.length; i++) {
            const pos = (inner + penalties[i] - firstSkill) / skillStep;
            const floor = Math.floor(pos);
            const nearest = pos - floor === .5 && floor % 2 === 0 ? floor : Math.round(pos);
            const index = clamp(nearest, 0, skillBins - 1);
            plain[index] += model.probability[bin][i];
            counted[index] += weights[i];
        }
    }
    return [plain, counted];
}

function predictor(hist: Float64Array, total: number, corrections: number[]) {
    const strengths = hist.map((_, i) => 6 ** ((firstSkill + skillStep * i) / 400));
    const memo = new Map<number, number>();
    function quantile(perf: number) {
        let q = memo.get(perf);
        if (q === undefined) {
            const p = 6 ** (perf / 400);
            let sum = 0;
            for (let i = 0; i < hist.length; i++) sum += hist[i] * strengths[i] / (strengths[i] + p);
            q = sum / total;
            memo.set(perf, q);
        }
        return q;
    }
    return (q: number) => {
        let lo = -2400, hi = 4500;
        while (hi - lo > 2) {
            const mid = lo + 2 * Math.floor((hi - lo) / 4);
            if (quantile(mid) > q) lo = mid;
            else hi = mid;
        }
        const raw = lo + 2 * clamp((quantile(lo) - q) / (quantile(lo) - quantile(hi)), 0, 1);
        const x = clamp((raw - model.anchors[0]) / (model.anchors[1] - model.anchors[0]), 0, corrections.length - 1);
        const i = Math.floor(x);
        return Math.min(2400, raw + corrections[i] + (x - i) * (corrections[Math.ceil(x)] - corrections[i]));
    };
}

export function predictAbcPerformances(field: readonly Participant[], wanted: ReadonlySet<number>, fixed: boolean) {
    const result = new Map<number, number>();
    const positions = ratedRankOffsets(field, wanted);
    if (!positions.size) return result;
    const [plain, counted] = histograms(field, fixed);
    const a = predictor(plain, field.length, model.corrections.rating_only);
    const b = predictor(counted, field.length, model.corrections.beta);
    for (const [rank, offset] of positions) {
        const q = offset / field.length;
        const perf = Math.round((a(q) + b(q)) / 2);
        result.set(rank, displayPerformance(perf));
    }
    return result;
}
