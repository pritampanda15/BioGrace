/**
 * Pure TypeScript 3D Structural Dynamics & Molecular Dynamics (MD) Analytics Engine:
 * - 3D Free Energy Landscape (FEL): ΔG(PC1, PC2) = -k_B T ln(P / P_max) at 300 K
 * - 3D PCA conformational trajectory & clustering projection (orthographic/perspective)
 * - Dynamic Cross-Correlation Matrix (DCCM): residue-residue C(i,j) ∈ [-1, +1]
 */

export const KB_T_KJ_300K = 2.49434; // R*T = 8.31446e-3 * 300 K (kJ/mol)

export interface Projected3D {
  sx: number;
  sy: number;
  depth: number;
}

/**
 * Project normalized 3D coordinates (nx, ny, nz) ∈ [-1, 1] onto 2D SVG canvas
 * using azimuth (yawDeg) and elevation (pitchDeg) Euler angles + gentle perspective.
 */
export function project3DPoint(
  nx: number,
  ny: number,
  nz: number,
  yawDeg: number,
  pitchDeg: number,
  cx: number,
  cy: number,
  scale: number
): Projected3D {
  const yaw = (yawDeg * Math.PI) / 180;
  const pitch = (pitchDeg * Math.PI) / 180;

  // Rotate around vertical Z-axis (yaw)
  const x1 = nx * Math.cos(yaw) - ny * Math.sin(yaw);
  const y1 = nx * Math.sin(yaw) + ny * Math.cos(yaw);
  const z1 = nz;

  // Tilt around horizontal X-axis (pitch)
  const x2 = x1;
  const y2 = y1 * Math.cos(pitch) - z1 * Math.sin(pitch);
  const z2 = y1 * Math.sin(pitch) + z1 * Math.cos(pitch);

  // Subtle perspective foreshortening for crisp 3D depth without distortion
  const persp = 5.4 / (5.4 - y2 * 0.55);
  return {
    sx: cx + x2 * scale * persp,
    sy: cy - z2 * scale * persp,
    depth: y2,
  };
}

/* ============================================================================
 * 1. 3D Free Energy Landscape (FEL)
 * ============================================================================ */

export interface FELBasin {
  label: string;
  ix: number;
  iy: number;
  x: number;
  y: number;
  dg: number;
}

export interface FELGridData {
  xVals: number[]; // length Nx
  yVals: number[]; // length Ny
  /** zGrid[iy][ix] = ΔG in kJ/mol (0 = global minimum) */
  zGrid: number[][];
  minG: number;
  maxG: number;
  xAxisName: string;
  yAxisName: string;
  zUnit: string;
  temperatureK: number;
  basins: FELBasin[];
}

/**
 * Compute a smooth 2D Free Energy Landscape ΔG(x, y) = -k_B T ln(P / P_max)
 * directly from raw MD trajectory frames (e.g. PC1 vs PC2 or RMSD vs Rg) via 2D Gaussian KDE.
 */
export function computeFelFromTrajectory(
  pts: { x: number; y: number }[],
  gridSize = 24,
  temperatureK = 300,
  xAxisName = 'PC1 (nm)',
  yAxisName = 'PC2 (nm)'
): FELGridData {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padX = (maxX - minX || 1) * 0.14;
  const padY = (maxY - minY || 1) * 0.14;
  const x0 = minX - padX;
  const x1 = maxX + padX;
  const y0 = minY - padY;
  const y1 = maxY + padY;

  const xVals = Array.from({ length: gridSize }, (_, i) => x0 + (i / (gridSize - 1)) * (x1 - x0));
  const yVals = Array.from({ length: gridSize }, (_, i) => y0 + (i / (gridSize - 1)) * (y1 - y0));

  // Silverman-inspired 2D bandwidth
  const meanX = xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
  const meanY = ys.reduce((a, b) => a + b, 0) / Math.max(1, ys.length);
  const sdX = Math.sqrt(xs.reduce((a, v) => a + (v - meanX) ** 2, 0) / Math.max(1, xs.length - 1)) || 1;
  const sdY = Math.sqrt(ys.reduce((a, v) => a + (v - meanY) ** 2, 0) / Math.max(1, ys.length - 1)) || 1;
  const factor = Math.pow(Math.max(10, pts.length), -1 / 6) * 0.85;
  const bwX = Math.max((x1 - x0) / 14, sdX * factor);
  const bwY = Math.max((y1 - y0) / 14, sdY * factor);

  const prob: number[][] = [];
  let pMax = 1e-12;
  for (let iy = 0; iy < gridSize; iy++) {
    const row: number[] = [];
    for (let ix = 0; ix < gridSize; ix++) {
      const gx = xVals[ix];
      const gy = yVals[iy];
      let sum = 0;
      for (let k = 0; k < pts.length; k++) {
        const dx = (gx - pts[k].x) / bwX;
        const dy = (gy - pts[k].y) / bwY;
        const d2 = dx * dx + dy * dy;
        if (d2 < 16) sum += Math.exp(-0.5 * d2);
      }
      if (sum > pMax) pMax = sum;
      row.push(sum);
    }
    prob.push(row);
  }

  const kBT = (KB_T_KJ_300K * temperatureK) / 300;
  const capG = 14.5; // Standard GROMACS gmx sham ceiling (kJ/mol)
  const zGrid = prob.map((row) =>
    row.map((p) => {
      const ratio = Math.max(p / pMax, Math.exp(-capG / kBT));
      return Number(Math.min(capG, -kBT * Math.log(ratio)).toFixed(3));
    })
  );

  const basins = detectFelMinima(xVals, yVals, zGrid);
  return {
    xVals,
    yVals,
    zGrid,
    minG: 0,
    maxG: Math.max(...zGrid.flat()),
    xAxisName,
    yAxisName,
    zUnit: 'kJ/mol',
    temperatureK,
    basins,
  };
}

/** Detect top 3 distinct local energy minima basins on a FEL grid */
export function detectFelMinima(xVals: number[], yVals: number[], zGrid: number[][]): FELBasin[] {
  const ny = yVals.length;
  const nx = xVals.length;
  const candidates: FELBasin[] = [];
  for (let iy = 1; iy < ny - 1; iy++) {
    for (let ix = 1; ix < nx - 1; ix++) {
      const v = zGrid[iy][ix];
      let isMin = true;
      for (let dy = -1; dy <= 1 && isMin; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          if (zGrid[iy + dy][ix + dx] < v) {
            isMin = false;
            break;
          }
        }
      }
      if (isMin && v < 7.5) {
        candidates.push({ label: '', ix, iy, x: xVals[ix], y: yVals[iy], dg: v });
      }
    }
  }
  candidates.sort((a, b) => a.dg - b.dg);
  const picked: FELBasin[] = [];
  for (const c of candidates) {
    const tooClose = picked.some((p) => Math.hypot(p.ix - c.ix, p.iy - c.iy) < 4);
    if (!tooClose) {
      picked.push({ ...c, label: `M${picked.length + 1}` });
      if (picked.length >= 3) break;
    }
  }
  return picked;
}

/** Curated realistic 3-basin kinase activation Free Energy Landscape (300 K, kJ/mol) */
export function generateDemoFELData(): FELGridData {
  const N = 26;
  const xVals = Array.from({ length: N }, (_, i) => Number((-3.2 + (i / (N - 1)) * 6.4).toFixed(2)));
  const yVals = Array.from({ length: N }, (_, i) => Number((-2.8 + (i / (N - 1)) * 5.6).toFixed(2)));

  // Three conformational minima (DFG-in active, intermediate, DFG-out inactive)
  const wells = [
    { x: -1.45, y: -0.95, amp: 1.0, sx: 0.72, sy: 0.68 }, // Global minimum M1
    { x: 1.48, y: 0.85, amp: 0.42, sx: 0.76, sy: 0.72 }, // Secondary basin M2
    { x: 0.15, y: -1.35, amp: 0.18, sx: 0.58, sy: 0.56 }, // Metastable intermediate M3
  ];

  const prob: number[][] = [];
  let pMax = 1e-9;
  for (let iy = 0; iy < N; iy++) {
    const row: number[] = [];
    for (let ix = 0; ix < N; ix++) {
      const x = xVals[ix];
      const y = yVals[iy];
      let p = 0.0022;
      for (const w of wells) {
        p += w.amp * Math.exp(-0.5 * (((x - w.x) / w.sx) ** 2 + ((y - w.y) / w.sy) ** 2));
      }
      if (p > pMax) pMax = p;
      row.push(p);
    }
    prob.push(row);
  }

  const capG = 14.0;
  const zGrid = prob.map((row) =>
    row.map((p) => Number(Math.min(capG, -KB_T_KJ_300K * Math.log(Math.max(p / pMax, 1e-4))).toFixed(3)))
  );
  const rawMinima = detectFelMinima(xVals, yVals, zGrid);
  const basinNames = ['M1 (Active)', 'M2 (Inactive)', 'M3 (Interm.)'];
  const basins = rawMinima.map((b, i) => ({ ...b, label: basinNames[i] ?? b.label }));

  return {
    xVals,
    yVals,
    zGrid,
    minG: 0,
    maxG: Math.max(...zGrid.flat()),
    xAxisName: 'PC1 (nm)',
    yAxisName: 'PC2 (nm)',
    zUnit: 'kJ/mol',
    temperatureK: 300,
    basins,
  };
}

/* ============================================================================
 * 2. 3D PCA (Conformational Ensemble / Multi-Condition 3D Scatter)
 * ============================================================================ */

export interface PCA3DPoint {
  id: string;
  group: string;
  pc1: number;
  pc2: number;
  pc3: number;
}

export interface PCA3DDataset {
  rows: PCA3DPoint[];
  pc1Var: number;
  pc2Var: number;
  pc3Var: number;
}

function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randn(rng: () => number) {
  return Math.sqrt(-2 * Math.log(Math.max(1e-9, rng()))) * Math.cos(2 * Math.PI * rng());
}

export function generateDemoPCA3DData(): PCA3DDataset {
  const rng = mulberry32(314159);
  const states = [
    { group: 'Apo (Unbound)', cx: -2.2, cy: -1.4, cz: -1.3, sx: 0.75, sy: 0.65, sz: 0.65 },
    { group: 'Holo + Inhibitor', cx: 2.3, cy: 1.2, cz: 1.6, sx: 0.62, sy: 0.58, sz: 0.55 },
    { group: 'Mutant T790M', cx: 0.4, cy: -1.9, cz: 1.8, sx: 0.72, sy: 0.68, sz: 0.62 },
  ];
  const rows: PCA3DPoint[] = [];
  let frame = 1;
  for (const s of states) {
    let x = s.cx;
    let y = s.cy;
    let z = s.cz;
    for (let i = 0; i < 34; i++) {
      // Smooth Ornstein-Uhlenbeck-like MD conformational drift around state center
      x = x * 0.55 + (s.cx + randn(rng) * s.sx) * 0.45;
      y = y * 0.55 + (s.cy + randn(rng) * s.sy) * 0.45;
      z = z * 0.55 + (s.cz + randn(rng) * s.sz) * 0.45;
      rows.push({
        id: `F${frame++}`,
        group: s.group,
        pc1: Number(x.toFixed(3)),
        pc2: Number(y.toFixed(3)),
        pc3: Number(z.toFixed(3)),
      });
    }
  }
  return { rows, pc1Var: 44.2, pc2Var: 23.8, pc3Var: 12.6 };
}

/* ============================================================================
 * 3. DCCM (Dynamic Cross-Correlation Matrix)
 * ============================================================================ */

export interface DCCMDomain {
  name: string;
  startIdx: number; // inclusive
  endIdx: number; // inclusive
}

export interface DCCMData {
  residues: string[];
  /** Symmetric N x N matrix with values in [-1, +1] and diagonal = 1 */
  matrix: number[][];
  domains: DCCMDomain[];
}

export function generateDemoDCCMData(): DCCMData {
  const N = 40;
  const rng = mulberry32(271828);
  const residues = Array.from({ length: N }, (_, i) => `${i * 5 + 1}`);
  const domains: DCCMDomain[] = [
    { name: 'N-lobe', startIdx: 0, endIdx: 11 },
    { name: 'P-loop', startIdx: 12, endIdx: 17 },
    { name: 'Hinge', startIdx: 18, endIdx: 22 },
    { name: 'A-loop', startIdx: 23, endIdx: 30 },
    { name: 'C-lobe', startIdx: 31, endIdx: 39 },
  ];

  const getDomainIdx = (idx: number) =>
    domains.findIndex((d) => idx >= d.startIdx && idx <= d.endIdx);

  const matrix: number[][] = Array.from({ length: N }, () => Array(N).fill(0));
  for (let i = 0; i < N; i++) {
    matrix[i][i] = 1.0;
    for (let j = i + 1; j < N; j++) {
      const di = getDomainIdx(i);
      const dj = getDomainIdx(j);
      const dist = Math.abs(i - j);
      let c = 0;
      if (di === dj) {
        // Strong intra-domain concerted motion
        c = 0.58 + 0.36 * Math.exp(-dist / 7) + randn(rng) * 0.08;
      } else if ((di === 0 && dj === 4) || (di === 1 && dj === 3)) {
        // Classic inter-lobe anti-correlated breathing / allosteric gating
        c = -0.68 - 0.16 * Math.cos((i - j) * 0.25) + randn(rng) * 0.09;
      } else if ((di === 0 && dj === 1) || (di === 3 && dj === 4)) {
        // Positive coupling between adjacent structural lobes
        c = 0.42 + randn(rng) * 0.12;
      } else if (di === 2 || dj === 2) {
        // Hinge mediates mixed anti-correlation with A-loop
        c = dj === 3 ? -0.52 + randn(rng) * 0.11 : 0.24 + randn(rng) * 0.14;
      } else {
        c = -0.18 + randn(rng) * 0.16;
      }
      const clamped = Number(Math.max(-1, Math.min(1, c)).toFixed(3));
      matrix[i][j] = clamped;
      matrix[j][i] = clamped;
    }
  }

  return { residues, matrix, domains };
}
