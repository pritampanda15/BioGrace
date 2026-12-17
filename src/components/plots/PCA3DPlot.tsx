import React, { useMemo, useRef, useState } from 'react';
import type { DEPlotConfig } from '../../types/biograce';
import type { PCA3DDataset } from '../../lib/mdAnalytics';
import { project3DPoint } from '../../lib/mdAnalytics';
import { resolvePlotTheme } from '../../lib/palettes';
import type { EditablePlotField } from '../ui/InlinePlotEditor';

interface PCA3DPlotProps {
  data: PCA3DDataset;
  config: DEPlotConfig;
  darkMode: boolean;
  showDropLines?: boolean;
  showTrajectory?: boolean;
  svgRef: React.RefObject<SVGSVGElement | null>;
  onEditField: (field: EditablePlotField, label: string, currentValue: string, legendKey?: string) => void;
}

const WIDTH = 840;
const HEIGHT = 560;

export const PCA3DPlot: React.FC<PCA3DPlotProps> = ({
  data,
  config,
  darkMode,
  showDropLines = true,
  showTrajectory = true,
  svgRef,
  onEditField,
}) => {
  const [yaw, setYaw] = useState(-36);
  const [pitch, setPitch] = useState(24);
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const theme = resolvePlotTheme(config);
  const paperBg = config.paperExport || !darkMode;
  const bgFill = theme.transparentBg ? 'none' : paperBg ? '#FFFFFF' : '#13141A';
  const inkPrimary = paperBg ? '#111827' : '#F5F5F7';
  const inkAxis = paperBg ? '#1F2937' : '#E5E7EB';
  const inkSecondary = paperBg ? '#515154' : '#A1A1AA';
  const pal = theme.palette.colors;
  const baseFs = 12 * theme.fontScale;

  const cx = WIDTH * 0.46;
  const cy = HEIGHT * 0.56;
  const scale = 170;

  const groups = useMemo(() => [...new Set(data.rows.map((r) => r.group))], [data.rows]);

  const bounds = useMemo(() => {
    const xs = data.rows.map((r) => r.pc1);
    const ys = data.rows.map((r) => r.pc2);
    const zs = data.rows.map((r) => r.pc3);
    const pad = (lo: number, hi: number) => {
      const s = hi - lo || 2;
      return [lo - s * 0.12, hi + s * 0.12] as const;
    };
    const [xMin, xMax] = pad(Math.min(...xs), Math.max(...xs));
    const [yMin, yMax] = pad(Math.min(...ys), Math.max(...ys));
    const [zMin, zMax] = pad(Math.min(...zs), Math.max(...zs));
    return { xMin, xMax, yMin, yMax, zMin, zMax };
  }, [data.rows]);

  const normX = (v: number) => ((v - bounds.xMin) / (bounds.xMax - bounds.xMin || 1)) * 2 - 1;
  const normY = (v: number) => ((v - bounds.yMin) / (bounds.yMax - bounds.yMin || 1)) * 2 - 1;
  const normZ = (v: number) => ((v - bounds.zMin) / (bounds.zMax - bounds.zMin || 1)) * 2 - 1;
  const proj = (nx: number, ny: number, nz: number) =>
    project3DPoint(nx, ny, nz, yaw, pitch, cx, cy, scale);

  const { projectedPoints, trajectories, centroids } = useMemo(() => {
    const pts = data.rows.map((r) => {
      const gi = Math.max(0, groups.indexOf(r.group));
      const nx = normX(r.pc1);
      const ny = normY(r.pc2);
      const nz = normZ(r.pc3);
      const p = project3DPoint(nx, ny, nz, yaw, pitch, cx, cy, scale);
      const pFloor = project3DPoint(nx, ny, -1, yaw, pitch, cx, cy, scale);
      return {
        ...r,
        gi,
        col: pal[gi % pal.length],
        sx: p.sx,
        sy: p.sy,
        depth: p.depth,
        floorSx: pFloor.sx,
        floorSy: pFloor.sy,
      };
    });

    const trajs = groups.map((g, gi) => {
      const gPts = pts.filter((p) => p.group === g);
      const d = gPts
        .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.sx.toFixed(1)} ${p.sy.toFixed(1)}`)
        .join(' ');
      return { group: g, col: pal[gi % pal.length], d };
    });

    const cents = groups.map((g, gi) => {
      const gRows = data.rows.filter((r) => r.group === g);
      const mx = gRows.reduce((a, r) => a + r.pc1, 0) / Math.max(1, gRows.length);
      const my = gRows.reduce((a, r) => a + r.pc2, 0) / Math.max(1, gRows.length);
      const mz = gRows.reduce((a, r) => a + r.pc3, 0) / Math.max(1, gRows.length);
      const p = project3DPoint(normX(mx), normY(my), normZ(mz), yaw, pitch, cx, cy, scale);
      return { group: g, col: pal[gi % pal.length], sx: p.sx, sy: p.sy, depth: p.depth };
    });

    pts.sort((a, b) => a.depth - b.depth);
    return { projectedPoints: pts, trajectories: trajs, centroids: cents };
  }, [data.rows, groups, bounds, yaw, pitch, pal]);

  // Cube corners
  const c000 = proj(-1, -1, -1);
  const c100 = proj(1, -1, -1);
  const c110 = proj(1, 1, -1);
  const c010 = proj(-1, 1, -1);
  const c001 = proj(-1, -1, 1);
  const c011 = proj(-1, 1, 1);
  const c111 = proj(1, 1, 1);

  const titleText = config.title || '3D Principal Component Analysis (MD Ensemble)';
  const subtitleText =
    config.subtitle ||
    `PC1 (${data.pc1Var}%) · PC2 (${data.pc2Var}%) · PC3 (${data.pc3Var}%) · N = ${data.rows.length} conformations`;
  const xAxisTitle = config.xLabel || `PC1 (${data.pc1Var}%)`;
  const yAxisTitle = config.yLabel || `PC2 (${data.pc2Var}%)`;
  const zAxisTitle = `PC3 (${data.pc3Var}%)`;

  const xLblPos = proj(0, -1.25, -1);
  const yLblPos = proj(1.25, 0, -1);
  const zLblPos = proj(-1.25, -1.04, 0.05);

  return (
    <div className="relative w-full select-none">
      {/* Camera Preset Strip (outside exported SVG) */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
        <span>Drag 3D scatter to orbit ({Math.round(yaw)}°, {Math.round(pitch)}°)</span>
        <div className="flex items-center gap-1">
          {[
            { label: 'Isometric', y: -36, p: 24 },
            { label: 'PC1–PC2', y: 0, p: 84 },
            { label: 'PC1–PC3', y: 0, p: 6 },
            { label: 'PC2–PC3', y: -90, p: 6 },
          ].map((cam) => (
            <button
              key={cam.label}
              type="button"
              onPointerDown={() => {
                setYaw(cam.y);
                setPitch(cam.p);
              }}
              className="apple-press px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--border-hairline)] text-[var(--text-secondary)] font-medium"
            >
              {cam.label}
            </button>
          ))}
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full h-auto rounded-2xl cursor-grab active:cursor-grabbing"
        style={{ fontFamily: theme.fontFamilyCss, touchAction: 'none' }}
        xmlns="http://www.w3.org/2000/svg"
        onPointerDown={(e) => {
          (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
          dragRef.current = { x: e.clientX, y: e.clientY, yaw, pitch };
        }}
        onPointerMove={(e) => {
          if (!dragRef.current) return;
          const dx = e.clientX - dragRef.current.x;
          const dy = e.clientY - dragRef.current.y;
          setYaw(dragRef.current.yaw + dx * 0.45);
          setPitch(Math.max(4, Math.min(86, dragRef.current.pitch + dy * 0.35)));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <rect x={0} y={0} width={WIDTH} height={HEIGHT} rx={16} fill={bgFill} />

        {/* Header */}
        <text
          x={40}
          y={32}
          fill={inkPrimary}
          fontSize={baseFs + 3.5}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('title', 'Figure Title', titleText);
          }}
        >
          {titleText}
        </text>
        {subtitleText && (
          <text
            x={40}
            y={50}
            fill={inkSecondary}
            fontSize={baseFs - 1}
            style={{ cursor: 'text' }}
            onPointerDown={(e) => {
              e.stopPropagation();
              onEditField('subtitle', 'Subtitle', subtitleText);
            }}
          >
            {subtitleText}
          </text>
        )}

        {/* 3D Floor & Back Grid Walls */}
        <polygon
          points={`${c000.sx},${c000.sy} ${c100.sx},${c100.sy} ${c110.sx},${c110.sy} ${c010.sx},${c010.sy}`}
          fill={inkSecondary}
          fillOpacity={0.045}
          stroke={inkAxis}
          strokeWidth={theme.axesLinewidth}
        />
        <g stroke={inkSecondary} strokeOpacity={0.22} strokeWidth={0.9} strokeDasharray="3 3">
          {[-0.5, 0, 0.5].map((t) => {
            const fx1 = proj(t, -1, -1);
            const fx2 = proj(t, 1, -1);
            const fy1 = proj(-1, t, -1);
            const fy2 = proj(1, t, -1);
            const wz1 = proj(-1, -1, t);
            const wz2 = proj(-1, 1, t);
            const wz3 = proj(1, 1, t);
            return (
              <g key={t}>
                <line x1={fx1.sx} y1={fx1.sy} x2={fx2.sx} y2={fx2.sy} />
                <line x1={fy1.sx} y1={fy1.sy} x2={fy2.sx} y2={fy2.sy} />
                <line x1={wz1.sx} y1={wz1.sy} x2={wz2.sx} y2={wz2.sy} />
                <line x1={wz2.sx} y1={wz2.sy} x2={wz3.sx} y2={wz3.sy} />
              </g>
            );
          })}
          <line x1={c010.sx} y1={c010.sy} x2={c011.sx} y2={c011.sy} />
          <line x1={c110.sx} y1={c110.sy} x2={c111.sx} y2={c111.sy} />
          <line x1={c001.sx} y1={c001.sy} x2={c011.sx} y2={c011.sy} />
          <line x1={c011.sx} y1={c011.sy} x2={c111.sx} y2={c111.sy} />
        </g>

        {/* Primary Vertical Z Axis */}
        <line
          x1={c000.sx}
          y1={c000.sy}
          x2={c001.sx}
          y2={c001.sy}
          stroke={inkAxis}
          strokeWidth={theme.axesLinewidth}
        />

        {/* Optional MD Trajectory Polylines */}
        {showTrajectory &&
          trajectories.map((tr) => (
            <path
              key={tr.group}
              d={tr.d}
              fill="none"
              stroke={tr.col}
              strokeWidth={1.15}
              strokeOpacity={0.35}
            />
          ))}

        {/* Floor Drop-Lines + Depth-Sorted 3D Spheres */}
        {projectedPoints.map((pt) => {
          const depthScale = 0.85 + ((pt.depth + 1.5) / 3) * 0.4;
          const r = Math.max(2.6, config.pointSize * 1.15 * depthScale);
          return (
            <g key={pt.id}>
              {showDropLines && (
                <>
                  <line
                    x1={pt.sx}
                    y1={pt.sy}
                    x2={pt.floorSx}
                    y2={pt.floorSy}
                    stroke={pt.col}
                    strokeOpacity={0.22}
                    strokeWidth={0.8}
                  />
                  <circle cx={pt.floorSx} cy={pt.floorSy} r={1.8} fill={pt.col} fillOpacity={0.26} />
                </>
              )}
              <circle
                cx={pt.sx}
                cy={pt.sy}
                r={r}
                fill={pt.col}
                fillOpacity={0.86}
                stroke={paperBg ? '#FFFFFF' : '#13141A'}
                strokeWidth={0.9}
              />
            </g>
          );
        })}

        {/* Group Centroids (Bold Diamond Markers) */}
        {centroids.map((c) => (
          <polygon
            key={c.group}
            points={`${c.sx},${c.sy - 7.5} ${c.sx + 7.5},${c.sy} ${c.sx},${c.sy + 7.5} ${c.sx - 7.5},${c.sy}`}
            fill={c.col}
            stroke={inkPrimary}
            strokeWidth={1.8}
          />
        ))}

        {/* Axis Ticks & Labels */}
        {[-1, 0, 1].map((t) => {
          const xv = bounds.xMin + ((t + 1) / 2) * (bounds.xMax - bounds.xMin);
          const yv = bounds.yMin + ((t + 1) / 2) * (bounds.yMax - bounds.yMin);
          const zv = bounds.zMin + ((t + 1) / 2) * (bounds.zMax - bounds.zMin);
          const px = proj(t, -1.1, -1);
          const py = proj(1.12, t, -1);
          const pz = proj(-1.12, -1.04, t);
          return (
            <g key={t} fontSize={baseFs - 2} fill={inkSecondary}>
              <text x={px.sx} y={px.sy + 4} textAnchor="middle">{xv.toFixed(1)}</text>
              <text x={py.sx} y={py.sy + 4} textAnchor="start">{yv.toFixed(1)}</text>
              <text x={pz.sx} y={pz.sy + 4} textAnchor="end">{zv.toFixed(1)}</text>
            </g>
          );
        })}

        <text
          x={xLblPos.sx}
          y={xLblPos.sy + 14}
          textAnchor="middle"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('xLabel', 'X-Axis (PC1)', xAxisTitle);
          }}
        >
          {xAxisTitle}
        </text>
        <text
          x={yLblPos.sx + 10}
          y={yLblPos.sy + 10}
          textAnchor="start"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('yLabel', 'Y-Axis (PC2)', yAxisTitle);
          }}
        >
          {yAxisTitle}
        </text>
        <text
          x={zLblPos.sx - 12}
          y={zLblPos.sy}
          textAnchor="end"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
        >
          {zAxisTitle}
        </text>

        {/* Click-to-Edit Legend */}
        <g transform={`translate(${WIDTH - 178}, 86)`}>
          <text x={0} y={0} fill={inkPrimary} fontSize={baseFs - 1} fontWeight={700}>
            Conformational States
          </text>
          {groups.map((g, i) => {
            const displayLbl = config.legendLabels?.[g] ?? g;
            return (
              <g
                key={g}
                transform={`translate(0, ${22 + i * 22})`}
                style={{ cursor: 'text' }}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  onEditField('legend', `Legend: ${g}`, displayLbl, g);
                }}
              >
                <circle cx={6} cy={-4} r={5} fill={pal[i % pal.length]} />
                <text x={18} y={0} fill={inkPrimary} fontSize={baseFs - 1.2} fontWeight={600}>
                  {displayLbl}
                </text>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
};
