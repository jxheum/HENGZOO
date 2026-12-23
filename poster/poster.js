/* 포스터에 숫자·도표를 채운다. 값은 전부 data.js (config.json + stats.json) 에서 온다. */
(() => {
    const { config, stats } = window.POSTER;
    const $ = (sel) => document.querySelector(sel);
    const fmt = (n) => (typeof n === "number" ? n.toLocaleString("ko-KR") : String(n ?? ""));
    const get = (obj, path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);

    const C = { ink: "#191f28", sub: "#4e5968", mute: "#8b95a1", line: "#e5e8eb", soft: "#d1d6db", blue: "#2a6fed", red: "#f04452", marker: "#ffe45c" };
    const PT = 25.4 / 72; // 1pt = mm (SVG 는 1단위 = 1mm 로 그린다)
    const CHART = 14; // 도표 글자 크기(pt). 이보다 작게 쓰지 않는다.

    // ───────── 숫자·글자 채우기 ─────────
    document.querySelectorAll("[data-s]").forEach((el) => {
        el.textContent = fmt(get(stats, el.dataset.s));
    });
    document.querySelectorAll("[data-y]").forEach((el) => {
        el.textContent = String(get(stats, el.dataset.y) ?? "").slice(0, 4);
    });
    document.querySelectorAll("[data-c]").forEach((el) => {
        const v = get(config, el.dataset.c);
        if (v) el.textContent = v;
    });

    // ───────── 팀 정보 ─────────
    const todo = (text) => `<span class="todo">${esc(text)}</span>`;
    const members = (config.members || []).filter(Boolean);
    const meta = [
        ["과목명", config.subject ? esc(config.subject) : todo("과목명을 입력하세요")],
        ["팀명", config.teamName ? esc(config.teamName) : todo("팀명을 입력하세요")],
        ["팀원", members.length ? members.map(esc).join(", ") : todo("팀원 이름을 입력하세요")],
        ["지도교사", config.teacher ? `${esc(config.teacher)} 선생님` : todo("지도교사 성함을 입력하세요")],
    ];
    if (config.school) meta.unshift(["학교", esc(config.school)]);
    $("#meta").innerHTML = meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
    // 팀 정보가 로고보다 키가 커지면 글자를 조금씩 줄인다 (머리 높이가 늘어 아래가 넘치지 않게)
    const fitMeta = () => {
        const metaEl = $("#meta");
        const room = $(".brand").getBoundingClientRect().height;
        for (let m = 1; m >= 0.7 && metaEl.getBoundingClientRect().height > room + 1; m -= 0.03) {
            metaEl.style.setProperty("--m", (m - 0.03).toFixed(2));
        }
    };

    // ───────── 도표 (SVG, 1단위 = 1mm) ─────────
    const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" style="width:${w}mm;height:${h}mm">${body}</svg>`;
    const text = (x, y, s, o = {}) =>
        `<text x="${x}" y="${y}" font-size="${(o.size ?? CHART) * PT}" font-weight="${o.weight ?? 600}" fill="${o.fill ?? C.sub}" text-anchor="${o.anchor ?? "middle"}">${esc(s)}</text>`;
    const mmWidth = (el) => Math.floor((el.getBoundingClientRect().width / 96) * 25.4 * 10) / 10;

    /** 세로 막대 (연도별 개정, 난이도 분포) */
    function bars(items, { w, h, hi = () => false }) {
        const max = Math.max(1, ...items.map((d) => d.value));
        const top = CHART * PT + 1.4;
        const bottom = CHART * PT + 1.6;
        const plot = h - top - bottom;
        const slot = w / items.length;
        const bw = Math.min(slot * 0.7, 9);
        let out = "";
        items.forEach((d, i) => {
            const bh = Math.max(d.value ? 0.9 : 0.4, (d.value / max) * plot);
            const x = slot * i + (slot - bw) / 2;
            const y = top + plot - bh;
            const on = hi(d);
            out += `<rect x="${x}" y="${y}" width="${bw}" height="${bh}" rx="${Math.min(1.3, bh / 2)}" fill="${on ? C.blue : C.soft}"/>`;
            out += text(x + bw / 2, y - 1.2, fmt(d.value), { weight: 700, fill: on ? C.blue : C.sub });
            out += text(x + bw / 2, h - 0.4, d.label, { weight: 500, fill: C.mute });
        });
        return svg(w, h, out);
    }

    const MINI_H = 24;
    const miniW = (id, cap) => Math.min(cap, Math.max(30, mmWidth($(id)) - 1));

    // 글꼴이 실린 뒤에 그린다 (칸 너비를 재서 크기를 정하므로)
    const drawCharts = () => {
    // 교과서: 쪽을 줄 단위로 나누고 필요한 줄만 고르는 모습
    {
        const w = miniW("#chart-lines", 40);
        const h = MINI_H;
        const rows = [0.86, 0.94, 0.9, 0.62, 0.92, 0.74];
        const lh = 2.5;
        const gap = 1.2;
        const x0 = 3;
        const y0 = 2.2;
        let out = `<rect x="0.3" y="0.3" width="${w - 0.6}" height="${h - 0.6}" rx="2" fill="#fff" stroke="${C.soft}" stroke-width="0.4"/>`;
        rows.forEach((r, i) => {
            const y = y0 + i * (lh + gap);
            const on = i === 2 || i === 3;
            out += `<rect x="${x0}" y="${y}" width="${(w - x0 * 2) * r}" height="${lh}" rx="0.7" fill="${on ? C.marker : C.line}"/>`;
        });
        const by = y0 + 2 * (lh + gap) - 0.7;
        out += `<rect x="${x0 - 1}" y="${by}" width="${w - x0 * 2 + 2}" height="${lh * 2 + gap + 1.4}" rx="1" fill="none" stroke="${C.blue}" stroke-width="0.55"/>`;
        $("#chart-lines").innerHTML = svg(w, h, out);
    }

    // 연도별 개정 건수
    {
        const items = stats.laws.amendmentsByYear.map((d, i) => ({ label: (i === 0 ? "’" : "") + d.year.slice(2), value: d.count }));
        const max = Math.max(...items.map((d) => d.value));
        $("#chart-amend").innerHTML = bars(items, { w: miniW("#chart-amend", 46), h: MINI_H, hi: (d) => d.value === max });
    }

    // 난이도 분포
    {
        const items = stats.difficulty.map((d) => ({ label: String(d.level), value: d.count }));
        const max = Math.max(...items.map((d) => d.value));
        $("#chart-diff").innerHTML = bars(items, { w: miniW("#chart-diff", 50), h: MINI_H, hi: (d) => d.value === max });
    }

    // 원본 그대로 / 고친 이유별 문항 수 (가로 막대)
    {
        const total = stats.exams.questions;
        const rev = stats.revisions.questions;
        const rows = [{ label: "원본 그대로", value: total - rev, on: false }].concat(
            stats.revisions.byReason.filter((r) => r.questions > 0).map((r) => ({ label: r.label, value: r.questions, on: true })),
        );
        const w = miniW("#chart-revised", 96);
        const rh = Math.min(6, MINI_H / rows.length);
        const h = rh * rows.length;
        const labelW = 43;
        const valueW = 11;
        const barMax = w - labelW - valueW - 2;
        const max = Math.max(...rows.map((r) => r.value));
        let out = "";
        rows.forEach((r, i) => {
            const cy = rh * i + rh / 2;
            const bw = Math.max(0.8, (r.value / max) * barMax);
            out += text(labelW - 1.5, cy + CHART * PT * 0.36, r.label, { anchor: "end", weight: 600, fill: C.sub });
            out += `<rect x="${labelW}" y="${cy - rh * 0.33}" width="${bw}" height="${rh * 0.66}" rx="1" fill="${r.on ? C.blue : C.soft}"/>`;
            out += text(labelW + bw + 1.4, cy + CHART * PT * 0.36, fmt(r.value), { anchor: "start", weight: 700, fill: r.on ? C.blue : C.sub });
        });
        $("#chart-revised").innerHTML = svg(w, h, out);
    }

    // 최저임금과 기출 자료의 시급
    {
        const rev = stats.featured && stats.featured.revision;
        const nowYear = Number(stats.generatedAt.slice(0, 4));
        const from = rev ? rev.examYear - 1 : nowYear - 5;
        const pts = stats.laws.minimumWage.filter((d) => d.year >= from && d.year <= nowYear);
        const line = rev && rev.hourlyBefore;
        const w = 92;
        const h = 40;
        const top = 8.5;
        const bottom = 7;
        if (pts.length >= 2) {
            const vals = pts.map((d) => d.hourly).concat(line ? [line] : []);
            const lo = Math.min(...vals) - 420;
            const hiV = Math.max(...vals) + 120;
            const X = (i) => 6 + (i * (w - 12)) / (pts.length - 1);
            const Y = (v) => top + (1 - (v - lo) / (hiV - lo)) * (h - top - bottom);
            let out = "";
            if (line) {
                out += `<line x1="0" x2="${w}" y1="${Y(line)}" y2="${Y(line)}" stroke="${C.red}" stroke-width="0.55" stroke-dasharray="1.6 1.4"/>`;
                out += text(0, Y(line) - 1.7, `기출 자료의 시급 ${fmt(line)}원`, { weight: 700, fill: C.red, anchor: "start" });
            }
            out += `<polyline fill="none" stroke="${C.ink}" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" points="${pts.map((d, i) => `${X(i)},${Y(d.hourly)}`).join(" ")}"/>`;
            pts.forEach((d, i) => {
                const over = line && d.hourly > line;
                out += `<circle cx="${X(i)}" cy="${Y(d.hourly)}" r="${i === 0 || i === pts.length - 1 ? 2.2 : 1.6}" fill="${over ? C.blue : C.ink}" stroke="#fff" stroke-width="0.7"/>`;
                out += text(X(i), h - 0.6, `’${String(d.year).slice(2)}`, { weight: 500, fill: C.mute });
            });
            const first = pts[0];
            const last = pts[pts.length - 1];
            out += text(X(0) + 3, Y(first.hourly) + 4.8, `${fmt(first.hourly)}원`, { size: 15, weight: 800, fill: C.ink, anchor: "start" });
            out += text(w, Y(last.hourly) - 3.2, `${fmt(last.hourly)}원`, { size: 15, weight: 800, fill: C.blue, anchor: "end" });
            // 도표 이름은 빈 오른쪽 아래에 적는다 (설명 줄을 따로 두지 않는다)
            out += text(w, h - bottom - 1.6, "최저임금(시간급)", { weight: 600, fill: C.sub, anchor: "end" });
            $("#chart-wage").innerHTML = svg(w, h, out);
        }
    }

    };

    // ───────── 결과 수치 (데이터셋 카드, 실측 줄) ─────────
    {
        const e = stats.exams;
        const m = config.measured || {};
        $("#answer-match").textContent = `${fmt(e.officialAnswersMatched)}/${fmt(e.officialAnswersChecked)}`;
        const parts = [];
        if (m.newProblemCorrect) parts.push(`기출 분석 정답 ${m.newProblemCorrect} 일치`);
        if (m.fastSeconds) parts.push(`1회 ${m.fastSeconds}(빠른 모드)`);
        $("#measured").innerHTML = parts.length ? `<li><b>실측</b>${esc(parts.join(", "))}</li>` : "";
    }

    // ───────── 꼬리 ─────────
    {
        const d = stats.generatedAt.slice(0, 10).split("-").map(Number);
        $("#foot-left").innerHTML = config.event ? `<b>${esc(config.event)}</b> ${esc(config.eventDate || "")}` : "";
        $("#foot-right").textContent = `데이터 수치: ${d[0]}. ${d[1]}. ${d[2]}. 기준 data 폴더 자동 집계 / 실측: 서버 구축 시 측정값 / 선택과목 화면: 시연용 예시 데이터`;
    }

    // ───────── 코드 색칠 ─────────
    document.querySelectorAll("pre code").forEach((el) => {
        const re = /(\/\/[^\n]*)|("(?:[^"\\\n]|\\.)*")|\b(const|let|for|of|if|return|export|function|as|break)\b/g;
        el.innerHTML = esc(el.textContent).replace(re, (m, c, s, k) => (c ? `<span class="c">${c}</span>` : s ? `<span class="s">${s}</span>` : `<span class="k">${k}</span>`));
    });

    // ───────── 넘침 점검 (build.sh 가 읽는다) ─────────
    const report = () => {
        const mm = (px) => Math.round((px / 96) * 25.4 * 10) / 10;
        const poster = $("#poster");
        const flow = [...poster.children].filter((s) => getComputedStyle(s).position !== "absolute");
        const last = flow[flow.length - 1].getBoundingClientRect().bottom;
        const limit = poster.getBoundingClientRect().bottom - parseFloat(getComputedStyle(poster).paddingBottom);
        // 한 줄이어야 하는 글자가 칸보다 넓어졌는지
        const oneLine = ".num, .model-name, .model li, .code pre, .code-cap, .data-desc, .facts b, .pipe li p + p, .extras li, .legend li, .diff th";
        const fit = {
            // 양수면 남는 높이, 음수면 넘친 높이 (mm)
            free: mm(limit - last),
            sections: Object.fromEntries(flow.map((s) => [s.className.split(" ")[0], mm(s.getBoundingClientRect().height)])),
            clipped: [...document.querySelectorAll(oneLine)]
                .filter((el) => {
                    const box = el.closest(".card, .code, .pipe li > div, .facts li, .how-cols > div, .legend, .diff tr") || el.parentElement;
                    return el.getBoundingClientRect().right > box.getBoundingClientRect().right + 0.5 || el.scrollWidth > el.clientWidth + 1;
                })
                .map((el) => `${el.className || el.tagName}: ${el.textContent.trim().slice(0, 18)}`),
        };
        document.documentElement.dataset.fit = JSON.stringify(fit);
    };
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => {
        fitMeta();
        drawCharts();
        const imgs = [...document.images].filter((i) => !i.complete);
        Promise.all(imgs.map((i) => new Promise((r) => ((i.onload = r), (i.onerror = r))))).then(report);
    });
})();
