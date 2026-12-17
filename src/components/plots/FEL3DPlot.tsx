import React, { useMemo, useRef, useState } from 'react';
import type { DEPlotConfig } from '../../types/biograce';
import type { FELGridData } from '../../lib/mdAnalytics';
import { project3DPoint } from '../../lib/mdAnalytics';
import { resolvePlotTheme, sampleRamp } from '../../lib/palettes';
import type { EditablePlotField } from '../ui/InlinePlotEditor';

interface FEL3DPlotProps {
  data: FELGridData;
  config: DEPlotConfig;
  darkMode: boolean;
  showContours?: boolean;
  showMeshLines?: boolean;
  svgRef: React.RefObject<SVGSVGElement | null>;
  onEditField: (field: EditablePlotField, label: string, currentValue: string, legendKey?: string) => void;
}

const WIDTH = 840;
const HEIGHT = 560;

export const FEL3DPlot: React.FC<FEL3DPlotProps> = ({
  data,
  config,
  darkMode,
  showContours = true,
  showMeshLines = true,
  svgRef,
  onEditField,
}) => {
  const [yaw, setYaw] = useState(-38);
  const [pitch, setPitch] = useState(28);
  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number } | null>(null);

  const theme = resolvePlotTheme(config);
  const paperBg = config.paperExport || !darkMode;
  const bgFill = theme.transparentBg ? 'none' : paperBg ? '#FFFFFF' : '#13141A';
  const inkPrimary = paperBg ? '#111827' : '#F5F5F7';
  const inkAxis = paperBg ? '#1F2937' : '#E5E7EB';
  const inkSecondary = paperBg ? '#515154' : '#A1A1AA';
  const baseFs = 12 * theme.fontScale;
  const cmap = theme.colormap.stops;

  const cx = WIDTH * 0.455;
  const cy = HEIGHT * 0.56;
  const scale = 172;

  const xMin = data.xVals[0];
  const xMax = data.xVals[data.xVals.length - 1];
  const yMin = data.yVals[0];
  const yMax = data.yVals[data.yVals.length - 1];
  const gMax = Math.max(1e-6, data.maxG);

  const normX = (x: number) => ((x - xMin) / (xMax - xMin || 1)) * 2 - 1;
  const normY = (y: number) => ((y - yMin) / (yMax - yMin || 1)) * 2 - 1;
  // Surface floats cleanly above projected 2D contour base floor (floor = -0.95, surface = [-0.42, 0.92])
  const floorZ = -0.95;
  const normZ = (g: number) => -0.42 + (g / gMax) * 1.34;

  const proj = (nx: number, ny: number, nz: number) =>
    project3DPoint(nx, ny, nz, yaw, pitch, cx, cy, scale);

  const { floorQuads, surfaceQuads } = useMemo(() => {
    const ny = data.yVals.length;
    const nx = data.xVals.length;
    const fQuads: { pts: string; fill: string; depth: number }[] = [];
    const sQuads: { pts: string; fill: string; depth: number; avgG: number }[] = [];

    for (let iy = 0; iy < ny - 1; iy++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const x0 = normX(data.xVals[ix]);
        const x1 = normX(data.xVals[ix + 1]);
        const y0 = normY(data.yVals[iy]);
        const y1 = normY(data.yVals[iy + 1]);

        const g00 = data.zGrid[iy][ix];
        const g10 = data.zGrid[iy][ix + 1];
        const g11 = data.zGrid[iy + 1][ix + 1];
        const g01 = data.zGrid[iy + 1][ix];
        const avgG = (g00 + g10 + g11 + g01) / 4;
        // Map 0 kJ/mol (deepest energy well) -> t=0 (deep blue/purple), maxG -> t=1 (warm red/yellow)
        const t = Math.max(0, Math.min(1, avgG / gMax));
        const fill = sampleRamp(cmap, t);

        if (showContours) {
          const fp0 = project3DPoint(x0, y0, floorZ, yaw, pitch, cx, cy, scale);
          const fp1 = project3DPoint(x1, y0, floorZ, yaw, pitch, cx, cy, scale);
          const fp2 = project3DPoint(x1, y1, floorZ, yaw, pitch, cx, cy, scale);
          const fp3 = project3DPoint(x0, y1, floorZ, yaw, pitch, cx, cy, scale);
          fQuads.push({
            pts: `${fp0.sx.toFixed(1)},${fp0.sy.toFixed(1)} ${fp1.sx.toFixed(1)},${fp1.sy.toFixed(1)} ${fp2.sx.toFixed(1)},${fp2.sy.toFixed(1)} ${fp3.sx.toFixed(1)},${fp3.sy.toFixed(1)}`,
            fill,
            depth: (fp0.depth + fp1.depth + fp2.depth + fp3.depth) / 4,
          });
        }

        const sp0 = project3DPoint(x0, y0, normZ(g00), yaw, pitch, cx, cy, scale);
        const sp1 = project3DPoint(x1, y0, normZ(g10), yaw, pitch, cx, cy, scale);
        const sp2 = project3DPoint(x1, y1, normZ(g11), yaw, pitch, cx, cy, scale);
        const sp3 = project3DPoint(x0, y1, normZ(g01), yaw, pitch, cx, cy, scale);
        sQuads.push({
          pts: `${sp0.sx.toFixed(1)},${sp0.sy.toFixed(1)} ${sp1.sx.toFixed(1)},${sp1.sy.toFixed(1)} ${sp2.sx.toFixed(1)},${sp2.sy.toFixed(1)} ${sp3.sx.toFixed(1)},${sp3.sy.toFixed(1)}`,
          fill,
          depth: (sp0.depth + sp1.depth + sp2.depth + sp3.depth) / 4,
          avgG,
        });
      }
    }

    // Painter's algorithm: far -> near
    fQuads.sort((a, b) => a.depth - b.depth);
    sQuads.sort((a, b) => a.depth - b.depth);
    return { floorQuads: fQuads, surfaceQuads: sQuads };
  }, [data, yaw, pitch, cmap, showContours, gMax]);

  // 3D bounding box corners
  const c000 = proj(-1, -1, floorZ);
  const c100 = proj(1, -1, floorZ);
  const c110 = proj(1, 1, floorZ);
  const c010 = proj(-1, 1, floorZ);
  const c001 = proj(-1, -1, 0.96);
  const c011 = proj(-1, 1, 0.96);
  const c111 = proj(1, 1, 0.96);

  const xLabelPos = proj(0, -1.26, floorZ);
  const yLabelPos = proj(1.26, 0, floorZ);
  const zLabelPos = proj(-1.24, -1.06, 0.12);

  const titleText = config.title || '3D Free Energy Landscape (FEL)';
  const subtitleText =
    config.subtitle ||
    `ΔG(PC1, PC2) = −kBT ln(P/Pmax) at ${data.temperatureK} K · ${data.basins.length} energy minima detected`;
  const xAxisTitle = config.xLabel || data.xAxisName;
  const yAxisTitle = config.yLabel || data.yAxisName;
  const zAxisTitle = `ΔG (${data.zUnit})`;
  const gradId = `fel3d-cbar-${theme.colormap.id}`;

  return (
    <div className="relative w-full select-none">
      {/* Subtle Camera Controls (outside exported SVG) */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-tertiary)]">
        <span>Drag anywhere on the 3D surface to rotate camera ({Math.round(yaw)}°, {Math.round(pitch)}°)</span>
        <div className="flex items-center gap-1">
          {[
            { label: 'Isometric', y: -38, p: 28 },
            { label: 'Front', y: -12, p: 18 },
            { label: 'Top Contour', y: -45, p: 72 },
            { label: 'Side', y: -76, p: 22 },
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
          setPitch(Math.max(8, Math.min(82, dragRef.current.pitch + dy * 0.35)));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="100%" x2="0%" y2="0%">
            {cmap.map((col, idx) => (
              <stop key={idx} offset={`${(idx / (cmap.length - 1)) * 100}%`} stopColor={col} />
            ))}
          </linearGradient>
        </defs>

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

        {/* Back 3D Wireframe Walls */}
        <g stroke={inkSecondary} strokeOpacity={0.25} strokeWidth={1} strokeDasharray="3 3" fill="none">
          <line x1={c010.sx} y1={c010.sy} x2={c011.sx} y2={c011.sy} />
          <line x1={c110.sx} y1={c110.sy} x2={c111.sx} y2={c111.sy} />
          <line x1={c001.sx} y1={c001.sy} x2={c011.sx} y2={c011.sy} />
          <line x1={c011.sx} y1={c011.sy} x2={c111.sx} y2={c111.sy} />
          {[0.25, 0.5, 0.75].map((f) => {
            const z = normZ(f * gMax);
            const a = proj(-1, -1, z);
            const b = proj(-1, 1, z);
            const c = proj(1, 1, z);
            return (
              <g key={f}>
                <line x1={a.sx} y1={a.sy} x2={b.sx} y2={b.sy} />
                <line x1={b.sx} y1={b.sy} x2={c.sx} y2={c.sy} />
              </g>
            );
          })}
        </g>

        {/* Projected 2D Contour Floor Plane */}
        {showContours && (
          <g opacity={0.82}>
            {floorQuads.map((q, i) => (
              <polygon key={i} points={q.pts} fill={q.fill} stroke={q.fill} strokeWidth={0.4} />
            ))}
          </g>
        )}

        {/* Floor Bounding Frame */}
        <polygon
          points={`${c000.sx},${c000.sy} ${c100.sx},${c100.sy} ${c110.sx},${c110.sy} ${c010.sx},${c010.sy}`}
          fill="none"
          stroke={inkAxis}
          strokeWidth={theme.axesLinewidth}
        />
        {/* Vertical Z Axis */}
        <line
          x1={c000.sx}
          y1={c000.sy}
          x2={c001.sx}
          y2={c001.sy}
          stroke={inkAxis}
          strokeWidth={theme.axesLinewidth}
        />

        {/* 3D Free Energy Surface Mesh (Painter's Algorithm) */}
        <g>
          {surfaceQuads.map((q, i) => (
            <polygon
              key={i}
              points={q.pts}
              fill={q.fill}
              fillOpacity={0.93}
              stroke={showMeshLines ? inkPrimary : q.fill}
              strokeOpacity={showMeshLines ? 0.16 : 0.6}
              strokeWidth={showMeshLines ? 0.55 : 0.4}
            />
          ))}
        </g>

        {/* Local Energy Minima Basin Pins & Labels */}
        {data.basins.map((b, i) => {
          const nx = normX(b.x);
          const ny = normY(b.y);
          const pSurf = proj(nx, ny, normZ(b.dg));
          const pFloor = proj(nx, ny, floorZ);
          const pTop = proj(nx, ny, normZ(b.dg) + 0.34);
          return (
            <g key={b.label}>
              <line
                x1={pFloor.sx}
                y1={pFloor.sy}
                x2={pTop.sx}
                y2={pTop.sy}
                stroke={inkPrimary}
                strokeWidth={1.3}
                strokeDasharray="3 2"
              />
              <circle cx={pSurf.sx} cy={pSurf.sy} r={4.5} fill="#FFFFFF" stroke={inkPrimary} strokeWidth={1.8} />
              <rect
                x={pTop.sx - 42}
                y={pTop.sy - 18}
                width={84}
                height={18}
                rx={5}
                fill={paperBg ? '#FFFFFF' : '#1E2028'}
                fillOpacity={0.92}
                stroke={inkAxis}
                strokeOpacity={0.4}
                strokeWidth={0.9}
              />
              <text
                x={pTop.sx}
                y={pTop.sy - 6}
                textAnchor="middle"
                fill={inkPrimary}
                fontSize={baseFs - 2.2}
                fontWeight={700}
              >
                {b.label} ({b.dg.toFixed(1)})
              </text>
              {i === 0 && (
                <circle cx={pFloor.sx} cy={pFloor.sy} r={3.2} fill="#FFFFFF" stroke={inkPrimary} strokeWidth={1.2} />
              )}
            </g>
          );
        })}

        {/* Axis Ticks & Clickable Axis Titles */}
        {[-1, 0, 1].map((t) => {
          const xv = xMin + ((t + 1) / 2) * (xMax - xMin);
          const yv = yMin + ((t + 1) / 2) * (yMax - yMin);
          const px = proj(t, -1.1, floorZ);
          const py = proj(1.12, t, floorZ);
          return (
            <g key={t} fontSize={baseFs - 2} fill={inkSecondary}>
              <text x={px.sx} y={px.sy + 4} textAnchor="middle">{xv.toFixed(1)}</text>
              <text x={py.sx} y={py.sy + 4} textAnchor="start">{yv.toFixed(1)}</text>
            </g>
          );
        })}
        {[0, 0.5, 1].map((f) => {
          const pz = proj(-1.12, -1.04, normZ(f * gMax));
          return (
            <text key={f} x={pz.sx} y={pz.sy + 4} textAnchor="end" fontSize={baseFs - 2} fill={inkSecondary}>
              {(f * gMax).toFixed(1)}
            </text>
          );
        })}

        <text
          x={xLabelPos.sx}
          y={xLabelPos.sy + 14}
          textAnchor="middle"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('xLabel', 'X-Axis Label', xAxisTitle);
          }}
        >
          {xAxisTitle}
        </text>
        <text
          x={yLabelPos.sx + 10}
          y={yLabelPos.sy + 10}
          textAnchor="start"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('yLabel', 'Y-Axis Label', yAxisTitle);
          }}
        >
          {yAxisTitle}
        </text>
        <text
          x={zLabelPos.sx - 12}
          y={zLabelPos.sy}
          textAnchor="end"
          fill={inkPrimary}
          fontSize={baseFs}
          fontWeight={700}
        >
          {zAxisTitle}
        </text>

        {/* Vertical Free Energy Colorbar */}
        <g transform={`translate(${WIDTH - 92}, 120)`}>
          <text x={8} y={-12} textAnchor="middle" fill={inkPrimary} fontSize={baseFs - 1.2} fontWeight={700}>
            ΔG ({data.zUnit})
          </text>
          <rect
            x={0}
            y={0}
            width={16}
            height={260}
            rx={4}
            fill={`url(#${gradId})`}
            stroke={inkAxis}
            strokeOpacity={0.35}
          />
          {[0, 0.25, 0.5, 0.75, 1].map((f) => (
            <text
              key={f}
              x={23}
              y={260 - f * 260 + 4}
              fill={inkSecondary}
              fontSize={baseFs - 1.8}
            >
              {(f * gMax).toFixed(1)}
            </text>
          ))}
        </g>
      </svg>
    </div>
  );
};
