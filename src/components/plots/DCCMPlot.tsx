import React from 'react';
import type { DEPlotConfig } from '../../types/biograce';
import type { DCCMData } from '../../lib/mdAnalytics';
import { resolvePlotTheme, sampleRamp } from '../../lib/palettes';
import type { EditablePlotField } from '../ui/InlinePlotEditor';

interface DCCMPlotProps {
  data: DCCMData;
  config: DEPlotConfig;
  darkMode: boolean;
  corrCutoff?: number; // |C_ij| threshold below which cells fade cleanly (Bio3D style)
  svgRef: React.RefObject<SVGSVGElement | null>;
  onEditField: (field: EditablePlotField, label: string, currentValue: string, legendKey?: string) => void;
}

const WIDTH = 840;
const HEIGHT = 580;

export const DCCMPlot: React.FC<DCCMPlotProps> = ({
  data,
  config,
  darkMode,
  corrCutoff = 0.25,
  svgRef,
  onEditField,
}) => {
  const theme = resolvePlotTheme(config);
  const paperBg = config.paperExport || !darkMode;
  const bgFill = theme.transparentBg ? 'none' : paperBg ? '#FFFFFF' : '#13141A';
  const inkPrimary = paperBg ? '#111827' : '#F5F5F7';
  const inkAxis = paperBg ? '#1F2937' : '#E5E7EB';
  const inkSecondary = paperBg ? '#515154' : '#A1A1AA';
  const pal = theme.palette.colors;
  const cmap = theme.colormap.stops;
  const baseFs = 12 * theme.fontScale;

  const N = data.residues.length;
  const matSize = 408;
  const ox = 176;
  const oy = 96;
  const cell = matSize / Math.max(1, N);
  const tickEvery = Math.max(1, Math.round(N / 8));
  const gradId = `dccm-cbar-${theme.colormap.id}`;

  const titleText = config.title || 'Dynamic Cross-Correlation Matrix (DCCM)';
  const subtitleText =
    config.subtitle ||
    `Residue–residue correlated motions C(i, j) ∈ [−1, +1] · |Cij| cutoff ≥ ${corrCutoff.toFixed(2)}`;
  const xAxisTitle = config.xLabel || 'Residue Index (i)';
  const yAxisTitle = config.yLabel || 'Residue Index (j)';

  return (
    <div className="relative w-full select-none">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        className="w-full h-auto rounded-2xl"
        style={{ fontFamily: theme.fontFamilyCss }}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <linearGradient id={gradId} x1="0%" y1="100%" x2="0%" y2="0%">
            {cmap.map((col, idx) => (
              <stop key={idx} offset={`${(idx / (cmap.length - 1)) * 100}%`} stopColor={col} />
            ))}
          </linearGradient>
        </defs>

        <rect x={0} y={0} width={WIDTH} height={HEIGHT} rx={16} fill={bgFill} />

        {/* Title & Subtitle */}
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

        {/* Domain / Secondary Structure Annotation Strips (Top & Left) */}
        {data.domains.map((dom, di) => {
          const col = pal[di % pal.length];
          const xStart = ox + dom.startIdx * cell;
          const span = (dom.endIdx - dom.startIdx + 1) * cell;
          // Y runs bottom-to-top (Bio3D / GROMACS convention)
          const yTop = oy + (N - 1 - dom.endIdx) * cell;
          return (
            <g key={dom.name}>
              <rect x={xStart + 0.5} y={oy - 14} width={Math.max(2, span - 1)} height={9} rx={2} fill={col} />
              <text
                x={xStart + span / 2}
                y={oy - 19}
                textAnchor="middle"
                fill={inkSecondary}
                fontSize={baseFs - 2.4}
                fontWeight={700}
              >
                {dom.name}
              </text>
              <rect x={ox - 14} y={yTop + 0.5} width={9} height={Math.max(2, span - 1)} rx={2} fill={col} />
            </g>
          );
        })}

        {/* Square DCCM Matrix Cells (Bottom-Left = Residue 1,1 -> Top-Right = Residue N,N) */}
        <g>
          {data.matrix.map((row, i) =>
            row.map((val, j) => {
              const x = ox + i * cell;
              const y = oy + (N - 1 - j) * cell;
              const pass = i === j || Math.abs(val) >= corrCutoff;
              const fill = pass ? sampleRamp(cmap, (val + 1) / 2) : paperBg ? '#F8FAFC' : '#1E2028';
              return (
                <rect
                  key={`${i}-${j}`}
                  x={x}
                  y={y}
                  width={cell + 0.35}
                  height={cell + 0.35}
                  fill={fill}
                />
              );
            })
          )}
        </g>

        {/* Subtle Domain Grid Guides & Diagonal Identity Line */}
        {data.domains.slice(1).map((dom) => {
          const gx = ox + dom.startIdx * cell;
          const gy = oy + (N - dom.startIdx) * cell;
          return (
            <g key={`div-${dom.name}`} stroke={inkPrimary} strokeOpacity={0.22} strokeWidth={0.8} strokeDasharray="3 3">
              <line x1={gx} y1={oy} x2={gx} y2={oy + matSize} />
              <line x1={ox} y1={gy} x2={ox + matSize} y2={gy} />
            </g>
          );
        })}
        <line
          x1={ox}
          y1={oy + matSize}
          x2={ox + matSize}
          y2={oy}
          stroke={inkPrimary}
          strokeOpacity={0.35}
          strokeWidth={1}
          strokeDasharray="4 3"
        />

        {/* Crisp Matrix Frame */}
        <rect
          x={ox}
          y={oy}
          width={matSize}
          height={matSize}
          fill="none"
          stroke={inkAxis}
          strokeWidth={theme.axesLinewidth}
        />

        {/* Residue Index Ticks */}
        {data.residues.map((res, idx) => {
          if (idx % tickEvery !== 0 && idx !== N - 1) return null;
          const cx = ox + (idx + 0.5) * cell;
          const cy = oy + (N - 1 - idx + 0.5) * cell;
          return (
            <g key={`tk-${idx}`} fontSize={baseFs - 1.8} fill={inkSecondary}>
              <line x1={cx} x2={cx} y1={oy + matSize} y2={oy + matSize + 5} stroke={inkAxis} strokeWidth={theme.axesLinewidth} />
              <text x={cx} y={oy + matSize + 18} textAnchor="middle">{res}</text>
              <line x1={ox - 16} x2={ox - 21} y1={cy} y2={cy} stroke={inkAxis} strokeWidth={theme.axesLinewidth} />
              <text x={ox - 25} y={cy + 4} textAnchor="end">{res}</text>
            </g>
          );
        })}

        {/* Clickable Axis Titles */}
        <text
          x={ox + matSize / 2}
          y={oy + matSize + 44}
          textAnchor="middle"
          fill={inkPrimary}
          fontSize={baseFs + 0.5}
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
          transform={`translate(${ox - 68}, ${oy + matSize / 2}) rotate(-90)`}
          textAnchor="middle"
          fill={inkPrimary}
          fontSize={baseFs + 0.5}
          fontWeight={700}
          style={{ cursor: 'text' }}
          onPointerDown={(e) => {
            e.stopPropagation();
            onEditField('yLabel', 'Y-Axis Label', yAxisTitle);
          }}
        >
          {yAxisTitle}
        </text>

        {/* Right Colorbar (-1.0 Anti-Correlated <-> +1.0 Correlated) & Domain Legend */}
        <g transform={`translate(${ox + matSize + 36}, ${oy + 10})`}>
          <text x={0} y={-10} fill={inkPrimary} fontSize={baseFs - 1} fontWeight={700}>
            C(i, j)
          </text>
          <rect
            x={0}
            y={4}
            width={16}
            height={196}
            rx={4}
            fill={`url(#${gradId})`}
            stroke={inkAxis}
            strokeOpacity={0.35}
          />
          {[
            { frac: 1, lbl: '+1.0 (Correlated)' },
            { frac: 0.75, lbl: '+0.5' },
            { frac: 0.5, lbl: ' 0.0 (Uncorr.)' },
            { frac: 0.25, lbl: '−0.5' },
            { frac: 0, lbl: '−1.0 (Anti-corr.)' },
          ].map((item) => (
            <text
              key={item.lbl}
              x={24}
              y={4 + 196 - item.frac * 196 + 4}
              fill={inkSecondary}
              fontSize={baseFs - 2}
            >
              {item.lbl}
            </text>
          ))}

          {data.domains.length > 0 && (
            <g transform="translate(0, 232)">
              <text x={0} y={0} fill={inkPrimary} fontSize={baseFs - 1} fontWeight={700}>
                Structural Regions
              </text>
              {data.domains.map((dom, i) => {
                const displayLbl = config.legendLabels?.[dom.name] ?? dom.name;
                return (
                  <g
                    key={dom.name}
                    transform={`translate(0, ${20 + i * 20})`}
                    style={{ cursor: 'text' }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      onEditField('legend', `Region: ${dom.name}`, displayLbl, dom.name);
                    }}
                  >
                    <rect width={11} height={11} y={-9} rx={2} fill={pal[i % pal.length]} />
                    <text x={18} y={0} fill={inkPrimary} fontSize={baseFs - 1.5} fontWeight={600}>
                      {displayLbl}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
        </g>
      </svg>
    </div>
  );
};
