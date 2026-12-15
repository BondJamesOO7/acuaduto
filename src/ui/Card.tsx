import type { ReactNode } from 'react'

/** The base surface of the app: a glass panel with an optional title and description. */
export function Card({ title, description, children, className = '' }: { title?: string; description?: string; children?: ReactNode; className?: string }) {
  return (
    <section className={`glass rounded-3xl p-5 ${className}`}>
      {title && <h2 className="display text-lg font-semibold" style={{ color: 'var(--ink)' }}>{title}</h2>}
      {description && (
        <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--muted)' }}>
          {description}
        </p>
      )}
      {children && <div className={title || description ? 'mt-4' : ''}>{children}</div>}
    </section>
  )
}
