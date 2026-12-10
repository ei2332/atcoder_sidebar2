// ==UserScript==
// @name         AtCoder Sidebar
// @name:ja      AtCoder サイドバー
// @namespace    https://github.com/ei2332
// @version      2.5.0
// @description  Displays favorite-user standings and problem statistics on AtCoder contest pages.
// @description:ja AtCoderのコンテストページに、お気に入り順位表と問題統計を表示します。
// @match        https://atcoder.jp/contests/*
// @grant        GM_xmlhttpRequest
// @grant        GM_registerMenuCommand
// @connect      atcoder.jp
// @author       ei2332
// @license      MIT
// ==/UserScript==

/*!
MIT License

Copyright (c) 2026 kei(ei2332)
Copyright (c) 2025 RTnF

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/

(() => {
"use strict";
(() => {
  // src/ParsePage.ts
  var ParsePage = class {
    static parsed;
    static get info() {
      return this.parsed;
    }
    static init() {
      const profile = Array.from(document.querySelectorAll('a[href^="/users/"]')).find((link) => ["My Profile", "\u30DE\u30A4\u30D7\u30ED\u30D5\u30A3\u30FC\u30EB"].includes(link.textContent.trim()));
      this.parsed = Object.freeze({
        contestId: location.pathname.match(/^\/contests\/([^/]+)/)?.[1] ?? null,
        currentUser: profile?.pathname.slice("/users/".length) || null
      });
    }
  };

  // src/dom.ts
  function createElement(tagName, options = {}, children = []) {
    const element = document.createElement(tagName);
    if (options.className) element.className = options.className;
    if (options.text !== void 0) element.textContent = String(options.text);
    if (options.id) element.id = options.id;
    Object.entries(options.attributes || {}).forEach(([name, value]) => {
      element.setAttribute(name, String(value));
    });
    const childList = Array.isArray(children) ? children : [children];
    childList.filter(Boolean).forEach((child) => element.appendChild(child));
    return element;
  }
  function createMessage(text) {
    return createElement("div", { className: "acs-message", text });
  }

  // src/Storage.ts
  var Storage = class {
    static memory = /* @__PURE__ */ new Map();
    static get(key2) {
      return this.memory.get(key2);
    }
    static set(key2, value) {
      this.memory.set(key2, value);
    }
    static remove(key2) {
      this.memory.delete(key2);
    }
    static getPersistent(key2) {
      try {
        return JSON.parse(localStorage.getItem("acs:" + key2) ?? "null");
      } catch {
        return void 0;
      }
    }
    static setPersistent(key2, value) {
      localStorage.setItem("acs:" + key2, JSON.stringify(value));
    }
    static removePersistent(key2) {
      localStorage.removeItem("acs:" + key2);
    }
  };

  // src/difficulty.ts
  function defaultInnerRating(contestId) {
    const match = /^(abc|arc|agc)(\d{3,})$/i.exec(contestId);
    if (!match) return 800;
    const number = Number(match[2]);
    switch (match[1].toLowerCase()) {
      case "abc":
        return number >= 430 ? 1200 : 800;
      case "arc":
        return number >= 104 ? 1e3 : 1600;
      default:
        return number >= 34 ? 1200 : 1600;
    }
  }
  function predictDifficulty(ratings, accepted) {
    if (accepted < 50 || accepted > ratings.length) return null;
    let low = -1e4;
    let high = 1e4;
    if (accepted < ratings.length) {
      while (high - low > 1) {
        const mid = Math.floor((low + high) / 2);
        const expected = ratings.reduce((sum, r) => sum + 1 / (1 + 6 ** ((mid - r) / 400)), 0);
        if (expected < accepted) high = mid;
        else low = mid;
      }
    }
    const display = accepted === ratings.length ? 0 : Math.round(low >= 400 ? low : 400 * Math.exp(low / 400 - 1));
    return { inner: low, display };
  }

  // src/fieldBlendModel.json
  var fieldBlendModel_default = loadBundledFieldBlendModel();

  // src/performance.ts
  function displayPerformance(performance) {
    return performance < 400 ? Math.round(400 * Math.exp(performance / 400 - 1)) : performance;
  }
  function ratedRankOffsets(field, wanted) {
    const positions = /* @__PURE__ */ new Map();
    if (!field.length || !wanted.size) return positions;
    const counts = /* @__PURE__ */ new Map();
    for (const rank of wanted) counts.set(rank, 0);
    for (const { rank } of field) counts.set(rank, (counts.get(rank) ?? 0) + 1);
    let ahead = 0;
    for (const [rank, tied] of [...counts].sort(([a], [b]) => a - b)) {
      if (wanted.has(rank)) positions.set(rank, Math.max(0.5, Math.min(field.length - 0.5, ahead + tied / 2)));
      ahead += tied;
    }
    return positions;
  }
  function predictPerformances(field, wanted) {
    const predictions = /* @__PURE__ */ new Map();
    const positions = ratedRankOffsets(field, wanted);
    if (!positions.size) return predictions;
    const strengths = field.map(({ ability }) => 6 ** (ability / 400));
    const expectations = /* @__PURE__ */ new Map();
    for (const [rank, offset] of positions) {
      const target = offset + 0.5;
      let low = -1e4, high = 1e4;
      while (high - low > 0.01) {
        const mid = (low + high) / 2;
        let expected = expectations.get(mid);
        if (expected === void 0) {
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

  // src/abcPerformance.ts
  var ratingEdges = [
    0.5,
    2.5,
    5.5,
    10.5,
    20.5,
    35.5,
    55.5,
    80.5,
    110.5,
    150.5,
    200.5,
    275.5,
    350.5,
    450.5,
    550.5,
    700.5,
    850.5,
    1000.5,
    1200.5,
    1400.5,
    1600.5,
    1800.5,
    2000.5,
    Infinity
  ];
  var penalties = Array.from({ length: 80 }, (_, i) => 1200 * (Math.sqrt(1 - 0.81 ** (i + 1)) / (1 - 0.9 ** (i + 1)) - 1) / (Math.sqrt(19) - 1));
  var firstSkill = -2400;
  var skillStep = 5;
  var skillBins = 1281;
  var clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  function logGamma(x) {
    const coeffs = [
      676.5203681218851,
      -1259.1392167224028,
      771.3234287776531,
      -176.6150291621406,
      12.507343278686905,
      -0.13857109526572012,
      9984369578019572e-21,
      15056327351493116e-23
    ];
    let sum = 0.9999999999998099;
    for (let i = 0; i < coeffs.length; i++) sum += coeffs[i] / (x + i + 1);
    const t = x + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (x + 0.5) * Math.log(t) - t + Math.log(sum) - Math.log(x);
  }
  function countWeights(bin, count, duration) {
    const prior = fieldBlendModel_default.probability[bin];
    if (!count) return prior;
    const low = clamp(count - 1 - duration, 1, 80), high = clamp(count - 1, 1, 80);
    const weights = new Float64Array(80);
    let sum = 0;
    for (let n = low; n <= high; n++) {
      let w = prior[n - 1];
      if (duration && n < 80) {
        const s = clamp(count - 1 - n, 0, duration);
        const a = 3 * fieldBlendModel_default.rate[bin][n - 1], b = 3 - a;
        w *= Math.exp(logGamma(duration + 1) - logGamma(s + 1) - logGamma(duration - s + 1) + logGamma(s + a) + logGamma(duration - s + b) - logGamma(duration + 3) - logGamma(a) - logGamma(b) + logGamma(3));
      }
      sum += w;
      weights[n - 1] = w;
    }
    for (let n = low; n <= high; n++) weights[n - 1] /= sum;
    return weights;
  }
  function histograms(field, fixed) {
    const plain = new Float64Array(skillBins), counted = new Float64Array(skillBins);
    const duration = fixed ? field.reduce((t, p) => p.rating === 0 ? Math.max(t, p.competitions - 1) : t, 0) : 0;
    const cache = /* @__PURE__ */ new Map();
    for (const { rating, competitions } of field) {
      if (rating <= 0) {
        plain[720]++;
        counted[720]++;
        continue;
      }
      const bin = ratingEdges.findIndex((edge) => rating < edge);
      const inner = rating < 400 ? 400 * (1 + Math.log(rating / 400)) : rating;
      const count = competitions && !fixed ? competitions + 1 : competitions;
      const key2 = bin + ":" + count;
      let weights = cache.get(key2);
      if (!weights) {
        weights = countWeights(bin, count, duration);
        cache.set(key2, weights);
      }
      for (let i = 0; i < penalties.length; i++) {
        const pos = (inner + penalties[i] - firstSkill) / skillStep;
        const floor = Math.floor(pos);
        const nearest = pos - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(pos);
        const index = clamp(nearest, 0, skillBins - 1);
        plain[index] += fieldBlendModel_default.probability[bin][i];
        counted[index] += weights[i];
      }
    }
    return [plain, counted];
  }
  function predictor(hist, total, corrections) {
    const strengths = hist.map((_, i) => 6 ** ((firstSkill + skillStep * i) / 400));
    const memo = /* @__PURE__ */ new Map();
    function quantile(perf) {
      let q = memo.get(perf);
      if (q === void 0) {
        const p = 6 ** (perf / 400);
        let sum = 0;
        for (let i = 0; i < hist.length; i++) sum += hist[i] * strengths[i] / (strengths[i] + p);
        q = sum / total;
        memo.set(perf, q);
      }
      return q;
    }
    return (q) => {
      let lo = -2400, hi = 4500;
      while (hi - lo > 2) {
        const mid = lo + 2 * Math.floor((hi - lo) / 4);
        if (quantile(mid) > q) lo = mid;
        else hi = mid;
      }
      const raw = lo + 2 * clamp((quantile(lo) - q) / (quantile(lo) - quantile(hi)), 0, 1);
      const x = clamp((raw - fieldBlendModel_default.anchors[0]) / (fieldBlendModel_default.anchors[1] - fieldBlendModel_default.anchors[0]), 0, corrections.length - 1);
      const i = Math.floor(x);
      return Math.min(2400, raw + corrections[i] + (x - i) * (corrections[Math.ceil(x)] - corrections[i]));
    };
  }
  function predictAbcPerformances(field, wanted, fixed) {
    const result = /* @__PURE__ */ new Map();
    const positions = ratedRankOffsets(field, wanted);
    if (!positions.size) return result;
    const [plain, counted] = histograms(field, fixed);
    const a = predictor(plain, field.length, fieldBlendModel_default.corrections.rating_only);
    const b = predictor(counted, field.length, fieldBlendModel_default.corrections.beta);
    for (const [rank, offset] of positions) {
      const q = offset / field.length;
      const perf = Math.round((a(q) + b(q)) / 2);
      result.set(rank, displayPerformance(perf));
    }
    return result;
  }

  // src/Standings.ts
  function favorites() {
    const users = /* @__PURE__ */ new Set();
    try {
      const saved = JSON.parse(localStorage.getItem("fav") ?? "[]");
      if (Array.isArray(saved)) {
        for (const user of saved) if (typeof user === "string") users.add(user);
      }
    } catch {
    }
    if (ParsePage.info.currentUser) users.add(ParsePage.info.currentUser);
    return users;
  }
  function status(result) {
    if (result?.Status === 1) return "ac";
    if (result?.Pending) return "pending";
    return (result?.Count ?? 0) > 0 ? "wa" : "none";
  }
  function innerRating(rating, competitions) {
    const normalized = rating < 400 ? 400 * (1 - Math.log(400 / rating)) : rating;
    const adjustment = Math.sqrt(1 - 0.81 ** competitions) / (1 - 0.9 ** competitions) - 1;
    return normalized + 1200 * adjustment / (Math.sqrt(19) - 1);
  }
  function eligiblePerformanceRow(row) {
    return !row.IsTeam && Number.isInteger(row.Rank) && row.Rank > 0;
  }
  function predictStandingsPerformances(rows, displayed, contest, fixed) {
    if (!/^(abc|arc|agc)\d+$/i.test(contest)) return;
    const rated = rows.filter((row) => !row.UserIsDeleted && eligiblePerformanceRow(row) && row.IsRated === true);
    const wanted = new Set(displayed.filter(eligiblePerformanceRow).map((row) => row.Rank));
    const abc = /^abc(\d+)$/i.exec(contest);
    if (abc && Number(abc[1]) >= 430) {
      return predictAbcPerformances(rated.map((row) => {
        const rating = fixed ? row.OldRating : row.Rating;
        return {
          rank: row.Rank,
          rating: typeof rating === "number" && Number.isFinite(rating) && rating > 0 ? rating : 0,
          competitions: Number.isInteger(row.Competitions) && row.Competitions > 0 ? row.Competitions : 0
        };
      }), wanted, fixed);
    }
    const fallback = defaultInnerRating(contest);
    return predictPerformances(rated.map((row) => {
      const rating = Number(fixed ? row.OldRating : row.Rating);
      const ability = Number.isFinite(rating) && rating > 0 && Number.isFinite(row.Competitions) && row.Competitions > 0 ? innerRating(rating, row.Competitions) : fallback;
      return { rank: row.Rank, ability };
    }), wanted);
  }
  var Standings = class {
    static events = new EventTarget();
    static get data() {
      return Storage.get("standings");
    }
    static process(raw, forcePredictedPerf = false) {
      const { currentUser } = ParsePage.info;
      const users = favorites();
      const rows = raw.StandingsData;
      const fixed = raw.Fixed === true;
      const participants = rows.flatMap((row) => {
        const rating = fixed ? row.OldRating : row.Rating;
        const submitted = row.TotalResult?.Count ?? Object.values(row.TaskResults ?? {}).some((r) => r && (r.Score > 0 || Number(r.Count) > 0 || Number(r.Failure) > 0 || r.Pending));
        if (!submitted || !Number.isFinite(row.Competitions) || row.Competitions <= 0 || typeof rating !== "number" || !Number.isFinite(rating) || rating <= 0) return [];
        return [{ row, ability: innerRating(rating, row.Competitions) }];
      });
      const ratedParticipants = participants.filter(({ row }) => row.IsRated);
      const allRatings = participants.map((p) => p.ability);
      const ratedRatings = ratedParticipants.map((p) => p.ability);
      const contest = ParsePage.info.contestId ?? "";
      const displayRows = rows.filter((row) => !row.UserIsDeleted && users.has(row.UserScreenName));
      const performances = !fixed || forcePredictedPerf ? predictStandingsPerformances(rows, displayRows, contest, fixed) : void 0;
      const me = rows.find((row) => row.UserScreenName === currentUser);
      const taskMeta = raw.TaskInfo.map((task) => ({ name: task.TaskScreenName, assignment: task.Assignment }));
      const tasks = taskMeta.map((task) => {
        const entries = rows.filter((row) => !row.UserIsDeleted && row.TaskResults?.[task.name]);
        const result = (row) => row.TaskResults[task.name];
        const maximum = entries.reduce((score, row) => Math.max(score, result(row).Score), 0);
        const ratings = maximum > 0 ? entries.filter((row) => row.Competitions > 0 && result(row).Score === maximum).map((row) => innerRating(Math.max(1, row.Rating), row.Competitions)).sort((a, b) => a - b) : [];
        const abcTask = /^abc(\d+)_([ab])$/i.exec(task.name);
        const ratedOnly = abcTask !== null && Number(abcTask[1]) >= 42;
        const cohort = ratedOnly ? ratedParticipants : participants;
        const fullScore = rows.reduce((best, row) => Math.max(best, row.TaskResults?.[task.name]?.Score ?? 0), 0);
        const accepted = fullScore > 0 ? cohort.filter(({ row }) => {
          const submission = row.TaskResults?.[task.name];
          return submission?.Status === 1 && submission.Score === fullScore;
        }).length : 0;
        return {
          ...task,
          acCount: entries.filter((row) => result(row).Status === 1).length,
          ratings,
          prediction: predictDifficulty(ratedOnly ? ratedRatings : allRatings, accepted),
          solvedByCurrentUser: me?.TaskResults?.[task.name]?.Status === 1
        };
      });
      const standings = displayRows.map((row) => ({
        user: row.UserScreenName,
        rank: row.Rank,
        isCurrentUser: row.UserScreenName === currentUser,
        performance: eligiblePerformanceRow(row) ? performances?.get(row.Rank) ?? null : null,
        rating: Number.isFinite(row.Rating) ? row.Rating : 0,
        results: Object.fromEntries(taskMeta.map(({ name }) => [name, status(row.TaskResults?.[name])]))
      })).sort((a, b) => a.rank - b.rank || b.rating - a.rating || a.user.localeCompare(b.user, "en"));
      const judging = Object.values(me?.TaskResults ?? {}).some((result) => result?.Pending);
      const hasRatedParticipants = rows.some((row) => row.IsRated === true);
      return { taskMeta, tasks, standings, judging, fixed, hasRatedParticipants };
    }
    static apply(data) {
      const previous = this.data;
      const { judging, fixed } = data;
      Storage.set("standings", data);
      this.events.dispatchEvent(new CustomEvent("updated", { detail: { judging, fixed } }));
      if (judging !== (previous?.judging ?? false)) this.events.dispatchEvent(new Event(judging ? "judgeStart" : "judgeEnd"));
      if (fixed && !previous?.fixed) this.events.dispatchEvent(new Event("fixed"));
    }
  };

  // src/Settings.ts
  var defaults = { panelWidth: 340, panelHeight: 340, updateInterval: 30, judgeUpdateInterval: 1, queueMaxEntries: 10 };
  var switches = {
    hidePageClock: true,
    showDifficulty: true,
    showPerf: true,
    showStandingsPage: true,
    showDifficultyPage: true,
    showQueuePage: true,
    judgeNotifications: true
  };
  var initialConfig = { ...defaults, ...switches, accentColor: "#00a0e9" };
  var sidebarPages = { "\u9806\u4F4D\u8868": "showStandingsPage", "\u96E3\u6613\u5EA6": "showDifficultyPage", "\u30AD\u30E5\u30FC": "showQueuePage" };
  function validColor(value) {
    return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value);
  }
  var keys = Object.keys(defaults);
  function valid(value) {
    return typeof value === "number" && Number.isFinite(value) && value > 0;
  }
  function isValidNumericSetting(key2, value) {
    return valid(value) && (key2 !== "queueMaxEntries" || Number.isSafeInteger(value));
  }
  var Settings = class {
    static events = new EventTarget();
    static current = initialConfig;
    static get value() {
      return this.current;
    }
    static pollInterval(key2 = "updateInterval") {
      const saved = Storage.getPersistent("config");
      const seconds = saved?.[key2];
      return 1e3 * (valid(seconds) ? seconds : this.current[key2]);
    }
    static init() {
      this.load();
      window.addEventListener("storage", (event) => {
        if (event.storageArea === localStorage && (event.key === "acs:config" || event.key === null)) this.load();
      });
    }
    static load() {
      const saved = Storage.getPersistent("config");
      const config = { ...initialConfig };
      if (saved && typeof saved === "object") {
        const values = saved;
        for (const key2 of Object.keys(switches)) {
          const value = values[key2];
          if (typeof value === "boolean") config[key2] = value;
        }
        for (const key2 of keys) {
          const value = values[key2];
          if (isValidNumericSetting(key2, value)) config[key2] = value;
        }
        if ("accentColor" in saved && validColor(saved.accentColor)) config.accentColor = saved.accentColor;
      }
      this.apply(config);
    }
    static save(config) {
      if (!keys.every((key2) => isValidNumericSetting(key2, config[key2]))) throw new Error("\u6570\u5024\u306E\u8A2D\u5B9A\u3092\u78BA\u8A8D\u3057\u3066\u304F\u3060\u3055\u3044");
      if (!validColor(config.accentColor)) throw new Error("\u6709\u52B9\u306ARGB\u8272\u3092\u9078\u629E\u3057\u3066\u304F\u3060\u3055\u3044");
      if (Object.keys(initialConfig).every((key2) => config[key2] === this.current[key2])) return;
      Storage.setPersistent("config", config);
      this.apply(config);
    }
    static apply(config) {
      this.current = Object.freeze({ ...config });
      this.events.dispatchEvent(new Event("changed"));
    }
  };

  // src/ratingBands.ts
  var RATING_BANDS = [
    { label: "\u7070", minimum: -Infinity, color: "#808080" },
    { label: "\u8336", minimum: 400, color: "#804000" },
    { label: "\u7DD1", minimum: 800, color: "#008000" },
    { label: "\u6C34", minimum: 1200, color: "#00c0c0" },
    { label: "\u9752", minimum: 1600, color: "#0000ff" },
    { label: "\u9EC4", minimum: 2e3, color: "#c0c000" },
    { label: "\u6A59", minimum: 2400, color: "#ff8000" },
    { label: "\u8D64", minimum: 2800, color: "#ff0000" }
  ];
  function ratingColor(value) {
    const index = Math.max(0, Math.min(Math.floor(value / 400), RATING_BANDS.length - 1));
    return RATING_BANDS[index].color;
  }

  // src/ProblemsHTML.ts
  function countValuesBelow(sortedValues, target) {
    let lower = -1;
    let upper = sortedValues.length;
    while (upper - lower > 1) {
      const middle = lower + upper >> 1;
      if (sortedValues[middle] < target) lower = middle;
      else upper = middle;
    }
    return upper;
  }
  function createRatingBar(ratings, predictedInner) {
    const bar = createElement("div", { className: "acs-rate-bar" });
    if (ratings.length < 100) {
      bar.classList.add("is-low-sample");
      bar.title = "\u30B5\u30F3\u30D7\u30EB\u6570\u304C\u5C11\u306A\u3044\u305F\u3081\u7CBE\u5EA6\u304C\u4F4E\u3044\u53EF\u80FD\u6027\u304C\u3042\u308A\u307E\u3059";
    }
    RATING_BANDS.forEach((band, index) => {
      const lower = countValuesBelow(ratings, band.minimum);
      const upper = index + 1 < RATING_BANDS.length ? countValuesBelow(ratings, RATING_BANDS[index + 1].minimum) : ratings.length;
      const ratio = (upper - lower) / ratings.length;
      if (ratio <= 0) return;
      const segment = createElement("span");
      segment.style.width = `${ratio * 100}%`;
      segment.style.background = band.color;
      segment.title = `${band.label}: ${Math.round(ratio * 100)}%`;
      bar.appendChild(segment);
    });
    if (predictedInner !== void 0) {
      const percentile = 100 * countValuesBelow(ratings, predictedInner) / ratings.length;
      const marker = createElement("span", { className: "acs-difficulty-marker", attributes: { "aria-hidden": "true" } });
      marker.style.left = Math.max(1, Math.min(99, percentile)) + "%";
      bar.appendChild(marker);
    }
    return bar;
  }
  var ProblemsHTML = class {
    static render() {
      const cache = Standings.data;
      const contestId = ParsePage.info.contestId;
      if (!cache?.tasks) return createMessage("\u30C7\u30FC\u30BF\u53D6\u5F97\u4E2D...");
      const table = createElement("table", { className: "acs-problems-table" });
      const headerRow = table.createTHead().insertRow();
      ["\u554F\u984C", "AC\u6570", "\u5185\u90E8\u30EC\u30FC\u30C8"].forEach((label) => {
        headerRow.appendChild(createElement("th", { text: label }));
      });
      const body = table.createTBody();
      cache.tasks.forEach((task) => {
        const row = body.insertRow();
        if (task.solvedByCurrentUser) row.classList.add("acs-solved-problem");
        const problemCell = row.insertCell();
        problemCell.className = "acs-problem-label";
        problemCell.appendChild(createElement("a", {
          text: task.assignment,
          attributes: { href: `/contests/${encodeURIComponent(contestId ?? "")}/tasks/${encodeURIComponent(task.name)}` }
        }));
        row.insertCell().textContent = `n=${task.acCount}`;
        const ratingCell = row.insertCell();
        const ratings = task.ratings;
        const prediction = Settings.value.showDifficulty ? task.prediction : null;
        if (ratings.length > 0) ratingCell.appendChild(createRatingBar(ratings, prediction?.inner));
        else ratingCell.textContent = "-";
        if (prediction) ratingCell.appendChild(createElement("div", { text: "\u63A8\u5B9A\u96E3\u6613\u5EA6 " + prediction.display }));
      });
      return table;
    }
  };

  // src/API.ts
  var API = class {
    static json(url, timeout) {
      return new Promise((resolve, reject) => {
        const fail = () => reject(new Error("\u30C7\u30FC\u30BF\u306E\u901A\u4FE1\u306B\u5931\u6557\u3057\u307E\u3057\u305F"));
        GM_xmlhttpRequest({
          method: "GET",
          url,
          timeout,
          onerror: fail,
          onabort: fail,
          ontimeout: () => reject(new DOMException("\u30C7\u30FC\u30BF\u306E\u53D6\u5F97\u671F\u9650\u3092\u8D85\u3048\u307E\u3057\u305F", "TimeoutError")),
          onload(response) {
            if (response.status < 200 || response.status >= 300) {
              reject(new Error("HTTP " + response.status));
              return;
            }
            try {
              resolve(JSON.parse(response.responseText));
            } catch (error) {
              reject(error);
            }
          }
        });
      });
    }
  };

  // src/NewScheduler.ts
  var NewScheduler = class _NewScheduler extends EventTarget {
    constructor(url, cacheVersion = 1, timeout = { initial: 5e3, minimum: 3e3, maximum: 3e4 }) {
      super();
      this.url = url;
      this.timeout = timeout;
      this.key = "acs:poll:v" + cacheVersion + ":" + url;
      this.channel = new BroadcastChannel(this.key);
    }
    url;
    timeout;
    static database;
    channel;
    key;
    timer;
    running = false;
    wakePending = false;
    firstRun = true;
    resumeInterval(_data, _age) {
      return void 0;
    }
    retryInterval(outcome) {
      return outcome === "timeout" ? 0 : 1e4;
    }
    start() {
      this.channel.onmessage = () => void this.run();
      void this.run();
    }
    changeData(update) {
      return this.change((state) => {
        const data = update(state.data);
        if (data === state.data) return false;
        const wasStopped = state.interval < 0;
        state.data = data;
        state.interval = this.interval(data);
        if (wasStopped && state.interval >= 0) {
          state.retrying = false;
          state.next = Date.now();
        }
        return true;
      });
    }
    refreshFor(revision) {
      return this.change((state) => {
        if (revision <= (state.refreshRevision ?? 0)) return false;
        state.refreshRevision = revision;
        if (state.interval >= 0) {
          if (state.lease) state.refreshPending = true;
          else if (!state.retrying) state.next = Math.min(state.next, Date.now());
        }
        return true;
      });
    }
    reschedule() {
      return this.change((state) => {
        if (!state.saved || state.lease || state.retrying || state.interval < 0) return false;
        const interval = this.interval(state.data);
        if (state.interval === interval) return false;
        state.interval = interval;
        state.next = state.saved + interval;
        return true;
      });
    }
    static openDatabase() {
      return new Promise((resolve, reject) => {
        const request = indexedDB.open("acs-poll-v1", 1);
        request.onupgradeneeded = () => request.result.createObjectStore("resources");
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    // Only read/modify/write of the shared record runs inside the lock.
    async transaction(change) {
      const db = await (_NewScheduler.database ??= _NewScheduler.openDatabase());
      return navigator.locks.request(this.key, () => new Promise((resolve, reject) => {
        const tx = db.transaction("resources", "readwrite");
        const store = tx.objectStore("resources");
        const read = store.get(this.key);
        let state;
        let changed;
        read.onsuccess = () => {
          try {
            if (read.result) state = read.result;
            else {
              const data = this.initialData();
              state = { data, saved: 0, interval: this.interval(data), next: 0, allowance: this.timeout.initial };
            }
            changed = change(state);
            if (changed) store.put(state, this.key);
          } catch (error) {
            reject(error);
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve({ state, changed });
        tx.onabort = () => reject(tx.error ?? new Error("\u5171\u6709\u72B6\u614B\u306E\u66F4\u65B0\u306B\u5931\u6557\u3057\u307E\u3057\u305F"));
      }));
    }
    async change(update) {
      try {
        const { changed } = await this.transaction(update);
        if (changed) {
          this.channel.postMessage("updated");
          void this.run();
        }
      } catch (error) {
        console.error("[AtCoder Sidebar]", this.url, error);
      }
    }
    async claim() {
      let lease;
      const { state } = await this.transaction((record) => {
        const now = Date.now();
        let resumed = false;
        if (this.firstRun && record.interval < 0 && record.saved) {
          const interval = this.resumeInterval(record.data, now - record.saved);
          if (interval !== void 0) {
            record.interval = interval;
            record.next = now;
            resumed = true;
          }
        }
        if (record.interval < 0 || record.next > now || record.lease && record.lease.deadline > now) return resumed;
        lease = { id: crypto.randomUUID(), deadline: now + record.allowance };
        record.lease = lease;
        record.refreshPending = false;
        return true;
      });
      this.firstRun = false;
      return { state, lease };
    }
    async finish(lease, outcome) {
      const { state, changed } = await this.transaction((record) => {
        const owns = record.lease?.id === lease.id;
        const now = Date.now();
        const result = typeof outcome === "function" && now >= lease.deadline ? "timeout" : outcome;
        if (result === "timeout") {
          record.allowance = Math.min(this.timeout.maximum, record.allowance + 5e3);
        }
        if (!owns) return result === "timeout";
        delete record.lease;
        record.retrying = typeof result === "string";
        if (typeof result === "function") {
          record.data = result(record.data);
          record.saved = now;
          record.interval = this.interval(record.data);
          record.allowance = Math.max(this.timeout.minimum, record.allowance - 1e3);
          record.next = record.refreshPending ? now : now + Math.max(0, record.interval);
        } else {
          record.next = now + this.retryInterval(result);
        }
        record.refreshPending = false;
        return true;
      });
      if (changed) this.channel.postMessage("updated");
      return state;
    }
    async run() {
      if (this.running) {
        this.wakePending = true;
        return;
      }
      this.running = true;
      window.clearTimeout(this.timer);
      let next;
      try {
        const claim = await this.claim();
        let state = claim.state;
        this.publish(state.data);
        const { lease } = claim;
        if (lease) {
          let outcome;
          try {
            const remaining = lease.deadline - Date.now();
            if (remaining <= 0) throw new DOMException("\u671F\u9650\u5207\u308C", "TimeoutError");
            outcome = await this.fetchUpdate(state.data, remaining);
          } catch (error) {
            outcome = error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "error";
            console.warn("[AtCoder Sidebar]", this.url, error);
          }
          state = await this.finish(lease, outcome);
          this.publish(state.data);
        }
        if (state.interval >= 0) next = state.lease?.deadline ?? state.next;
      } catch (error) {
        console.error("[AtCoder Sidebar]", this.url, error);
        next = Date.now() + 1e4;
      } finally {
        this.running = false;
        if (this.wakePending) {
          this.wakePending = false;
          next = Date.now();
        }
        if (next !== void 0) {
          const delay = Math.min(2147483647, Math.max(0, next - Date.now()));
          this.timer = window.setTimeout(() => void this.run(), delay);
        }
      }
    }
  };

  // src/JudgeScheduler.ts
  var logIntervalMs = 5e3;
  var historyLifetimeMs = 30 * 6e4;
  var waitingIcon = 'img[src$="/assets/icon/waiting.gif"]';
  function newestFirst(a, b) {
    return b.length - a.length || b.localeCompare(a);
  }
  function recentIds(pending, completed) {
    return [...pending, ...completed.map((entry) => entry.id)].sort(newestFirst).slice(0, Settings.value.queueMaxEntries);
  }
  function trimHistory(queue, now) {
    const unexpired = queue.completed.filter((verdict) => verdict.finishedAt === void 0 || now - verdict.finishedAt < historyLifetimeMs);
    const visible = new Set(recentIds(queue.ids, unexpired));
    const completed = unexpired.filter((verdict) => visible.has(verdict.id)).map((verdict) => verdict.finishedAt === void 0 ? { ...verdict, finishedAt: now } : verdict);
    const lastNotice = queue.lastNotice && now - queue.lastNotice.time < historyLifetimeMs ? queue.lastNotice : void 0;
    if (completed.length === queue.completed.length && completed.every((entry, index) => entry === queue.completed[index]) && lastNotice === queue.lastNotice) return queue;
    const retained = /* @__PURE__ */ new Set([...queue.ids, ...completed.map((entry) => entry.id)]);
    const provisional = Object.fromEntries(Object.entries(queue.provisional ?? {}).filter(([id]) => retained.has(id)));
    const problems = Object.fromEntries(Object.entries(queue.problems ?? {}).filter(([id]) => retained.has(id)));
    return { ...queue, completed, provisional, problems, lastNotice };
  }
  function isWaiting(element) {
    return Boolean(element.querySelector(".waiting-judge, " + waitingIcon));
  }
  function readSubmissions() {
    const submissions = /* @__PURE__ */ new Map();
    for (const row of document.querySelectorAll("tbody tr")) {
      let id = row.querySelector(".submission-score[data-id], .waiting-judge[data-id]")?.getAttribute("data-id");
      if (!id) {
        for (const link of row.querySelectorAll('a[href*="/submissions/"]')) {
          id = link.pathname.match(/\/submissions\/(\d+)\/?$/)?.[1];
          if (id) break;
        }
      }
      if (!id || !/^\d+$/.test(id)) continue;
      const task = row.querySelector('a[href*="/tasks/"]');
      const problem = task?.textContent.replace(/\s+/g, " ").trim() || task?.pathname.match(/_([a-z][a-z0-9]*)$/i)?.[1].toUpperCase();
      submissions.set(id, { id, problem, pending: isWaiting(row) });
    }
    return [...submissions.values()];
  }
  function parseVerdict(id, html) {
    const doc = new DOMParser().parseFromString("<table><tr>" + html + "</tr></table>", "text/html");
    const cell = doc.querySelector("td");
    if (!cell) return;
    const text = cell.textContent.replace(/\d+\s*\/\s*\d+/g, " ");
    const final = text === cell.textContent && !cell.classList.contains("waiting-judge") && !isWaiting(cell);
    const status2 = final ? (cell.querySelector(".label") ?? cell).textContent.trim() : text.match(/\b(?:WA|TLE|MLE|RE|CE|OLE|IE|PE|QLE|JE)\b/)?.[0];
    if (!status2 || !/^[A-Z]{2,5}$/.test(status2) || status2 === "WJ" || status2 === "WR") return;
    return { id, status: status2, final };
  }
  var JudgeScheduler = class extends NewScheduler {
    revision = 0;
    logTimer;
    historyTimer;
    latestQueue;
    initialized = false;
    announced = /* @__PURE__ */ new Set();
    rowsKey = "";
    constructor(url) {
      super(url);
    }
    start() {
      let interval = Settings.pollInterval("judgeUpdateInterval");
      let entries = Settings.value.queueMaxEntries;
      Settings.events.addEventListener("changed", () => {
        const next = Settings.pollInterval("judgeUpdateInterval");
        if (next !== interval) {
          interval = next;
          void this.reschedule();
        }
        if (entries !== Settings.value.queueMaxEntries) {
          entries = Settings.value.queueMaxEntries;
          if (this.latestQueue) this.publishHistory(this.latestQueue);
        }
      });
      super.start();
      const submissionsPath = new URL(this.url).pathname.replace(/\/status\/json$/, "");
      if (location.pathname.replace(/\/$/, "") !== submissionsPath) return;
      const discovered = readSubmissions();
      if (!discovered.length) return;
      void this.changeData((queue) => {
        const added = discovered.filter((row) => row.pending && !queue.ids.includes(row.id)).map((row) => row.id);
        const ids = [...queue.ids, ...added];
        const tracked = /* @__PURE__ */ new Set([...ids, ...queue.completed.map((verdict) => verdict.id)]);
        const problems = { ...queue.problems };
        let namesChanged = false;
        for (const { id, problem } of discovered) {
          if (!problem || !tracked.has(id) || problems[id] === problem) continue;
          problems[id] = problem;
          namesChanged = true;
        }
        if (!added.length) return namesChanged ? { ...queue, problems } : queue;
        const completed = queue.completed.filter((verdict) => !added.includes(verdict.id));
        const provisional = { ...queue.provisional };
        for (const id of added) delete provisional[id];
        return { ...queue, ids, revision: queue.revision + 1, provisional, completed, problems };
      });
    }
    initialData() {
      return { ids: [], revision: 0, completed: [] };
    }
    interval(queue) {
      return queue.ids.length ? Math.max(Settings.pollInterval("judgeUpdateInterval"), queue.serverInterval ?? 0) : -1;
    }
    async fetchUpdate(queue, timeout) {
      const url = new URL(this.url);
      url.searchParams.set("reload", "true");
      for (const id of queue.ids) url.searchParams.append("sids[]", id);
      const response = await API.json(url.href, timeout);
      const entries = queue.ids.flatMap((id) => {
        const html = response?.Result?.[id]?.Html;
        return typeof html === "string" && html.trim() ? [{ id, html }] : [];
      });
      if (!entries.length) throw new Error("\u8FFD\u8DE1\u4E2D\u306E\u63D0\u51FA\u306E\u5224\u5B9A\u3092\u53D6\u5F97\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F");
      const verdicts = entries.flatMap(({ id, html }) => {
        const verdict = parseVerdict(id, html);
        return verdict ? [verdict] : [];
      });
      const serverInterval = typeof response.Interval === "number" && Number.isFinite(response.Interval) ? response.Interval : void 0;
      return (current) => {
        const provisional = { ...current.provisional };
        const completed = [];
        const now = Date.now();
        for (const { final, ...verdict } of verdicts) {
          if (final) {
            completed.push({ ...verdict, finishedAt: now });
          } else {
            provisional[verdict.id] ??= verdict;
          }
        }
        const ids = current.ids.filter((id) => !completed.some((verdict) => verdict.id === id));
        const lastNotice = completed.length ? { time: now, results: completed.map(({ id, status: status2 }) => ({
          id,
          status: provisional[id]?.status ?? status2,
          problem: current.problems?.[id]
        })) } : current.lastNotice;
        return {
          ...current,
          ids,
          revision: current.revision + Number(completed.length > 0),
          serverInterval: ids.length ? serverInterval : void 0,
          provisional,
          completed: [...current.completed, ...completed],
          lastNotice
        };
      };
    }
    announce(verdict) {
      if (this.announced.has(verdict.id)) return;
      this.announced.add(verdict.id);
      this.dispatchEvent(new CustomEvent("verdict", { detail: verdict }));
    }
    publish(queue) {
      this.latestQueue = queue;
      if (!this.initialized) {
        for (const verdict of queue.completed) this.announced.add(verdict.id);
        for (const verdict of queue.lastNotice?.results ?? []) this.announced.add(verdict.id);
        this.initialized = true;
      }
      for (const verdict of Object.values(queue.provisional ?? {})) {
        this.announce({ ...verdict, problem: queue.problems?.[verdict.id] });
      }
      for (const verdict of queue.lastNotice?.results ?? []) this.announce(verdict);
      for (const { id, status: status2 } of queue.completed) this.announce({ id, status: status2, problem: queue.problems?.[id] });
      this.publishHistory(queue);
      if (this.revision === queue.revision) return;
      this.revision = queue.revision;
      const log = () => console.log("[AtCoder Sidebar] \u30B8\u30E3\u30C3\u30B8\u5F85\u6A5F\u30AD\u30E5\u30FC", queue.ids);
      log();
      if (queue.completed.length) console.log("[AtCoder Sidebar] \u30B8\u30E3\u30C3\u30B8\u7D50\u679C", queue.completed);
      window.clearInterval(this.logTimer);
      if (queue.ids.length) this.logTimer = window.setInterval(log, logIntervalMs);
      this.dispatchEvent(new CustomEvent("queuechange", {
        detail: { ids: queue.ids, revision: queue.revision }
      }));
    }
    publishHistory(queue) {
      const now = Date.now();
      const history = trimHistory(queue, now);
      if (history !== queue) void this.changeData((current) => trimHistory(current, Date.now()));
      window.clearTimeout(this.historyTimer);
      const expires = [
        ...history.completed.map((verdict) => verdict.finishedAt + historyLifetimeMs),
        ...history.lastNotice ? [history.lastNotice.time + historyLifetimeMs] : []
      ];
      if (expires.length) {
        this.historyTimer = window.setTimeout(() => {
          if (this.latestQueue) this.publishHistory(this.latestQueue);
        }, Math.max(0, Math.min(...expires) - now));
      }
      const completed = new Map(history.completed.map((verdict) => [verdict.id, verdict.status]));
      const rows = recentIds(history.ids, history.completed).map((id) => ({
        id,
        status: completed.get(id) ?? history.provisional?.[id]?.status ?? "WJ",
        problem: history.problems?.[id]
      }));
      const key2 = JSON.stringify(rows);
      if (this.rowsKey === key2) return;
      this.rowsKey = key2;
      this.dispatchEvent(new CustomEvent("queueview", { detail: rows }));
    }
  };

  // src/JudgeNotices.ts
  var JudgeNotices = class {
    constructor(contestId) {
      this.contestId = contestId;
      document.body.append(this.list);
      Settings.events.addEventListener("changed", () => {
        if (!Settings.value.judgeNotifications) this.list.replaceChildren();
      });
    }
    contestId;
    list = createElement("div", {
      id: "acs-judge-notices",
      attributes: { "aria-label": "\u30B8\u30E3\u30C3\u30B8\u7D50\u679C\u306E\u901A\u77E5", "aria-live": "polite" }
    });
    show({ id, problem, status: status2 }) {
      if (!Settings.value.judgeNotifications) return;
      const title = problem || "\u63D0\u51FA #" + id;
      const detail = createElement("a", { className: "acs-judge-notice-message", text: title, attributes: {
        href: "/contests/" + encodeURIComponent(this.contestId) + "/submissions/" + id,
        title
      } });
      const verdict = createElement("strong", { className: "acs-judge-status", text: status2 });
      const close = createElement("button", {
        className: "acs-judge-notice-close",
        text: "\xD7",
        attributes: { type: "button", "aria-label": "\u63D0\u51FA #" + id + " \u306E\u901A\u77E5\u3092\u9589\u3058\u308B" }
      });
      const card = createElement("div", {
        className: "acs-judge-notice",
        attributes: { "data-acs-judge-status": status2 }
      }, [detail, verdict, close]);
      close.addEventListener("click", () => card.remove());
      this.list.prepend(card);
    }
  };

  // src/ResultsScheduler.ts
  var publicationInterval = 12e4;
  var resultsCacheLifetime = 30 * 6e4;
  var ResultsScheduler = class extends NewScheduler {
    displayed;
    constructor(url) {
      super(url);
    }
    get performances() {
      return this.displayed?.performances;
    }
    initialData() {
      return null;
    }
    interval(snapshot) {
      return snapshot ? -1 : publicationInterval;
    }
    resumeInterval(_snapshot, age) {
      return age >= resultsCacheLifetime ? publicationInterval : void 0;
    }
    retryInterval() {
      return publicationInterval;
    }
    async fetchUpdate(_snapshot, timeout) {
      const results = await API.json(this.url, timeout);
      const performances = /* @__PURE__ */ new Map();
      for (const row of results ?? []) {
        if (row.IsRated === true && typeof row.UserScreenName === "string" && Number.isFinite(row.Performance)) {
          performances.set(row.UserScreenName, displayPerformance(row.Performance));
        }
      }
      if (!performances.size) return (current) => current;
      const snapshot = { id: crypto.randomUUID(), performances };
      return () => snapshot;
    }
    publish(snapshot) {
      if (!snapshot || snapshot.id === this.displayed?.id) return;
      this.displayed = snapshot;
      this.dispatchEvent(new Event("updated"));
    }
  };

  // src/StandingsScheduler.ts
  var fixedCacheLifetime = 30 * 6e4;
  var StandingsScheduler = class extends NewScheduler {
    constructor(url, forcePredictedPerf = false) {
      super(url, forcePredictedPerf ? 3 : 2);
      this.forcePredictedPerf = forcePredictedPerf;
    }
    forcePredictedPerf;
    displayed;
    start() {
      let interval = Settings.value.updateInterval;
      Settings.events.addEventListener("changed", () => {
        if (Settings.value.updateInterval === interval) return;
        interval = Settings.value.updateInterval;
        void this.reschedule();
      });
      super.start();
    }
    requestRefresh(queueRevision) {
      return this.refreshFor(queueRevision);
    }
    initialData() {
      return null;
    }
    interval(snapshot) {
      return snapshot?.data.fixed ? -1 : Settings.pollInterval();
    }
    resumeInterval(snapshot, age) {
      return snapshot?.data.fixed && age >= fixedCacheLifetime ? Settings.pollInterval() : void 0;
    }
    async fetchUpdate(_snapshot, timeout) {
      const raw = await API.json(this.url, timeout);
      const snapshot = { id: crypto.randomUUID(), data: Standings.process(raw, this.forcePredictedPerf) };
      return () => snapshot;
    }
    publish(snapshot) {
      if (!snapshot || snapshot.id === this.displayed) return;
      this.displayed = snapshot.id;
      Standings.apply(snapshot.data);
    }
  };

  // src/SettingHTML.ts
  var tabs = [
    { id: "standings", label: "\u9806\u4F4D\u8868" },
    { id: "difficulty", label: "\u96E3\u6613\u5EA6" },
    { id: "queue", label: "\u30AD\u30E5\u30FC" },
    { id: "all", label: "All" }
  ];
  var SettingHTML = class {
    static open() {
      if (document.querySelector("#acs-settings-dialog[open]")) return;
      const initial = Settings.value;
      const dialog = createElement("dialog", {
        id: "acs-settings-dialog",
        attributes: { "aria-labelledby": "acs-settings-title" }
      });
      const form = createElement("form");
      form.noValidate = true;
      const bar = createElement("div", {
        className: "acs-settings-tabs",
        attributes: { role: "tablist", "aria-label": "\u8A2D\u5B9A\u30AB\u30C6\u30B4\u30EA" }
      });
      const panels = /* @__PURE__ */ new Map();
      const buttons = /* @__PURE__ */ new Map();
      form.append(createElement("h3", { id: "acs-settings-title", text: "AtCoder Sidebar \u8A2D\u5B9A" }), bar);
      for (const { id, label } of tabs) {
        const buttonId = "acs-settings-tab-" + id;
        const panelId = "acs-settings-panel-" + id;
        const button = createElement("button", {
          id: buttonId,
          className: "acs-tab-button",
          text: label,
          attributes: { type: "button", role: "tab", "aria-controls": panelId }
        });
        const panel = createElement("section", {
          id: panelId,
          className: "acs-settings-panel",
          attributes: { role: "tabpanel", "aria-labelledby": buttonId }
        });
        button.addEventListener("click", () => select(id));
        buttons.set(id, button);
        panels.set(id, panel);
        bar.append(button);
        form.append(panel);
      }
      function select(id) {
        for (const tab of tabs) {
          const active = tab.id === id;
          const button = buttons.get(tab.id);
          button.classList.toggle("is-active", active);
          button.setAttribute("aria-selected", String(active));
          button.tabIndex = active ? 0 : -1;
          panels.get(tab.id).hidden = !active;
        }
      }
      bar.addEventListener("keydown", (event) => {
        const focused = tabs.findIndex((tab) => buttons.get(tab.id) === event.target);
        if (focused < 0) return;
        let index = focused;
        switch (event.key) {
          case "ArrowLeft":
            index = (focused + tabs.length - 1) % tabs.length;
            break;
          case "ArrowRight":
            index = (focused + 1) % tabs.length;
            break;
          case "Home":
            index = 0;
            break;
          case "End":
            index = tabs.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        const id = tabs[index].id;
        select(id);
        buttons.get(id).focus();
      });
      select("standings");
      const numbers = /* @__PURE__ */ new Map();
      const toggles = /* @__PURE__ */ new Map();
      function row(tab, label) {
        panels.get(tab).append(createElement("div", { className: "acs-settings-row" }, [label]));
      }
      function number(tab, key2, label) {
        const input = createElement("input", { attributes: {
          type: "number",
          step: key2 === "queueMaxEntries" ? "1" : "any",
          required: "",
          value: String(initial[key2])
        } });
        row(tab, createElement("label", { text: label }, [input]));
        numbers.set(key2, { tab, input });
      }
      function toggle(tab, key2, label) {
        const input = createElement("input", { attributes: { type: "checkbox" } });
        input.checked = initial[key2];
        row(tab, createElement("label", {}, [input, document.createTextNode(" " + label)]));
        toggles.set(key2, input);
      }
      function predictionNote(tab) {
        panels.get(tab).append(createElement("small", { text: "\u203B \u4E88\u6E2C\u5024\u306F\u76EE\u5B89\u3067\u3059\u3002\u6B63\u78BA\u6027\u306F\u4FDD\u8A3C\u3055\u308C\u307E\u305B\u3093\u3002" }));
      }
      toggle("standings", "showStandingsPage", "\u9806\u4F4D\u8868\u30BF\u30D6\u3092\u8868\u793A");
      number("standings", "updateInterval", "\u9806\u4F4D\u8868\u306E\u66F4\u65B0\u9593\u9694 (\u79D2)");
      toggle("standings", "showPerf", "\u9806\u4F4D\u5217\u306EPerf\u5207\u308A\u66FF\u3048\u3092\u6709\u52B9\u306B\u3059\u308B");
      predictionNote("standings");
      toggle("difficulty", "showDifficultyPage", "\u96E3\u6613\u5EA6\u30BF\u30D6\u3092\u8868\u793A");
      toggle("difficulty", "showDifficulty", "\u554F\u984C\u306E\u63A8\u5B9A\u96E3\u6613\u5EA6\u3092\u8868\u793A");
      predictionNote("difficulty");
      toggle("queue", "showQueuePage", "\u30AD\u30E5\u30FC\u30BF\u30D6\u3092\u8868\u793A");
      number("queue", "judgeUpdateInterval", "\u30B8\u30E3\u30C3\u30B8\u7D50\u679C\u306E\u78BA\u8A8D\u9593\u9694 (\u79D2)");
      number("queue", "queueMaxEntries", "\u30AD\u30E5\u30FC\u306E\u6700\u5927\u8868\u793A\u4EF6\u6570");
      toggle("queue", "judgeNotifications", "\u30B8\u30E3\u30C3\u30B8\u7D50\u679C\u3092\u901A\u77E5");
      number("all", "panelWidth", "\u30D1\u30CD\u30EB\u5E45 (px)");
      number("all", "panelHeight", "\u30D1\u30CD\u30EB\u9AD8\u3055 (px)");
      const accent = createElement("input", { attributes: { type: "color", value: initial.accentColor } });
      row("all", createElement("label", { text: "\u30A2\u30AF\u30BB\u30F3\u30C8\u8272 " }, [accent]));
      toggle("all", "hidePageClock", "\u30B5\u30A4\u30C9\u30D0\u30FC\u3092\u958B\u3044\u3066\u3044\u308B\u9593\u306F AtCoder \u672C\u4F53\u306E\u6642\u8A08\u3092\u96A0\u3059");
      const message = createElement("output", { attributes: { "aria-live": "polite" } });
      const cancel = createElement("button", {
        className: "acs-settings-cancel",
        text: "\u30AD\u30E3\u30F3\u30BB\u30EB",
        attributes: { type: "button" }
      });
      cancel.addEventListener("click", () => dialog.close());
      const save = createElement("button", {
        className: "acs-settings-save",
        text: "\u4FDD\u5B58",
        attributes: { type: "submit" }
      });
      form.append(message, createElement("div", { className: "acs-settings-actions" }, [cancel, save]));
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        const config = { ...Settings.value };
        for (const [key2, { tab, input }] of numbers) {
          const value = input.valueAsNumber;
          if (!isValidNumericSetting(key2, value)) {
            select(tab);
            input.focus();
            message.value = key2 === "queueMaxEntries" ? "1\u4EE5\u4E0A\u306E\u6574\u6570\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044" : "\u6B63\u306E\u6570\u5024\u3092\u5165\u529B\u3057\u3066\u304F\u3060\u3055\u3044";
            return;
          }
          if (value !== initial[key2]) config[key2] = value;
        }
        for (const [key2, input] of toggles) {
          if (input.checked !== initial[key2]) config[key2] = input.checked;
        }
        if (accent.value !== initial.accentColor) config.accentColor = accent.value;
        try {
          Settings.save(config);
          dialog.close();
        } catch (error) {
          message.value = "\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F\u3002" + (error instanceof Error ? error.message : "");
        }
      });
      dialog.append(form);
      dialog.addEventListener("close", () => dialog.remove(), { once: true });
      document.body.append(dialog);
      dialog.showModal();
    }
  };

  // src/sidebar.css
  var sidebar_default = 'body:has(#acs-sidebar.is-open.acs-hide-clock) #fixed-server-timer {\n    display: none !important;\n}\n\n:root {\n    --acs-bg: #fff;\n    --acs-ink: #333;\n    --acs-surface: color-mix(in srgb, var(--acs-bg) 94%, var(--acs-ink));\n    --acs-panel-width: 340px;\n    --acs-panel-height: 340px;\n    --acs-drawer-width: min(var(--acs-panel-width), calc(100vw - 44px));\n    --acs-drawer-height: min(var(--acs-panel-height), calc(100vh - 44px));\n}\n\n#acs-sidebar {\n    position: fixed;\n    z-index: 9998;\n    display: flex;\n    flex-direction: column;\n    box-sizing: border-box;\n    color: var(--acs-ink);\n    width: var(--acs-drawer-width);\n    height: var(--acs-drawer-height);\n    overflow: hidden;\n    background: var(--acs-bg);\n    border: 1px solid #ccc;\n    border-radius: var(--acs-corners);\n    box-shadow: -2px -2px 12px rgba(0, 0, 0, 0.15);\n    transform: translate(var(--acs-slide-x, 0), var(--acs-slide-y, 0));\n    visibility: hidden;\n    transition: transform 0.3s ease, visibility 0s 0.3s;\n}\n\n#acs-sidebar.is-open {\n    transform: none;\n    visibility: visible;\n    transition-delay: 0s;\n}\n\n#acs-sidebar-toggle {\n    position: fixed;\n    z-index: 9999;\n    width: max-content;\n    height: max-content;\n    white-space: nowrap;\n    padding: 12px 6px;\n    color: var(--acs-accent-ink);\n    font-size: 13px;\n    writing-mode: vertical-rl;\n    cursor: grab;\n    touch-action: none;\n    user-select: none;\n    background: var(--acs-accent);\n    border: 0;\n    border-radius: var(--acs-corners);\n    transition: transform 0.3s ease;\n}\n\n#acs-sidebar-toggle[hidden], .acs-tab-button[hidden], .acs-settings-panel[hidden] {\n    display: none;\n}\n\n#acs-sidebar[data-edge="left"], #acs-sidebar-toggle[data-edge="left"] {\n    left: 0;\n    --acs-corners: 0 5px 5px 0;\n    --acs-slide-x: -100%;\n    --acs-open-x: var(--acs-drawer-width);\n}\n#acs-sidebar[data-edge="right"], #acs-sidebar-toggle[data-edge="right"] {\n    right: 0;\n    --acs-corners: 5px 0 0 5px;\n    --acs-slide-x: 100%;\n    --acs-open-x: calc(-1 * var(--acs-drawer-width));\n}\n#acs-sidebar[data-edge="left"], #acs-sidebar[data-edge="right"],\n#acs-sidebar-toggle[data-edge="left"], #acs-sidebar-toggle[data-edge="right"] {\n    top: var(--acs-along);\n    translate: 0 var(--acs-offset);\n}\n#acs-sidebar[data-edge="top"], #acs-sidebar-toggle[data-edge="top"] {\n    top: 0;\n    --acs-corners: 0 0 5px 5px;\n    --acs-slide-y: -100%;\n    --acs-open-y: var(--acs-drawer-height);\n}\n#acs-sidebar[data-edge="bottom"], #acs-sidebar-toggle[data-edge="bottom"] {\n    bottom: 0;\n    --acs-corners: 5px 5px 0 0;\n    --acs-slide-y: 100%;\n    --acs-open-y: calc(-1 * var(--acs-drawer-height));\n}\n#acs-sidebar[data-edge="top"], #acs-sidebar[data-edge="bottom"],\n#acs-sidebar-toggle[data-edge="top"], #acs-sidebar-toggle[data-edge="bottom"] {\n    left: var(--acs-along);\n    translate: var(--acs-offset) 0;\n}\n#acs-sidebar-toggle[data-edge="top"], #acs-sidebar-toggle[data-edge="bottom"] {\n    writing-mode: horizontal-tb;\n    padding: 6px 12px;\n}\n#acs-sidebar-toggle.is-open {\n    cursor: pointer;\n    transform: translate(var(--acs-open-x, 0), var(--acs-open-y, 0));\n}\n#acs-sidebar-toggle.is-dragging {\n    inset: var(--acs-drag-y) auto auto var(--acs-drag-x);\n    transition: none;\n    transform: none;\n    translate: none;\n    cursor: grabbing;\n}\n\n#acs-tab-bar {\n    display: flex;\n    flex-shrink: 0;\n    align-items: center;\n    min-width: 0;\n    overflow-x: auto;\n    background: var(--acs-surface);\n    border-bottom: 2px solid var(--acs-accent);\n}\n\n.acs-tab-button {\n    flex: 0 0 auto;\n    padding: 6px 14px;\n    margin-bottom: -2px;\n    color: var(--acs-ink);\n    font-size: 12px;\n    font-weight: bold;\n    white-space: nowrap;\n    cursor: pointer;\n    background: none;\n    border: 0;\n    border-bottom: 2px solid transparent;\n}\n\n.acs-tab-button.is-active {\n    color: var(--acs-accent-ink);\n    background: var(--acs-accent);\n    border-bottom-color: var(--acs-accent);\n}\n\n#acs-clock {\n    flex: 0 0 auto;\n    padding: 0 10px;\n    margin-left: auto;\n    color: var(--acs-ink);\n    font-size: 12px;\n    font-weight: bold;\n    font-variant-numeric: tabular-nums;\n    white-space: nowrap;\n}\n\n.acs-panel-content {\n    display: none;\n    flex: 1;\n    min-height: 0;\n    padding: 0 8px 8px;\n    overflow: auto;\n}\n\n.acs-panel-content.is-active {\n    display: block;\n}\n\n.acs-message {\n    padding: 16px;\n    color: var(--acs-ink);\n    font-size: 12px;\n    text-align: center;\n}\n\n.acs-queue-list {\n    margin: 0;\n    padding: 0;\n    list-style: none;\n}\n\n.acs-queue-list li {\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    padding: 9px 4px;\n    border-bottom: 1px solid #eee;\n    font-size: 12px;\n}\n\n.acs-queue-list a, .acs-judge-notice-message {\n    flex: 1;\n    min-width: 0;\n    overflow: hidden;\n    text-overflow: ellipsis;\n    white-space: nowrap;\n}\n\n.acs-judge-status {\n    flex: 0 0 auto;\n    min-width: 3.4ch;\n    padding: 2px 6px;\n    border-radius: 4px;\n    color: var(--acs-verdict-ink);\n    background: var(--acs-verdict-bg);\n    text-align: center;\n    font-variant-numeric: tabular-nums;\n}\n\n[data-acs-judge-status] {\n    --acs-verdict-ink: #8a4100;\n    --acs-verdict-bg: #fff0db;\n}\n\n[data-acs-judge-status="AC"] {\n    --acs-verdict-ink: #11643b;\n    --acs-verdict-bg: #e3f5ea;\n}\n\n[data-acs-judge-status="WA"] {\n    --acs-verdict-ink: #981b21;\n    --acs-verdict-bg: #ffe9ea;\n}\n\n[data-acs-judge-status="WJ"], [data-acs-judge-status="WR"] {\n    --acs-verdict-ink: #374760;\n    --acs-verdict-bg: #e9eef7;\n}\n\n#acs-judge-notices {\n    position: fixed;\n    z-index: 10000;\n    top: 56px;\n    right: 16px;\n    display: grid;\n    gap: 8px;\n    justify-items: end;\n    width: min(340px, calc(100vw - 32px));\n    max-height: min(50vh, 320px);\n    overflow: auto;\n    pointer-events: none;\n}\n\n.acs-judge-notice {\n    display: flex;\n    align-items: center;\n    gap: 8px;\n    box-sizing: border-box;\n    width: min(260px, 100%);\n    padding: 8px 10px 8px 12px;\n    color: var(--acs-ink);\n    background: var(--acs-bg);\n    border: 1px solid #ccc;\n    border-left: 3px solid var(--acs-verdict-ink);\n    border-radius: 5px;\n    pointer-events: auto;\n}\n\n.acs-judge-notice[data-acs-judge-status="AC"] {\n    width: 100%;\n    padding: 12px 12px 12px 14px;\n    border-left-width: 5px;\n}\n\n.acs-judge-notice[data-acs-judge-status="AC"] .acs-judge-status {\n    padding: 4px 10px;\n    font-size: 24px;\n    line-height: 1.2;\n}\n\n.acs-judge-notice-message { font-weight: bold; }\n.acs-judge-notice-close {\n    color: inherit;\n    font-size: 18px;\n    line-height: 1;\n    background: none;\n    border: 0;\n    cursor: pointer;\n}\n\n.acs-problems-table {\n    width: 100%;\n    font-size: 11px;\n    table-layout: fixed;\n    border-collapse: collapse;\n}\n\n.acs-problems-table th {\n    padding: 3px 4px;\n    font-size: 10px;\n    text-align: center;\n    background: var(--acs-surface);\n    border-bottom: 2px solid #ccc;\n}\n\n.acs-problems-table th:nth-child(1) { width: 36px; }\n.acs-problems-table th:nth-child(2) { width: 54px; }\n.acs-problems-table th:nth-child(3) { width: auto; }\n\n.acs-problems-table td {\n    padding: 3px 4px;\n    text-align: center;\n    vertical-align: middle;\n    border-bottom: 1px solid #eee;\n}\n\n.acs-problem-label a {\n    color: inherit;\n    font-weight: bold;\n    text-decoration: underline var(--acs-accent) 2px;\n}\n\n.acs-problem-label a:hover {\n    text-decoration: underline;\n}\n\n.acs-rate-bar {\n    position: relative;\n    display: flex;\n    width: 100%;\n    height: 10px;\n    overflow: hidden;\n    border-radius: 2px;\n}\n\n.acs-rate-bar > span {\n    display: block;\n    height: 100%;\n}\n\n.acs-rate-bar.is-low-sample > span:not(.acs-difficulty-marker) { opacity: 0.4; }\n.acs-difficulty-marker {\n    position: absolute;\n    top: 0;\n    width: 2px;\n    background: #111;\n    box-shadow: 0 0 0 1px white;\n    transform: translateX(-50%);\n}\n\n.acs-standings-table {\n    font-size: 12px;\n    white-space: nowrap;\n    border-spacing: 0;\n    border-collapse: separate;\n}\n\n.acs-standings-table th,\n.acs-standings-table td {\n    padding: 4px 5px;\n    text-align: center;\n    border-bottom: 1px solid #eee;\n}\n\n.acs-standings-table thead th {\n    position: sticky;\n    top: 0;\n    z-index: 2;\n    background: var(--acs-surface);\n    border-bottom: 2px solid #ccc;\n}\n\n.acs-sticky {\n    position: sticky;\n    z-index: 1;\n    background: var(--acs-bg);\n}\n\n.acs-standings-table { --acs-rank-width: 48px; }\n.acs-standings-table.has-perf-switch { --acs-rank-width: 62px; }\n\n.acs-sticky-rank {\n    left: 0;\n    box-sizing: border-box;\n    min-width: var(--acs-rank-width);\n}\n.acs-sticky-user { left: var(--acs-rank-width); }\n\n.acs-rank-switch {\n    padding: 0;\n    color: inherit;\n    font: inherit;\n    cursor: pointer;\n    text-decoration: underline;\n    text-underline-offset: 2px;\n    background: none;\n    border: 0;\n}\n\nthead .acs-sticky {\n    z-index: 3;\n    background: var(--acs-surface);\n}\n\n.acs-user {\n    width: 90px;\n    max-width: 90px;\n    overflow: hidden;\n    text-align: left !important;\n    text-overflow: ellipsis;\n}\n\n.acs-status-ac { color: #009900; font-weight: bold; }\n.acs-status-wa { color: #cc0000; }\n\n.acs-current-user td, .acs-solved-problem td { color: #222; }\n.acs-current-user td { background: #fff176 !important; }\n.acs-solved-problem td { background: #81c784 !important; }\n\n#acs-settings-dialog {\n    width: 360px;\n    max-width: calc(100vw - 32px);\n    border: 0;\n    margin: auto;\n    padding: 20px;\n    background: #fff;\n    border-radius: 8px;\n    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3);\n}\n\n#acs-settings-dialog::backdrop {\n    background: rgba(0, 0, 0, 0.5);\n}\n\n#acs-settings-dialog h3 {\n    margin-top: 0;\n    font-size: 16px;\n}\n\n.acs-settings-tabs {\n    display: flex;\n    overflow-x: auto;\n    background: var(--acs-surface);\n    border-bottom: 2px solid var(--acs-accent);\n}\n\n.acs-settings-tabs .acs-tab-button:focus-visible {\n    outline: 2px solid currentColor;\n    outline-offset: -4px;\n}\n\n.acs-settings-panel {\n    min-height: 160px;\n    padding-top: 14px;\n}\n\n.acs-settings-row { margin-bottom: 12px; }\n\n.acs-settings-row label {\n    display: block;\n    margin-bottom: 4px;\n    color: #333;\n    font-size: 12px;\n    text-align: left;\n}\n\n.acs-settings-row input[type="number"] {\n    box-sizing: border-box;\n    width: 100%;\n    padding: 4px;\n    border: 1px solid #ccc;\n    border-radius: 4px;\n}\n\n.acs-settings-actions {\n    display: flex;\n    gap: 10px;\n    justify-content: flex-end;\n    margin-top: 20px;\n}\n\n.acs-settings-actions button {\n    padding: 6px 12px;\n    font-size: 12px;\n    cursor: pointer;\n    border-radius: 4px;\n}\n\n.acs-settings-cancel {\n    color: #333;\n    background: #eee;\n    border: 1px solid #ccc;\n}\n\n.acs-settings-save {\n    color: var(--acs-accent-ink);\n    background: var(--acs-accent);\n    border: 0;\n}\n';

  // src/dock.ts
  var edges = ["right", "left", "bottom", "top"];
  var key = "drawer-position";
  function readPosition() {
    const saved = Storage.getPersistent(key);
    if (saved?.edge && edges.includes(saved.edge) && typeof saved.fraction === "number" && Number.isFinite(saved.fraction) && saved.fraction >= 0 && saved.fraction <= 1) {
      return { edge: saved.edge, fraction: saved.fraction };
    }
    return { edge: "right", fraction: 1 };
  }
  function attachDock(button, panel, toggle) {
    let position = readPosition();
    let drag;
    let suppressClick = false;
    const place = () => {
      for (const element of [button, panel]) {
        element.dataset.edge = position.edge;
        element.style.setProperty("--acs-along", position.fraction * 100 + "%");
        element.style.setProperty("--acs-offset", -position.fraction * 100 + "%");
      }
    };
    place();
    button.addEventListener("pointerdown", (event) => {
      if (drag || !event.isPrimary || event.button !== 0) return;
      suppressClick = false;
      if (button.getAttribute("aria-expanded") === "true") return;
      const rect = button.getBoundingClientRect();
      drag = {
        id: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        dx: event.clientX - rect.left,
        dy: event.clientY - rect.top,
        moved: false
      };
      button.setPointerCapture(event.pointerId);
    });
    button.addEventListener("pointermove", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      if (!drag.moved && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 5) return;
      drag.moved = true;
      button.classList.add("is-dragging");
      const viewport = document.documentElement;
      const left = Math.max(0, Math.min(event.clientX - drag.dx, viewport.clientWidth - button.offsetWidth));
      const top = Math.max(0, Math.min(event.clientY - drag.dy, viewport.clientHeight - button.offsetHeight));
      button.style.setProperty("--acs-drag-x", left + "px");
      button.style.setProperty("--acs-drag-y", top + "px");
    });
    button.addEventListener("pointerup", (event) => {
      if (!drag || drag.id !== event.pointerId) return;
      suppressClick = drag.moved;
      drag = void 0;
      button.classList.remove("is-dragging");
      if (!suppressClick) return;
      const width = document.documentElement.clientWidth;
      const height = document.documentElement.clientHeight;
      const x = event.clientX, y = event.clientY;
      const distance = { left: x, right: width - x, top: y, bottom: height - y };
      const edge = edges.reduce((best, next) => distance[next] < distance[best] ? next : best, position.edge);
      const vertical = edge === "left" || edge === "right";
      button.dataset.edge = edge;
      const size = vertical ? button.offsetHeight : button.offsetWidth;
      const travel = (vertical ? height : width) - size;
      const fraction = travel > 0 ? ((vertical ? y : x) - size / 2) / travel : 0;
      position = { edge, fraction: Math.max(0, Math.min(1, fraction)) };
      place();
      try {
        Storage.setPersistent(key, position);
      } catch (error) {
        console.warn("[AtCoder Sidebar] \u30DC\u30BF\u30F3\u4F4D\u7F6E\u3092\u4FDD\u5B58\u3067\u304D\u307E\u305B\u3093\u3067\u3057\u305F", error);
      }
    });
    const cancel = (event) => {
      if (drag?.id !== event.pointerId) return;
      suppressClick = drag.moved;
      drag = void 0;
      button.classList.remove("is-dragging");
    };
    button.addEventListener("pointercancel", cancel);
    button.addEventListener("lostpointercapture", cancel);
    button.addEventListener("click", (event) => {
      if (!suppressClick || event.detail === 0) toggle();
      suppressClick = false;
    });
  }

  // src/Sidebar.ts
  function contrastingText(rgb) {
    const linear = (start) => {
      const channel = parseInt(rgb.slice(start, start + 2), 16) / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    const luminance = 0.2126 * linear(1) + 0.7152 * linear(3) + 0.0722 * linear(5);
    return luminance > 0.179 ? "#000" : "#fff";
  }
  var Sidebar = class {
    static pages = /* @__PURE__ */ new Map();
    static buttons = /* @__PURE__ */ new Map();
    static bar = createElement("div", { id: "acs-tab-bar" });
    static clock = createElement("span", { id: "acs-clock", text: "--:--:--" });
    static content = createElement("section", { className: "acs-panel-content is-active" });
    static panel = createElement("aside", { id: "acs-sidebar" });
    static toggle = createElement("button", {
      id: "acs-sidebar-toggle",
      text: "\u9806\u4F4D\u8868",
      attributes: { type: "button", "aria-label": "AtCoder Sidebar \u3092\u958B\u9589" }
    });
    static session;
    static init(session) {
      this.session = session;
      document.head.append(createElement("style", { text: sidebar_default }));
      this.bar.append(this.clock);
      this.panel.append(this.bar, this.content);
      document.body.append(this.panel, this.toggle);
      attachDock(this.toggle, this.panel, () => session.setOpen(!session.open));
      const applySettings = () => {
        const style = document.documentElement.style;
        style.setProperty("--acs-panel-width", Settings.value.panelWidth + "px");
        style.setProperty("--acs-panel-height", Settings.value.panelHeight + "px");
        const { accentColor } = Settings.value;
        style.setProperty("--acs-accent", accentColor);
        style.setProperty("--acs-accent-ink", contrastingText(accentColor));
        this.panel.classList.toggle("acs-hide-clock", Settings.value.hidePageClock);
        this.renderSelection();
      };
      applySettings();
      Settings.events.addEventListener("changed", applySettings);
      session.addEventListener("changed", () => this.renderSelection());
      this.syncClock();
    }
    static syncClock() {
      const source = document.getElementById("fixed-server-timer");
      if (!source) {
        window.setTimeout(() => this.syncClock(), 500);
        return;
      }
      const sync = () => {
        this.clock.textContent = source.textContent.trim() || "--:--:--";
      };
      sync();
      new MutationObserver(sync).observe(source, { subtree: true, childList: true, characterData: true });
    }
    static setOpen(open) {
      this.panel.classList.toggle("is-open", open);
      this.toggle.classList.toggle("is-open", open);
      this.toggle.setAttribute("aria-expanded", String(open));
      this.toggle.title = open ? "\u30AF\u30EA\u30C3\u30AF\u3067\u9589\u3058\u308B" : "\u30AF\u30EA\u30C3\u30AF\u3067\u958B\u304F\u3001\u30C9\u30E9\u30C3\u30B0\u3067\u4F4D\u7F6E\u3092\u5909\u66F4";
    }
    static renderSelection() {
      const visible = [...this.buttons.keys()].filter((page2) => Settings.value[sidebarPages[page2]]);
      const active = visible.includes(this.session.page) ? this.session.page : visible[0];
      const page = active && this.pages.get(active);
      if (page && this.content.firstChild !== page) this.content.replaceChildren(page);
      else if (!page) this.content.replaceChildren();
      this.toggle.hidden = !active;
      if (visible[0]) this.toggle.textContent = visible[0];
      this.setOpen(Boolean(active) && this.session.open);
      for (const [label, button] of this.buttons) {
        button.hidden = !Settings.value[sidebarPages[label]];
        button.classList.toggle("is-active", label === active);
        button.setAttribute("aria-selected", String(label === active));
      }
    }
    static updatePage(name, element) {
      if (!this.pages.has(name)) {
        const button = createElement("button", {
          className: "acs-tab-button",
          text: name,
          attributes: { type: "button", "aria-selected": "false" }
        });
        button.addEventListener("click", () => this.session.select(name));
        this.bar.insertBefore(button, this.clock);
        this.buttons.set(name, button);
      }
      this.pages.set(name, element);
      this.renderSelection();
    }
  };

  // src/SidebarSession.ts
  var sessionKey = "acs:sidebar-session:v1";
  function newer(candidate, current) {
    if (!candidate || typeof candidate !== "object") return false;
    const field = candidate;
    return typeof field.value === typeof current.value && typeof field.writer === "string" && typeof field.time === "number" && Number.isSafeInteger(field.time) && (field.time > current.time || field.time === current.time && field.writer > current.writer);
  }
  var SidebarSession = class extends EventTarget {
    fields = {
      open: { value: false, time: 0, writer: "" },
      page: { value: "\u9806\u4F4D\u8868", time: 0, writer: "" },
      performance: { value: false, time: 0, writer: "" }
    };
    writer = crypto.randomUUID();
    channel;
    scope;
    constructor(contest, user) {
      super();
      this.scope = JSON.stringify([contest, user]);
      try {
        const saved = JSON.parse(sessionStorage.getItem(sessionKey) ?? "null");
        if (saved?.scope === this.scope) this.merge(saved.fields);
      } catch {
      }
      this.save();
      this.connect();
      window.addEventListener("pagehide", () => {
        this.channel?.close();
        this.channel = void 0;
      });
      window.addEventListener("pageshow", () => {
        if (!this.channel) this.connect();
      });
      document.addEventListener("resume", () => this.requestState());
    }
    get open() {
      return this.fields.open.value;
    }
    get page() {
      return this.fields.page.value;
    }
    get performanceSelected() {
      return this.fields.performance.value;
    }
    setOpen(value) {
      this.change("open", value);
    }
    select(value) {
      this.change("page", value);
    }
    selectPerformance(value) {
      this.change("performance", value);
    }
    connect() {
      this.channel = new BroadcastChannel(sessionKey + ":" + this.scope);
      this.channel.onmessage = ({ data }) => {
        if (data?.type !== "hello" && data?.type !== "state") return;
        this.merge(data.fields);
        if (data.type === "hello") this.channel?.postMessage({ type: "state", fields: this.fields });
      };
      this.requestState();
    }
    requestState() {
      this.channel?.postMessage({ type: "hello", fields: this.fields });
    }
    change(key2, value) {
      const time = Math.max(Date.now(), this.fields[key2].time + 1);
      const fields = { [key2]: { value, time, writer: this.writer } };
      this.merge(fields);
      this.channel?.postMessage({ type: "state", fields });
    }
    merge(fields) {
      if (!fields || typeof fields !== "object") return;
      let changed = false;
      if (newer(fields.open, this.fields.open)) {
        this.fields.open = fields.open;
        changed = true;
      }
      if (newer(fields.page, this.fields.page) && Object.hasOwn(sidebarPages, fields.page.value)) {
        this.fields.page = fields.page;
        changed = true;
      }
      const performance = fields.performance;
      const performanceChanged = newer(performance, this.fields.performance);
      if (performanceChanged) {
        this.fields.performance = performance;
      }
      if (changed || performanceChanged) this.save();
      if (changed) this.dispatchEvent(new Event("changed"));
      if (performanceChanged) this.dispatchEvent(new Event("performancechange"));
    }
    save() {
      try {
        sessionStorage.setItem(sessionKey, JSON.stringify({ scope: this.scope, fields: this.fields }));
      } catch {
      }
    }
  };

  // src/StandingsHTML.ts
  var StandingsHTML = class {
    static columnListener;
    static render(session, officialPerf) {
      this.columnListener?.abort();
      const cache = Standings.data;
      if (!cache?.standings) return createMessage("\u30C7\u30FC\u30BF\u53D6\u5F97\u4E2D...");
      const taskMeta = cache.taskMeta || [];
      const table = createElement("table", { className: "acs-standings-table" });
      const headerRow = table.createTHead().insertRow();
      const canShowPerf = Settings.value.showPerf && (officialPerf ? cache.standings.length > 0 : cache.standings.some((standing) => standing.performance != null));
      const perfLabel = officialPerf ? "\u516C\u5F0FPerf" : "\u4E88\u6E2CPerf";
      table.classList.toggle("has-perf-switch", canShowPerf);
      const rankHeader = createElement("th", { className: "acs-sticky acs-sticky-rank" });
      const switchButton = createElement("button", {
        className: "acs-rank-switch",
        attributes: { type: "button", "aria-label": "\u9806\u4F4D\u3068" + perfLabel + "\u3092\u5207\u308A\u66FF\u3048\u308B" }
      });
      if (canShowPerf) rankHeader.append(switchButton);
      else rankHeader.textContent = "\u9806\u4F4D";
      headerRow.append(rankHeader, createElement("th", { className: "acs-sticky acs-sticky-user acs-user", text: "\u30E6\u30FC\u30B6\u30FC" }));
      taskMeta.forEach((task) => {
        const cell = createElement("th", { text: task.assignment });
        cell.style.width = "28px";
        headerRow.appendChild(cell);
      });
      const body = table.createTBody();
      if (cache.standings.length === 0) {
        const cell = body.insertRow().insertCell();
        cell.colSpan = headerRow.cells.length;
        cell.appendChild(createMessage("\u304A\u6C17\u306B\u5165\u308A\u30E6\u30FC\u30B6\u30FC\u304C\u3044\u307E\u305B\u3093"));
        return table;
      }
      const rankCells = cache.standings.map((standing) => {
        const row = body.insertRow();
        if (standing.isCurrentUser) row.classList.add("acs-current-user");
        const rank = row.insertCell();
        rank.className = "acs-sticky acs-sticky-rank";
        const user = row.insertCell();
        user.className = "acs-sticky acs-sticky-user acs-user";
        user.textContent = standing.user;
        user.style.color = standing.rating > 0 ? ratingColor(standing.rating) : "#000";
        taskMeta.forEach((task) => {
          const cell = row.insertCell();
          const status2 = standing.results[task.name];
          if (status2 === "ac") {
            cell.className = "acs-status-ac";
            cell.textContent = "\u2713";
          } else if (status2 === "pending") {
            cell.textContent = "\u2026";
          } else if (status2 === "wa") {
            cell.textContent = "\u2717";
            cell.className = "acs-status-wa";
          } else {
            cell.textContent = "-";
          }
        });
        return { cell: rank, standing };
      });
      const updateRankColumn = () => {
        const showPerf = canShowPerf && session.performanceSelected;
        switchButton.textContent = showPerf ? perfLabel : "\u9806\u4F4D";
        switchButton.title = showPerf && officialPerf && !officialPerf.values ? "\u516C\u5F0F\u6210\u7E3E\u306E\u516C\u958B\u5F85\u3061" : showPerf ? "\u9806\u4F4D\u3092\u8868\u793A" : perfLabel + "\u3092\u8868\u793A";
        switchButton.setAttribute("aria-pressed", String(showPerf));
        for (const { cell, standing } of rankCells) {
          const performance = officialPerf ? officialPerf.values?.get(standing.user) : standing.performance;
          cell.textContent = showPerf ? String(performance ?? "\u2014") : String(standing.rank);
          cell.style.color = showPerf && performance != null ? ratingColor(performance) : "";
        }
      };
      if (canShowPerf) {
        this.columnListener = new AbortController();
        switchButton.addEventListener("click", () => session.selectPerformance(!session.performanceSelected));
        session.addEventListener("performancechange", updateRankColumn, { signal: this.columnListener.signal });
      }
      updateRankColumn();
      return table;
    }
  };

  // src/QueueHTML.ts
  var QueueHTML = class {
    static render(contestId, rows) {
      if (!rows.length) return createMessage("\u8FFD\u8DE1\u3057\u305F\u63D0\u51FA\u306F\u3042\u308A\u307E\u305B\u3093");
      const list = createElement("ul", { className: "acs-queue-list", attributes: { "aria-label": "\u8FFD\u8DE1\u3057\u305F\u63D0\u51FA" } });
      const base = "/contests/" + encodeURIComponent(contestId) + "/submissions/";
      for (const { id, problem, status: status2 } of rows) {
        const title = problem || "\u63D0\u51FA #" + id;
        const link = createElement("a", { text: title, attributes: { href: base + id, title } });
        const verdict = createElement("strong", {
          text: status2,
          className: "acs-judge-status",
          attributes: { "data-acs-judge-status": status2 }
        });
        list.append(createElement("li", {}, [link, verdict]));
      }
      return list;
    }
  };

  // src/Core.ts
  var FORCE_PREDICTED_PERF = false;
  var Core = class {
    static standings;
    static judge;
    static start() {
      ParsePage.init();
      const { contestId } = ParsePage.info;
      if (!contestId || this.standings) return;
      Settings.init();
      const session = new SidebarSession(contestId, ParsePage.info.currentUser);
      Sidebar.init(session);
      const base = "https://atcoder.jp/contests/" + encodeURIComponent(contestId);
      const standings = this.standings = new StandingsScheduler(base + "/standings/json", FORCE_PREDICTED_PERF);
      const judge = this.judge = new JudgeScheduler(base + "/submissions/me/status/json");
      const notices = new JudgeNotices(contestId);
      let results;
      const renderRank = () => {
        const data = Standings.data;
        const showOfficial = !FORCE_PREDICTED_PERF && data?.fixed && data.standings.length > 0 && (data.hasRatedParticipants ?? data.standings.some((row) => row.performance != null));
        if (showOfficial && Settings.value.showPerf && !results) {
          results = new ResultsScheduler(base + "/results/json");
          results.addEventListener("updated", renderRank);
          results.start();
        }
        Sidebar.updatePage("\u9806\u4F4D\u8868", StandingsHTML.render(
          session,
          showOfficial ? { values: results?.performances } : void 0
        ));
      };
      const renderStandings = () => {
        renderRank();
        Sidebar.updatePage("\u96E3\u6613\u5EA6", ProblemsHTML.render());
      };
      renderStandings();
      Sidebar.updatePage("\u30AD\u30E5\u30FC", QueueHTML.render(contestId, []));
      GM_registerMenuCommand("AtCoder Sidebar \u8A2D\u5B9A", () => SettingHTML.open());
      Settings.events.addEventListener("changed", renderStandings);
      Standings.events.addEventListener("updated", renderStandings);
      judge.addEventListener("verdict", (event) => notices.show(event.detail));
      judge.addEventListener("queueview", (event) => {
        Sidebar.updatePage("\u30AD\u30E5\u30FC", QueueHTML.render(contestId, event.detail));
      });
      judge.addEventListener("queuechange", (event) => {
        void standings.requestRefresh(event.detail.revision);
      });
      standings.start();
      judge.start();
    }
  };

  // src/main.ts
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => Core.start(), { once: true });
  } else {
    Core.start();
  }
})();
function loadBundledFieldBlendModel() {
  return {
  "train": [
    "abc470",
    "abc471",
    "abc472",
    "abc473",
    "abc474",
    "abc475",
    "abc476",
    "abc477",
    "abc478",
    "abc479"
  ],
  "anchors": [
    -1200,
    -1175,
    -1150,
    -1125,
    -1100,
    -1075,
    -1050,
    -1025,
    -1000,
    -975,
    -950,
    -925,
    -900,
    -875,
    -850,
    -825,
    -800,
    -775,
    -750,
    -725,
    -700,
    -675,
    -650,
    -625,
    -600,
    -575,
    -550,
    -525,
    -500,
    -475,
    -450,
    -425,
    -400,
    -375,
    -350,
    -325,
    -300,
    -275,
    -250,
    -225,
    -200,
    -175,
    -150,
    -125,
    -100,
    -75,
    -50,
    -25,
    0,
    25,
    50,
    75,
    100,
    125,
    150,
    175,
    200,
    225,
    250,
    275,
    300,
    325,
    350,
    375,
    400,
    425,
    450,
    475,
    500,
    525,
    550,
    575,
    600,
    625,
    650,
    675,
    700,
    725,
    750,
    775,
    800,
    825,
    850,
    875,
    900,
    925,
    950,
    975,
    1000,
    1025,
    1050,
    1075,
    1100,
    1125,
    1150,
    1175,
    1200,
    1225,
    1250,
    1275,
    1300,
    1325,
    1350,
    1375,
    1400,
    1425,
    1450,
    1475,
    1500,
    1525,
    1550,
    1575,
    1600,
    1625,
    1650,
    1675,
    1700,
    1725,
    1750,
    1775,
    1800,
    1825,
    1850,
    1875,
    1900,
    1925,
    1950,
    1975,
    2000,
    2025,
    2050,
    2075,
    2100,
    2125,
    2150,
    2175,
    2200,
    2225,
    2250,
    2275,
    2300,
    2325,
    2350,
    2375,
    2400,
    2425,
    2450,
    2475,
    2500,
    2525,
    2550,
    2575,
    2600,
    2625,
    2650,
    2675,
    2700,
    2725,
    2750,
    2775,
    2800,
    2825,
    2850
  ],
  "corrections": {
    "rating_only": [
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -96.0859745996637,
      -95.85548022875696,
      -94.93087757798529,
      -93.68260947471065,
      -91.94551892109786,
      -89.88300918918304,
      -87.53423153335493,
      -84.49614882782716,
      -80.83339651007586,
      -77.17064419232456,
      -73.50789187457326,
      -70.04222944149129,
      -65.82527839375643,
      -62.05260358702248,
      -58.67543376758197,
      -55.826598182936266,
      -52.958866214205386,
      -50.46024379330282,
      -48.036879001702765,
      -46.74599215715363,
      -45.37846145044649,
      -44.07691529980905,
      -42.411271558210274,
      -42.027907740827985,
      -42.367171122485296,
      -42.771159160504396,
      -43.33306902071861,
      -43.69958236973259,
      -44.25591737937168,
      -44.53323818028276,
      -44.93154975272555,
      -45.476083081283925,
      -45.94293265366093,
      -46.340805841937566,
      -46.901379968724996,
      -47.10004219789385,
      -47.65743022084426,
      -47.92199691234489,
      -48.26133125269527,
      -48.473702570647355,
      -48.87593502972767,
      -48.878055573608336,
      -48.927306243173625,
      -49.06134186593635,
      -49.191798649975084,
      -49.125727093871774,
      -48.97389441967367,
      -48.975560367766434,
      -48.90846224800638,
      -48.885454903638355,
      -48.345877799258304,
      -47.88833146737226,
      -47.21406286353813,
      -46.80085163520784,
      -46.70086256093103,
      -46.53040523941714,
      -46.18413484011922,
      -45.88477393021487,
      -45.60774432989308,
      -45.20840694944071,
      -44.88621644960398,
      -44.69635516324593,
      -44.22713802080612,
      -44.24515331209426,
      -43.60299233463085,
      -43.87434857562861,
      -43.77300898942256,
      -43.88843480604179,
      -43.77748112989932,
      -43.65516997281028,
      -44.00474009782457,
      -44.178167842330794,
      -43.8897108199896,
      -44.23788709258097,
      -44.652138326308986,
      -44.81770889075828,
      -45.2201915266046,
      -45.70893033934076,
      -46.00667894540668,
      -46.3905381407794,
      -47.16180616015448,
      -47.6095409702794,
      -48.14752849643046,
      -48.76791112541386,
      -49.48914762230022,
      -49.87444913161369,
      -50.56030858377457,
      -50.91850259733546,
      -51.47700934645869,
      -52.111754170209245,
      -53.032689424724694,
      -52.631605073538296,
      -53.00593838840051,
      -53.98993413934998,
      -54.549159326801224,
      -55.36453314860321,
      -56.24365118587595,
      -56.01653168424129,
      -56.91504632288742,
      -58.07606548959745,
      -58.816657277442516,
      -58.694841032266794,
      -60.32050730895731,
      -61.0687014046419,
      -61.974973616359954,
      -63.33720289168507,
      -64.09596736925847,
      -64.94868482606103,
      -66.7787828927773,
      -68.4269572992528,
      -70.97342519784233,
      -73.74761377584119,
      -76.06561495662761,
      -79.10898754403742,
      -81.22222435448994,
      -81.98022888549845,
      -82.40195618068753,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998,
      -82.81346500396998
    ],
    "beta": [
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.72059954035869,
      -96.4520580355085,
      -95.51816141168969,
      -94.37348289788365,
      -92.54099228784763,
      -90.34806140608534,
      -88.05649340506594,
      -85.01783543097874,
      -81.09358628743585,
      -77.16933714389295,
      -73.24508800035007,
      -69.21700672669267,
      -64.65707794563447,
      -60.37552251680481,
      -56.82155543631565,
      -53.49743072451383,
      -50.449722624980666,
      -47.3168645133572,
      -44.48868891039401,
      -43.02649356674013,
      -41.28777766019377,
      -39.71315902238177,
      -37.96751441249627,
      -37.79497320171399,
      -37.99410325808604,
      -38.34796582991815,
      -38.63821165835138,
      -39.061985777705615,
      -39.04902984004536,
      -39.34616302986743,
      -39.51947520356578,
      -40.088078354208776,
      -40.30367318248099,
      -40.864030167791775,
      -41.10917791789297,
      -41.554793132248065,
      -41.85842664753016,
      -42.13367178596041,
      -42.22943203878274,
      -42.5834393253175,
      -42.66200806793926,
      -42.60981623793403,
      -42.941793828232555,
      -42.93242006005508,
      -42.995064951850416,
      -43.15921999668984,
      -42.731690899683855,
      -43.079199387961324,
      -42.932042471102974,
      -42.61215948565631,
      -42.209139736448435,
      -41.74467059937028,
      -41.40454560132101,
      -41.31627643145834,
      -41.182665107484716,
      -40.903013029250694,
      -40.756602795415446,
      -40.65698342665215,
      -40.436388124223285,
      -39.80812509533303,
      -40.0801482087556,
      -39.90977773009127,
      -39.40325287665016,
      -39.38037040030412,
      -39.304962670846656,
      -39.27864594934012,
      -39.4486202918079,
      -39.775235591635,
      -39.58287407866904,
      -39.58606405780881,
      -39.793304531540215,
      -40.336262210403284,
      -40.32016239592984,
      -40.47458986512931,
      -41.012293714562496,
      -41.46683901780444,
      -41.48487855313893,
      -42.06541353893616,
      -42.67099001090722,
      -43.09736832617921,
      -43.805072781041616,
      -44.52047393393589,
      -45.22704642818536,
      -45.498899281785384,
      -46.34754361220615,
      -46.92883780010706,
      -47.367953232031,
      -47.956224919360736,
      -48.64070520792311,
      -49.37671966401694,
      -49.8703140203011,
      -50.051638713408906,
      -50.15996800969571,
      -51.39051263316864,
      -51.685730139773895,
      -52.86960666081087,
      -53.90246261992386,
      -53.396184123974365,
      -54.06587232055379,
      -55.40582566945212,
      -56.09043682886145,
      -56.41127869057414,
      -57.6276023684239,
      -58.77363371373662,
      -59.38503907054356,
      -60.69233672935115,
      -60.8102589547923,
      -62.55120960628146,
      -64.29501740271304,
      -66.03642905773776,
      -68.31562786788625,
      -71.24036533213136,
      -73.37966630637673,
      -75.65092112297273,
      -78.41400997928388,
      -79.03688404576431,
      -79.46565837692431,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107,
      -79.74351038303107
    ]
  },
  "probability": [
    [
      0.07054017702566094,
      0.055680723343140184,
      0.04620363188864729,
      0.040838108259627394,
      0.03592387975887729,
      0.033127858903604,
      0.02992536850751916,
      0.02744154357585054,
      0.025450769243893504,
      0.02411039660431277,
      0.022103471400397305,
      0.02051671158840453,
      0.019236331729554242,
      0.018078743460707297,
      0.01710231527148711,
      0.016252626258218078,
      0.0156572615756844,
      0.014855071244575009,
      0.014271619848540822,
      0.013598645672660274,
      0.012950988722907942,
      0.012233319182611868,
      0.011679866688623242,
      0.011073044276159237,
      0.01068162849158327,
      0.010189670556021699,
      0.009609323570679458,
      0.009128004790886312,
      0.00872201617777453,
      0.008445699431337338,
      0.00796017629912087,
      0.007671220592513406,
      0.007297111820993763,
      0.007084551453900461,
      0.0068602602301959005,
      0.006730939858662327,
      0.006448848133912241,
      0.006247853601063647,
      0.005958802330837346,
      0.005829525426852041,
      0.005588791246204296,
      0.005427122356398717,
      0.005274342858320026,
      0.005076901655035295,
      0.0049808003650918895,
      0.004826991539115844,
      0.004677674274829223,
      0.004479468452932917,
      0.004284434138331981,
      0.004204784642596503,
      0.0041143818950058735,
      0.00405036082828762,
      0.003917320333277072,
      0.0037312228002599705,
      0.003603375240874911,
      0.003502728276982535,
      0.003515260241320161,
      0.003435083959250344,
      0.0033549045630071883,
      0.003207302346538205,
      0.0031259162752311606,
      0.0031769296692934776,
      0.0030682037228205988,
      0.0029708223280841897,
      0.0029287712739302996,
      0.0028393675415322958,
      0.002754035985061727,
      0.0026670063384718378,
      0.002615874724658818,
      0.0026470208556950313,
      0.0025887820095409457,
      0.0025740822877626324,
      0.0025715457443481753,
      0.002654245346747578,
      0.00264987771917713,
      0.0027797484404024123,
      0.0029414217176375944,
      0.0033969412686096186,
      0.004085395601766584,
      0.12599265233756826
    ],
    [
      0.9186940885624646,
      0.0412914767000765,
      0.006189992018674159,
      0.002429529348157173,
      0.0016555840502111788,
      0.0013776987009648694,
      0.0012032560778840106,
      0.0010920839535656216,
      0.0010072627038861294,
      0.0009535427847517235,
      0.0008723836597532996,
      0.000809757147072228,
      0.0007592228917550664,
      0.0007135349963030412,
      0.0006749971584328559,
      0.0006414614844376272,
      0.0006179635274322675,
      0.0005863025396989927,
      0.0005632747783605412,
      0.0005367137163518554,
      0.0005111518790343691,
      0.00048282677259680424,
      0.00046098301315022634,
      0.0004370328404639899,
      0.0004215843740920113,
      0.00040216769259005235,
      0.00037926245667359244,
      0.0003602656832248889,
      0.00034424205391760863,
      0.0003333363364336449,
      0.00031417362487108115,
      0.0003027690707053553,
      0.00028800368053964075,
      0.0002796143109422606,
      0.00027076194585258105,
      0.00026565790690072204,
      0.00025452426156667864,
      0.0002465913743300874,
      0.00023518304844280562,
      0.00023008072507571393,
      0.000220579386496966,
      0.00021419861059069476,
      0.000208168682745671,
      0.00020037603893931178,
      0.00019658309648656221,
      0.00019051254294877228,
      0.0001846192631501902,
      0.0001767964412432694,
      0.00016909879293877268,
      0.00016595517276579583,
      0.0001623871413753365,
      0.00015986034676135184,
      0.00015460948132804187,
      0.0001472645514759222,
      0.00014221864173051102,
      0.0001382462898264673,
      0.00013874090357806747,
      0.00013557649211027843,
      0.00013241195773175355,
      0.00012658636773920677,
      0.0001233742080990523,
      0.00012538761362265925,
      0.00012109639902673426,
      0.00011725293317501459,
      0.00011559325484419208,
      0.00011206465275938812,
      0.00010869677202347895,
      0.00010526187077092575,
      0.00010324379932960366,
      0.00010447308025513262,
      0.00010217449932966251,
      0.0001015943281497605,
      0.0001014942154124018,
      0.00010475821772653234,
      0.00010458583544072215,
      0.00010971159569008682,
      0.00011609254476019398,
      0.00013407106975144744,
      0.0001612431053042297,
      0.0049726999509278925
    ],
    [
      0.8866434104572603,
      0.07721559972068452,
      0.015522293595308788,
      0.005215318664962236,
      0.0024546055848335795,
      0.0011368986655528942,
      0.0007487207150622589,
      0.0005655795606556147,
      0.00048043784273484323,
      0.00040924914416078285,
      0.0003560064938404267,
      0.0003281321721289384,
      0.00030214553212407514,
      0.000283963264923202,
      0.0002686264835159846,
      0.00025528039743972277,
      0.0002459289898355562,
      0.00023332896671963914,
      0.00022416468139737898,
      0.00021359425958640627,
      0.00020342149606434026,
      0.00019214904307327202,
      0.00018345595123785363,
      0.00017392457678993553,
      0.00016777659950532842,
      0.0001600494042004908,
      0.00015093387993276208,
      0.0001433737941073302,
      0.00013699692104912083,
      0.00013265680716666013,
      0.0001250306834750674,
      0.0001204920491366367,
      0.00011461591352864964,
      0.00011127722265313199,
      0.00010775427492641675,
      0.00010572303669342962,
      0.00010129221508561431,
      0.0000981351890509539,
      0.00009359505369242896,
      0.00009156449820528372,
      0.00008778328055241313,
      0.00008524394335315043,
      0.00008284423204677319,
      0.00007974301824632558,
      0.00007823355293890687,
      0.00007581767395411521,
      0.00007347234403843918,
      0.00007035912035479168,
      0.00006729571161366373,
      0.00006604465503953346,
      0.0000646246968759776,
      0.0000636191164179832,
      0.00006152944611471779,
      0.00005860640762011536,
      0.000056598302883503105,
      0.00005501743856438696,
      0.00005521427843420135,
      0.0000539549476142563,
      0.00005269556787991459,
      0.00005037717626218246,
      0.00004909884325315172,
      0.000049900111879161785,
      0.00004819235078340829,
      0.00004666277883875259,
      0.000046002281904496414,
      0.00004459801529696173,
      0.00004325771045613995,
      0.00004189073367235576,
      0.00004108760816583511,
      0.000041576821206442254,
      0.000040662062228020024,
      0.00004043117333915976,
      0.000040391331789820106,
      0.000041690296463787895,
      0.00004162169403090485,
      0.000043661576619936235,
      0.00004620098273266283,
      0.000053355839441122665,
      0.0000641694084603784,
      0.001978969666330441
    ],
    [
      0.7101533065094326,
      0.22938838300794126,
      0.03525750291025684,
      0.01092176336366668,
      0.00377284047072584,
      0.0016880695099692315,
      0.0009546382880152844,
      0.0005040266159153704,
      0.00035132390262982886,
      0.00027401353008154895,
      0.00024756100062533755,
      0.00022865365824337143,
      0.00021191480806847414,
      0.00019915632820015995,
      0.00018837680361558537,
      0.00017901773743968843,
      0.00017245997645230432,
      0.0001636240938208075,
      0.00015719755406257897,
      0.0001497849480992469,
      0.00014265120368528632,
      0.00013474629187029756,
      0.00012865018089844166,
      0.00012196621649902218,
      0.00011765489062222493,
      0.00011223612351711166,
      0.00010584377789891477,
      0.00010054219786028981,
      0.00009607035670730704,
      0.0000930268117455277,
      0.000087678922043082,
      0.00008449616277726806,
      0.0000803754683879583,
      0.0000780341805627275,
      0.00007556368091810134,
      0.00007413925633902175,
      0.00007103210174671794,
      0.00006881820806968169,
      0.00006563439619965757,
      0.00006421045040240803,
      0.00006155883658570777,
      0.000059778102911804034,
      0.00005809528318539895,
      0.00005592052835329729,
      0.00005486200185934036,
      0.00005316784439906136,
      0.00005152316012535768,
      0.00004933998325169339,
      0.000047191739566750136,
      0.00004631442458465194,
      0.00004531866580235528,
      0.000044613493214843046,
      0.00004314809260658124,
      0.00004109828485400441,
      0.00003969008285300615,
      0.00003858148714238513,
      0.00003871952291984985,
      0.000037836405546421824,
      0.00003695325387132118,
      0.00003532746032795464,
      0.0000344310174938542,
      0.00003499291452139075,
      0.000033795331273654305,
      0.00003272270481455399,
      0.00003225952523655953,
      0.00003127477030290927,
      0.000030334869149159173,
      0.00002937626404896377,
      0.000028813064866812002,
      0.000029156130031759337,
      0.0000285146468459677,
      0.000028352733879291568,
      0.000028324794624689926,
      0.00002923570560445955,
      0.000029187597514528825,
      0.00003061808402815641,
      0.00003239886602826345,
      0.000037416275404383274,
      0.00004499939059415088,
      0.0013877707637614527
    ],
    [
      0.5573073136681553,
      0.24508120593481908,
      0.11980845894894936,
      0.04490826127434176,
      0.015105762064466297,
      0.0060143799624147445,
      0.003195384891886026,
      0.0017625100897930399,
      0.0007397737332214033,
      0.0004549189089081446,
      0.00038238863264400413,
      0.00027342562487542554,
      0.00025317323014895955,
      0.00022547848717874408,
      0.0001906822342351484,
      0.00015101436174119493,
      0.0001451102595015153,
      0.0001233505541431834,
      0.00011850580773754218,
      0.0001129177000703256,
      0.00010753981649566747,
      0.00010158057644695552,
      0.00009698492889324176,
      0.0000919461189399593,
      0.00008869595923807085,
      0.00008461093783578214,
      0.00007979196921162407,
      0.00007579529109211355,
      0.00007242412446634505,
      0.00007012970101788856,
      0.0000660981116419666,
      0.00006369873933697974,
      0.00006059229013071338,
      0.00005882727408749557,
      0.00005696484971551594,
      0.000055891025212891444,
      0.00005354864866051968,
      0.00005187967066651238,
      0.000049479504839559485,
      0.000048406041274023604,
      0.00004640708118186467,
      0.000045064647556546336,
      0.00004379602787512995,
      0.00004215655530479509,
      0.00004135856873352809,
      0.00004008140192605333,
      0.00003884153124555344,
      0.000037195709588910395,
      0.000035576222856948085,
      0.00003491484538696273,
      0.00003416417722605203,
      0.00003363257196300676,
      0.000032527857046946306,
      0.00003098257776525283,
      0.000029920982904053597,
      0.00002908525087930963,
      0.000029189311285355285,
      0.00002852355959291176,
      0.000027857782041621736,
      0.00002663215243039741,
      0.000025956355133301344,
      0.000026379949899203586,
      0.000025477133243103075,
      0.0000246685171950077,
      0.000024319342105451808,
      0.000023576969366056022,
      0.000022868410342457843,
      0.000022145751059510217,
      0.00002172117464420894,
      0.00002197979962550167,
      0.000021496207603121813,
      0.000021374147008645267,
      0.000021353084569385976,
      0.000022039788901895006,
      0.000022003521874141625,
      0.000023081916259894046,
      0.000024424386316668276,
      0.00002820683798656064,
      0.00003392348667164447,
      0.0010461924569680463
    ],
    [
      0.3143508774777188,
      0.3454105342658824,
      0.15308858756559993,
      0.08141120559677259,
      0.045094447761745426,
      0.026280567191480548,
      0.012291275239745894,
      0.008037587932095289,
      0.0036527677559474846,
      0.002303778620161939,
      0.001482584704150142,
      0.0008934031087640126,
      0.0005565998648185925,
      0.00048027704330476996,
      0.00039904531158446493,
      0.00025809929625347566,
      0.00021749783411183283,
      0.00020647325967919588,
      0.00016787755361638088,
      0.00010263231539463734,
      0.000097744289488635,
      0.00009232786138382199,
      0.00008815081961905356,
      0.00008357098198494621,
      0.00008061687102271968,
      0.00007690394377843093,
      0.00007252392268870429,
      0.00006889129176337564,
      0.00006582719608866509,
      0.0000637417658074587,
      0.000060077403602830086,
      0.00005789658398817975,
      0.00005507309329986085,
      0.00005346884805654377,
      0.000051776067160150854,
      0.00005080005458671721,
      0.000048671039127260475,
      0.00004715408407272973,
      0.000044972543216000965,
      0.00004399685870281911,
      0.00004217997877600537,
      0.0000409598239982847,
      0.000039806759640988355,
      0.00003831662243650518,
      0.00003759132242231828,
      0.00003643048947482931,
      0.00003530355544543997,
      0.000033807647476691826,
      0.000032335675651648726,
      0.000031734541364887934,
      0.000031052249648006376,
      0.00003056906694956025,
      0.00002956497769149296,
      0.00002816045394975195,
      0.000027195557050965762,
      0.000026435949720179693,
      0.00002653053152982265,
      0.000025925421457346653,
      0.000025320287881440388,
      0.00002420629773872725,
      0.000023592057090049404,
      0.000023977067691456628,
      0.00002315648629691236,
      0.000022421525017771856,
      0.00002210415539461329,
      0.0000214294034905044,
      0.000020785385297250788,
      0.000020128551201230845,
      0.000019742648366359196,
      0.00001997771585916534,
      0.00001953817299801683,
      0.000019427230591097705,
      0.000019408086675593817,
      0.000020032240865707825,
      0.000019999277308812025,
      0.000020979443506400337,
      0.000022199631397128712,
      0.000025637549212560588,
      0.000030833482980981795,
      0.0009508974601870445
    ],
    [
      0.1950785069296531,
      0.26759922141008075,
      0.1775431179323193,
      0.10972180453831376,
      0.06912344973798668,
      0.04067997267218815,
      0.03180594824767434,
      0.022757713590501893,
      0.015546813926332654,
      0.012150655966511662,
      0.00839763515777571,
      0.0068297927631867095,
      0.004344012423595015,
      0.003206448374118198,
      0.002709990539565274,
      0.002253857205825242,
      0.0015314227042642025,
      0.0010540418752255285,
      0.00101357436034115,
      0.0009303260048485741,
      0.0009980866267984725,
      0.0010099688677708781,
      0.0010117677409509764,
      0.0009404481604561159,
      0.0009570675707069176,
      0.0009533346948194871,
      0.0008693594561609628,
      0.0008663212403015578,
      0.0005116353063311112,
      0.0005098808384539323,
      0.0005067084057451136,
      0.0005911927021103789,
      0.00036592430696792715,
      0.00036456880386470024,
      0.00038627009041193627,
      0.00038543216069684695,
      0.0003835694617319538,
      0.0002677716720870451,
      0.0002951796270984223,
      0.00023930783827605924,
      0.0002715279881805712,
      0.0003071139994973518,
      0.0003060959240777619,
      0.0003487733288608491,
      0.0003970102406989605,
      0.0002478841287139193,
      0.0002468950121293941,
      0.0002455811250965833,
      0.0002442879413211346,
      0.0002669142810328713,
      0.00026631478505373125,
      0.0002917685033779451,
      0.00029088588242667313,
      0.00010311499193407179,
      0.00013369052339510439,
      0.00016686410763223173,
      0.000166947229053453,
      0.00019229362101405012,
      0.00019176163288298707,
      0.00022011111849667544,
      0.00025099479851792446,
      0.0002851738535993941,
      0.00032111350239251473,
      0.0003204674190350372,
      0.0003201883966124388,
      0.00036847652089919846,
      0.0003679103600200547,
      0.0003673329317758023,
      0.0002233681985841783,
      0.000223574835034259,
      0.00022318847337219786,
      0.0002230909554423851,
      0.0002230741284314429,
      0.00022362277129417947,
      0.00001757974026659472,
      0.00001844132475815562,
      0.00001951389282470257,
      0.000022535887135795065,
      0.000027103210478575366,
      0.004355310502600229
    ],
    [
      0.11867389863150377,
      0.18451988907389927,
      0.16823530729339514,
      0.13081608573074724,
      0.09041310629020287,
      0.06614458901623785,
      0.04721343830973636,
      0.0343855039634134,
      0.026293444878586553,
      0.01982707895231287,
      0.015460033337753977,
      0.011892703652791908,
      0.010450942869168478,
      0.007992031063909704,
      0.007616720710518952,
      0.0055490223541667825,
      0.004596700776804551,
      0.003626371350639494,
      0.002919622328300891,
      0.002220583051144565,
      0.0020269636201881575,
      0.0019651903814812536,
      0.0018613407547790812,
      0.0016971192047640186,
      0.0016373517393522851,
      0.0016206897345134494,
      0.0013559863357144586,
      0.0013045810583276868,
      0.0011967221849677483,
      0.0012392999894300235,
      0.0011877591345225915,
      0.0011938702404502564,
      0.0009679449502000234,
      0.0008001801237806439,
      0.0005438541526786979,
      0.00047882602706788825,
      0.000562909540962926,
      0.00044901849881431253,
      0.0003085439577078581,
      0.0003077167495812967,
      0.00027736552961571447,
      0.00027635780686265126,
      0.00032056826891011637,
      0.0003193391241156003,
      0.0002874987681560588,
      0.00013927016655490898,
      0.00014855626905262842,
      0.0001687306657381043,
      0.00016753187716130554,
      0.0001670403745228216,
      0.00019551819343778507,
      0.0001573360877668998,
      0.00019039502490277325,
      0.0002262080245622789,
      0.00021526301805694685,
      0.0002146463191466717,
      0.0002485975517186294,
      0.00030645449570747594,
      0.0003466121741501049,
      0.0003457074215370042,
      0.00039601991675906667,
      0.00039633259023332353,
      0.0003956660577638249,
      0.000395069050611735,
      0.0002636794377755442,
      0.0002631313435756357,
      0.0002920249676054015,
      0.0002914914265531002,
      0.0001288896093273819,
      0.0001290804898042865,
      0.00016937254039810213,
      0.00016928239485515742,
      0.00022007816467152196,
      0.00022058507002771735,
      0.00012909784328383865,
      0.0001298939103048167,
      0.00021111371697609354,
      0.00021390599890799323,
      0.0002181261426509761,
      0.009095220151718608
    ],
    [
      0.0682792255965815,
      0.12152634298002506,
      0.14266580643573296,
      0.13111821094513418,
      0.104112748176768,
      0.08302525256758127,
      0.06008696248683295,
      0.04655663744443441,
      0.034689764840326875,
      0.027678210183924294,
      0.022751044061123195,
      0.018926174822029882,
      0.015559092499421228,
      0.012618800337124174,
      0.0104302712659155,
      0.008381128472016885,
      0.007223335784217761,
      0.006259203063054484,
      0.005609034326369403,
      0.004689884438584229,
      0.004122912918231801,
      0.003519795480603118,
      0.0031421561604260545,
      0.002678120183227523,
      0.0019987710395321773,
      0.0016330633038448776,
      0.0016820783086672459,
      0.0016220169387821822,
      0.0016980387486481459,
      0.0017908025735096833,
      0.0016794091171612473,
      0.0016592986477622672,
      0.0012096959002170882,
      0.001286556112224068,
      0.0012821787841158282,
      0.0012130607986640311,
      0.0011865743136961083,
      0.0011517826814750837,
      0.0008677289158921016,
      0.0008880915544064742,
      0.0006889996125078548,
      0.0005101606612969249,
      0.0005092512262271693,
      0.0005632203835293599,
      0.0006362703135743526,
      0.0006097489430647997,
      0.0006548796024611075,
      0.0006515846270809264,
      0.0005913521944317207,
      0.0006590292954311763,
      0.0006584134290462361,
      0.0006321152048480956,
      0.0007035559450010667,
      0.0007674842356546282,
      0.0005051115155494773,
      0.0005378136605743159,
      0.0005744899242858833,
      0.00048776941557817526,
      0.0004873231455116698,
      0.00047468243012078543,
      0.0003103558291157689,
      0.00033519419139376144,
      0.00035680622519650233,
      0.00034776566607956573,
      0.0003782250179591154,
      0.0004022826858434948,
      0.0002764133957376108,
      0.0003758783512874268,
      0.0004062870965588346,
      0.00047677436641930913,
      0.0004764507825259616,
      0.0006093709935695604,
      0.0006093567438776289,
      0.0006098158964379798,
      0.0006711770028936192,
      0.0006718981439445571,
      0.0004634899577605156,
      0.00046601996476681594,
      0.00046984372620509856,
      0.010884074988365782
    ],
    [
      0.05149777916535027,
      0.08306288601362063,
      0.10661646936501162,
      0.09814121960111644,
      0.0894535387867493,
      0.07890257094338372,
      0.06662597245589467,
      0.057081296657931664,
      0.04640610683157102,
      0.03944392676636622,
      0.03283055379574536,
      0.027778251612342736,
      0.023337730956443786,
      0.020991366033381302,
      0.019012946310683274,
      0.017084401673515943,
      0.015207383522956903,
      0.01255742315475733,
      0.010697413674857041,
      0.009486999989301897,
      0.008297832865314311,
      0.007133719264943239,
      0.00619179366231059,
      0.005585620436670584,
      0.004873308931754933,
      0.0038141429580605055,
      0.003184227609529789,
      0.0028664268019974403,
      0.002481808670564555,
      0.002375710983848549,
      0.001970077438469249,
      0.0016393422638679286,
      0.0015892498903706908,
      0.0013274418362764389,
      0.0013985268104077194,
      0.0013157079551317677,
      0.0013648854381013485,
      0.0013045230306531171,
      0.0012915829294756552,
      0.0012902389671322503,
      0.001170739193494203,
      0.0011400206702996095,
      0.0011775010280576446,
      0.0011979456501604354,
      0.0010466101553702188,
      0.001108454272329162,
      0.0011484401115638362,
      0.0011399714319216966,
      0.0010294545786939924,
      0.0010274510546480627,
      0.0007655628101289955,
      0.0007596232135100146,
      0.0007899789536180789,
      0.000777492554503024,
      0.0006050224165892962,
      0.0005468901975928967,
      0.0005817740576514513,
      0.0005605191505460354,
      0.0005107837355225986,
      0.00027423902144912965,
      0.00028587028140988696,
      0.0003102020062501115,
      0.00032289087760780895,
      0.00035090219631996056,
      0.0003820225434876944,
      0.00030571240004688616,
      0.0002736144883925526,
      0.00032339173688907593,
      0.0003516203939292471,
      0.0003517668601083907,
      0.0003828088448424515,
      0.00033584563745324723,
      0.00037498013882848686,
      0.0004201096652719216,
      0.000293630708514871,
      0.0003568793493245635,
      0.00035764293098766253,
      0.0003597942298119605,
      0.0003630455874375158,
      0.008626388809573527
    ],
    [
      0.03642974340654311,
      0.07046589516153369,
      0.07173543865829286,
      0.07913307204966961,
      0.07450340588745712,
      0.06682687284630634,
      0.06280128705410155,
      0.05522472352157474,
      0.049892272206418946,
      0.045539668283575516,
      0.03851430095635942,
      0.033595056710715276,
      0.028658930147910336,
      0.02505381777026762,
      0.02191565323768498,
      0.020041860081286094,
      0.018827734174412088,
      0.016223968817926572,
      0.014896425719726726,
      0.013960151730468487,
      0.012894271490969477,
      0.011968402141093702,
      0.010470341733189545,
      0.00933983097130075,
      0.008178925407676368,
      0.007311689258049817,
      0.006574922190109488,
      0.005456252169427637,
      0.004682050728888387,
      0.00399597353927202,
      0.0036591324107311373,
      0.0035282412456724374,
      0.002857818672150692,
      0.00267619221598054,
      0.002393615017637663,
      0.0023321088525190274,
      0.0019321390026672,
      0.0017778155405793119,
      0.001800090022927026,
      0.001826724274096137,
      0.0019452624502850587,
      0.0018404642889867143,
      0.0018242372021321008,
      0.001662988222153706,
      0.0018026943784455237,
      0.0019382391090616577,
      0.0019686504825106132,
      0.0015936426301392064,
      0.0016591144850766181,
      0.001517341303272741,
      0.0014424828165435222,
      0.001473903348443404,
      0.0012855535173525569,
      0.0011781036275105468,
      0.0007862595166882371,
      0.0004765756189158182,
      0.0004766163398575939,
      0.0005100082650823722,
      0.0005096505546969473,
      0.0004550397863527444,
      0.0003102012669011635,
      0.00030451308633091384,
      0.0003074590090648663,
      0.0003012373970218089,
      0.0003189937793079196,
      0.0002898164892185192,
      0.0003817037720016197,
      0.0003813277647164019,
      0.0004311180558572993,
      0.00045734574617338963,
      0.000517686848558465,
      0.0005814051312024689,
      0.0006270569246721257,
      0.0006684175869899326,
      0.0003631463656433908,
      0.00036370841459439687,
      0.0005796729610497505,
      0.000581644473399881,
      0.001015153901291736,
      0.014974747775326825
    ],
    [
      0.02278863759580329,
      0.04618747429160305,
      0.05736543434810433,
      0.0634948529869061,
      0.061171453651688926,
      0.062498147422002735,
      0.05619904902125537,
      0.050449583538428586,
      0.04756387284191154,
      0.04554367180061755,
      0.04260494146108635,
      0.03556610494369006,
      0.03339021984244545,
      0.027804528718284458,
      0.024838559119270638,
      0.022713224294616953,
      0.021109536447158853,
      0.019023300285142007,
      0.01725447454098985,
      0.016180380830109115,
      0.014937689867528598,
      0.013527962721828551,
      0.012169624012338036,
      0.011301954785683204,
      0.010447262429659748,
      0.009681898011943982,
      0.009127800758763445,
      0.007987782336349898,
      0.007098684278790239,
      0.006677418647949893,
      0.005996318558406019,
      0.0054383183287144594,
      0.004771927059427217,
      0.004529428444278583,
      0.004442514889994648,
      0.00396901190733214,
      0.003672222582861719,
      0.0032329467787070632,
      0.0026516961784779944,
      0.0027283504595765496,
      0.002544451024123549,
      0.0023566833172283643,
      0.0023303737894851844,
      0.0020800652479211084,
      0.0018598364566414316,
      0.0018232846849257256,
      0.0018026627841566801,
      0.0017206646391921226,
      0.0018541718752964466,
      0.0018270201590181155,
      0.0018813901522839697,
      0.0017989518357579887,
      0.0019003820372844584,
      0.0017265459712999187,
      0.0017566692709950885,
      0.0017788280004862596,
      0.0016949736086571755,
      0.0016333458077150494,
      0.0016855517049760662,
      0.0017158317228231047,
      0.0016461644107963057,
      0.001509380473056999,
      0.0012352016936668876,
      0.0010422207226598293,
      0.0009903286668548196,
      0.0009709002544567573,
      0.0007819724174222588,
      0.0008351278436205627,
      0.0008341249695520954,
      0.0007714006998506835,
      0.0006648015013401791,
      0.000599257079202686,
      0.0005814246070884497,
      0.000647908375115513,
      0.0006545014315891827,
      0.0007939673836638912,
      0.0009603648231778117,
      0.0010391864703626242,
      0.0015049747930354876,
      0.02602684627349196
    ],
    [
      0.015423042016333452,
      0.03565771950384825,
      0.05147283298529019,
      0.05196234591330437,
      0.051803950427119896,
      0.04702735584482166,
      0.04750726887641763,
      0.0451307027051879,
      0.0460993498841422,
      0.04328142342869725,
      0.03803074018868776,
      0.03414384547585437,
      0.032607978891682605,
      0.02992476918229417,
      0.027139097192629344,
      0.02513186673756253,
      0.024005800546971656,
      0.022870248144050337,
      0.02114916809884738,
      0.018313254105569214,
      0.01660429798061576,
      0.01532567153641028,
      0.014695283007215825,
      0.013975911423971067,
      0.013580114688255611,
      0.012188847251682513,
      0.011058117650072627,
      0.010033501961458498,
      0.009439945594086388,
      0.00889967465768334,
      0.008118073857363918,
      0.007218616763563487,
      0.006389383815241481,
      0.005926456696763701,
      0.0052488079778538355,
      0.005021553265843723,
      0.004458725442639157,
      0.004070910941148992,
      0.0035747408475081464,
      0.0033052934109596313,
      0.0029635078683043097,
      0.0028673889633353397,
      0.0028391856619859428,
      0.0025535915726992184,
      0.002682145165716549,
      0.002561645445511866,
      0.002595864230835368,
      0.002654495057339852,
      0.002547021032056886,
      0.002602108093258024,
      0.002535646471522761,
      0.0019847042576195072,
      0.0020848828158044094,
      0.0018329751956083066,
      0.0019078935045392337,
      0.0018994175371499563,
      0.0019687867463566194,
      0.0019899106626062885,
      0.001923634374499536,
      0.0016670094980987765,
      0.0015214728307012353,
      0.0013861184093705067,
      0.0013104228414440647,
      0.0013135780240768383,
      0.0013363283579312737,
      0.001347689106398488,
      0.0013925774450101061,
      0.0013110027890278183,
      0.0011736377813941034,
      0.0011089835042093917,
      0.0012120295226125274,
      0.0012326861998850987,
      0.0011728400349078475,
      0.001379393758472477,
      0.0015237090616723927,
      0.0015820056080429678,
      0.0015519053463765669,
      0.0017259297193689526,
      0.0023062782035383994,
      0.03863290838105994
    ],
    [
      0.008053083799970216,
      0.02801683600070609,
      0.035516311759294365,
      0.04507626106679972,
      0.04695258729690379,
      0.04826421721610207,
      0.043395159788811526,
      0.04314908520690798,
      0.03859536440731129,
      0.03891258209593327,
      0.035793388862253875,
      0.03187550718257658,
      0.029860902202739657,
      0.02886478990081152,
      0.02609428135055218,
      0.025234962529852474,
      0.023570076488375013,
      0.02237617619617901,
      0.020069086115163448,
      0.018484062782527243,
      0.017179189013191532,
      0.01569001922026278,
      0.014410620269935566,
      0.013969543370076175,
      0.013870161547076274,
      0.013396912413926267,
      0.012690946376470483,
      0.01108172305323367,
      0.010503150750730866,
      0.01029851503099072,
      0.009677166504247315,
      0.008536864143932774,
      0.008566228350769922,
      0.008204194521354695,
      0.007788433893805685,
      0.007760535456743456,
      0.0074325317810246755,
      0.006814315686049461,
      0.006606385096474941,
      0.006175252861337142,
      0.005415650550655419,
      0.0053638021016370946,
      0.005208986960949504,
      0.004804989804065455,
      0.004812148458182852,
      0.00425119947463773,
      0.004201946373782314,
      0.004289357868658776,
      0.004406576769330558,
      0.004460107313611185,
      0.004515869828891404,
      0.004435632133843791,
      0.0041455659646076936,
      0.004180645837993202,
      0.003584182428303113,
      0.0030497427671286365,
      0.0031993753904849247,
      0.002979394578545625,
      0.0027121404446518284,
      0.002441450208458099,
      0.002176426497717238,
      0.0022514425078583263,
      0.0019860646612721395,
      0.0017286197234501813,
      0.0017726289725655884,
      0.001609961902392954,
      0.0018155667660635958,
      0.001630932575771887,
      0.0013550567248615216,
      0.0013631392544117273,
      0.001356619489615014,
      0.0013841579604771264,
      0.0014772851684808114,
      0.001548555308589398,
      0.0014790081253255197,
      0.0013990238900134916,
      0.0013745893429557088,
      0.0016467445502108436,
      0.0018846437867976566,
      0.03749335594134437
    ],
    [
      0.00887691357955313,
      0.02104972301511235,
      0.03243157169819624,
      0.040232310297481734,
      0.04152476507625637,
      0.04008048368145795,
      0.0413340712697938,
      0.03664083201191868,
      0.03694959925407692,
      0.03448698872209681,
      0.03445506284664,
      0.032221161756260545,
      0.029107966978220576,
      0.02822925176259439,
      0.026962145059499332,
      0.025779606777341178,
      0.024883492564475026,
      0.022482610476670373,
      0.021805930984807737,
      0.020415156216111705,
      0.018811052415330168,
      0.017652223101798575,
      0.01600457237725073,
      0.014937435414274867,
      0.014684983718886995,
      0.014856015101631086,
      0.013196788450511207,
      0.012412357515914364,
      0.01204161156695963,
      0.011294389004715745,
      0.010995860439309323,
      0.01032859100999022,
      0.009934744481459524,
      0.009391149446744204,
      0.008422950132182944,
      0.008086583298527713,
      0.007774841097462152,
      0.007374947261480132,
      0.006511573169317448,
      0.006158109838113461,
      0.00608688770293691,
      0.005710899649937458,
      0.0053948560514290094,
      0.00483661047897224,
      0.0049083386687647146,
      0.004673529897966951,
      0.004451273489643959,
      0.004240013858306658,
      0.0041672072971246765,
      0.0038983119758651138,
      0.003792816234605735,
      0.003629304480110379,
      0.0032741106212428954,
      0.0029576882776958468,
      0.0029161614331683866,
      0.0027279108053923297,
      0.002628575139212255,
      0.002595522094019454,
      0.0023374652631074125,
      0.002355631252418498,
      0.0024074435747569716,
      0.0022751466399745495,
      0.002300953179124605,
      0.00185835072922176,
      0.001973480842809151,
      0.0019211213350854917,
      0.0018334585256120548,
      0.0017649580146111062,
      0.0016718353836963683,
      0.0014875901395434593,
      0.0014829030954746443,
      0.0015080979486736753,
      0.0015837152979804332,
      0.0016512168872649619,
      0.00118065214251486,
      0.0011614317246807556,
      0.0014115974833194972,
      0.0016904820847294792,
      0.002126719841967949,
      0.058305307586612044
    ],
    [
      0.007258030919159471,
      0.014301003253246274,
      0.020041815549344606,
      0.026232582355522425,
      0.030080592678606022,
      0.03168618788103906,
      0.0337464278069616,
      0.03542885836874611,
      0.030649612035614206,
      0.02963553348780571,
      0.026848051921639773,
      0.02657579002592106,
      0.02589498050505269,
      0.02465546904652327,
      0.02338346262342294,
      0.022503928896639228,
      0.022370549731835318,
      0.02264143350456064,
      0.02213214577014606,
      0.020858260241545242,
      0.020035085874029527,
      0.019312123640736263,
      0.01814087179369854,
      0.0168122747833324,
      0.016390487504321954,
      0.015647246299314452,
      0.01467601001256254,
      0.014079733622832538,
      0.013332849040899328,
      0.012981641615444196,
      0.011441466550596377,
      0.010912500370066205,
      0.010259640734057652,
      0.00998948330126467,
      0.009735998560585815,
      0.009059863124845082,
      0.008501357499629728,
      0.008059160620312174,
      0.00789662358417089,
      0.007409373594983387,
      0.007056866216332799,
      0.007059536173327699,
      0.006592203955115558,
      0.006556280663144426,
      0.006064054566743909,
      0.005945560630809762,
      0.005829626433384838,
      0.005504119486656304,
      0.004940745538413106,
      0.004929019405662046,
      0.004869527741771669,
      0.004702023306347321,
      0.004442720629966003,
      0.004161085623546427,
      0.003814538313111411,
      0.0033018316415453514,
      0.0032980623633918514,
      0.003205715712232533,
      0.002964877061464739,
      0.002694256204224785,
      0.0027658885590720094,
      0.002877541488769498,
      0.0030300356311463075,
      0.002957594694288314,
      0.0028347128641393734,
      0.002681194910567217,
      0.0026965994490266224,
      0.0026821923616549862,
      0.002504255166389207,
      0.0025206180344598504,
      0.0021027502772257237,
      0.0020482267852388403,
      0.0017937400958019988,
      0.0019965442427374806,
      0.0021589766614650914,
      0.0024772099450020156,
      0.002601447641349046,
      0.0031825745047826958,
      0.00421063739115642,
      0.10034609889751929
    ],
    [
      0.005160935423880876,
      0.009320864281859275,
      0.019383831232102654,
      0.018093530768623144,
      0.02211002443729047,
      0.026199604068985877,
      0.02488390950681934,
      0.02744826203327029,
      0.02637137407520456,
      0.026510433623786907,
      0.025268312372196705,
      0.025607728020137843,
      0.02518690365901954,
      0.022892917193036065,
      0.022722201779924955,
      0.02116196457598903,
      0.020611223985050903,
      0.019371293901077447,
      0.01952095261908582,
      0.01939146709555199,
      0.018659143361223342,
      0.018056987015595192,
      0.017101181897922618,
      0.016588262045787103,
      0.015534825444211644,
      0.014970724442836278,
      0.014429395717523262,
      0.014058998461656518,
      0.01353149308900544,
      0.012984911906477761,
      0.012011603698978662,
      0.011781448531234941,
      0.010981010173391174,
      0.010918074847851606,
      0.010924122514925885,
      0.010789152208787886,
      0.010237715706767705,
      0.01019415336956574,
      0.009530787006126426,
      0.009278142539408313,
      0.008639357550559118,
      0.008202745084167044,
      0.008021922281469607,
      0.00798054673665046,
      0.007728117522309935,
      0.007386805270885703,
      0.007052423411727443,
      0.006890668547092383,
      0.006508906879165384,
      0.006507554022911951,
      0.0062059670136060735,
      0.006193905517383286,
      0.005644092977324064,
      0.005325811630787388,
      0.005280643481042652,
      0.0052904187064719355,
      0.00518857820707233,
      0.004783460979240081,
      0.0045388078507514855,
      0.004159387558585841,
      0.003884933591952295,
      0.003856974497278323,
      0.003443217288771087,
      0.0034754813774705465,
      0.0035214438441169044,
      0.00344270586499886,
      0.0030571000727281387,
      0.003267211274185311,
      0.0031950517860366624,
      0.0033102293879543995,
      0.0033564250277282955,
      0.003376978070791826,
      0.0035118142363606457,
      0.0030873236379565477,
      0.0033359690350984856,
      0.003309773532543927,
      0.0032001426785863906,
      0.003480880733580617,
      0.004361021134047654,
      0.11721533306643776
    ],
    [
      0.006243734987035587,
      0.008339805753735784,
      0.010348590045583993,
      0.014696398718791446,
      0.014501803296675626,
      0.01608567098708629,
      0.019103150389203606,
      0.01906947192225586,
      0.021339020411033374,
      0.022958055309771384,
      0.02352864238820113,
      0.023303657372387994,
      0.021017139508737584,
      0.020783358335754315,
      0.020902175655807893,
      0.02011067819123156,
      0.019011276614162295,
      0.018829457715003124,
      0.018607245641034866,
      0.01786626087432712,
      0.01706215896547177,
      0.0164227779460818,
      0.016577864699744278,
      0.01608717148112507,
      0.01570770023025096,
      0.015127950301606217,
      0.014793717710134815,
      0.014661172687553129,
      0.014529661259565351,
      0.014157644218945591,
      0.01363254978145685,
      0.013458760278495888,
      0.012960656866415374,
      0.012439017741550588,
      0.012079561211094323,
      0.012236219384608204,
      0.011665658810017668,
      0.011375926376679316,
      0.011013509503997038,
      0.010840757769969143,
      0.01050670110345095,
      0.010083383059127551,
      0.00974467351330131,
      0.008946895257487484,
      0.00863618448114996,
      0.008327143861944202,
      0.00774298254552217,
      0.007437387980475157,
      0.007112049264731945,
      0.006552024374570259,
      0.005891337172351839,
      0.00582619793915486,
      0.0051094266600943666,
      0.00516452358267583,
      0.0051261505724370104,
      0.0051695826991097395,
      0.005024722198789502,
      0.0049924544620884165,
      0.004646848790899093,
      0.003992919219011959,
      0.0037398478421999276,
      0.003818182214067964,
      0.00402767431527955,
      0.0037837516784189223,
      0.0037020463160047554,
      0.003767712375872415,
      0.003676522284312529,
      0.0033973380327136384,
      0.0034037247556312376,
      0.0036236652715835433,
      0.0036469427527136395,
      0.003332838894073647,
      0.0031985286419365056,
      0.0033901894329434437,
      0.003636911337750469,
      0.003821766945962113,
      0.0041447101646796825,
      0.00475987316389553,
      0.006080071116777254,
      0.1575380823822253
    ],
    [
      0.00607391496278558,
      0.007373039866490074,
      0.009753430731269453,
      0.010906836980139877,
      0.013816086405328838,
      0.015977924767797275,
      0.014883469559270942,
      0.015593942960749936,
      0.016754246904466173,
      0.017325101793570313,
      0.016827842162210598,
      0.0172635956589835,
      0.01778266774051145,
      0.018946466457693534,
      0.018326164277122848,
      0.0184567006054647,
      0.018842961090625734,
      0.019136921123754178,
      0.01834618759467663,
      0.018049654209812298,
      0.017488944154190268,
      0.01636533276730496,
      0.016014347476405663,
      0.015244396227697502,
      0.014744966750345924,
      0.014071558186455242,
      0.013527473484637705,
      0.013088524663485937,
      0.01282084592420498,
      0.012538058218028095,
      0.011862633261954284,
      0.011829714626359634,
      0.011692683412381399,
      0.011777975871064975,
      0.011493323699127202,
      0.011441034610900262,
      0.011192674257230632,
      0.010651874760447834,
      0.010262487562745472,
      0.01000872103773065,
      0.009525611732853196,
      0.009068824462922329,
      0.008608553204161911,
      0.008075128953122103,
      0.007777245950009423,
      0.0071792888907936765,
      0.0064395140201434446,
      0.005974410657104997,
      0.005731134089453283,
      0.0055046669656490296,
      0.005365379964042912,
      0.005201377916016877,
      0.005446443400848974,
      0.005483946884539587,
      0.005670368736113567,
      0.0059291699480001105,
      0.006156220497792092,
      0.006375245367666283,
      0.006619816175130427,
      0.006602850710478171,
      0.006154479579961048,
      0.006153519100606605,
      0.00608987930727697,
      0.00587617926959099,
      0.005414497576102698,
      0.00522591326729002,
      0.0047302169859531375,
      0.004148220655877462,
      0.004029448198807955,
      0.0039669671387559695,
      0.003930488328267285,
      0.0039322692949551085,
      0.004000556895695073,
      0.004237403071503829,
      0.0043238513053003545,
      0.0046268612883143155,
      0.005031166911239291,
      0.005706919315236084,
      0.0064725812595306164,
      0.20465865591747026
    ],
    [
      0.0003475709111269522,
      0.004373807550245467,
      0.005708470865739286,
      0.009021441170406376,
      0.008723102343444918,
      0.012830080145430578,
      0.009434849364878492,
      0.010321949318756995,
      0.01278990770306849,
      0.011500821868083575,
      0.010688889360845123,
      0.011968554982181297,
      0.012900912833767634,
      0.013886968392380726,
      0.015117376512794071,
      0.015187960432066036,
      0.014129953278774698,
      0.013453318156569654,
      0.013837138547200619,
      0.014522205595712219,
      0.014618702627639778,
      0.013809528530442431,
      0.013835302553200746,
      0.01282366088987631,
      0.012517943387729406,
      0.012189549593564445,
      0.011519357855017672,
      0.010870180925677321,
      0.010174382834217562,
      0.010021978419920669,
      0.009962296382631691,
      0.009725276377553063,
      0.009513717095870748,
      0.009378728378161063,
      0.0091357643411169,
      0.009503210273841108,
      0.009287188069850393,
      0.009211605376664656,
      0.00899221318899168,
      0.008911017544752103,
      0.008868692517280147,
      0.008610320391390147,
      0.00839786663574677,
      0.00828963021465284,
      0.008381929660491765,
      0.008386217481609125,
      0.008359477025817968,
      0.008222322030580043,
      0.007544733538217805,
      0.007735192265492189,
      0.007862862783736962,
      0.007821492531061154,
      0.007861374921578563,
      0.0074782401777324535,
      0.007579085246412781,
      0.007506122389532989,
      0.007472484987536274,
      0.007336227447887026,
      0.0072827899642768125,
      0.007337978095153731,
      0.007316879040933352,
      0.007702877557111423,
      0.0071076747710328075,
      0.007131915338441439,
      0.007029361286398926,
      0.0063761026011873055,
      0.006429339985241489,
      0.006055233436416794,
      0.0059799480257875,
      0.006201248271213733,
      0.005899617923983637,
      0.005874333379776953,
      0.005793969230759575,
      0.005818238599595356,
      0.005525741058000641,
      0.005624176176331404,
      0.005872279207871807,
      0.006588164324281001,
      0.007558922747456939,
      0.2830320527517974
    ],
    [
      0.0005428033917939608,
      0.004822567504894525,
      0.006255849734365281,
      0.0073868839635152705,
      0.005825153954728348,
      0.008073714366092874,
      0.009639388130932501,
      0.008053963685992491,
      0.007501927928596117,
      0.008533950100578615,
      0.009439603540495915,
      0.009352892483571785,
      0.008832416737329525,
      0.00910117026212036,
      0.009001792596233132,
      0.01018752160576054,
      0.011178823560785202,
      0.010478857443917324,
      0.010292676752691361,
      0.010440179019834956,
      0.010212092157927039,
      0.00996780967185305,
      0.010215386170576124,
      0.009804951419027808,
      0.009916684334737434,
      0.009213047980732032,
      0.008514574262601068,
      0.00845810350838693,
      0.008199305605520743,
      0.008291288465655713,
      0.00821971274771486,
      0.007861369884572074,
      0.007807871893974728,
      0.007771487674726654,
      0.007597564351597242,
      0.007729905702875138,
      0.007314663042903988,
      0.007444247986208318,
      0.007133967187005219,
      0.0075325676830137805,
      0.007815950754156684,
      0.007696536638970362,
      0.007859682542491801,
      0.007677074184021989,
      0.007766043103702489,
      0.007812018624116555,
      0.008119179159800018,
      0.007836433340564762,
      0.00765700585527311,
      0.007413091010623416,
      0.007574884175068392,
      0.007871266200004078,
      0.00815356800429948,
      0.00768454552412598,
      0.007397537065898362,
      0.0070694489105083535,
      0.007094334682148607,
      0.0067202562996294905,
      0.007006223075645725,
      0.006638514978627833,
      0.007025178795649658,
      0.0072980140694334185,
      0.006900423271354044,
      0.006790418019288002,
      0.007082693267155566,
      0.006966369410906177,
      0.006882225249315397,
      0.006961894513057258,
      0.0070008077379281886,
      0.007029517013766819,
      0.006828077569526641,
      0.007052634420979757,
      0.006671610219909648,
      0.00701671934100196,
      0.006775793691349976,
      0.007455178797142905,
      0.00785398201329387,
      0.009705131036098547,
      0.011913047268107433,
      0.37377795166921707
    ],
    [
      0.0004695381704680604,
      0.003570162600522325,
      0.005332866771350347,
      0.004519777354654357,
      0.006192095532813778,
      0.006901533792288978,
      0.00945878889255323,
      0.005745581288861936,
      0.008192526285952306,
      0.0086752225130084,
      0.008604606233317814,
      0.007566425748261023,
      0.006986666501599555,
      0.0069029093557638746,
      0.005919583902178108,
      0.005735734987576937,
      0.006795118044901241,
      0.0072281410607585965,
      0.008356156607185482,
      0.0075172900574314045,
      0.00792075003078744,
      0.008118147652261124,
      0.00852116558960324,
      0.00868732972886457,
      0.008988125107186551,
      0.008978771313148228,
      0.008698847328047895,
      0.008389990956100398,
      0.008212100040395902,
      0.007978637909153735,
      0.007881375624293266,
      0.008059099951345574,
      0.007821095683556592,
      0.006972601502644004,
      0.007078899414642801,
      0.006604551278397649,
      0.006884296695906685,
      0.007251792081965688,
      0.007185373323818487,
      0.007328102142870432,
      0.0072570893243664265,
      0.007839799715491449,
      0.007902334204585207,
      0.008276276402600912,
      0.008580671713635494,
      0.009123799599942691,
      0.00912025446662444,
      0.008101836942266984,
      0.007773506775629097,
      0.0077985798091273996,
      0.00788791818522282,
      0.007966122043207593,
      0.007308515341113904,
      0.0060620746701597885,
      0.005063927276157164,
      0.0049865336765802255,
      0.005216703346960348,
      0.005402330450161036,
      0.005261102342516124,
      0.005363275487265186,
      0.005416026466731588,
      0.005529587332977221,
      0.005574669941674294,
      0.00538802820957204,
      0.005419900584859311,
      0.005632366721854768,
      0.0054938446982953715,
      0.005625669199445688,
      0.006006435666097034,
      0.005877468568650312,
      0.00598248469869706,
      0.00603244792754702,
      0.006660052407653351,
      0.007199906746987633,
      0.007363718935844709,
      0.0074596176671846166,
      0.008063728866980492,
      0.009698171254233211,
      0.01123475213647429,
      0.4438166911381878
    ],
    [
      0.0006706777366767149,
      0.0006934529504927749,
      0.0020174977423920567,
      0.005175700400270072,
      0.006050870799931665,
      0.007115991693226179,
      0.0077683776225901825,
      0.007119694129986744,
      0.009389030004512652,
      0.0103604134061011,
      0.008550918233570029,
      0.007327950936192061,
      0.009242682962972537,
      0.008363319518524932,
      0.007434470716591069,
      0.006710849954810144,
      0.006844151497855169,
      0.0067960353580733355,
      0.006648053924528396,
      0.006695614516264323,
      0.0071402409944002375,
      0.0071718597970093475,
      0.007145018163890477,
      0.007541905631195148,
      0.007806774027792599,
      0.008030487092388305,
      0.007720032444142175,
      0.00851361433443412,
      0.008336183173452383,
      0.008232040779527326,
      0.00831721016617619,
      0.008596776662077038,
      0.007774144426508783,
      0.007531411143908777,
      0.007496692831623908,
      0.006671413015579735,
      0.006467431019758058,
      0.007031488235373996,
      0.0071512744734858694,
      0.007126486215840943,
      0.006161199846454792,
      0.0062365951291019845,
      0.006290299220475793,
      0.006499125498218111,
      0.006295604823711998,
      0.005893477926297957,
      0.005742598804157337,
      0.0055614865871184815,
      0.005670599175420167,
      0.005531999978314666,
      0.005486984638810678,
      0.005439285904927125,
      0.005543229274480899,
      0.005416708218913981,
      0.005281227088777277,
      0.004888940340124811,
      0.0048777681192936915,
      0.00399903279256185,
      0.0034306658705144637,
      0.0037115228399121365,
      0.004045590095274947,
      0.004313392378663815,
      0.003981646643486009,
      0.004083856964803614,
      0.004052214355371258,
      0.004178616997960247,
      0.004483488343185034,
      0.004419367815607071,
      0.0044592988044617156,
      0.004832074256616094,
      0.004862113197144563,
      0.004646104785105754,
      0.00486509300016857,
      0.004904864085081261,
      0.0053376729448083035,
      0.005782100080368164,
      0.006395881045212881,
      0.007596559780798464,
      0.007922879264066896,
      0.5141005943500997
    ],
    [
      0.07054017702566094,
      0.055680723343140184,
      0.04620363188864729,
      0.040838108259627394,
      0.03592387975887729,
      0.033127858903604,
      0.02992536850751916,
      0.02744154357585054,
      0.025450769243893504,
      0.02411039660431277,
      0.022103471400397305,
      0.02051671158840453,
      0.019236331729554242,
      0.018078743460707297,
      0.01710231527148711,
      0.016252626258218078,
      0.0156572615756844,
      0.014855071244575009,
      0.014271619848540822,
      0.013598645672660274,
      0.012950988722907942,
      0.012233319182611868,
      0.011679866688623242,
      0.011073044276159237,
      0.01068162849158327,
      0.010189670556021699,
      0.009609323570679458,
      0.009128004790886312,
      0.00872201617777453,
      0.008445699431337338,
      0.00796017629912087,
      0.007671220592513406,
      0.007297111820993763,
      0.007084551453900461,
      0.0068602602301959005,
      0.006730939858662327,
      0.006448848133912241,
      0.006247853601063647,
      0.005958802330837346,
      0.005829525426852041,
      0.005588791246204296,
      0.005427122356398717,
      0.005274342858320026,
      0.005076901655035295,
      0.0049808003650918895,
      0.004826991539115844,
      0.004677674274829223,
      0.004479468452932917,
      0.004284434138331981,
      0.004204784642596503,
      0.0041143818950058735,
      0.00405036082828762,
      0.003917320333277072,
      0.0037312228002599705,
      0.003603375240874911,
      0.003502728276982535,
      0.003515260241320161,
      0.003435083959250344,
      0.0033549045630071883,
      0.003207302346538205,
      0.0031259162752311606,
      0.0031769296692934776,
      0.0030682037228205988,
      0.0029708223280841897,
      0.0029287712739302996,
      0.0028393675415322958,
      0.002754035985061727,
      0.0026670063384718378,
      0.002615874724658818,
      0.0026470208556950313,
      0.0025887820095409457,
      0.0025740822877626324,
      0.0025715457443481753,
      0.002654245346747578,
      0.00264987771917713,
      0.0027797484404024123,
      0.0029414217176375944,
      0.0033969412686096186,
      0.004085395601766584,
      0.12599265233756826
    ]
  ],
  "rate": [
    [
      0.21776518238830694,
      0.25679451929013625,
      0.28425989126725415,
      0.30548389965127176,
      0.3228578153488172,
      0.3370979043410536,
      0.35010087588417954,
      0.3578351957445857,
      0.3591119204495545,
      0.3633529740002952,
      0.37646090489382905,
      0.3827313624363983,
      0.3920523167876403,
      0.40900239621083256,
      0.41212835016010374,
      0.41826911637915803,
      0.42305337317487135,
      0.43128746084464903,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.1149014295147287,
      0.19504910578412915,
      0.27226735681110115,
      0.3027685209272899,
      0.3218551480841207,
      0.3367707626834079,
      0.3499909337197832,
      0.35778501621585457,
      0.359096712387769,
      0.3633394423964414,
      0.37646090489382256,
      0.38273136243639494,
      0.3920523167876383,
      0.40900239621083256,
      0.41212835016010374,
      0.41826911637915803,
      0.42305337317487135,
      0.43128746084464903,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.13857897309732545,
      0.1440254167946879,
      0.22362406554491243,
      0.27709346273550595,
      0.30583030328034266,
      0.3314365642535181,
      0.34716258146680967,
      0.35623311731152546,
      0.35795721251631574,
      0.3628791405404771,
      0.3763205861543691,
      0.3826234411022068,
      0.39205231678764024,
      0.40900239621083256,
      0.41212835016010374,
      0.41826911637915803,
      0.42305337317487135,
      0.43128746084464903,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.22026575311381572,
      0.14443584890763872,
      0.18249856165760647,
      0.23035871946457226,
      0.28349893461231773,
      0.3166499561744297,
      0.33793635560578383,
      0.35360364868718586,
      0.35750916756684253,
      0.3631912088809955,
      0.37637114619580037,
      0.3826619392706043,
      0.3920516165255642,
      0.40900171124697937,
      0.41212835016010374,
      0.41826911637915803,
      0.42305337317487135,
      0.43128746084464903,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.24305480657510597,
      0.21797890131893383,
      0.15545172481141165,
      0.15587339042896373,
      0.20255016585104452,
      0.26828195667563526,
      0.30278045547895693,
      0.32503224228034033,
      0.34903017248562956,
      0.3591518855822426,
      0.37210082019753893,
      0.3807455490716021,
      0.38968617128983885,
      0.4066885167102939,
      0.4104876480840246,
      0.4177409665923101,
      0.42247415402240385,
      0.4312874608446456,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.26109580767350526,
      0.25799810536218853,
      0.23741392529201014,
      0.21773401170278467,
      0.22023477285139934,
      0.222460368916287,
      0.25687227608347835,
      0.2607363547647554,
      0.3087359794921411,
      0.32611774775256636,
      0.3490737688368102,
      0.36718905507393673,
      0.38407879033144066,
      0.40013104542774014,
      0.4040491766594663,
      0.4144825628568594,
      0.41997257567903706,
      0.42766639891484654,
      0.42842220478749704,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.22947114111903702,
      0.29256735233566333,
      0.28822107005886227,
      0.2720576943843009,
      0.30149588065470584,
      0.3070555400616898,
      0.29475104249626777,
      0.29040055925961183,
      0.30270896271053016,
      0.30615637127740236,
      0.32050084556374175,
      0.3159940728971205,
      0.34971085375492444,
      0.3714814147832261,
      0.37106149475006495,
      0.38209643333392673,
      0.4054538486456343,
      0.4293199231940539,
      0.43418197989453156,
      0.44274818329743043,
      0.4455711955830539,
      0.44831295456632153,
      0.4473986930330286,
      0.4468212732730007,
      0.4441386174129753,
      0.4325847277604044,
      0.43536784322833055,
      0.4264221435530964,
      0.4469021697775373,
      0.4411383499425789,
      0.4451856486296846,
      0.44697180748348736,
      0.4694791187697406,
      0.4699410983187103,
      0.47200821442193674,
      0.45892831334129514,
      0.4613827021236495,
      0.45926097503599506,
      0.4684275370985646,
      0.46411434103850824,
      0.4672330238425813,
      0.46256542253064975,
      0.4566914117336503,
      0.46469051732142463,
      0.4609762189380119,
      0.4718835589717875,
      0.4666828954146481,
      0.46226403586795384,
      0.46718601433434837,
      0.46237688175589736,
      0.45819208398300426,
      0.4503419011815582,
      0.4464915275441645,
      0.4738070654412211,
      0.4878116164126985,
      0.4918056388140496,
      0.476142311962539,
      0.4787216443889317,
      0.47378987041755655,
      0.48462163487056864,
      0.4895699024477254,
      0.46912858827552456,
      0.4747437250598313,
      0.4777163661021694,
      0.4656015115225338,
      0.4663909503237304,
      0.4696965608199686,
      0.4704391739327401,
      0.484179325707341,
      0.47594356906510654,
      0.48171010305147954,
      0.49911972550130307,
      0.49656578358717185,
      0.49386361387123434,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ],
    [
      0.25588627675489495,
      0.276034495229931,
      0.312747374877293,
      0.33216437316928976,
      0.3179272080082285,
      0.3200797494422363,
      0.31155160703653834,
      0.3158755583128374,
      0.3271128121211846,
      0.34454366132241043,
      0.3509945027662526,
      0.35649173796740885,
      0.34450350969716725,
      0.3582942418326181,
      0.3394326123890759,
      0.36612408391053464,
      0.37268392529266703,
      0.39229760076606435,
      0.39860431858999307,
      0.4218603076018223,
      0.4298741041515935,
      0.43335948811301,
      0.4368993234870762,
      0.44394137392801386,
      0.44308372886902986,
      0.4378834297776418,
      0.4551525243241508,
      0.44804113641351634,
      0.45130078268607265,
      0.4408544742474483,
      0.4387050350587568,
      0.43054406939277906,
      0.44114287965418697,
      0.4485275463328067,
      0.46760908236358445,
      0.45647448948566527,
      0.46253154660306833,
      0.45835719259021324,
      0.4724388600391581,
      0.4638360820675712,
      0.4653021409694204,
      0.45754462308041993,
      0.45404819786474604,
      0.458197089385424,
      0.45288632018168734,
      0.4652398191966799,
      0.4670070288995013,
      0.4644887092996221,
      0.469854755064099,
      0.4640306474499046,
      0.4622465728476116,
      0.4597676633533938,
      0.459095517161584,
      0.47425167498091353,
      0.49074590431905446,
      0.49152906259716145,
      0.4771629342560697,
      0.48053935517016194,
      0.47650883885135153,
      0.4832430339922871,
      0.48743540857354484,
      0.4628583441967769,
      0.4640217532046462,
      0.4650493872879504,
      0.4650079407025751,
      0.46236921808164205,
      0.4703822094924969,
      0.47052681935124635,
      0.48657513259128704,
      0.4787509328816946,
      0.48758766076123866,
      0.5052886975108124,
      0.5059678379393756,
      0.5031018054688157,
      0.5294735181268644,
      0.5468097727792692,
      0.5821179255514578,
      0.6082679500142925,
      0.649819006669481,
      0.98
    ],
    [
      0.22803683734850663,
      0.2763431198814493,
      0.3102970256819155,
      0.3250786730854179,
      0.3238365931410585,
      0.32302815530617063,
      0.3423292640783456,
      0.3312407287424931,
      0.3493013191399057,
      0.35653049530248626,
      0.3572116675987664,
      0.3594928592241155,
      0.3530677294223899,
      0.3623167334091751,
      0.35509036050790516,
      0.3788234575283697,
      0.3821596579865299,
      0.39558542684590803,
      0.38757498067196794,
      0.39115712706435923,
      0.3956282272070574,
      0.40556495712436974,
      0.40769241017270086,
      0.4174348828422198,
      0.4312652196454964,
      0.4408221860198491,
      0.4479169579339106,
      0.44224499378870163,
      0.4438588544112755,
      0.44659501126762435,
      0.4525973533109338,
      0.4501518797889377,
      0.4716983399585746,
      0.4701174146889241,
      0.4599612652262556,
      0.4474776420211543,
      0.4491912349807753,
      0.4406742674024902,
      0.4644693019262213,
      0.4549896878498242,
      0.4646743528861127,
      0.4677725430523976,
      0.45899957635536925,
      0.46490128531067504,
      0.4604122638585609,
      0.4697662220050885,
      0.4635443281292878,
      0.4606242963150504,
      0.47899061142606797,
      0.47322111268865075,
      0.4640265270838981,
      0.4603217551970713,
      0.4564247169561771,
      0.4659414308758981,
      0.4874063485645081,
      0.4862330039357112,
      0.46842407332518426,
      0.47009946396653224,
      0.4610404153982981,
      0.4693730312635063,
      0.48355356958987683,
      0.46175945263520496,
      0.4688668745658712,
      0.4754222213404774,
      0.46467525968924694,
      0.46308447221183313,
      0.48386302422870076,
      0.49172575755086684,
      0.49786141653414456,
      0.4922208395341001,
      0.4946427445693353,
      0.516491740074257,
      0.5087709916961264,
      0.5009098864178361,
      0.5176486577935564,
      0.5262610784262087,
      0.5623681784123775,
      0.5832180403378558,
      0.6189323939999201,
      0.98
    ],
    [
      0.25527576011247244,
      0.2761982320626036,
      0.3309222583732435,
      0.3286079717903641,
      0.34862153813915253,
      0.36359040990661445,
      0.3771375499000426,
      0.38082809150360314,
      0.37918303144822463,
      0.3714094693983493,
      0.37482178277203554,
      0.3843838886181485,
      0.4046551150936698,
      0.4069369869120111,
      0.4051969020590481,
      0.3971180529920506,
      0.3952033357591985,
      0.3959875445376885,
      0.39699171715663034,
      0.3924220391914742,
      0.3867467604638948,
      0.3961368632596794,
      0.4094967323998981,
      0.40332606678742794,
      0.390646825218068,
      0.4046225995784048,
      0.4115688597525896,
      0.4104477809469163,
      0.41864700866023385,
      0.40586267040142515,
      0.4271050036209771,
      0.44109255775095363,
      0.45191230848705977,
      0.47081494838717075,
      0.46472452000613024,
      0.46035051667583654,
      0.46139777557421574,
      0.45845330609999524,
      0.4701280413490422,
      0.4638034134205177,
      0.48198019041672346,
      0.4872919811247861,
      0.4744184669789234,
      0.4699032431464324,
      0.46856023213111075,
      0.4672865833424578,
      0.4560392381292057,
      0.4529293988555937,
      0.45495079083919504,
      0.44314683350739886,
      0.45846118424021254,
      0.45685477748823416,
      0.44961860155352523,
      0.4592778663342821,
      0.4784764318794742,
      0.4813532442979433,
      0.4640428298008926,
      0.460679794884833,
      0.45436792573758267,
      0.4778434789790857,
      0.4828903170823963,
      0.4611072503336626,
      0.4692142317042272,
      0.47308426598887854,
      0.46197942355071553,
      0.47144309476434837,
      0.48075096766538833,
      0.4851703842495233,
      0.4914424780509822,
      0.48101334370230475,
      0.4866131020727675,
      0.5047543945000517,
      0.5029584316335306,
      0.5008072997723655,
      0.5274130879504556,
      0.5453427613314278,
      0.568846188852362,
      0.591183475364047,
      0.6284672832825267,
      0.98
    ],
    [
      0.259312590037993,
      0.2613146016629898,
      0.3079914290691596,
      0.34120113534480506,
      0.34922172170779087,
      0.38028053976199744,
      0.38940833877665665,
      0.3681084188168157,
      0.38392608537956047,
      0.3713022243560571,
      0.37846143511745234,
      0.3714713453716215,
      0.3877847119411758,
      0.4037281149529854,
      0.4166744679119849,
      0.4275861053153468,
      0.42038258993755717,
      0.4397241236152153,
      0.43435614422110513,
      0.42496171063010324,
      0.4183267109459359,
      0.4034575267224328,
      0.39977203336532113,
      0.39519922833642057,
      0.3924748563386336,
      0.38768994264682666,
      0.38260817825370275,
      0.38903652712846293,
      0.41150601962281674,
      0.4151478550045475,
      0.4197986075619903,
      0.414977014518516,
      0.4441462858893913,
      0.45462320144071316,
      0.46943349360350106,
      0.4524273602099433,
      0.47026895238859223,
      0.46215639474085457,
      0.4685253951112152,
      0.462214358749235,
      0.4586962970932558,
      0.45774410283757794,
      0.4530903581423841,
      0.47319486475019557,
      0.47659717726345346,
      0.48338681377797477,
      0.4680572088652883,
      0.4820811113644217,
      0.47447197128267227,
      0.46522542000722317,
      0.4497920379144289,
      0.4277738240411626,
      0.4209305411458438,
      0.42410443136823317,
      0.45591811600787113,
      0.4827912341938446,
      0.46284563187782835,
      0.46157265709320183,
      0.45159409990524235,
      0.46301383724634,
      0.48577127904120054,
      0.47083078153481894,
      0.4762826840071616,
      0.48299060726210297,
      0.47119619428684373,
      0.475938814023462,
      0.48632993095139126,
      0.4844174793199016,
      0.4908503398178099,
      0.4807938932360313,
      0.4865914749436592,
      0.5023624632748261,
      0.5018703992766458,
      0.4955748707261379,
      0.5361962567302283,
      0.5486872491986677,
      0.5864572083841393,
      0.6053223861691243,
      0.6616335599943153,
      0.98
    ],
    [
      0.23080262220263073,
      0.27687346563094667,
      0.2883562486748757,
      0.3400098252507688,
      0.33395754010269274,
      0.3484307590733575,
      0.3736813428746752,
      0.3998642364315928,
      0.39040909285227837,
      0.39518795559682607,
      0.3774143319246902,
      0.3910311400864318,
      0.38921923889479554,
      0.41909549274950486,
      0.4177130432138815,
      0.40381862269943924,
      0.4187648269911924,
      0.437924610604199,
      0.4402883429392101,
      0.43238157459398713,
      0.4298167733870767,
      0.44082762780793877,
      0.4343681051501841,
      0.42698485908190964,
      0.42166830066068933,
      0.40948238731850806,
      0.4017990000169321,
      0.4091850250285501,
      0.42521147456381253,
      0.42582326888890254,
      0.42731931923496175,
      0.4316676358271957,
      0.4380751015082603,
      0.4289611929151563,
      0.4206268431373812,
      0.413827421664915,
      0.418753159363749,
      0.4288831607133441,
      0.4585894808066607,
      0.4458326488501308,
      0.446539041596841,
      0.45111217411754484,
      0.4458258505133965,
      0.47699388223150874,
      0.47648712596899684,
      0.473936458003485,
      0.466834623190809,
      0.468609724973832,
      0.4652588458987966,
      0.4687647320147441,
      0.46647821407733076,
      0.4685887411047931,
      0.4669305784586875,
      0.4938796706598592,
      0.4978982575167508,
      0.49444329110902135,
      0.4846445367103013,
      0.47809488370067155,
      0.4581744208130864,
      0.4570419220918121,
      0.4500242285647976,
      0.43545425357523426,
      0.4484956895044531,
      0.4640845925850651,
      0.4532150994077335,
      0.4525378695830304,
      0.471520999897274,
      0.4668191156101887,
      0.46760836789266097,
      0.46713704954007523,
      0.48171391856714346,
      0.5166681410346347,
      0.5081216171095503,
      0.5039785151402381,
      0.5443425346571311,
      0.5619914041038205,
      0.6002249293122905,
      0.6141474017918973,
      0.6618371989911712,
      0.9789957729832042
    ],
    [
      0.2209794617221662,
      0.27334909502712773,
      0.29644928856834885,
      0.29869998896842404,
      0.3516274891683699,
      0.37920865950519494,
      0.3742318495544229,
      0.40427960042183003,
      0.3844198497951831,
      0.37439019811222046,
      0.38851553469225963,
      0.4036016536923328,
      0.4188399594855746,
      0.41200852809233235,
      0.4191301734926369,
      0.4165517282394765,
      0.4170287924762204,
      0.4164332887810021,
      0.4150519104364534,
      0.4366998919029797,
      0.4494277415713238,
      0.4652586774133899,
      0.4810543343043367,
      0.4594852818138586,
      0.4374040327950943,
      0.4360811375752055,
      0.4287496913496651,
      0.42722122093458337,
      0.42536837598125693,
      0.41048760142746776,
      0.41426552100039327,
      0.4128424351658183,
      0.42874622988292155,
      0.42419958954370257,
      0.4338894301430556,
      0.41795660415380115,
      0.42660927453683495,
      0.4209331066186417,
      0.4444227528278041,
      0.43987003608538217,
      0.4656713300408786,
      0.4720957549719476,
      0.4615278177953044,
      0.49103898060364753,
      0.47745877795778097,
      0.48999507557061495,
      0.47776665944030206,
      0.462379382390755,
      0.4607264185083536,
      0.44716144326489815,
      0.4317850468847777,
      0.45186680245824484,
      0.4519148306466867,
      0.48845360129818166,
      0.4869275362403151,
      0.4887570893244867,
      0.46177459876611343,
      0.4562479793565413,
      0.45661979101248873,
      0.46906049595855115,
      0.47609093734845037,
      0.46409333079957527,
      0.46863649451337464,
      0.4828048269295785,
      0.4641484176454761,
      0.46418845957807797,
      0.4608537459117748,
      0.46890425550795967,
      0.48856051265076517,
      0.48690863306985693,
      0.4943412281858324,
      0.5194170219275765,
      0.5262255964025323,
      0.5250394229572601,
      0.5350098032937418,
      0.5340021016989034,
      0.55135510644287,
      0.5961040724589909,
      0.6377949237140975,
      0.9734464688575217
    ],
    [
      0.21822820777094157,
      0.24863288519309315,
      0.2787498525330752,
      0.33078455851806815,
      0.32847974173851713,
      0.3596258087240731,
      0.33902834556690936,
      0.373482134813064,
      0.41364945185768043,
      0.3817875597909704,
      0.3924583797811145,
      0.38613196892700763,
      0.4225788464950401,
      0.42426211202192954,
      0.4208958799238262,
      0.416708043266363,
      0.41884738592894216,
      0.42610154299219183,
      0.4283586036081007,
      0.43346832765257576,
      0.4390286712918689,
      0.4492451370256026,
      0.459798200952632,
      0.4479692767625223,
      0.42933207057088896,
      0.4187514847006339,
      0.4124880267043778,
      0.43477111446952527,
      0.4375741016146591,
      0.4284026484212281,
      0.4383822549192089,
      0.47884462562980173,
      0.46604183221252204,
      0.47212020955107953,
      0.47932753232502656,
      0.4587949118386328,
      0.4568314623115338,
      0.44946607685573997,
      0.4333752753389849,
      0.41699737877363896,
      0.4436159121009376,
      0.4454440311248364,
      0.44500258931998954,
      0.4697158795345913,
      0.44980105706728946,
      0.49378804906224977,
      0.4990814503244985,
      0.4801740052166703,
      0.4744534262054427,
      0.4592577873560824,
      0.45819801354368833,
      0.4603098600346766,
      0.44945137804880836,
      0.4445191138060345,
      0.45802607158420916,
      0.4729104089013265,
      0.4381622248638468,
      0.4429678105530844,
      0.45441293842875063,
      0.4670841148699353,
      0.4810179115364932,
      0.447042131086973,
      0.4534568682022717,
      0.46168521644000154,
      0.4413041270437553,
      0.4634267287589914,
      0.4636867489226079,
      0.48221748751587956,
      0.5049272614529773,
      0.49744507946641736,
      0.5018983940646349,
      0.5005017180944337,
      0.4879113052793846,
      0.47270441566166904,
      0.49565827642471433,
      0.5229394087776978,
      0.5620864106550958,
      0.6212973250638992,
      0.6488578300176606,
      0.98
    ],
    [
      0.23501763579773596,
      0.2832432552945212,
      0.25701485059784956,
      0.27895693382282694,
      0.3096097661599454,
      0.33996502713224136,
      0.34605421698266897,
      0.3551003139596158,
      0.3451869482721563,
      0.39482222661098476,
      0.40634694873096033,
      0.3895770510946373,
      0.3829020584956062,
      0.39824461026662783,
      0.42780505143833997,
      0.4409541953619441,
      0.43459012573604333,
      0.44676265436279444,
      0.43929805315440784,
      0.4346700156602189,
      0.4306274451092013,
      0.43691969314591983,
      0.44338723527762297,
      0.46511385693179014,
      0.4574812508202189,
      0.4442497340708199,
      0.4583119158883471,
      0.449728357845436,
      0.4459340959328766,
      0.4416379974562357,
      0.42601239014219355,
      0.4251652939519921,
      0.4321179886310992,
      0.4377528696635304,
      0.4635536965428761,
      0.4529529379592548,
      0.44117162419852796,
      0.4385930535069262,
      0.4506838177522191,
      0.44768302194464815,
      0.4303295394461663,
      0.4378642985656978,
      0.44193069276955166,
      0.47247902655070134,
      0.46832030521426776,
      0.47186185704677736,
      0.4757554672377897,
      0.4597366214425993,
      0.45239359802725015,
      0.45244101446329243,
      0.434068581223019,
      0.4226632387185015,
      0.4329581372611964,
      0.45066442705350523,
      0.4669812376948515,
      0.4874111825173181,
      0.4814612083996474,
      0.48791663065990476,
      0.4913855905879274,
      0.4860575458291984,
      0.4758286648134693,
      0.45372944723002717,
      0.4446742256977628,
      0.4781846498793986,
      0.4563605096039715,
      0.4514338664869029,
      0.4587894316427126,
      0.4562520980513656,
      0.4692497233331778,
      0.4742516510082457,
      0.4816990530718396,
      0.4938392596197684,
      0.48581911968363467,
      0.4802201783675546,
      0.531440328828435,
      0.5483756987649021,
      0.5727775555827833,
      0.6149273319424772,
      0.6590714666836742,
      0.98
    ],
    [
      0.27457270023655844,
      0.26641380314377844,
      0.2949920500299868,
      0.27456049517768544,
      0.33923918926380187,
      0.33370009910060894,
      0.3366647070677022,
      0.33595606449060095,
      0.3357413189449954,
      0.35671333679407474,
      0.38019547861618297,
      0.3800375957098414,
      0.398130078052322,
      0.4214828056222748,
      0.43952229352409644,
      0.4601273509160306,
      0.46549354929695524,
      0.4603755545938062,
      0.4521733338102898,
      0.45940176775997066,
      0.4557001905183893,
      0.4562148100805095,
      0.4730525586576963,
      0.4765590812816486,
      0.4643931760636709,
      0.4538075625726153,
      0.44956726597087804,
      0.43569166885365496,
      0.42427885817659966,
      0.42223129119312514,
      0.45430859381476824,
      0.45704380482028617,
      0.4652673321934221,
      0.4552142944311405,
      0.44272010033064874,
      0.45184627659786597,
      0.46968577737098616,
      0.46059266346666833,
      0.458653440285653,
      0.45806636193651157,
      0.4656868321584696,
      0.4454759019359033,
      0.447034652412237,
      0.4438292761287703,
      0.4628585991122663,
      0.46858077124667735,
      0.47137045293963326,
      0.4619738348724287,
      0.4811863608053781,
      0.4589728068796898,
      0.4426367669557187,
      0.42885448080293603,
      0.42543858008188484,
      0.42429684773626486,
      0.4249794067053334,
      0.4524695860834182,
      0.4383112362283453,
      0.4481383233113877,
      0.46803130571213303,
      0.5081763426454519,
      0.5191914462801479,
      0.5000784137101866,
      0.49153773543328605,
      0.49095195698543537,
      0.468578134717464,
      0.4719494200709798,
      0.4645796391093923,
      0.44534042495669973,
      0.44768909611554125,
      0.42734167051628397,
      0.4536005925669285,
      0.47483076394981116,
      0.49393705241416497,
      0.5103770586695137,
      0.5522846476194004,
      0.5769398116480983,
      0.630140656189007,
      0.675981093811144,
      0.7197432079222823,
      0.98
    ],
    [
      0.24686685009507756,
      0.299530171524907,
      0.271124049992718,
      0.30939203798181086,
      0.29748858771562703,
      0.31245146679934044,
      0.35670039807542775,
      0.34570439601660774,
      0.342554953652002,
      0.33949117327769596,
      0.3716057597640134,
      0.38246186953584477,
      0.3817127420712314,
      0.4368717153278098,
      0.42126603486525394,
      0.42478598205733403,
      0.4262322215158278,
      0.4517141351136903,
      0.43957877015992053,
      0.4403357682482446,
      0.44539232487439945,
      0.45016307208440376,
      0.4519643024385647,
      0.44557596790329945,
      0.44983837901241325,
      0.44332900464761776,
      0.44794004052222286,
      0.4434007869271417,
      0.45327865429727754,
      0.4587301084956799,
      0.4845219788763034,
      0.4732152977844153,
      0.4766977638720249,
      0.47526652983763173,
      0.4646101347113552,
      0.45018305839902134,
      0.461032297192867,
      0.44939749838209986,
      0.47053159090089125,
      0.4632697813152243,
      0.46267314378943997,
      0.4612808059773189,
      0.45893757287978443,
      0.44622995971853496,
      0.44845787799708087,
      0.45214691553867176,
      0.45123558797146557,
      0.44556557014211773,
      0.4607590604614476,
      0.46928769682247257,
      0.48010934908955083,
      0.4719370820959859,
      0.4880983107817658,
      0.49095202186205933,
      0.4804797829424801,
      0.455687019470263,
      0.4294167165008327,
      0.4315505511573642,
      0.42870881399693517,
      0.4440775533025383,
      0.4623572403485345,
      0.4437866974489886,
      0.4753941762934576,
      0.47197660238225364,
      0.4712942963703667,
      0.4801963602200014,
      0.5081585976761749,
      0.507147123252676,
      0.5186621434142967,
      0.4916641300619035,
      0.4822483790533222,
      0.4742727839772558,
      0.4666317546515242,
      0.4922299673831556,
      0.4896617686079779,
      0.5133982175836782,
      0.5739542117788214,
      0.6034974861203504,
      0.671170031072152,
      0.98
    ],
    [
      0.2814268561522015,
      0.29743584113561067,
      0.2846669334897967,
      0.2937026620418083,
      0.311727196594215,
      0.313750463229861,
      0.3317798746898168,
      0.34428991250716123,
      0.3674037610597417,
      0.3445187296917205,
      0.34518177260838556,
      0.366190730443863,
      0.37255859306741734,
      0.3907958432666215,
      0.4059891698098089,
      0.3986484938571504,
      0.4051282204190989,
      0.400648206137791,
      0.40845611451289515,
      0.420588922568614,
      0.43169517327523693,
      0.4518993841427337,
      0.45332223910108177,
      0.4618641166202277,
      0.4691466518049229,
      0.46636063972874126,
      0.4674230723805253,
      0.46356232859425317,
      0.459156263816996,
      0.4636673465146052,
      0.46520922276034726,
      0.45613733933350253,
      0.4694762871755575,
      0.4762316222534465,
      0.4800315328559744,
      0.46086576093993104,
      0.47174047985633244,
      0.46859132686354826,
      0.47491822859236976,
      0.46587880174050816,
      0.4594484126438686,
      0.45406962386471666,
      0.44718932960494934,
      0.45828964743765604,
      0.4510997857669609,
      0.44017103735893054,
      0.4327698734946966,
      0.4204378692728588,
      0.42218562435975066,
      0.43817973038852687,
      0.46098084147054585,
      0.4493329875620039,
      0.4773532134576246,
      0.47780975036751,
      0.4799484494997765,
      0.4639784497320474,
      0.457443520680125,
      0.44782625490769745,
      0.44460890185293783,
      0.48242123758150096,
      0.48723084443248826,
      0.4656920683769148,
      0.46577155446546303,
      0.4853917494413933,
      0.4774269052918751,
      0.4581848673910441,
      0.4688505439729825,
      0.4859539505990987,
      0.5022308621912671,
      0.483757502491091,
      0.47897382513648035,
      0.521978564483181,
      0.5203766474119212,
      0.5029512478794413,
      0.5055766800807157,
      0.525133162891645,
      0.5580209377554675,
      0.6033945970184921,
      0.6809128967287675,
      0.98
    ],
    [
      0.26180217664990396,
      0.31013051973619676,
      0.3589027345563649,
      0.33778161240047366,
      0.3292307942826617,
      0.29800328547364596,
      0.3240237800594498,
      0.34353079260578034,
      0.2931784949073321,
      0.3357613699555379,
      0.38213614707056437,
      0.40073258331160666,
      0.3944867567693283,
      0.4097334121831731,
      0.4091546880128827,
      0.4167593825361824,
      0.42986754171623076,
      0.42992582194465684,
      0.4407683059021589,
      0.44075619250023956,
      0.43003931498439246,
      0.4384868565755559,
      0.4276493438310791,
      0.4268762622310363,
      0.4244237361788054,
      0.43230497755690955,
      0.44678307019414565,
      0.45034834834453435,
      0.4648825538501502,
      0.4698105404900945,
      0.48750863579783854,
      0.48809202411479763,
      0.48668522008213544,
      0.4809658605088108,
      0.4834191933641108,
      0.47309924558653715,
      0.4688589781790492,
      0.46360924061318226,
      0.4696191655403902,
      0.45616234115264953,
      0.44812554327616144,
      0.4324768993110829,
      0.4294925689307455,
      0.4287454158962141,
      0.4158220919367072,
      0.4260195807678234,
      0.43798181733242986,
      0.447006404003685,
      0.45266456401182475,
      0.46935983939675185,
      0.49801445170477787,
      0.5014422204851409,
      0.49513888829950625,
      0.5196541486114071,
      0.537641167479093,
      0.5353853744500316,
      0.5196939972814503,
      0.5047837393010428,
      0.4870431229669074,
      0.48110189315492063,
      0.48670224835886156,
      0.4535994544961818,
      0.4372959323595109,
      0.42948203688624453,
      0.4357754733353459,
      0.4294947576042499,
      0.44288106774640706,
      0.4656157220579409,
      0.4713028100077943,
      0.47603926784184836,
      0.4841005402313055,
      0.5171955586350853,
      0.5167779727064336,
      0.5245789269122539,
      0.5425047529621462,
      0.572486212935727,
      0.5811482510384322,
      0.6061541113026224,
      0.6416364382784777,
      0.98
    ],
    [
      0.2342181125741752,
      0.2477163898349357,
      0.2837126213582286,
      0.3151782115813185,
      0.3308072713634655,
      0.33647449540465274,
      0.36702319608693285,
      0.3476130277385691,
      0.34620949669252565,
      0.3565232637166951,
      0.3810620733888004,
      0.37924082137566395,
      0.403098775659346,
      0.40516697020566705,
      0.3846945306465327,
      0.39715903641475714,
      0.3957657921655761,
      0.4195514636167601,
      0.4268097481421706,
      0.4169860463594783,
      0.4222693985976657,
      0.437337704273667,
      0.4389857932864576,
      0.4430747478486025,
      0.4442897491109,
      0.4385062575698255,
      0.4455590444864878,
      0.4458652499463941,
      0.464929886976478,
      0.4648660935726258,
      0.4605660720161498,
      0.4652566858123687,
      0.4682325622328174,
      0.486342561773239,
      0.506146059651471,
      0.4867968121072341,
      0.48797303529050495,
      0.4783253579441556,
      0.4770386155775326,
      0.478438029299116,
      0.47673039225374725,
      0.4768539026193037,
      0.47101851103217474,
      0.48316146822203654,
      0.4775463102677158,
      0.48291959327279005,
      0.4761875662998207,
      0.4783812282143254,
      0.5083487421397173,
      0.48428964440536054,
      0.4741671453262368,
      0.4695696832447869,
      0.46011243442730154,
      0.48392989688005256,
      0.4905265831445611,
      0.4980656809604845,
      0.4984758188821414,
      0.5066359910262536,
      0.49032195068758516,
      0.4893657256946437,
      0.48425914340349824,
      0.4571082724863893,
      0.4751664972886567,
      0.4585006661966243,
      0.4474172916022194,
      0.4751286067728706,
      0.4680412585892535,
      0.47661844173055534,
      0.4808924215008898,
      0.480381838872488,
      0.496769482400797,
      0.507198767549765,
      0.5005993321890716,
      0.49797212120866724,
      0.5201077816279722,
      0.5247058232674429,
      0.5322048796512724,
      0.5407801613340982,
      0.5858885213414714,
      0.98
    ],
    [
      0.23877254443349338,
      0.2975169710859348,
      0.3101394775539826,
      0.3123579861777517,
      0.33223329867407336,
      0.30402959597386287,
      0.33194965654817116,
      0.35857921604445836,
      0.3484156656769912,
      0.3598278580491762,
      0.3801376010273804,
      0.398809401565784,
      0.4054095517432851,
      0.4097463070651976,
      0.42237103903814766,
      0.4499349072773172,
      0.4564752566670665,
      0.44841950685139814,
      0.4461691905588325,
      0.43205242163059726,
      0.4313468928256959,
      0.43522577958875125,
      0.43160204407004854,
      0.44189653965477216,
      0.440835026950927,
      0.44143690683844933,
      0.46642741084517547,
      0.45909187177840155,
      0.47100751637217,
      0.45656471725335684,
      0.4554267185023243,
      0.4648972009338232,
      0.47344508207490277,
      0.47472790047581936,
      0.4901324698412238,
      0.46938474189558216,
      0.4893834459503736,
      0.4756557504081742,
      0.5060543409998074,
      0.5020107215618683,
      0.4970939808477585,
      0.4865497820560924,
      0.48103102157926564,
      0.4882627391323525,
      0.47385835932736825,
      0.48594148919984437,
      0.47959164569567997,
      0.4919466325089459,
      0.4975077028480132,
      0.501328976933449,
      0.476321274763613,
      0.46354330144476247,
      0.4385076587642877,
      0.4589634089459033,
      0.48480822668061074,
      0.4903476781727447,
      0.4670007347023996,
      0.4994025064014166,
      0.48550625322205293,
      0.4986614335800491,
      0.5011299331486601,
      0.48384013964389305,
      0.5086479163525555,
      0.5211411731977897,
      0.49474507237960386,
      0.4791431676698246,
      0.48071986193171135,
      0.46555557925306146,
      0.4616170205269524,
      0.45313554670226114,
      0.4690536051028686,
      0.5027211105383858,
      0.5234033048908733,
      0.5206898861970954,
      0.559447565281611,
      0.571819695058729,
      0.5981043254052483,
      0.6130928225670601,
      0.6484683364491689,
      0.98
    ],
    [
      0.2243076001052936,
      0.22712634189947903,
      0.26864149294038187,
      0.351633622945514,
      0.33204063406930256,
      0.3545333436785603,
      0.3900211906988997,
      0.38774722844885734,
      0.32986835282975213,
      0.3394986518973472,
      0.35914292406473064,
      0.3681131193988215,
      0.3891698799723068,
      0.3882415210546217,
      0.39468285435070005,
      0.40403036366519274,
      0.4219857648312576,
      0.43487843802522314,
      0.4292632610250645,
      0.46540686296915423,
      0.4580493027881237,
      0.4634105030042521,
      0.4450712643220373,
      0.44686838914423493,
      0.4406256752117807,
      0.4419675626877144,
      0.4471502832346107,
      0.4466433367068559,
      0.4491138313003916,
      0.4513931690659425,
      0.44834895634289873,
      0.4364362055131704,
      0.43591935692912664,
      0.47908807528624897,
      0.48351766455322986,
      0.4802264654740173,
      0.4817972432246901,
      0.485421925759352,
      0.5042267817259236,
      0.51018929403623,
      0.5248765382531118,
      0.5059476340784825,
      0.504664004090695,
      0.5027897343863178,
      0.5062746881119851,
      0.48288714974830493,
      0.4649251555122517,
      0.46431225124975745,
      0.46672850809316646,
      0.44792634728281866,
      0.4355911851734668,
      0.4082956393672989,
      0.4141719808666628,
      0.45210982574320013,
      0.49776253308218366,
      0.5021070087826187,
      0.4907452824216618,
      0.4751467861488382,
      0.48133184498817083,
      0.4860405079444112,
      0.48584595128142793,
      0.4785733128773279,
      0.4743855063301389,
      0.4882614581015062,
      0.4875539467888098,
      0.4727211626039437,
      0.48435890480056165,
      0.49621510333290597,
      0.5034235903477473,
      0.5136853467765613,
      0.525166987412246,
      0.5429936042471598,
      0.5378880608978761,
      0.5182201165652492,
      0.5130450913184824,
      0.547491714541027,
      0.5824188806188363,
      0.610212913066309,
      0.6501733919403121,
      0.98
    ],
    [
      0.2177652650164027,
      0.25810608849015776,
      0.26519624680273457,
      0.26185106518829204,
      0.2540830206842676,
      0.3083228007942881,
      0.2948977418325648,
      0.34796590646603015,
      0.3372556341879578,
      0.3439567755635693,
      0.3698833783377508,
      0.40434362181633754,
      0.3840626020495957,
      0.40667776729256,
      0.39405179326503165,
      0.39709221218890695,
      0.4100327054231016,
      0.40962620307645065,
      0.41718683215544844,
      0.41828246535776065,
      0.41462692359963377,
      0.4217810288525393,
      0.4322431470193072,
      0.445007634855397,
      0.44319885626694094,
      0.44818034397203294,
      0.47486806180325614,
      0.4662757244633651,
      0.473148166863269,
      0.4632563966870303,
      0.4718329170942408,
      0.4605722467028838,
      0.46176841268930735,
      0.45536123316456206,
      0.4530637927304551,
      0.4698746364510417,
      0.47691596399605607,
      0.4623107273284502,
      0.4624599716114413,
      0.4609743358536319,
      0.48254790616462595,
      0.474833747427743,
      0.4651550040448253,
      0.46785714987012705,
      0.45454855347200174,
      0.46923487694842003,
      0.4635702173739979,
      0.4768102232486666,
      0.4906626754984294,
      0.47955733014208585,
      0.4763335926735797,
      0.460481768970072,
      0.4392942094206118,
      0.45308703666381794,
      0.46859962447119646,
      0.4641458569176808,
      0.4547249834920608,
      0.474334561752022,
      0.49260230862160065,
      0.49498502670176514,
      0.49179496727371247,
      0.46832840631923855,
      0.4763261410977334,
      0.4969070420230829,
      0.4889459593907473,
      0.4828052090213823,
      0.4782095669213237,
      0.47986378356275705,
      0.49234203513307834,
      0.4897179181110305,
      0.49035106115113314,
      0.5150726579035675,
      0.5094798464505085,
      0.5231901891561233,
      0.5511930489417136,
      0.5674575315188239,
      0.5933436655611078,
      0.6207723773162123,
      0.6354276944059111,
      0.98
    ],
    [
      0.21776518238830694,
      0.25679451929013625,
      0.28425989126725415,
      0.30548389965127176,
      0.3228578153488172,
      0.3370979043410536,
      0.35010087588417954,
      0.3578351957445857,
      0.3591119204495545,
      0.3633529740002952,
      0.37646090489382905,
      0.3827313624363983,
      0.3920523167876403,
      0.40900239621083256,
      0.41212835016010374,
      0.41826911637915803,
      0.42305337317487135,
      0.43128746084464903,
      0.43099738114926806,
      0.4337916492096304,
      0.4343570174177834,
      0.442136614884062,
      0.4449387152467086,
      0.4456801555488498,
      0.44169027919364384,
      0.43815954032358356,
      0.44302421385252855,
      0.4418208664678972,
      0.4476319962300047,
      0.4460380109902421,
      0.454762187841584,
      0.4556796472984897,
      0.46241426463290525,
      0.46595601738769876,
      0.46977291725139825,
      0.4593980986593559,
      0.46515960108491994,
      0.45926629703349964,
      0.46918208546436196,
      0.46347217754212106,
      0.46624392773950174,
      0.4611626041030501,
      0.4574363576225208,
      0.4653340878792183,
      0.4613763763547577,
      0.46712523634606457,
      0.4641305829282391,
      0.4619369400181131,
      0.46931331690530387,
      0.4653050515421765,
      0.4634864240400109,
      0.45628619609260646,
      0.4549835711707699,
      0.47007318662316955,
      0.48294133680213014,
      0.48587342125877353,
      0.4711177710094422,
      0.4733693969413418,
      0.46968979730854,
      0.48035948990717836,
      0.48518189202119466,
      0.46402383574486217,
      0.4697994541043097,
      0.47543300227786833,
      0.46546332772626764,
      0.4658745512409192,
      0.4725652577419779,
      0.47659111781146,
      0.4850641070905131,
      0.4787259055480935,
      0.4867178488325413,
      0.5066254956175191,
      0.5061021447035101,
      0.5054270952824403,
      0.5273195919073437,
      0.5457110985226705,
      0.5754223930505067,
      0.6039035499378136,
      0.648151513579007,
      0.98
    ]
  ]
};
}
})();
