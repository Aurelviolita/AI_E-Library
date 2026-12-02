import type { RLCurvePoint } from "../api";

export type BarItem = {
  label: string;
  value: number;
  sublabel?: string;
  valueText?: string;
  color?: string;
};

export function HorizontalBarChart({
  title,
  subtitle,
  insight,
  items,
  maxValue,
  defaultColor = "#0f766e",
  emptyText = "Belum ada data untuk ditampilkan."
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  items: BarItem[];
  maxValue?: number;
  defaultColor?: string;
  emptyText?: string;
}) {
  const safeMax = maxValue ?? Math.max(1, ...items.map((i) => i.value));

  return (
    <section className="chart-card chart-card-lg">
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>

      {items.length === 0 ? (
        <p className="chart-empty">{emptyText}</p>
      ) : (
        <div className="hbar-list">
          {items.map((item) => {
            const pct = Math.max(4, Math.min(100, (item.value / safeMax) * 100));
            return (
              <div key={item.label} className="hbar-row">
                <div className="hbar-meta">
                  <div className="hbar-label-group">
                    <span className="hbar-label" title={item.label}>{item.label}</span>
                    {item.sublabel && <span className="hbar-sublabel">{item.sublabel}</span>}
                  </div>
                  <strong className="hbar-value">{item.valueText ?? item.value}</strong>
                </div>
                <div className="hbar-track hbar-track-lg" aria-hidden="true">
                  <div
                    className="hbar-fill"
                    style={{
                      width: `${pct}%`,
                      background: item.color || defaultColor
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {insight && (
        <div className="chart-insight-box">
          <strong>Cara Membaca:</strong> <span>{insight}</span>
        </div>
      )}
    </section>
  );
}

export function VerticalColumnChart({
  title,
  subtitle,
  insight,
  items,
  yAxisLabel = "Jumlah",
  defaultColor = "#1e3a8a"
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  items: { label: string; shortLabel?: string; value: number; valueText?: string; color?: string }[];
  yAxisLabel?: string;
  defaultColor?: string;
}) {
  if (items.length === 0) {
    return (
      <section className="chart-card chart-card-lg">
        <div className="chart-card-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <p className="chart-empty">Belum ada data untuk ditampilkan.</p>
      </section>
    );
  }

  const maxVal = Math.max(1, ...items.map((i) => i.value));
  const yCeiling = maxVal <= 1 ? 1 : Math.ceil(maxVal * 1.15);
  const W = 560;
  const H = 326;
  const padL = 50;
  const padR = 20;
  const padT = 30;
  const padB = 62;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const slotW = plotW / items.length;
  const barW = Math.min(58, Math.max(24, slotW * 0.56));
  const gridSteps = [0, 0.25, 0.5, 0.75, 1];

  return (
    <section className="chart-card chart-card-lg">
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <span className="chart-axis-badge">Sumbu Tegak: {yAxisLabel}</span>
      </div>

      <div className="svg-chart-responsive">
        <svg viewBox={`0 0 ${W} ${H}`} className="svg-chart-full" role="img" aria-label={title}>
          {gridSteps.map((step) => {
            const val = yCeiling * step;
            const y = padT + (1 - step) * plotH;
            return (
              <g key={step}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={padL - 10} y={y + 4} textAnchor="end" fontSize="12" fill="#64748b">
                  {yCeiling <= 1 ? `${Math.round(val * 100)}%` : Math.round(val)}
                </text>
              </g>
            );
          })}

          {items.map((item, idx) => {
            const barH = (item.value / yCeiling) * plotH;
            const cx = padL + slotW * idx + slotW / 2;
            const x = cx - barW / 2;
            const y = padT + plotH - barH;
            const displayVal = item.valueText ?? String(item.value);
            const rawLbl = item.shortLabel || item.label;
            const words = rawLbl.split(/\s+/).filter(Boolean);
            let line1 = rawLbl;
            let line2 = "";
            if (words.length >= 2 && rawLbl.length > 10) {
              const mid = Math.ceil(words.length / 2);
              line1 = words.slice(0, mid).join(" ");
              line2 = words.slice(mid).join(" ");
            }
            if (line1.length > 13) line1 = `${line1.slice(0, 12)}…`;
            if (line2.length > 13) line2 = `${line2.slice(0, 12)}…`;

            return (
              <g key={item.label}>
                <rect
                  x={x}
                  y={y}
                  width={barW}
                  height={Math.max(4, barH)}
                  rx="6"
                  fill={item.color || defaultColor}
                >
                  <title>{`${item.label}: ${displayVal}`}</title>
                </rect>
                <text
                  x={cx}
                  y={Math.max(16, y - 8)}
                  textAnchor="middle"
                  fontSize="12"
                  fontWeight="700"
                  fill="#042422"
                >
                  {displayVal}
                </text>
                <text
                  x={cx}
                  y={H - 36}
                  textAnchor="middle"
                  fontSize="10.5"
                  fontWeight="600"
                  fill="#2c4741"
                >
                  <tspan x={cx} dy="0">{line1}</tspan>
                  {line2 && <tspan x={cx} dy="14">{line2}</tspan>}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {insight && (
        <div className="chart-insight-box">
          <strong>Cara Membaca:</strong> <span>{insight}</span>
        </div>
      )}
    </section>
  );
}

export type DonutSegment = {
  key: string;
  label: string;
  count: number;
  color: string;
};

export function DonutBreakdownChart({
  title,
  subtitle,
  insight,
  segments,
  centerLabel
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  segments: DonutSegment[];
  centerLabel: string;
}) {
  const total = segments.reduce((acc, s) => acc + s.count, 0);
  const radius = 74;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <section className="chart-card chart-card-lg">
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
      </div>

      <div className="donut-layout donut-layout-lg">
        <div className="donut-svg-wrap donut-svg-wrap-lg">
          <svg viewBox="0 0 200 200" className="donut-svg" role="img" aria-label={title}>
            <circle cx="100" cy="100" r={radius} fill="none" stroke="#e2e8f0" strokeWidth="26" />
            {total > 0 &&
              segments.map((seg) => {
                const segLen = (seg.count / total) * circumference;
                const offset = -cumulative;
                cumulative += segLen;
                if (seg.count === 0) return null;
                return (
                  <circle
                    key={seg.key}
                    cx="100"
                    cy="100"
                    r={radius}
                    fill="none"
                    stroke={seg.color}
                    strokeWidth="26"
                    strokeDasharray={`${segLen} ${circumference}`}
                    strokeDashoffset={offset}
                    transform="rotate(-90 100 100)"
                  >
                    <title>{`${seg.label}: ${seg.count} orang`}</title>
                  </circle>
                );
              })}
          </svg>
          <div className="donut-center donut-center-lg">
            <strong>{total}</strong>
            <span>{centerLabel}</span>
          </div>
        </div>

        <div className="donut-legend donut-legend-lg">
          {segments.map((seg) => {
            const pct = total > 0 ? Math.round((seg.count / total) * 100) : 0;
            return (
              <div key={seg.key} className="donut-legend-card">
                <span className="legend-dot legend-dot-lg" style={{ background: seg.color }} />
                <div className="donut-legend-text">
                  <span className="legend-label">{seg.label}</span>
                  <strong className="legend-val">
                    {seg.count} orang ({pct}%)
                  </strong>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {insight && (
        <div className="chart-insight-box">
          <strong>Cara Membaca:</strong> <span>{insight}</span>
        </div>
      )}
    </section>
  );
}

export type GroupedMetricSeries = {
  model: string;
  values: { label: string; value: number; color: string }[];
};

export function GroupedModelBarChart({
  title,
  subtitle,
  insight,
  rows
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  rows: GroupedMetricSeries[];
}) {
  const legendItems = rows[0]?.values ?? [];

  return (
    <section className="chart-card chart-card-lg chart-span-full">
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="chart-inline-legend">
          {legendItems.map((m) => (
            <span key={m.label} className="inline-legend-chip">
              <i style={{ background: m.color }} /> {m.label}
            </span>
          ))}
        </div>
      </div>

      <div className="grouped-bar-list grouped-bar-list-lg">
        {rows.map((row) => (
          <div key={row.model} className="grouped-bar-row grouped-bar-row-lg">
            <div className="grouped-model-name">{row.model}</div>
            <div className="grouped-bars-stack">
              {row.values.map((v) => (
                <div key={v.label} className="grouped-single-line">
                  <span className="grouped-metric-tag">{v.label}</span>
                  <div className="grouped-track grouped-track-lg">
                    <div
                      className="grouped-fill"
                      style={{ width: `${Math.max(4, Math.min(100, v.value * 100))}%`, background: v.color }}
                    />
                  </div>
                  <strong className="grouped-num">{(v.value * 100).toFixed(1)}%</strong>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      {insight && (
        <div className="chart-insight-box">
          <strong>Kesimpulan Perbandingan AI:</strong> <span>{insight}</span>
        </div>
      )}
    </section>
  );
}

const ALGO_META: Record<string, { label: string; color: string; dashed?: boolean }> = {
  linucb: { label: "LinUCB (RL Adaptif)", color: "#0f766e" },
  thompson_sampling: { label: "Thompson Sampling (RL Adaptif)", color: "#d97706" },
  neural_bandit: { label: "Neural Bandit (RL Jaringan Saraf)", color: "#2563eb" },
  baseline_bge_m3: { label: "Tanpa RL (Baseline BGE-M3 Statis)", color: "#64748b", dashed: true }
};

export function MultiLineLearningCurveChart({
  title,
  subtitle,
  insight,
  curves
}: {
  title: string;
  subtitle?: string;
  insight?: string;
  curves: Record<string, RLCurvePoint[]>;
}) {
  const keys = Object.keys(ALGO_META).filter((k) => (curves[k] || []).length > 0);
  if (keys.length === 0) {
    return (
      <section className="chart-card chart-card-lg chart-span-full">
        <div className="chart-card-header">
          <div>
            <h3>{title}</h3>
            {subtitle && <p>{subtitle}</p>}
          </div>
        </div>
        <p className="chart-empty">Data kurva belajar belum tersedia. Klik Jalankan Ulang Simulasi untuk membuat grafik.</p>
      </section>
    );
  }

  const allPts = keys.flatMap((k) => curves[k]);
  const maxRound = Math.max(...allPts.map((p) => p.round), 10);
  const minRound = Math.min(...allPts.map((p) => p.round), 0);
  const minVal = Math.max(0, Math.floor((Math.min(...allPts.map((p) => p.cumulative_avg_reward)) - 0.05) * 20) / 20);
  const maxVal = Math.min(1, Math.ceil((Math.max(...allPts.map((p) => p.cumulative_avg_reward)) + 0.03) * 20) / 20);
  const ySpan = Math.max(0.05, maxVal - minVal);

  const W = 880;
  const H = 340;
  const padL = 60;
  const padR = 42;
  const padT = 24;
  const padB = 48;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const toX = (round: number) =>
    padL + ((round - minRound) / Math.max(1, maxRound - minRound)) * plotW;
  const toY = (val: number) => padT + (1 - (val - minVal) / ySpan) * plotH;

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => minVal + t * ySpan);
  const rawXTicks = curves[keys[0]].map((p) => p.round);
  const xTicks: number[] = [];
  for (const r of rawXTicks) {
    if (xTicks.length === 0 || toX(r) - toX(xTicks[xTicks.length - 1]) >= 68) {
      xTicks.push(r);
    } else if (r === rawXTicks[rawXTicks.length - 1]) {
      xTicks[xTicks.length - 1] = r;
    }
  }

  return (
    <section className="chart-card chart-card-lg chart-span-full">
      <div className="chart-card-header">
        <div>
          <h3>{title}</h3>
          {subtitle && <p>{subtitle}</p>}
        </div>
        <div className="chart-inline-legend">
          {keys.map((k) => (
            <span key={k} className="inline-legend-chip">
              <i style={{ background: ALGO_META[k].color }} /> {ALGO_META[k].label}
            </span>
          ))}
        </div>
      </div>

      <div className="linechart-wrap">
        <svg viewBox={`0 0 ${W} ${H}`} className="linechart-svg" role="img" aria-label={title}>
          {yTicks.map((yt) => {
            const y = toY(yt);
            return (
              <g key={yt}>
                <line x1={padL} y1={y} x2={W - padR} y2={y} stroke="#e2e8f0" strokeWidth="1" />
                <text x={padL - 10} y={y + 4} textAnchor="end" fontSize="12" fill="#475569">
                  {Math.round(yt * 100)}%
                </text>
              </g>
            );
          })}

          {xTicks.map((r) => {
            const x = toX(r);
            return (
              <text key={r} x={x} y={H - 18} textAnchor="middle" fontSize="12" fill="#475569">
                Ronde {r}
              </text>
            );
          })}

          <text x={W / 2} y={H - 2} textAnchor="middle" fontSize="11" fill="#64748b">
            Jumlah Interaksi &amp; Rating Pengguna (Semakin ke kanan semakin banyak belajar)
          </text>

          {keys.map((k) => {
            const pts = curves[k];
            const pathD = pts
              .map((p, idx) => `${idx === 0 ? "M" : "L"} ${toX(p.round).toFixed(1)} ${toY(p.cumulative_avg_reward).toFixed(1)}`)
              .join(" ");
            const meta = ALGO_META[k];
            return (
              <g key={k}>
                <path
                  d={pathD}
                  fill="none"
                  stroke={meta.color}
                  strokeWidth={meta.dashed ? 2.5 : 3.5}
                  strokeDasharray={meta.dashed ? "7 5" : undefined}
                />
                {pts.map((p) => (
                  <circle
                    key={p.round}
                    cx={toX(p.round)}
                    cy={toY(p.cumulative_avg_reward)}
                    r={meta.dashed ? 3.5 : 4.8}
                    fill={meta.color}
                    stroke="#ffffff"
                    strokeWidth="1.5"
                  >
                    <title>{`${meta.label} · Ronde ${p.round}: Kecocokan ${(p.cumulative_avg_reward * 100).toFixed(1)}%`}</title>
                  </circle>
                ))}
              </g>
            );
          })}
        </svg>
      </div>

      {insight && (
        <div className="chart-insight-box">
          <strong>Cara Membaca Kurva:</strong> <span>{insight}</span>
        </div>
      )}
    </section>
  );
}
