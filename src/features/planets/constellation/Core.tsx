import { CENTER, CORE_R } from './geometry'

/** The Web3 core: the fixed point of the picture. Same warm sphere and halo as the rest of the product. */
export function Core() {
  return (
    <g aria-hidden="true" data-part="core">
      <circle cx={CENTER} cy={CENTER} r={CORE_R * 2.6} fill="url(#cs-glow)" />
      <circle cx={CENTER} cy={CENTER} r={CORE_R + 16} fill="#F5A524" opacity="0.16" />
      <circle cx={CENTER} cy={CENTER} r={CORE_R + 5} fill="none" stroke="#FFE3A3" strokeWidth="5" opacity="0.9" />
      <circle cx={CENTER} cy={CENTER} r={CORE_R} fill="url(#cs-core)" />
      <text x={CENTER} y={CENTER + 8} textAnchor="middle" fontSize="23" fontWeight="700" fill="#3A2400">Web3</text>
    </g>
  )
}
