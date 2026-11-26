"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, Package } from "lucide-react";
import type { RetailCategoryDistributionItem } from "@/modules/retail/types/retail.types";

/**
 * Contrato preparado para métricas comerciais expandidas.
 * Nunca exibe valores fictícios enquanto `available` for falso.
 */
export interface FutureCommerceMetricsContract {
  ordersCount?: number;
  revenueCents?: number;
  available: boolean;
}

interface CategoryDistributionChartProps {
  items: RetailCategoryDistributionItem[];
  totalProducts: number;
  retailActive: boolean;
}

/**
 * Gráfico de Barras Verticais fiel à referência `09_DETALHE_GRAFICOS.png`.
 * - Sem faixa morta acima das barras; espaçamento generoso e tooltip flutuante
 *   no hover/focus com ponto âncora no topo da barra ativa.
 */
export function CategoryDistributionChart({
  items,
  totalProducts,
  retailActive,
}: CategoryDistributionChartProps) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const activeOnPointerDownRef = React.useRef<number | null>(null);
  const topItems = React.useMemo(() => items.slice(0, 8), [items]);
  const maxValue = React.useMemo(
    () => Math.max(1, ...topItems.map((i) => i.productCount)),
    [topItems]
  );

  const yTicks = React.useMemo(() => {
    const top = Math.max(2, maxValue);
    const step = top <= 4 ? 1 : Math.ceil(top / 3);
    const ticks: number[] = [];
    for (let v = top; v > 0; v -= step) {
      ticks.push(v);
    }
    if (ticks[ticks.length - 1] !== 0) {
      ticks.push(0);
    }
    return ticks.slice(0, 5);
  }, [maxValue]);

  const yScaleMax = yTicks[0] || maxValue;

  return (
    <section
      aria-label="Distribuição de produtos por categoria"
      className="de-card de-chart p-6 flex flex-col justify-between gap-5 min-h-[344px]"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="de-section-title text-[var(--de-text)]">
            Produtos por Categoria
          </h2>
          <p className="mt-1 text-[13.5px] text-[var(--de-text-muted)]">
            Distribuição real dos {totalProducts}{" "}
            {totalProducts === 1 ? "produto" : "produtos"} no catálogo ativo
          </p>
        </div>

        <Link
          href="/dashboard/retail/categorias"
          prefetch={false}
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--de-accent)] hover:underline shrink-0 pt-1"
        >
          <span>Ver categorias</span>
          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
        </Link>
      </div>

      {!retailActive ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center space-y-2">
          <p className="text-[13.5px] font-medium text-[var(--de-text-muted)]">
            Módulo Retail desativado nesta unidade.
          </p>
          <Link
            href="/dashboard/retail"
            prefetch={false}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--de-accent)] hover:underline"
          >
            <span>Acessar painel Retail</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : topItems.length === 0 ? (
        <div className="flex-1 flex flex-col items-center justify-center py-8 text-center space-y-2">
          <Package className="w-8 h-8 text-[var(--de-text-muted)]/45" aria-hidden="true" />
          <p className="text-[13.5px] font-medium text-[var(--de-text-muted)]">
            Nenhuma categoria ativa cadastrada ainda.
          </p>
          <Link
            href="/dashboard/retail/categorias"
            prefetch={false}
            className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--de-accent)] hover:underline"
          >
            <span>Criar primeira categoria</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      ) : (
        <div className="flex-1 flex flex-col justify-end pt-4 touch-pan-y">
          <div className="flex gap-4 items-stretch">
            {/* Eixo Y tabular */}
            <div className="flex flex-col justify-between text-[12px] text-[var(--de-text-muted)] de-tabular pb-8 pt-2 text-right min-w-[28px] shrink-0">
              {yTicks.map((tick, i) => (
                <span key={i}>{tick}</span>
              ))}
            </div>

            {/* Área principal das barras */}
            <div className="flex-1 min-w-0">
              <div className="relative h-[204px] border-b border-[var(--de-border)]">
                {/* Linhas horizontais pontilhadas discretas */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex flex-col justify-between py-2"
                >
                  {yTicks.map((_, idx) => (
                    <div
                      key={idx}
                      className={
                        idx === yTicks.length - 1
                          ? "border-t border-transparent"
                          : "border-t border-dashed border-[var(--de-border)]/75"
                      }
                    />
                  ))}
                </div>

                <div
                  className="relative z-10 grid gap-3 sm:gap-5 items-end h-full pt-4"
                  style={{
                    gridTemplateColumns: `repeat(${Math.max(topItems.length, 1)}, minmax(0, 1fr))`,
                  }}
                >
                  {topItems.map((item, idx) => {
                    const ratio = item.productCount > 0 ? item.productCount / yScaleMax : 0;
                    const heightPct =
                      item.productCount > 0 ? Math.max(18, Math.round(ratio * 100)) : 5;
                    const isActive = hoveredIdx === idx;

                    return (
                      <button
                        key={item.categoryId}
                        type="button"
                        data-chart-bar="true"
                        onPointerDown={() => {
                          activeOnPointerDownRef.current = hoveredIdx === idx ? idx : null;
                        }}
                        onClick={() => {
                          if (activeOnPointerDownRef.current === idx) {
                            setHoveredIdx(null);
                          } else {
                            setHoveredIdx(idx);
                          }
                          activeOnPointerDownRef.current = null;
                        }}
                        onMouseEnter={() => setHoveredIdx(idx)}
                        onMouseLeave={() => setHoveredIdx(null)}
                        onFocus={() => setHoveredIdx(idx)}
                        onBlur={() => setHoveredIdx(null)}
                        aria-label={`${item.name}: ${item.productCount} ${
                          item.productCount === 1 ? "produto" : "produtos"
                        }`}
                        className="group relative h-full flex flex-col items-center justify-end focus-visible:outline-none cursor-pointer"
                      >
                        <div
                          className="relative w-full max-w-[54px] transition-all duration-200 flex items-start justify-center"
                          style={{ height: `${heightPct}%` }}
                        >
                          {/* Tooltip flutuante fiel ao padrão de 09_DETALHE_GRAFICOS.png */}
                          {isActive && (
                            <div
                              role="status"
                              className="pointer-events-none absolute -top-11 left-1/2 -translate-x-1/2 z-30 whitespace-nowrap px-3 py-1.5 rounded-[10px] border border-[var(--de-border-strong)] bg-[var(--de-surface-raised)] text-[var(--de-text)] shadow-[var(--shadow-elevated)] text-[12px] font-medium de-tabular"
                            >
                              {item.productCount}{" "}
                              {item.productCount === 1 ? "produto" : "produtos"}
                            </div>
                          )}

                          {/* Ponto âncora no topo da barra ativa */}
                          {isActive && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute -top-1.5 left-1/2 -translate-x-1/2 z-20 w-2.5 h-2.5 rounded-full bg-white ring-2 ring-[var(--de-accent)] shadow"
                            />
                          )}

                          <div
                            className={`w-full h-full rounded-t-[10px] transition-all duration-200 ${
                              item.productCount === 0
                                ? "bg-[var(--de-surface-raised)] border border-[var(--de-border)]"
                                : isActive
                                ? "brightness-110 ring-2 ring-[var(--de-accent)]/45 shadow-[0_10px_24px_-8px_rgba(183,139,255,0.45)]"
                                : ""
                            }`}
                            style={
                              item.productCount > 0
                                ? {
                                    background:
                                      "linear-gradient(180deg, var(--de-chart-start) 0%, var(--de-chart-end) 100%)",
                                  }
                                : undefined
                            }
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Rótulos do eixo X */}
              <div
                className="grid gap-3 sm:gap-5 pt-3"
                style={{
                  gridTemplateColumns: `repeat(${Math.max(topItems.length, 1)}, minmax(0, 1fr))`,
                }}
              >
                {topItems.map((item, idx) => (
                  <span
                    key={item.categoryId}
                    title={item.name}
                    className={`text-[12px] leading-tight text-center truncate px-0.5 ${
                      hoveredIdx === idx
                        ? "text-[var(--de-text)] font-medium"
                        : "text-[var(--de-text-muted)]"
                    }`}
                  >
                    {item.name}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

interface StatusSlice {
  label: string;
  count: number;
  color: string;
}

interface CatalogStatusDonutChartProps {
  title: string;
  subtitle: string;
  centerLabel: string;
  slices: StatusSlice[];
  href?: string;
  tooltip?: string;
}

/**
 * Gráfico Donut fiel à referência `09_DETALHE_GRAFICOS.png`.
 * - Anel espesso com paleta harmônica roxo/lilás, total central em Sora 600
 *   e legenda lateral responsiva com zero corte de rótulos.
 */
export function CatalogStatusDonutChart({
  title,
  subtitle,
  centerLabel,
  slices,
  href,
}: CatalogStatusDonutChartProps) {
  const [hoveredIdx, setHoveredIdx] = React.useState<number | null>(null);
  const activeSliceOnPointerDownRef = React.useRef<number | null>(null);
  const total = slices.reduce((acc, s) => acc + s.count, 0);
  const radius = 56;
  const circumference = 2 * Math.PI * radius;

  let cumulativeOffset = 0;

  return (
    <section
      aria-label={title}
      className="de-card de-chart p-6 flex flex-col justify-between gap-5 min-h-[344px]"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="de-section-title text-[var(--de-text)]">{title}</h2>
          <p className="mt-1 text-[13.5px] text-[var(--de-text-muted)]">
            {subtitle}
          </p>
        </div>

        {href && (
          <Link
            href={href}
            prefetch={false}
            aria-label={`Ver detalhes de ${title}`}
            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--de-accent)] hover:underline shrink-0 pt-1"
          >
            <span>Detalhes</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </Link>
        )}
      </div>

      {total === 0 ? (
        <div className="flex-1 flex items-center justify-center py-8 text-center">
          <p className="text-[13.5px] font-medium text-[var(--de-text-muted)]">
            Sem itens registrados para exibir a distribuição.
          </p>
        </div>
      ) : (
        <div className="de-donut-body flex-1 flex items-center w-full touch-pan-y">
          <div className="de-donut-grid w-full">
            <div className="relative w-[176px] h-[176px] shrink-0 mx-auto">
              <svg viewBox="0 0 160 160" className="w-full h-full -rotate-90 block">
                <circle
                  cx="80"
                  cy="80"
                  r={radius}
                  fill="none"
                  stroke="var(--de-surface-raised)"
                  strokeWidth="28"
                />
                {slices.map((slice, idx) => {
                  if (slice.count <= 0) return null;
                  const pct = slice.count / total;
                  const dashLength = pct * circumference;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += dashLength;
                  const isHighlighted = hoveredIdx === idx;
                  const isDimmed = hoveredIdx !== null && hoveredIdx !== idx;

                  return (
                    <circle
                      key={slice.label}
                      cx="80"
                      cy="80"
                      r={radius}
                      fill="none"
                      stroke={slice.color}
                      strokeWidth={isHighlighted ? "32" : "28"}
                      strokeDasharray={`${dashLength} ${circumference}`}
                      strokeDashoffset={dashOffset}
                      strokeOpacity={isDimmed ? 0.35 : 1}
                      onPointerDown={() => {
                        activeSliceOnPointerDownRef.current = hoveredIdx === idx ? idx : null;
                      }}
                      onClick={() => {
                        if (activeSliceOnPointerDownRef.current === idx) {
                          setHoveredIdx(null);
                        } else {
                          setHoveredIdx(idx);
                        }
                        activeSliceOnPointerDownRef.current = null;
                      }}
                      onMouseEnter={() => setHoveredIdx(idx)}
                      onMouseLeave={() => setHoveredIdx(null)}
                      className="transition-all duration-200 cursor-pointer"
                    />
                  );
                })}
              </svg>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                <span className="de-font-title text-[28px] font-semibold text-[var(--de-text)] de-tabular leading-none">
                  {hoveredIdx !== null && slices[hoveredIdx]
                    ? slices[hoveredIdx].count
                    : total}
                </span>
                <span className="text-[12.5px] text-[var(--de-text-muted)] mt-1.5 max-w-full truncate">
                  {hoveredIdx !== null && slices[hoveredIdx]
                    ? slices[hoveredIdx].label
                    : centerLabel}
                </span>
              </div>
            </div>

            <ul className="w-full min-w-0 flex-1 space-y-2.5 text-[13.5px]">
              {slices.map((slice, idx) => {
                const pct = total > 0 ? Math.round((slice.count / total) * 100) : 0;
                const isActive = hoveredIdx === idx;
                return (
                  <li
                    key={slice.label}
                    onPointerDown={() => {
                      activeSliceOnPointerDownRef.current = hoveredIdx === idx ? idx : null;
                    }}
                    onClick={() => {
                      if (activeSliceOnPointerDownRef.current === idx) {
                        setHoveredIdx(null);
                      } else {
                        setHoveredIdx(idx);
                      }
                      activeSliceOnPointerDownRef.current = null;
                    }}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className={`flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-[10px] transition-colors ${
                      isActive ? "bg-[var(--de-surface-raised)]" : "hover:bg-[var(--de-surface-raised)]/55"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: slice.color }}
                        aria-hidden="true"
                      />
                      <span className="text-[var(--de-text-secondary)] font-normal truncate">
                        {slice.label}
                      </span>
                    </div>
                    <span className="text-[var(--de-text)] font-medium shrink-0 de-tabular">
                      {slice.count}{" "}
                      <span className="text-[var(--de-text-muted)] font-normal">
                        ({pct}%)
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
