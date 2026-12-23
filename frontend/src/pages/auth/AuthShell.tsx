import React from 'react';
import { BrandMark } from '../../components/common/Brand.js';

/** Blocos da ilustração: coluna, início e duração em meias horas, e cor. */
const BLOCKS: Array<[column: number, start: number, length: number, color: string]> = [
  [0, 0, 3, '#ff7452'],
  [0, 4, 2, '#5a2450'],
  [0, 7, 4, '#ffc4b3'],
  [0, 12, 3, '#5a2450'],
  [1, 1, 2, '#5a2450'],
  [1, 4, 5, '#f7b733'],
  [1, 10, 2, '#ff7452'],
  [1, 13, 3, '#ffc4b3'],
  [2, 0, 2, '#ffc4b3'],
  [2, 3, 3, '#5a2450'],
  [2, 7, 2, '#ff7452'],
  [2, 10, 5, '#7fd1c7'],
  [3, 2, 4, '#7fd1c7'],
  [3, 7, 3, '#5a2450'],
  [3, 11, 2, '#f7b733'],
];

const AuthArt: React.FC = () => (
  <svg
    className="auth-art"
    viewBox="0 0 720 900"
    preserveAspectRatio="xMidYMid slice"
    aria-hidden="true"
  >
    <g transform="translate(60 330) rotate(-9)">
      {Array.from({ length: 16 }, (_, row) => (
        <line key={row} x1="-160" x2="900" y1={row * 48} y2={row * 48} stroke="#4a1a41" />
      ))}
      {BLOCKS.map(([column, start, length, color]) => (
        <g key={`${column}-${start}`} transform={`translate(${column * 178} ${start * 48 + 4})`}>
          <rect width="164" height={length * 48 - 8} rx="14" fill={color} />
          <rect x="16" y="16" width="92" height="10" rx="5" fill="#2f0e2a" opacity="0.55" />
          {length > 2 && (
            <rect x="16" y="36" width="60" height="8" rx="4" fill="#2f0e2a" opacity="0.3" />
          )}
        </g>
      ))}
    </g>
    {/* Tesoura aberta sobre a grade, com sombra projetada para baixo e à direita */}
    {['shadow', 'metal'].map((layer) => (
      <g
        key={layer}
        transform={
          layer === 'shadow' ? 'translate(470 662) rotate(38)' : 'translate(452 640) rotate(38)'
        }
        opacity={layer === 'shadow' ? 0.35 : 1}
      >
        {[-1, 1].map((side) => (
          <g key={side} transform={`scale(${side} 1) rotate(13)`}>
            <path
              d="M-13 34 L-15 -190 Q-14 -262 4 -300 Q15 -250 14 -190 L13 34 Z"
              fill={layer === 'shadow' ? '#1a0517' : '#f3e9f0'}
            />
            {layer === 'metal' && (
              <path d="M2 34 L2 -292 Q15 -250 14 -190 L13 34 Z" fill="#cdb7c8" />
            )}
            <path
              d="M0 30 L-8 96"
              stroke={layer === 'shadow' ? '#1a0517' : '#ff7452'}
              strokeWidth="26"
              strokeLinecap="round"
            />
            <ellipse
              cx="-16"
              cy="146"
              rx="42"
              ry="54"
              fill="none"
              stroke={layer === 'shadow' ? '#1a0517' : '#ff7452'}
              strokeWidth="22"
            />
          </g>
        ))}
        {layer === 'metal' && <circle r="10" cy="4" fill="#2f0e2a" />}
      </g>
    ))}
  </svg>
);

/** Moldura das telas sem sessão: ilustração de um lado, formulário do outro. */
export const AuthShell: React.FC<{
  title: string;
  subtitle: string;
  children: React.ReactNode;
}> = ({ title, subtitle, children }) => (
  <div className="auth-container">
    <aside className="auth-panel">
      <AuthArt />
      <div className="auth-panel-brand">
        <BrandMark size={44} />
        <span>AgendaPro</span>
      </div>
      <p className="auth-panel-text">Quem atende, a que horas e quanto entra no dia.</p>
    </aside>
    <main className="auth-main">
      <div className="auth-card">
        <div className="auth-brand">
          <h1 className="auth-brand-title">{title}</h1>
          <p className="auth-brand-subtitle">{subtitle}</p>
        </div>
        {children}
      </div>
    </main>
  </div>
);
